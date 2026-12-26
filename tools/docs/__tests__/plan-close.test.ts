import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { loadConfig } from '../config-loader.ts';
import { PLAN_REFLECT } from '../constants/docs.ts';
import { runCheck } from '../run-check.ts';
import { buildIndex } from '../utils/scan.ts';
import { sectionTable } from '../utils/section-table.ts';
import { doc, runCli, withProject, type Project } from './project-fixture.ts';

const PLAN_PATH = 'docs/work/sample.md';

const templateUrl = new URL('../../../scaffold/templates/plan.md', import.meta.url);
const templatePath = fileURLToPath(templateUrl);
const TEMPLATE = readFileSync(templatePath, 'utf8');

/** 템플릿 골격 절의 코드 블록 */
const skeletonStart = TEMPLATE.indexOf('```markdown\n') + '```markdown\n'.length;
const SKELETON = TEMPLATE.slice(skeletonStart, TEMPLATE.indexOf('\n```\n', skeletonStart));

interface PlanInput {
  /** 확인 필요 표의 데이터 행. 비우면 `해당 없음` 줄을 둔다 */
  confirm: string[];
  /** 작업 단계 표의 데이터 행 */
  steps: string[];
}

const confirmBody = (rows: string[]): string[] => {
  if (rows.length === 0) return ['해당 없음 - 확인할 항목이 없다.'];
  return ['| # | 항목 | 유형 | 근거 | 추천 |', '|---|-----|-----|-----|-----|', ...rows];
};

const planDoc = ({ confirm, steps }: PlanInput): string => {
  const lines = [
    '# sample',
    '',
    '**목차**',
    '',
    '- [1. 확인 필요](#1-확인-필요)',
    '- [2. 작업 단계](#2-작업-단계)',
    '- [변경 이력](#변경-이력)',
    '',
    '## 1. 확인 필요',
    '',
    ...confirmBody(confirm),
    '',
    '## 2. 작업 단계',
    '',
    '| # | 작업 | 상태 |',
    '|---|-----|-----|',
    ...steps,
    '',
    '## 변경 이력',
    '',
    '| 날짜 | 내용 |',
    '|-----|-----|',
    '',
  ];

  return lines.join('\n');
};

/** `check --close` 의 plan 규칙 지적. `줄 규칙` 문자열로 낸다 */
const closeFindings = (project: Project, path = PLAN_PATH): string[] => {
  const config = loadConfig(project.root);
  const index = buildIndex(project.root, config);
  const file = index.files.get(path);
  const findings = runCheck(index, file);
  const planFindings = findings.filter((finding) => finding.rule.startsWith('plan/'));

  return planFindings.map((finding) => `${finding.line} ${finding.rule}`);
};

const checkClose = (project: Project, path: string) =>
  runCli({ cwd: project.root, args: ['check', '--close', path] });

test('남은 확인 항목과 끝나지 않은 단계를 줄마다 지적한다', () => {
  withProject((project) => {
    const plan = planDoc({
      confirm: ['| 2 | 캐시 전략 | 미정 사항 | 근거 | 추천 |'],
      steps: ['| 1 | 첫 단계 | 완료 |', '| 2 | 둘째 단계 | 대기 |', '| 3 | 셋째 단계 | |'],
    });
    project.write(PLAN_PATH, plan);

    assert.deepEqual(closeFindings(project), [
      '13 plan/unanswered',
      '20 plan/unfinished-step',
      '21 plan/unfinished-step',
    ]);

    const result = checkClose(project, PLAN_PATH);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /확인 필요 항목이 남았다 - 캐시 전략/);
    assert.match(result.stdout, /끝나지 않은 단계 - 셋째 단계 \(빈칸\)/);
    assert.match(result.stdout, /종료 검사 docs\/work\/sample\.md/);
  });
});

test('행이 없고 모든 단계가 완료·건너뜀이면 통과한다', () => {
  withProject((project) => {
    const plan = planDoc({
      confirm: [],
      steps: ['| 1 | 첫 단계 | 완료 |', '| 2 | 둘째 단계 | `건너뜀` |'],
    });
    project.write(PLAN_PATH, plan);

    assert.deepEqual(closeFindings(project), []);
    const result = checkClose(project, PLAN_PATH);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /반영 확인 대상 없음/);
  });
});

test('--close 없이 실행하면 남은 행과 대기 단계를 지적하지 않는다', () => {
  withProject((project) => {
    const plan = planDoc({
      confirm: ['| 1 | 캐시 전략 | 미정 사항 | 근거 | 추천 |'],
      steps: ['| 1 | 첫 단계 | 대기 |'],
    });
    project.write(PLAN_PATH, plan);

    assert.deepEqual(project.check(), []);
  });
});

