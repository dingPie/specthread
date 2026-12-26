import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { VERSIONS } from '../commands/upgrade/index.ts';
import {
  MARKER_TYPES_COMMENT,
  PATH_COMMENT,
  REASON_COMMENT,
} from '../commands/config-template.ts';
import { TAIL } from '../constants/docs.ts';
import { cli, makeProject, withProject } from './project-fixture.ts';

const scaffoldText = (file: string): string => {
  const url = new URL(`../../../scaffold/${basename(file)}`, import.meta.url);

  return readFileSync(fileURLToPath(url), 'utf8');
};

/** `init --force` 출력에서 구분선 사이의 업데이트 프롬프트 */
const forcePrompt = (root: string): string => {
  const stdout = cli(root, 'init', '--force').stdout;
  const m = /── 업데이트 프롬프트[^\n]*\n([\s\S]*?)\n─+\n/.exec(stdout);
  assert.ok(m, '업데이트 프롬프트가 없다');
  return m[1];
};

test('옛 꼬리 절 제목이 있는 문서를 현재 이름으로 안내하고, 코드 블록 안 제목은 대상이 아니다', () => {
  const p = makeProject();
  try {
    p.write('docs/a.md', '# a\n\n## 1. 개요\n\n## 미확정 사항\n\n## 변경 이력\n');
    p.write('docs/b.md', '# b\n\n```markdown\n## 미확정 사항\n```\n');

    const prompt = forcePrompt(p.root);
    const instruction = `\`## 미확정 사항\` 절 제목을 \`## ${TAIL.PENDING}\` 으로 바꿔줘`;
    assert.ok(prompt.includes(instruction));
    assert.match(prompt, /^ {3}- docs\/a\.md$/m);
    assert.doesNotMatch(prompt, /^ {3}- docs\/b\.md$/m);
  } finally {
    p.dispose();
  }
});

test('상태·결정 열이 있는 작업 문서의 확인 필요 표를 새 형식으로 안내한다', () => {
  withProject((project) => {
    const oldTable = [
      '## 2. 확인 필요',
      '',
      '| # | 항목 | 유형 | 근거 | 추천 | 상태 | 결정 |',
      '|---|-----|-----|-----|-----|-----|-----|',
      '| 1 | 캐시 | 미정 사항 | 근거 | 추천 | 확정 | 유지 |',
    ];
    const newTable = ['## 2. 확인 필요', '', '| # | 항목 | 유형 | 근거 | 추천 |', '|---|---|---|---|---|'];
    const oldRows = oldTable.slice(2);
    const fenced = ['## 2. 확인 필요', '', '```markdown', ...oldRows, '```'];

    const docText = (title: string, body: string[]): string => [`# ${title}`, '', ...body, ''].join('\n');
    const oldDoc = docText('old', oldTable);
    const newDoc = docText('new', newTable);
    const fencedDoc = docText('fenced', fenced);
    project.write('docs/work/old.md', oldDoc);
    project.write('docs/work/new.md', newDoc);
    project.write('docs/work/fenced.md', fencedDoc);
    project.write('docs/spec/old.md', oldDoc);

    const prompt = forcePrompt(project.root);
    assert.match(prompt, /확인 필요 표를 새 형식으로 바꿔줘/);
    assert.match(prompt, /^ {3}- docs\/work\/old\.md$/m);
    assert.doesNotMatch(prompt, /^ {3}- docs\/work\/new\.md$/m);
    assert.doesNotMatch(prompt, /^ {3}- docs\/work\/fenced\.md$/m);
    assert.doesNotMatch(prompt, /^ {3}- docs\/spec\/old\.md$/m);
  });
});

test('설정에 남은 work 는 값과 주석 모두 제거된 키로 안내한다', () => {
  withProject((project) => {
    const config = project.read('specthread/config.jsonc');
    const withValue = config.replace('"agentTools"', '"work": "docs/plans/",\n  "agentTools"');
    project.write('specthread/config.jsonc', withValue);
    project.write('specthread/config.local.jsonc', '{\n  // "work": "docs/work/"\n}\n');

    const prompt = forcePrompt(project.root);
    assert.match(prompt, /설정 파일에서 제거된 키를 지워줘/);
    assert.match(prompt, /^ {3}- specthread\/config\.jsonc: work$/m);
    assert.match(prompt, /^ {3}- specthread\/config\.local\.jsonc: work \(주석\)$/m);
    assert.match(prompt, /작업 문서 폴더는 `docs\/work\/` 로 고정됐어/);
  });
});

test('0.5 형식 설정은 path 배열 변환과 설정 주석 갱신을 안내하고, 그 문구는 새 init 설정과 같다', () => {
  withProject((project) => {
    const fresh = project.read('specthread/config.jsonc');
    const oldConfig = [
      '{',
      '  // ── specthread 설정 ──',
      '  // ── 스캔 대상 경로 ──',
      '  // 자유 KV. 키는 용도 라벨, 값은 경로 배열.',
      '  "path": { "docs": ["docs/"], "specthread": ["specthread/"] },',
      '  "markers": {',
      '    // 마커 종류.',
      '    "types": ["system"]',
      '  }',
      '}',
    ];
    project.write('specthread/config.jsonc', oldConfig.join('\n'));

    const prompt = forcePrompt(project.root);
    assert.match(prompt, /설정 파일을 0\.6 형식으로 바꿔줘/);
    assert.match(prompt, /specthread\/config\.jsonc: `path` 를 배열로 바꿔줘/);

    const expected = [...PATH_COMMENT, REASON_COMMENT, MARKER_TYPES_COMMENT];
    for (const line of expected) {
      assert.ok(prompt.includes(`// ${line}`), `프롬프트에 없다 - ${line}`);
      assert.ok(fresh.includes(`// ${line}`), `새 init 설정에 없다 - ${line}`);
    }
  });
});

test('0.6 형식으로 만든 설정에는 설정 변환 단계를 내지 않는다', () => {
  withProject((project) => {
    const prompt = forcePrompt(project.root);
    assert.doesNotMatch(prompt, /설정 파일을 0\.6 형식으로/);
  });
});

test('버전 파일은 오래된 버전부터 놓인다', () => {
  const versions = VERSIONS.map((v) => v.version.split('.').map(Number));
  const byVersion = (a: number[], b: number[]): number => a[0] - b[0] || a[1] - b[1];
  const sorted = [...versions].sort(byVersion);
  assert.deepEqual(versions, sorted);
});

test('사용자 파일의 옛 문구는 지금 scaffold 에 없고, 바꿀 문구는 있다', () => {
  // 나중 버전이 같은 문구를 다시 바꾸면 실패한다. 앞 버전의 after 도 현재 문구로 고친다
  for (const { version, staleText } of VERSIONS) {
    for (const { file, before, after } of staleText) {
      const text = scaffoldText(file);
      const where = `${version} ${file}`;
      assert.ok(!text.includes(before), `${where}: 옛 문구가 아직 scaffold 에 있다 - ${before}`);
      assert.ok(text.includes(after), `${where}: 바꿀 문구가 scaffold 에 없다 - ${after}`);
    }
  }
});
