import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { cli, makeProject, type Project } from './project-fixture.ts';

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
