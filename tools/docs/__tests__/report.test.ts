import assert from 'node:assert/strict';
import { test } from 'node:test';

import { colorEnabled } from '../utils/report.ts';
import { cli, makeProject, type Project } from './project-fixture.ts';

const withProject = (fn: (p: Project) => void) => () => {
  const p = makeProject();
  try {
    fn(p);
  } finally {
    p.dispose();
  }
};

test(
  'check 요약은 검사 경로마다 파일 수를 내고, 없는 경로는 실패 없이 없음으로 표시한다',
  withProject((p) => {
    const fresh = cli(p.root, 'check');
    assert.equal(fresh.status, 0);
    assert.match(fresh.stdout, /검사 경로 docs\/ 없음$/m);

    p.write('docs/a.md', '# a\n');
    assert.match(cli(p.root, 'check').stdout, /검사 경로 docs\/ 파일 1$/m);

    p.write('specthread/config.local.jsonc', '{ "path": { "docs": ["docs/"], "source": ["src/"] } }');
    assert.match(cli(p.root, 'check').stdout, /검사 경로 docs\/ 파일 1 \/ src\/ 없음$/m);
  }),
);

test(
  'check 는 규칙별 집계에 해결 방법을 함께 낸다',
  withProject((p) => {
    p.write(
      'docs/a.md',
      ['# a', '', '**목차**', '', '- [1. 개요](#1-개요)', '', '## 1. 개요', '', '## 2. 범위', ''].join('\n'),
    );
    const r = cli(p.root, 'check');
    assert.equal(r.status, 1);
    assert.match(r.stdout, /toc\/stale +→ npx specthread gen --write$/m);
  }),
);

test(
  'gen 은 꼬리 절 순서로 건너뛴 문서에 해결 방법을 함께 낸다',
  withProject((p) => {
    p.write(
      'docs/a.md',
      [
        '# a',
        '',
        '**목차**',
        '',
        '- [1. 개요](#1-개요)',
        '- [변경 이력](#변경-이력)',
        '- [참조](#참조)',
        '',
        '## 1. 개요',
        '',
        '## 변경 이력',
        '',
        '## 참조',
        '',
      ].join('\n'),
    );
    const r = p.gen();
    assert.match(r.stdout, /건너뜀 - 1 건/);
    assert.match(r.stdout, /→ 꼬리 절을 참조 → 보류 사항 → 변경 이력 순서로 옮긴 뒤 npx specthread gen --write/);
  }),
);

test(
  'check 는 터미널이 아니면 색 코드 없이 출력한다',
  withProject((p) => {
    p.write('docs/a.md', ['# a', '', '## 1. 개요', ''].join('\n'));
    const r = cli(p.root, 'check');
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^ +\d+  toc\/missing  /m);
    assert.doesNotMatch(r.stdout, /\x1b\[/);
  }),
);

test('색은 터미널이고 NO_COLOR 가 비어 있을 때만 쓴다', () => {
  assert.equal(colorEnabled({ isTTY: true, noColor: undefined }), true);
  assert.equal(colorEnabled({ isTTY: true, noColor: '' }), true);
  assert.equal(colorEnabled({ isTTY: true, noColor: '1' }), false);
  assert.equal(colorEnabled({ isTTY: false, noColor: undefined }), false);
});
