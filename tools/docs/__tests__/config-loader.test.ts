import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { ConfigError, loadConfig, readConfig } from '../config-loader.ts';
import { DEFAULT_CONFIG } from '../config.schema.ts';

const load = (text: string, local?: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'specthread-'));
  try {
    mkdirSync(join(dir, 'specthread'));
    writeFileSync(join(dir, 'specthread', 'config.jsonc'), text, 'utf8');
    if (local !== undefined) {
      writeFileSync(join(dir, 'specthread', 'config.local.jsonc'), local, 'utf8');
    }
    return loadConfig(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('trailing comma 를 허용한다 - Prettier 가 .jsonc 에 기본으로 넣는다', () => {
  const config = load(`{
  "markers": {
    "types": ["system", "design",],
    "timepoints": ["M1",],
  },
  "skipRefs": [
    "docs/a/",
  ],
}
`);
  assert.deepEqual(config.markers, { types: ['system', 'design'], timepoints: ['M1'] });
  assert.deepEqual(config.skipRefs, ['docs/a']);
});

test('주석 뒤에 오는 닫는 괄호 앞 쉼표도 지운다', () => {
  const config = load(`{
  "skipRefs": ["docs/a/", // 설명
    /* 블록 */ ],
}`);
  assert.deepEqual(config.skipRefs, ['docs/a']);
});

test('문자열 안의 쉼표와 괄호는 건드리지 않는다', () => {
  const config = load(`{ "ignoreDocNames": ["a,]", "b,}", "c\\",]"], }`);
  assert.deepEqual(config.ignoreDocNames, ['a,]', 'b,}', 'c",]']);
});

/** 경고 출력을 잡는다. 테스트 출력에 섞이지 않게 한다 */
const captureWarn = (fn: () => void): string[] => {
  const out: string[] = [];
  const orig = console.warn;
  console.warn = (msg: string) => out.push(msg);
  try {
    fn();
  } finally {
    console.warn = orig;
  }
  return out;
};

const problemsOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ConfigError) return e.problems.map((p) => `${p.file} ${p.key}`);
    throw e;
  }
  return [];
};

test('path 는 기본값과 합치지 않고 통째로 교체한다', () => {
  const config = load('{ "path": ["source/"] }');
  assert.deepEqual(config.path, ['source/']);
});

test('0.5 까지의 객체 형태 path 는 값만 이어 붙여 읽고, 그 파일을 알린다', () => {
  const config = load('{ "path": { "docs": ["docs/"], "src": ["source/", "lib/"] } }');
  assert.deepEqual(config.path, ['docs/', 'source/', 'lib/']);

  const dir = mkdtempSync(join(tmpdir(), 'specthread-'));
  try {
    mkdirSync(join(dir, 'specthread'));
    writeFileSync(join(dir, 'specthread', 'config.jsonc'), '{ "path": { "docs": ["docs/"] } }', 'utf8');
    assert.deepEqual(readConfig(dir).objectPathFiles, ['specthread/config.jsonc']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('그 밖의 객체는 키 단위로 합친다', () => {
  const config = load('{ "features": { "references": false } }');
  assert.deepEqual(config.features, { markers: true, references: false, tools: true });
});

const messagesOf = (fn: () => unknown): string[] => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ConfigError) return e.problems.map((p) => p.message);
    throw e;
  }
  return [];
};

test('tidy 항목은 all 과 선택 항목 changed·extensions 를 받는다', () => {
  const config = load(`{
  "tidy": [
    { "all": "pnpm format", "changed": "pnpm exec prettier --write", "extensions": [".ts"] },
    { "all": "pnpm lint" },
  ],
}`);
  assert.deepEqual(config.tidy, [
    { all: 'pnpm format', changed: 'pnpm exec prettier --write', extensions: ['.ts'] },
    { all: 'pnpm lint' },
  ]);
});

test('tidy 항목의 문제를 항목 번호와 함께 모두 모은다', () => {
  const messages = messagesOf(() =>
    load(`{
  "tidy": [
    "pnpm lint",
    { "all": " " },
    { "all": "a", "extensions": [".ts"] },
    { "all": "a", "changed": "b", "extensions": ["ts"] },
    { "all": "a", "command": "b" }
  ]
}`),
  );
  assert.equal(messages.length, 1);

  const expected = [
    '1번째 항목 - { "all": 문자열 } 형태의 객체여야 한다',
    '2번째 항목 - all 은 비어 있지 않은 문자열이어야 한다',
    '3번째 항목 - extensions 는 changed 와 함께 쓴다',
    '4번째 항목 - extensions 는 점으로 시작한다 - ts',
    '5번째 항목 - 알 수 없는 키 command',
  ];
  for (const part of expected) {
    assert.ok(messages[0].includes(part), `${part} 가 없다`);
  }
});

test('config.local.jsonc 의 tidy 는 항목을 합치지 않고 통째로 교체한다', () => {
  const config = load('{ "tidy": [{ "all": "pnpm lint" }] }', '{ "tidy": [{ "all": "make lint" }] }');
  assert.deepEqual(config.tidy, [{ all: 'make lint' }]);
});

test('타입이 틀린 값은 파일과 키를 담아 모두 모아 던진다', () => {
  assert.deepEqual(
    problemsOf(() =>
      load('{ "skipCheck": "docs/", "features": { "markers": "false" } }', '{ "path": { "docs": "docs/" } }'),
    ),
    [
      'specthread/config.jsonc skipCheck',
      'specthread/config.jsonc features.markers',
      'specthread/config.local.jsonc path',
    ],
  );
});

test('only 가 없는 skipCheck 객체 항목은 오류다', () => {
  assert.deepEqual(problemsOf(() => load('{ "skipCheck": [{ "path": "docs/" }] }')), [
    'specthread/config.jsonc skipCheck',
  ]);
});

test('JSONC 문법 오류는 파일명을 담는다', () => {
  assert.deepEqual(problemsOf(() => load('{ "work": }')), ['specthread/config.jsonc ']);
});

test('제거한 키도 알 수 없는 키로 경고만 하고 동작한다', () => {
  let config = DEFAULT_CONFIG;
  const warnings = captureWarn(() => {
    config = load('{ "locale": "ko", "pending": "docs/pending.md", "features": { "emDash": true } }');
  });
  assert.equal(warnings.length, 3);
  assert.ok(warnings.every((w) => w.includes('알 수 없는 키')));
  assert.deepEqual(config, DEFAULT_CONFIG);
});

test('알 수 없는 키는 경고하고 무시한다', () => {
  const warnings = captureWarn(() => load('{ "feature": { "markers": false } }'));
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes('feature'));
});

test('경로 값을 정규화한다', () => {
  const config = load('{ "skipRefs": ["./docs/plans/"], "skipCheck": ["./docs/archive/", { "path": "docs\\\\x/", "only": [] }] }');
  assert.deepEqual(config.skipRefs, ['docs/plans']);
  assert.deepEqual(config.skipCheck, ['docs/archive', { path: 'docs/x', only: [] }]);
});

test('agentTools 는 지원하는 도구 이름만 받는다', () => {
  assert.deepEqual(load('{ "agentTools": ["claude", "codex"] }').agentTools, ['claude', 'codex']);

  const messages = messagesOf(() => load('{ "agentTools": ["claude", "cursor"] }'));
  assert.ok(messages[0].includes('지원하지 않는 도구 cursor'));
});
