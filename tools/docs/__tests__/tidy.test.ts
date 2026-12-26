import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

import { cli, makeProject, runCli, type Project } from './project-fixture.ts';

const withProject = (fn: (p: Project) => void) => {
  const p = makeProject();
  try {
    fn(p);
  } finally {
    p.dispose();
  }
};

const setTidy = (p: Project, tidy: unknown) => {
  p.write('specthread/config.local.jsonc', JSON.stringify({ tidy }));
};

/** 받은 인자를 log.txt 에 한 줄로 남기는 스크립트 */
const RECORD = `require('fs').appendFileSync('log.txt', process.argv.slice(2).join(' ') + '\\n');`;

/** 파일에 "done" 이 없으면 써 넣고 실패, 있으면 통과. 파일을 고치면 실패를 반환하는 러너를 흉내 낸다 */
const FIXER = `const fs = require('fs');
const f = process.argv[2];
if (fs.readFileSync(f, 'utf8').includes('done')) process.exit(0);
fs.appendFileSync(f, 'done\\n');
process.exit(1);`;

const git = (p: Project, ...args: string[]) =>
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: p.root, encoding: 'utf8' });

test('tidy 명령이 없으면 안내하고 0 으로 끝낸다', () => {
  withProject((p) => {
    const r = cli(p.root, 'tidy');
    assert.equal(r.status, 0);
    assert.ok(r.stdout.includes('tidy 명령이 없다'));
  });
});

test('changed 가 없는 항목은 all 로, 있는 항목은 넘긴 파일 중 extensions 에 맞는 것만 받는다', () => {
  withProject((p) => {
    p.write('record.js', RECORD);
    p.write('src/a.ts', '');
    p.write('README.md', '');
    setTidy(p, [
      { all: 'node record.js lint-all' },
      { all: 'node record.js fmt-all', changed: 'node record.js fmt', extensions: ['.ts'] },
    ]);

    const r = cli(p.root, 'tidy', 'src/a.ts', 'README.md');
    assert.equal(r.status, 0);
    assert.equal(p.read('log.txt'), 'lint-all\nfmt src/a.ts\n');
  });
});

test('--all 은 모든 항목을 all 로 실행한다', () => {
  withProject((p) => {
    p.write('record.js', RECORD);
    setTidy(p, [{ all: 'node record.js fmt-all', changed: 'node record.js fmt' }]);

    assert.equal(cli(p.root, 'tidy', '--all').status, 0);
    assert.equal(p.read('log.txt'), 'fmt-all\n');
  });
});

test('넘길 파일이 없으면 changed 항목을 건너뛴다. 없는 파일은 넘기지 않는다', () => {
  withProject((p) => {
    p.write('record.js', RECORD);
    setTidy(p, [{ all: 'node record.js all', changed: 'node record.js changed' }]);

    const r = cli(p.root, 'tidy', 'src/deleted.ts');
    assert.equal(r.status, 0);
    assert.ok(r.stdout.includes('건너뜀'));
  });
});

test('실패하면 종료 코드 1 과 실패한 명령의 출력을 낸다', () => {
  withProject((p) => {
    p.write('fail.js', "console.error('lint error in a.ts'); process.exit(1);");
    setTidy(p, [{ all: 'node fail.js' }]);

    const r = cli(p.root, 'tidy');
    assert.equal(r.status, 1);
    assert.ok(r.stdout.includes('실패  node fail.js'));
    assert.ok(r.stdout.includes('lint error in a.ts'));
  });
});

test('git 저장소에서는 인자가 없으면 변경 파일을 넘긴다', () => {
  withProject((p) => {
    p.write('record.js', RECORD);
    p.write('src/a.ts', '');
    p.write('.gitignore', 'log.txt\nrecord.js\nspecthread/\n');
    git(p, 'init', '-q');
    git(p, 'add', '-A');
    git(p, 'commit', '-q', '-m', 'init');
    p.write('src/a.ts', 'changed');
    p.write('src/b.ts', 'new');
    setTidy(p, [{ all: 'node record.js all', changed: 'node record.js changed' }]);

    assert.equal(cli(p.root, 'tidy').status, 0);
    assert.equal(p.read('log.txt'), 'changed src/a.ts src/b.ts\n');
  });
});

test('실패했는데 파일이 바뀌었으면 한 번 더 실행해 그 결과로 판정한다', () => {
  withProject((p) => {
    p.write('fixer.js', FIXER);
    p.write('src/a.ts', 'x\n');
    git(p, 'init', '-q');
    git(p, 'add', '-A');
    git(p, 'commit', '-q', '-m', 'init');
    setTidy(p, [{ all: 'node fixer.js src/a.ts' }]);

    const r = cli(p.root, 'tidy');
    assert.equal(r.status, 0);
    assert.ok(r.stdout.includes('다시 실행'));
  });
});

test('--hook claude 는 실패를 stderr 와 종료 코드 2 로, 통과는 출력 없이 0 으로 돌려준다', () => {
  withProject((p) => {
    p.write('fail.js', "console.error('bad'); process.exit(1);");
    setTidy(p, [{ all: 'node fail.js' }]);

    const failed = cli(p.root, 'tidy', '--hook', 'claude');
    assert.equal(failed.status, 2);
    assert.ok(failed.stderr.includes('bad'));

    setTidy(p, [{ all: 'node --version' }]);
    const passed = cli(p.root, 'tidy', '--hook', 'claude');
    assert.equal(passed.status, 0);
    assert.equal(passed.stdout, '');
  });
});

