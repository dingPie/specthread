import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { loadConfig } from '../config-loader.ts';
import { runCheck } from '../run-check.ts';
import { buildIndex } from '../utils/scan.ts';
import { runCli, withProject, type Project } from './project-fixture.ts';

const PLAN_PATH = 'docs/work/sample.md';

const templateUrl = new URL('../../../scaffold/templates/plan.md', import.meta.url);
const templatePath = fileURLToPath(templateUrl);
const TEMPLATE = readFileSync(templatePath, 'utf8');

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
    assert.equal(checkClose(project, PLAN_PATH).status, 0);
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
    const start = TEMPLATE.indexOf('```markdown\n') + '```markdown\n'.length;
    const end = TEMPLATE.indexOf('\n```\n', start);
    const skeleton = TEMPLATE.slice(start, end);
    project.write(PLAN_PATH, skeleton);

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
