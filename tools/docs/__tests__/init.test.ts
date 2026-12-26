import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { CONFIG_PATH, PENDING_PATH, RULES_PATH } from '../constants/paths.ts';
import { cli, makeProject, withTempDir, type Project } from './project-fixture.ts';

/** 0.1 이 표식 없이 만든 AGENTS.md 형태 (`upgrade/v0.2.ts` 감지용 픽스처) */
const LEGACY_V01_AGENTS = '# specthread\n\n## 2. SDD 작업 흐름\n';

const withProject = (fn: (p: Project) => void) => () => {
  const p = makeProject();
  try {
    fn(p);
  } finally {
    p.dispose();
  }
};

const count = (text: string, needle: string): number => text.split(needle).length - 1;

/** `init --force` 출력에서 구분선 사이의 업데이트 프롬프트 */
const promptOf = (stdout: string): string => {
  const m = /── 업데이트 프롬프트[^\n]*\n([\s\S]*?)\n─+\n/.exec(stdout);
  assert.ok(m, '업데이트 프롬프트가 없다');
  return m[1];
};

/** 프롬프트 단계 번호 목록 */
const stepNumbers = (prompt: string): number[] =>
  [...prompt.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));

test(
  '첫 init 은 AGENTS.md 를 표식으로 감싸 만들고, 다시 실행해도 섹션이 하나다',
  withProject((p) => {
    assert.equal(count(p.read('AGENTS.md'), '<!-- specthread:start -->'), 1);
    cli(p.root, 'init');
    cli(p.root, 'init', '--force');
    const text = p.read('AGENTS.md');
    assert.equal(count(text, '<!-- specthread:start -->'), 1);
    assert.equal(count(text, '\n# specthread\n'), 1);
  }),
);

/** 0.5 까지 init 이 설치한 사용자 파일. 0.6 부터 만들지 않는다 */
const OLD_PROJECT_PATH = 'specthread/project.md';

test(
  'init 은 project.md 를 만들지 않고, 마커 종류 표는 pending.md 개요에 둔다',
  withProject((p) => {
    assert.equal(existsSync(join(p.root, OLD_PROJECT_PATH)), false);
    assert.ok(p.read(PENDING_PATH).includes('| 종류 | 의미 | 처리자 |'));
  }),
);

test(
  '--force 는 패키지 파일만 갱신하고 사용자 파일은 그대로 둔다',
  withProject((p) => {
    const user = [CONFIG_PATH, OLD_PROJECT_PATH, PENDING_PATH];
    for (const path of [...user, RULES_PATH]) {
      p.write(path, `손으로 고침 ${path}\n`);
    }

    const r = cli(p.root, 'init', '--force');

    for (const path of user) {
      assert.equal(p.read(path), `손으로 고침 ${path}\n`);
    }
    assert.notEqual(p.read(RULES_PATH), `손으로 고침 ${RULES_PATH}\n`);
    assert.match(r.stdout, /사용자 파일\. 건너뜀/);
  }),
);

test(
  '표식 없는 이전 버전 AGENTS.md 는 건드리지 않고 프롬프트에 감싸는 단계를 넣는다',
  withProject((p) => {
    p.write('AGENTS.md', LEGACY_V01_AGENTS);
    const r = cli(p.root, 'init', '--force');
    assert.equal(p.read('AGENTS.md'), LEGACY_V01_AGENTS);
    assert.match(promptOf(r.stdout), /^1\. `AGENTS\.md` 의 specthread 섹션을 .* 감싸줘/m);
  }),
);

test(
  '끝 표식이 없는 AGENTS.md 는 건드리지 않고 표식을 넣으라고 안내한다',
  withProject((p) => {
    const broken = '# 내 프로젝트\n\n<!-- specthread:start -->\n# specthread\n';
    p.write('AGENTS.md', broken);

    const plain = cli(p.root, 'init');
    assert.equal(p.read('AGENTS.md'), broken);
    assert.match(plain.stdout, /<!-- specthread:end --> 를 넣고 다시 실행한다/);

    const forced = cli(p.root, 'init', '--force');
    assert.equal(p.read('AGENTS.md'), broken);
    assert.match(promptOf(forced.stdout), /^1\. .*`<!-- specthread:end -->` 가 없어/m);
  }),
);

