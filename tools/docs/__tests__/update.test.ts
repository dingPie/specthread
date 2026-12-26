import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { RULES_PATH } from '../constants/paths.ts';
import { runCli, withProject, withTempDir } from './project-fixture.ts';

const rulesUrl = new URL('../../../scaffold/rules.md', import.meta.url);
const rulesPath = fileURLToPath(rulesUrl);
const SCAFFOLD_RULES = readFileSync(rulesPath, 'utf8');

test('update 는 init --force 처럼 패키지 파일을 갱신하고 실행 중인 버전과 업데이트 프롬프트를 낸다', () => {
  withProject((project) => {
    project.write(RULES_PATH, '손으로 고친 규칙\n');

    const result = runCli({ cwd: project.root, args: ['update'] });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /^specthread update \(\d+\.\d+\.\d+ 기준으로 갱신\)/);
    assert.ok(result.stdout.includes('── 업데이트 프롬프트'));

    const rules = project.read(RULES_PATH);
    assert.equal(rules, SCAFFOLD_RULES);
  });
});

test('현재 폴더에 프로젝트가 없으면 종료 코드 2 로 끝내고, 상위에 프로젝트가 있으면 그 루트를 알려 준다', () => {
  withTempDir((dir) => {
    const empty = runCli({ cwd: dir, args: ['update'] });
    assert.equal(empty.status, 2);
    assert.ok(empty.stderr.includes('먼저 specthread init 을 실행한다'));
  });

  withProject((project) => {
    const nestedDir = join(project.root, 'docs', 'nested');
    mkdirSync(nestedDir, { recursive: true });

    const nested = runCli({ cwd: nestedDir, args: ['update'] });
    const root = realpathSync(project.root);
    assert.equal(nested.status, 2);
    assert.ok(nested.stderr.includes(`프로젝트 루트 ${root} 에서 실행한다`));
  });
});

test('update 는 --tools 를 받지 않고 agentTools 를 고치라고 안내한다', () => {
  withProject((project) => {
    const result = runCli({ cwd: project.root, args: ['update', '--tools', 'codex'] });
    assert.equal(result.status, 2);
    assert.ok(result.stderr.includes('agentTools 를 고친 뒤 update 하거나, init --tools 로 설치한다'));
  });
});
