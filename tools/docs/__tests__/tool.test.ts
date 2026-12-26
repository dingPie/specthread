import assert from 'node:assert/strict';
import { test } from 'node:test';

import { makeProject, type Project } from './project-fixture.ts';

const withProject = (fn: (p: Project) => void) => {
  const p = makeProject();
  try {
    fn(p);
  } finally {
    p.dispose();
  }
};

const toolFindings = (p: Project): string[] => p.check().filter((f) => f.includes(' tool/'));

const setTidy = (p: Project, tidy: unknown) => {
  p.write('specthread/config.local.jsonc', JSON.stringify({ tidy }));
};

test('코드 파일이 없으면 tool 지적이 없다', () => {
  withProject((p) => {
    p.write('data/a.json', '{}');
    p.write('ci.yaml', 'a: 1');
    assert.deepEqual(toolFindings(p), []);
  });
});

test('코드 파일이 있는데 tidy 가 없으면 tool/unconfigured 를 낸다', () => {
  withProject((p) => {
    p.write('src/a.ts', 'export const a = 1;\n');
    assert.deepEqual(toolFindings(p), ['specthread/config.jsonc:1 tool/unconfigured']);

    const [finding] = p.findings().filter((f) => f.rule === 'tool/unconfigured');
    assert.ok(finding.message.includes('.ts'));
  });
});

test('git 저장소가 아니면 node_modules 같은 폴더는 코드로 보지 않는다', () => {
  withProject((p) => {
    p.write('node_modules/x/index.js', '');
    p.write('dist/a.js', '');
    assert.deepEqual(toolFindings(p), []);
  });
});

test('features.tools 가 false 면 검사하지 않는다', () => {
  withProject((p) => {
    p.write('src/a.ts', '');
    p.write('specthread/config.local.jsonc', '{ "features": { "tools": false } }');
    assert.deepEqual(toolFindings(p), []);
  });
});

test('tidy 명령의 실행 파일이 없으면 그 명령이 적힌 줄에 tool/command-missing 을 낸다', () => {
  withProject((p) => {
    p.write('src/a.ts', '');
    setTidy(p, [
      { all: 'node --version' },
      { all: 'specthread-missing-bin --fix' },
      { all: 'npm run no-such-script' },
      { all: 'npx no-such-local-bin' },
    ]);

    const missing = p.findings().filter((f) => f.rule === 'tool/command-missing');
    const messages = missing.map((f) => f.message);
    assert.equal(missing.length, 3);
    assert.ok(missing.every((f) => f.file === 'specthread/config.local.jsonc'));
    assert.ok(messages.some((m) => m.includes('specthread-missing-bin')));
    assert.ok(messages.some((m) => m.includes('npm run no-such-script')));
    assert.ok(messages.some((m) => m.includes('no-such-local-bin')));
  });
});

test('package.json script 와 로컬 실행 파일이 있으면 지적하지 않는다', () => {
  withProject((p) => {
    p.write('package.json', JSON.stringify({ scripts: { lint: 'eslint .' } }));
    p.write('node_modules/.bin/eslint', '');
    setTidy(p, [{ all: 'npm run lint', changed: 'npx eslint' }]);
    assert.deepEqual(toolFindings(p), []);
  });
});

test('tool/unconfigured 메시지에 저장소에서 찾은 tidy 후보를 보여 준다', () => {
  withProject((p) => {
    p.write('src/a.ts', '');
    p.write('package.json', JSON.stringify({ scripts: { lint: 'eslint .' } }));

    const [finding] = p.findings().filter((f) => f.rule === 'tool/unconfigured');
    assert.ok(finding.message.includes('후보: package.json scripts (npm run lint)'));
  });
});