test('--hook antigravity 는 결과와 관계없이 {} 와 0 을 돌려준다', () => {
  withProject((p) => {
    p.write('fail.js', 'process.exit(1);');
    setTidy(p, [{ all: 'node fail.js' }]);

    const r = cli(p.root, 'tidy', '--hook', 'antigravity');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), '{}');
  });
});

test('모르는 옵션과 지원하지 않는 훅 도구는 종료 코드 2 다', () => {
  withProject((p) => {
    assert.equal(cli(p.root, 'tidy', '--fix').status, 2);
    assert.equal(cli(p.root, 'tidy', '--hook', 'cursor').status, 2);
  });
});

interface HookCall {
  project: Project;
  tool: string;
  /** stdin 으로 넘길 훅 입력 */
  payload: object;
}

/** 훅 입력을 stdin 으로 넘겨 `tidy --hook` 을 실행한다 */
const hook = ({ project, tool, payload }: HookCall) => {
  const input = JSON.stringify(payload);

  return runCli({ cwd: project.root, input, args: ['tidy', '--hook', tool] });
};

/** 훅 응답의 stdout JSON */
const hookJson = (call: HookCall) => {
  const reply = hook(call);

  return JSON.parse(reply.stdout);
};

const FAIL = "console.error('bad'); process.exit(1);";

test('--hook codex 는 편집 후 실패를 종료 코드 0 과 additionalContext 로 알린다', () => {
  withProject((project) => {
    project.write('fail.js', FAIL);
    setTidy(project, [{ all: 'node fail.js' }]);

    const reply = hook({ project, tool: 'codex', payload: { hook_event_name: 'PostToolUse' } });
    assert.equal(reply.status, 0);

    const output = JSON.parse(reply.stdout);
    const context: string = output.hookSpecificOutput.additionalContext;
    assert.ok(context.startsWith('specthread tidy 가 실패했다. 편집은 적용되었고'));
    assert.ok(context.includes('bad'));
  });
});

test('Stop 훅은 실패하면 한 번만 더 진행시키고, 이미 진행한 응답은 그대로 끝낸다', () => {
  withProject((project) => {
    project.write('fail.js', FAIL);
    setTidy(project, [{ all: 'node fail.js' }]);

    const claudeFirst = hookJson({
      project,
      tool: 'claude',
      payload: { hook_event_name: 'Stop', stop_hook_active: false },
    });
    assert.equal(claudeFirst.decision, 'block');
    assert.ok(claudeFirst.reason.includes('bad'));

    const codexAgain = hookJson({
      project,
      tool: 'codex',
      payload: { hook_event_name: 'Stop', stop_hook_active: true },
    });
    assert.deepEqual(codexAgain, {});

    const antigravityFirst = hookJson({
      project,
      tool: 'antigravity',
      payload: { hookEventName: 'Stop', executionNum: 0 },
    });
    assert.equal(antigravityFirst.decision, 'continue');

    const antigravityAgain = hookJson({
      project,
      tool: 'antigravity',
      payload: { hookEventName: 'Stop', executionNum: 1 },
    });
    assert.deepEqual(antigravityAgain, {});
  });
});

test('Stop 훅은 tidy 가 없거나 통과하면 {} 로 끝내고, 입력을 읽지 못하면 편집 후 훅으로 본다', () => {
  withProject((project) => {
    const empty = hook({ project, tool: 'claude', payload: { hook_event_name: 'Stop' } });
    assert.equal(empty.status, 0);
    assert.equal(empty.stdout.trim(), '{}');

    setTidy(project, [{ all: 'node --version' }]);
    const passed = hook({
      project,
      tool: 'antigravity',
      payload: { hookEventName: 'Stop', executionNum: 0 },
    });
    assert.equal(passed.stdout.trim(), '{}');

    project.write('fail.js', FAIL);
    setTidy(project, [{ all: 'node fail.js' }]);
    const broken = runCli({ cwd: project.root, input: 'not json', args: ['tidy', '--hook', 'claude'] });
    assert.equal(broken.status, 2);
  });
});

test('훅 모드는 마지막 통과 뒤 바뀐 것이 없으면 명령을 실행하지 않고, 실패한 상태는 다시 실행한다', () => {
  withProject((project) => {
    git(project, 'init', '-q');
    const record = "require('fs').appendFileSync('log.txt', 'run\\n');";
    project.write('record.js', record);
    project.write('record-fail.js', `${record}\nprocess.exit(1);`);
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'init');

    const runs = () => {
      const lines = project.read('log.txt').split('\n');

      return lines.filter((line) => line === 'run').length;
    };
    const edit = { project, tool: 'claude', payload: { hook_event_name: 'PostToolUse' } };

    setTidy(project, [{ all: 'node record.js' }]);
    hook(edit);
    hook(edit);
    assert.equal(runs(), 1);

    project.write('a.js', 'export const a = 1;\n');
    hook(edit);
    assert.equal(runs(), 2);

    cli(project.root, 'tidy');
    assert.equal(runs(), 3);

    // 실패한 명령이 파일을 고치면 한 번 더 실행하므로 횟수 대신 늘었는지만 본다
    setTidy(project, [{ all: 'node record-fail.js' }]);
    hook(edit);
    const afterFirst = runs();
    hook(edit);
    assert.ok(afterFirst > 3);
    assert.ok(runs() > afterFirst);
  });
});