test('절이나 상태 열이 없으면 지적하지 않는다', () => {
  withProject((project) => {
    const plan = [
      '# sample',
      '',
      '**목차**',
      '',
      '- [1. 작업 단계](#1-작업-단계)',
      '',
      '## 1. 작업 단계',
      '',
      '| # | 작업 |',
      '|---|-----|',
      '| 1 | 첫 단계 |',
      '',
    ];
    project.write(PLAN_PATH, plan.join('\n'));

    assert.deepEqual(closeFindings(project), []);
  });
});

test('코드 블록 안의 표와 헤딩은 예시라 지적하지 않는다', () => {
  withProject((project) => {
    const plan = planDoc({ confirm: [], steps: ['| 1 | 첫 단계 | 완료 |'] });
    const example = [
      '해당 없음 - 확인할 항목이 없다.',
      '',
      '```markdown',
      '| # | 항목 | 유형 | 근거 | 추천 |',
      '|---|-----|-----|-----|-----|',
      '| 1 | 예시 | 미정 사항 | 근거 | 추천 |',
      '',
      '## 2. 작업 단계',
      '',
      '| # | 작업 | 상태 |',
      '|---|-----|-----|',
      '| 1 | 예시 | 대기 |',
      '```',
    ];
    const exampleText = example.join('\n');
    const withExample = plan.replace('해당 없음 - 확인할 항목이 없다.', exampleText);
    project.write(PLAN_PATH, withExample);

    assert.deepEqual(closeFindings(project), []);
  });
});

test('plan 템플릿 골격의 예시 행을 그대로 두면 두 규칙이 모두 지적한다', () => {
  withProject((project) => {
    // 템플릿과 검사의 절·열 이름이 어긋나면 표를 찾지 못해 지적이 사라진다
    project.write(PLAN_PATH, SKELETON);

    const findings = closeFindings(project);
    const rules = findings.map((finding) => finding.replace(/^\d+ /, ''));
    assert.deepEqual(rules, ['plan/unanswered', 'plan/unfinished-step']);
  });
});

test('plan 문서가 없거나 작업 문서 폴더 밖이면 실행 실패로 끝난다', () => {
  withProject((project) => {
    const missing = checkClose(project, 'docs/work/none.md');
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /plan 문서가 없다/);

    project.write('docs/outside.md', planDoc({ confirm: [], steps: [] }));
    const outside = checkClose(project, 'docs/outside.md');
    assert.equal(outside.status, 2);
    assert.match(outside.stderr, /작업 문서 폴더/);

    const noArg = runCli({ cwd: project.root, args: ['check', '--close'] });
    assert.equal(noArg.status, 2);
    assert.match(noArg.stderr, /--close 다음에/);
  });
});

test('plan 템플릿 골격의 예상 산출물 절에서 반영 대상 표를 찾는다', () => {
  withProject((project) => {
    project.write(PLAN_PATH, SKELETON);
    const file = buildIndex(project.root, loadConfig(project.root)).files.get(PLAN_PATH);
    assert.ok(file);

    const table = sectionTable(file, PLAN_REFLECT.SECTION);
    assert.ok(table?.header.includes(PLAN_REFLECT.DOC));
  });
});

const PLAN_START = '2026-12-01';

/** 예상 산출물 절에 반영 대상 표만 둔 plan. 변경 이력 첫 줄이 plan 시작일이다 */
const reflectPlan = (rows: string[]): string => {
  const lines = [
    '# sample',
    '',
    '**목차**',
    '',
    '- [1. 예상 산출물](#1-예상-산출물)',
    '- [변경 이력](#변경-이력)',
    '',
    '## 1. 예상 산출물',
    '',
    '| 문서 | 반영할 내용 |',
    '|-----|-----|',
    ...rows,
    '',
    '## 변경 이력',
    '',
    '| 날짜 | 내용 |',
    '|-----|-----|',
    `| ${PLAN_START} | 작성 |`,
    '',
  ];

  return lines.join('\n');
};

const lineOf = (content: string, text: string): number => content.split('\n').indexOf(text) + 1;

/** 변경 이력에 plan 시작일 이후 줄을 더한다 */
const withLogRow = (content: string): string =>
  content.replace('| 2026-10-18 | 작성 |', '| 2026-10-18 | 작성 |\n| 2026-12-02 | 반영 |');