test(
  '사용자가 만든 AGENTS.md 에는 끝에 섹션을 붙인다',
  withProject((p) => {
    p.write('AGENTS.md', '# 내 프로젝트\n\n내용\n');
    cli(p.root, 'init');
    const text = p.read('AGENTS.md');
    assert.ok(text.startsWith('# 내 프로젝트\n\n내용\n'));
    assert.equal(count(text, '<!-- specthread:start -->'), 1);
  }),
);

test(
  '옛 경로의 스킬 파일이 있으면 지우지 않고 업그레이드 안내를 낸다',
  withProject((p) => {
    p.write('.claude/skills/plan-open.md', '옛 스킬\n');
    const r = cli(p.root, 'init');
    assert.equal(p.read('.claude/skills/plan-open.md'), '옛 스킬\n');
    assert.match(r.stdout, /이전 버전에서 올린 프로젝트로 보인다/);
    assert.match(r.stdout, /npx specthread update/);
    assert.ok(existsSync(join(p.root, '.claude/skills/plan-open/SKILL.md')));

    const prompt = promptOf(cli(p.root, 'init', '--force').stdout);
    assert.match(prompt, /^1\. 아래 스킬 파일은 예전 경로에 남아 있어.*\n {3}- \.claude\/skills\/plan-open\.md$/m);
  }),
);

test(
  'check·gen 스킬은 설치하지 않는다',
  withProject((p) => {
    assert.ok(!existsSync(join(p.root, '.claude/skills/check')));
    assert.ok(!existsSync(join(p.root, '.claude/skills/gen')));
  }),
);

test(
  '패키지에서 제거된 스킬이 남아 있으면 지우지 않고 --force 프롬프트에 정리 단계를 넣는다',
  withProject((p) => {
    p.write('.claude/skills/gen/SKILL.md', '옛 gen 스킬\n');
    p.write('.claude/skills/check.md', '옛 check 스킬\n');

    const r = cli(p.root, 'init');
    assert.equal(p.read('.claude/skills/gen/SKILL.md'), '옛 gen 스킬\n');
    assert.match(r.stdout, /이전 버전에서 올린 프로젝트로 보인다/);
    assert.match(r.stdout, /npx specthread update/);

    const prompt = promptOf(cli(p.root, 'init', '--force').stdout);
    assert.match(prompt, /^1\. 아래 스킬은 패키지에서 제거됐어/m);
    assert.match(prompt, /^ {3}- \.claude\/skills\/check\.md$/m);
    assert.match(prompt, /^ {3}- \.claude\/skills\/gen\/SKILL\.md$/m);
  }),
);

test(
  '바뀐 것이 없으면 --force 프롬프트는 검사와 생성 단계만 담는다',
  withProject((p) => {
    const r = cli(p.root, 'init', '--force');
    assert.match(r.stdout, /specthread\/rules\.md 변경 없음/);
    const prompt = promptOf(r.stdout);
    assert.deepEqual(stepNumbers(prompt), [1, 2]);
    assert.match(prompt, /^1\. `npx specthread check`/m);
    assert.match(prompt, /^2\. `npx specthread gen --write`/m);
  }),
);

