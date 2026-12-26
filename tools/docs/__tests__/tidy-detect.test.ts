import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { tidyCandidates } from '../tidy-detect.ts';

const withDir = (files: Record<string, string>, fn: (root: string) => void) => {
  const root = mkdtempSync(join(tmpdir(), 'specthread-detect-'));
  try {
    for (const [path, content] of Object.entries(files)) {
      writeFileSync(join(root, path), content, 'utf8');
    }
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const pkg = (scripts: Record<string, string>) => JSON.stringify({ scripts });

test('package.json 의 포맷·린트 script 를 lockfile 의 패키지 매니저로 적는다', () => {
  const files = {
    'package.json': pkg({ format: 'prettier -w .', lint: 'eslint .', test: 'vitest' }),
    'pnpm-lock.yaml': '',
  };
  withDir(files, (root) => {
    assert.deepEqual(tidyCandidates(root), [
      { source: 'package.json scripts', entries: [{ all: 'pnpm run format' }, { all: 'pnpm run lint' }] },
    ]);
  });
});

test('lockfile 이 없으면 npm 으로 적고, 해당 script 가 없으면 후보가 없다', () => {
  withDir({ 'package.json': pkg({ fmt: 'x' }) }, (root) => {
    assert.deepEqual(tidyCandidates(root)[0].entries, [{ all: 'npm run fmt' }]);
  });
  withDir({ 'package.json': pkg({ test: 'x' }) }, (root) => {
    assert.deepEqual(tidyCandidates(root), []);
  });
});

test('Makefile target 과 justfile recipe 를 찾고, 변수 대입과 .PHONY 는 target 으로 보지 않는다', () => {
  const files = {
    Makefile: 'LINT := eslint\n.PHONY: lint\nlint:\n\t$(LINT) .\n',
    justfile: 'fmt:\n  gofmt -w .\nlint *args:\n  golangci-lint run {{args}}\n',
  };
  withDir(files, (root) => {
    assert.deepEqual(tidyCandidates(root), [
      { source: 'Makefile', entries: [{ all: 'make lint' }] },
      { source: 'justfile', entries: [{ all: 'just fmt' }, { all: 'just lint' }] },
    ]);
  });
});

test('러너 설정이 있으면 러너를 먼저 후보로 둔다', () => {
  const files = {
    '.pre-commit-config.yaml': 'repos: []\n',
    'package.json': pkg({ lint: 'eslint .' }),
  };
  withDir(files, (root) => {
    const candidates = tidyCandidates(root);
    assert.deepEqual(candidates[0], {
      source: '.pre-commit-config.yaml',
      entries: [{ all: 'pre-commit run --all-files', changed: 'pre-commit run --files' }],
    });
    assert.equal(candidates[1].source, 'package.json scripts');
  });
});