test('반영 대상 표의 문서에 plan 시작일 이후 변경 이력이 없으면 지적한다', () => {
  withProject((project) => {
    project.write('docs/spec/old.md', doc('old', ['본문']));
    project.write('docs/spec/done.md', withLogRow(doc('done', ['본문'])));
    project.write('docs/spec/other.md', doc('other', ['본문']));
    const rows = [
      '| [old](../spec/old.md) | 내용 |',
      '| [done §1](../spec/done.md#1-개요) | 내용 |',
      '| [관리 문서](../../specthread/pending.md) | 항목 정리 |',
      '| 코드 | [other](../spec/other.md) 와 맞춘다 |',
    ];
    const plan = reflectPlan(rows);
    project.write(PLAN_PATH, plan);

    // 관리 문서와 `반영할 내용` 칸의 링크는 확인하지 않는다
    assert.deepEqual(closeFindings(project), [`${lineOf(plan, rows[0])} plan/unreflected`]);

    const result = checkClose(project, PLAN_PATH);
    assert.match(result.stdout, /plan 시작일\(2026-12-01\) 이후 변경 이력이 없다 - docs\/spec\/old\.md/);
    assert.match(result.stdout, /반영 확인 2개: 날짜\)/);
  });
});

const COMMIT_DATE = '2026-11-30T12:00:00';

const git = (project: Project, ...args: string[]) => {
  const options = ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false'];
  const env = { ...process.env, GIT_AUTHOR_DATE: COMMIT_DATE, GIT_COMMITTER_DATE: COMMIT_DATE };
  spawnSync('git', [...options, ...args], { cwd: project.root, encoding: 'utf8', env });
};

const commitAll = (project: Project, message: string) => {
  git(project, 'add', '-A');
  git(project, 'commit', '-q', '-m', message);
};

const REFLECT_ROWS = [
  '| [body](../spec/body.md) | 본문 |',
  '| [log-only](../spec/log-only.md) | 본문 |',
  '| [new](../spec/new.md) | 새 문서 |',
];

type GitSetup = 'none' | 'plan-committed' | 'plan-uncommitted';

/**
 * 본문과 변경 이력을 고친 문서, 변경 이력만 고친 문서, 새로 만든 문서를 반영 대상으로 둔다.
 * 세 문서 모두 날짜 단계는 통과하고, 고친 내용은 커밋하지 않는다.
 */
const writeReflected = (project: Project, setup: GitSetup) => {
  project.write('docs/spec/body.md', doc('body', ['before']));
  project.write('docs/spec/log-only.md', doc('log-only', ['before']));
  if (setup !== 'none') {
    git(project, 'init', '-q');
    commitAll(project, 'init');
  }

  project.write(PLAN_PATH, reflectPlan(REFLECT_ROWS));
  if (setup === 'plan-committed') {
    commitAll(project, 'plan');
  }

  project.write('docs/spec/body.md', withLogRow(doc('body', ['after'])));
  project.write('docs/spec/log-only.md', withLogRow(doc('log-only', ['before'])));
  project.write('docs/spec/new.md', withLogRow(doc('new', ['new'])));
};

test('git 저장소가 아니면 날짜만 확인한다', () => {
  withProject((project) => {
    writeReflected(project, 'none');

    assert.deepEqual(closeFindings(project), []);
    assert.match(checkClose(project, PLAN_PATH).stdout, /반영 확인 3개: 날짜\)/);
  });
});

test('git 저장소면 plan 을 추가하기 전 커밋 이후 변경 이력만 바뀐 문서를 지적한다', () => {
  withProject((project) => {
    writeReflected(project, 'plan-committed');
    const plan = reflectPlan(REFLECT_ROWS);

    // 본문을 고친 문서와 기준 커밋에 없던 새 문서는 반영한 것으로 본다
    assert.deepEqual(closeFindings(project), [`${lineOf(plan, REFLECT_ROWS[1])} plan/unreflected`]);

    const result = checkClose(project, PLAN_PATH);
    assert.match(result.stdout, /커밋 [0-9a-f]{7} 이후 본문이 바뀌지 않았다 - docs\/spec\/log-only\.md/);
    assert.match(result.stdout, /반영 확인 3개: 날짜, git [0-9a-f]{7} 이후\)/);
  });
});

test('plan 을 커밋하지 않았으면 plan 시작일 전 마지막 커밋과 비교한다', () => {
  withProject((project) => {
    writeReflected(project, 'plan-uncommitted');
    const plan = reflectPlan(REFLECT_ROWS);

    assert.deepEqual(closeFindings(project), [`${lineOf(plan, REFLECT_ROWS[1])} plan/unreflected`]);
  });
});