test(
  '--force 프롬프트는 감지한 항목만 순서대로 담는다',
  withProject((p) => {
    p.write(RULES_PATH, '손으로 고친 규칙\n');
    p.write(
      CONFIG_PATH,
      [
        '{',
        '  "path": { "src": ["src/"] },',
        '  "features": { "emDash": true },',
        '  // "rules": "specthread/rules.md",',
        '}',
      ].join('\n'),
    );
    p.write(OLD_PROJECT_PATH, '# 프로젝트 고유 값\n');
    p.write('docs/a.md', '# a\n');

    const prompt = promptOf(cli(p.root, 'init', '--force').stdout);

    assert.deepEqual(stepNumbers(prompt), [1, 2, 3, 4, 5, 6, 7, 8]);
    // 객체 형태 path 를 배열로 바꾸게 한다
    assert.match(prompt, /설정 파일을 0\.6 형식으로 바꿔줘/);
    assert.match(prompt, /specthread\/config\.jsonc: `path` 를 배열로 바꿔줘/);
    // 옛 설정에는 agentTools 가 없어서 감지한 도구로 추가하게 한다
    assert.match(prompt, /`agentTools` 가 없어.*"agentTools": \["claude"\]/);
    assert.match(prompt, /^1\. 아래 파일을 새 버전으로 덮어썼어.*\n {3}- specthread\/rules\.md$/m);
    assert.match(prompt, /^ {3}- specthread\/config\.jsonc: features\.emDash$/m);
    assert.match(prompt, /^ {3}- specthread\/config\.jsonc: rules \(주석\)$/m);
    // 주석으로만 남은 경로 키는 옮길 파일이 없다
    assert.doesNotMatch(prompt, /파일을 옮겨야 해/);
    // 남은 project.md 는 내용을 옮기고 지울지 묻게 한다. specthread/ 항목을 지울지 판단하기 전에 정리한다
    const projectStep = prompt.indexOf('`specthread/project.md` 는 이제 쓰지 않아');
    const configStep = prompt.indexOf('설정 파일을 0.6 형식으로 바꿔줘');
    assert.ok(projectStep !== -1 && projectStep < configStep);
    assert.match(prompt, /^ {3}- docs\/$/m);
  }),
);

