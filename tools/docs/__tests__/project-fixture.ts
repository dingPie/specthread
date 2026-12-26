/**
 * 실제 init 결과 위에서 검사·생성을 돌리는 테스트용 도구.
 *
 * 범위 판정은 check 와 gen 이 같은 결과를 내는지가 핵심이라, 각 함수를 따로 부르지 않고
 * 진입점을 그대로 실행한다.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfig } from '../config-loader.ts';
import { runCheck } from '../run-check.ts';
import { buildIndex } from '../utils/scan.ts';
import type { Finding } from '../types.ts';

const CLI = fileURLToPath(new URL('../bin/cli.ts', import.meta.url));

export interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

export interface CliRun {
  cwd: string;
  args: string[];
  /** stdin 으로 넘길 내용. 훅 입력을 흉내 낼 때 쓴다 */
  input?: string;
}

/** 소스의 CLI 진입점을 node 로 실행한다 */
export const runCli = ({ cwd, args, input }: CliRun): RunResult => {
  const nodeArgs = ['--no-warnings', CLI, ...args];
  const options = { cwd, input, encoding: 'utf8' as const };
  const result = spawnSync(process.execPath, nodeArgs, options);

  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

export const cli = (cwd: string, ...args: string[]): RunResult => runCli({ cwd, args });

/** 빈 임시 폴더에서 실행하고 지운다 */
export const withTempDir = (run: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), 'specthread-tmp-'));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

export interface Project {
  root: string;
  write: (path: string, content: string) => void;
  read: (path: string) => string;
  /** 범위 판정을 거친 지적. `파일:줄 규칙` 문자열로 비교하기 쉽게 낸다 */
  check: () => string[];
  findings: () => Finding[];
  gen: () => RunResult;
  dispose: () => void;
}

/** init 을 마친 빈 프로젝트 */
export const makeProject = (): Project => {
  const root = mkdtempSync(join(tmpdir(), 'specthread-e2e-'));
  cli(root, 'init');

  const findings = () => runCheck(buildIndex(root, loadConfig(root)));

  return {
    root,
    write: (path, content) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content, 'utf8');
    },
    read: (path) => readFileSync(join(root, path), 'utf8'),
    findings,
    check: () => findings().map((f) => `${f.file}:${f.line} ${f.rule}`).sort(),
    gen: () => cli(root, 'gen', '--write'),
    dispose: () => rmSync(root, { recursive: true, force: true }),
  };
};

/** init 을 마친 프로젝트에서 실행하고 지운다 */
export const withProject = (run: (project: Project) => void) => {
  const project = makeProject();
  try {
    run(project);
  } finally {
    project.dispose();
  }
};

/** 꼬리 절을 더 둔 문서의 내용. tail 은 변경 이력 앞에 둘 꼬리 절 제목이다 */
export interface DocParts {
  body: string[];
  tail: string[];
}

/** 본문만 넘기면 꼬리 절을 더 두지 않는다 */
const toParts = (parts: string[] | DocParts): DocParts => {
  if (Array.isArray(parts)) return { body: parts, tail: [] };

  return parts;
};

/** 목차·변경 이력을 갖춘 문서. body 는 `## 1. 개요` 아래에 들어간다 */
export const doc = (title: string, parts: string[] | DocParts): string => {
  const { body, tail } = toParts(parts);

  return [
    `# ${title}`,
    '',
    '**목차**',
    '',
    '- [1. 개요](#1-개요)',
    ...tail.map((t) => `- [${t}](#${t.replace(/ /g, '-')})`),
    '- [변경 이력](#변경-이력)',
    '',
    '## 1. 개요',
    '',
    ...body,
    '',
    ...tail.flatMap((t) => [`## ${t}`, '', '해당 없음 - 테스트.', '']),
    '## 변경 이력',
    '',
    '| 날짜 | 내용 |',
    '|-----|-----|',
    '| 2026-10-18 | 작성 |',
    '',
  ].join('\n');
};