test('--tools 는 도구마다 지시 파일과 스킬을 설치하고, 모르는 도구는 알리고 건너뛴다', () => {
  const root = mkdtempSync(join(tmpdir(), 'specthread-tools-'));
  try {
    const r = cli(root, 'init', '--tools', 'codex,cursor');
    assert.equal(r.status, 0);
    assert.ok(r.stdout.includes('--tools cursor: 지원하지 않는 도구'));
    assert.equal(existsSync(join(root, 'CLAUDE.md')), false);
    assert.equal(existsSync(join(root, '.claude')), false);

    cli(root, 'init', '--tools', 'claude');
    assert.equal(readFileSync(join(root, 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n');
    assert.ok(existsSync(join(root, '.claude/skills/plan-run/SKILL.md')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const readJson = (p: Project, path: string) => JSON.parse(p.read(path));

test(
  'init 은 claude 편집 후 훅과 Stop 훅에 tidy 를 한 번만 두고, 기존 설정은 그대로 둔다',
  withProject((p) => {
    const handler = { type: 'command', command: 'npx specthread tidy --hook claude' };
    assert.deepEqual(readJson(p, '.claude/settings.json').hooks, {
      PostToolUse: [{ matcher: 'Edit|Write|MultiEdit', hooks: [handler] }],
      Stop: [{ hooks: [handler] }],
    });

    const own = { permissions: { allow: ['Bash(ls)'] }, hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [] }] } };
    p.write('.claude/settings.json', JSON.stringify(own));
    cli(p.root, 'init', '--force');
    cli(p.root, 'init', '--force');

    const merged = readJson(p, '.claude/settings.json');
    assert.deepEqual(merged.permissions, own.permissions);
    assert.equal(merged.hooks.PostToolUse.length, 2);
    assert.equal(merged.hooks.Stop.length, 1);
  }),
);

test(
  '훅 설정 파일이 JSON 객체가 아니면 건드리지 않는다',
  withProject((p) => {
    p.write('.claude/settings.json', '{ broken');
    const r = cli(p.root, 'init', '--force');
    assert.equal(p.read('.claude/settings.json'), '{ broken');
    assert.ok(r.stdout.includes('JSON 객체로 읽지 못함'));
  }),
);

test('codex 와 antigravity 는 각자의 설정 파일과 모양으로 훅을 더한다', () => {
  const root = mkdtempSync(join(tmpdir(), 'specthread-hooks-'));
  try {
    const r = cli(root, 'init', '--tools', 'codex,antigravity');
    const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));

    const codex = read('.codex/hooks.json').hooks;
    assert.equal(codex.PostToolUse[0].matcher, 'apply_patch|Edit|Write');
    assert.equal(codex.PostToolUse[0].hooks[0].command, 'npx specthread tidy --hook codex');
    assert.deepEqual(codex.Stop, [{ hooks: [{ type: 'command', command: 'npx specthread tidy --hook codex' }] }]);

    const antigravity = read('.agents/hooks.json')['specthread-tidy'];
    assert.ok(antigravity.PostToolUse[0].matcher.split('|').includes('edit_file'));
    assert.deepEqual(antigravity.Stop, [{ type: 'command', command: 'npx specthread tidy --hook antigravity' }]);

    assert.ok(r.stdout.includes('/hooks'));
    assert.equal(existsSync(join(root, '.claude')), false);
    // 두 도구가 함께 읽는 폴더에 한 번만 설치한다
    assert.ok(existsSync(join(root, '.agents/skills/plan-run/SKILL.md')));
    assert.equal(count(r.stdout, '.agents/skills/plan-run/SKILL.md'), 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test(
  'claude 를 고르면 convention-check 스킬을 서브에이전트 실행 설정과 함께 설치한다',
  withProject((p) => {
    const skill = p.read('.claude/skills/convention-check/SKILL.md');
    assert.ok(skill.includes('name: convention-check'));
    assert.ok(skill.includes('context: fork'));
  }),
);

test('새 설정을 만들 때 tidy 후보가 하나면 값으로, 여럿이면 주석으로 넣는다', () => {
  const root = mkdtempSync(join(tmpdir(), 'specthread-candidate-'));
  try {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { lint: 'eslint .' } }));
    const one = cli(root, 'init');
    assert.ok(one.stdout.includes('tidy 후보: package.json scripts (npm run lint)'));
    assert.ok(!one.stdout.includes('이전 버전에서 올린 프로젝트'));
    assert.ok(readFileSync(join(root, CONFIG_PATH), 'utf8').includes('"tidy": [\n    { "all": "npm run lint" }'));

    rmSync(join(root, CONFIG_PATH));
    writeFileSync(join(root, '.pre-commit-config.yaml'), 'repos: []\n');
    cli(root, 'init');
    const text = readFileSync(join(root, CONFIG_PATH), 'utf8');
    assert.ok(text.includes('// 후보: .pre-commit-config.yaml'));
    assert.ok(text.includes('// 후보: package.json scripts'));
    assert.equal(cli(root, 'check').stdout.includes('tool/unconfigured'), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test(
  '코드가 있는데 tidy 가 없으면 업데이트 프롬프트가 찾은 후보를 주고 고르게 한다',
  withProject((p) => {
    assert.ok(!promptOf(cli(p.root, 'init', '--force').stdout).includes('`tidy` 가 없어'));

    p.write('src/a.ts', 'export const a = 1;\n');
    p.write('package.json', JSON.stringify({ scripts: { format: 'prettier -w .' } }));
    const prompt = promptOf(cli(p.root, 'init', '--force').stdout);
    assert.ok(prompt.includes('`tidy` 가 없어'));
    assert.ok(prompt.includes('package.json scripts (npm run format)'));
  }),
);

test('--tools 를 생략하면 설정의 agentTools, 프로젝트 감지, 기본값 순으로 도구를 정한다', () => {
  withTempDir((root) => {
    const configPath = join(root, CONFIG_PATH);
    const readConfigText = () => readFileSync(configPath, 'utf8');

    const fresh = cli(root, 'init');
    assert.ok(fresh.stdout.includes('AI 도구: claude (기본값)'));
    rmSync(configPath);

    cli(root, 'init', '--tools', 'codex');
    assert.ok(readConfigText().includes('"agentTools": ["codex"]'));

    const fromConfig = cli(root, 'init', '--force');
    assert.ok(fromConfig.stdout.includes('AI 도구: codex (설정의 agentTools)'));

    // 인자가 설정과 다르면 설정을 고치라고 알린다
    const changed = cli(root, 'init', '--tools', 'codex,antigravity');
    assert.ok(changed.stdout.includes('["codex", "antigravity"] 로 고친다'));

    // agentTools 가 없는 옛 설정은 설치된 파일로 감지한다
    const withoutTools = readConfigText().replace('"agentTools": ["codex"],', '');
    writeFileSync(configPath, withoutTools);
    const detected = cli(root, 'init', '--force');
    assert.ok(detected.stdout.includes('AI 도구: claude, codex, antigravity (프로젝트에서 감지)'));
  });
});

test('claude 와 codex 를 함께 쓰면 .agents/skills 에 원본을 두고, .claude/skills 는 --force 에서 링크로 바꾼다', () => {
  withTempDir((root) => {
    const claudeSkill = join(root, '.claude/skills/plan-run');

    cli(root, 'init');
    assert.equal(lstatSync(claudeSkill).isDirectory(), true);

    const kept = cli(root, 'init', '--tools', 'claude,codex');
    assert.ok(kept.stdout.includes('.claude/skills/plan-run 실제 폴더. specthread update 로 링크로 바꾼다'));
    assert.ok(existsSync(join(root, '.agents/skills/plan-run/SKILL.md')));

    const replaced = cli(root, 'init', '--force', '--tools', 'claude,codex');
    assert.ok(replaced.stdout.includes('.claude/skills/plan-run 실제 폴더를 링크로 바꿈'));
    assert.equal(readlinkSync(claudeSkill), '../../.agents/skills/plan-run');

    const linkedSkill = readFileSync(join(claudeSkill, 'SKILL.md'), 'utf8');
    assert.ok(linkedSkill.includes('name: plan-run'));
  });
});

/** plan 스킬 본문이 decision-interview 를 가리키는 상대 경로 */
const INTERVIEW_REF = '../decision-interview/SKILL.md';

interface SkillLayoutCase {
  tools: string;
  /** 스킬 원본을 두는 폴더 */
  source: string;
  /** 원본을 가리키는 링크를 두는 폴더 */
  links: string[];
}

const LAYOUT_CASES: SkillLayoutCase[] = [
  { tools: 'claude', source: '.claude/skills', links: [] },
  { tools: 'codex', source: '.agents/skills', links: [] },
  { tools: 'claude,codex', source: '.agents/skills', links: ['.claude/skills'] },
];

test('도구 구성과 관계없이 plan-open 폴더 기준 ../decision-interview/SKILL.md 가 있다', () => {
  for (const { tools, source, links } of LAYOUT_CASES) {
    withTempDir((root) => {
      cli(root, 'init', '--tools', tools);

      for (const dir of links) {
        assert.ok(lstatSync(join(root, dir, 'plan-open')).isSymbolicLink(), `${tools} ${dir}: 링크가 아니다`);
      }

      const dirs = [source, ...links];
      for (const dir of dirs) {
        const from = join(root, dir, 'plan-open');
        // join 은 경로 문자열에서 .. 을 풀고, 셸은 링크를 따라간 뒤 .. 을 푼다
        assert.ok(existsSync(join(from, INTERVIEW_REF)), `${tools} ${dir}: 경로 문자열 기준`);
        assert.ok(existsSync(`${from}/${INTERVIEW_REF}`), `${tools} ${dir}: 링크를 따라간 기준`);
      }
    });
  }
});

test('새 프로젝트에서 claude 와 antigravity 를 함께 고르면 처음부터 링크한다', () => {
  withTempDir((root) => {
    cli(root, 'init', '--tools', 'claude,antigravity');

    const claudeSkill = lstatSync(join(root, '.claude/skills/convention-check'));
    assert.ok(claudeSkill.isSymbolicLink());
  });
});
