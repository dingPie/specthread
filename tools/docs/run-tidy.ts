/**
 * 코드 정리 실행 - `tidy` 명령을 차례로 실행하고 결과를 모은다.
 *
 * 진입점 (`bin/tidy.ts`) 과 테스트가 같은 경로로 실행하도록 분리해 둔다. 에이전트는 부르지 않는다.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname } from "node:path";

import type { TidyEntry } from "./config.schema.ts";
import {
  changedFiles,
  tidyStatePath,
  worktreeState,
} from "./utils/changed-files.ts";

export interface TidyOptions {
  root: string;
  entries: TidyEntry[];
  /** 모든 항목을 `all` 로 실행한다 */
  all: boolean;
  /** 변경 파일 대신 넘길 파일. null 이면 git 변경 파일 */
  files: string[] | null;
}

export interface StepResult {
  command: string;
  status: number;
  output: string;
  /** 첫 실행이 실패했고 작업 트리가 바뀌어서 다시 실행했는지 */
  retried: boolean;
}

export interface TidyResult {
  steps: StepResult[];
  /** `changed` 에 넘길 파일이 없어 건너뛴 명령 */
  skipped: string[];
  ok: boolean;
}

/** 셸 인자 하나로 감싼다 */
const quote = (path: string): string => {
  if (process.platform === "win32") return `"${path}"`;
  return `'${path.replace(/'/g, `'\\''`)}'`;
};

const targetsOf = (entry: TidyEntry, files: string[]): string[] => {
  const { extensions } = entry;
  if (extensions === undefined) return files;
  return files.filter((file) => extensions.includes(extname(file)));
};

interface PlanParams {
  entry: TidyEntry;
  /** 변경 파일. null 이면 알 수 없어서 `all` 로 실행한다 */
  files: string[] | null;
  all: boolean;
}

/** 실행할 명령. 넘길 파일이 없어 건너뛰면 null */
const planCommand = ({ entry, files, all }: PlanParams): string | null => {
  if (all || entry.changed === undefined || files === null) {
    return entry.all;
  }

  const targets = targetsOf(entry, files);
  if (targets.length === 0) return null;

  const args = targets.map(quote).join(" ");

  return `${entry.changed} ${args}`;
};

interface Execution {
  status: number;
  output: string;
}

const execute = (root: string, command: string): Execution => {
  const result = spawnSync(command, {
    cwd: root,
    shell: true,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

  if (result.error !== undefined) {
    return { status: 1, output: result.error.message };
  }

  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;

  return { status: result.status ?? 1, output };
};

/**
 * 명령 하나를 실행한다. 실패했는데 작업 트리가 바뀌었으면 한 번 더 실행해 그 결과를 쓴다.
 * pre-commit 처럼 파일을 고치면 실패를 반환하는 러너를 위한 처리다.
 */
const runStep = (root: string, command: string): StepResult => {
  const before = worktreeState(root);
  const first = execute(root, command);

  if (first.status === 0 || before === null) {
    return { command, ...first, retried: false };
  }
  if (worktreeState(root) === before) {
    return { command, ...first, retried: false };
  }

  const second = execute(root, command);

  return { command, ...second, retried: true };
};

export const runTidy = (options: TidyOptions): TidyResult => {
  const files = options.files ?? changedFiles(options.root);
  const steps: StepResult[] = [];
  const skipped: string[] = [];

  for (const entry of options.entries) {
    const command = planCommand({ entry, files, all: options.all });

    if (command === null) {
      skipped.push(entry.changed ?? entry.all);
      continue;
    }
    steps.push(runStep(options.root, command));
  }

  const ok = steps.every((step) => step.status === 0);

  return { steps, skipped, ok };
};

/**
 * 통과 상태의 키. 작업 트리와 명령이 모두 같아야 같은 상태다.
 * 명령을 개인 설정(gitignore 대상)에서 바꾸면 작업 트리는 그대로라서 명령도 함께 본다.
 */
const passKey = (root: string, entries: TidyEntry[]): string | null => {
  const state = worktreeState(root);
  if (state === null) return null;

  const commands = JSON.stringify(entries);
  const hash = createHash("sha1");
  hash.update(state);
  hash.update(commands);

  return hash.digest("hex");
};

/** 마지막으로 통과한 뒤 작업 트리와 명령이 바뀌지 않았는지. git 저장소가 아니면 false */
export const unchangedSincePass = (
  root: string,
  entries: TidyEntry[],
): boolean => {
  const path = tidyStatePath(root);
  if (path === null || !existsSync(path)) return false;

  const key = passKey(root, entries);
  if (key === null) return false;

  const saved = readFileSync(path, "utf8");

  return saved === key;
};

/** 지금 상태를 통과 상태로 남긴다. 포매터가 파일을 고친 뒤에 부른다 */
export const recordPass = (root: string, entries: TidyEntry[]): void => {
  const path = tidyStatePath(root);
  const key = passKey(root, entries);
  if (path === null || key === null) return;

  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, key, "utf8");
};

const stepLine = (step: StepResult): string => {
  const state = step.status === 0 ? "통과" : "실패";
  const note = step.retried ? " (파일을 고친 뒤 다시 실행)" : "";

  return `  ${state}  ${step.command}${note}`;
};

/** 결과 보고. 실패한 명령만 출력을 붙인다. 통과한 출력은 에이전트에게 소음이다 */
export const formatTidy = (result: TidyResult): string => {
  const lines = [`tidy 명령 ${result.steps.length}개 실행`];

  for (const step of result.steps) {
    lines.push(stepLine(step));
  }
  for (const command of result.skipped) {
    lines.push(`  건너뜀  ${command} (넘길 변경 파일 없음)`);
  }

  const failed = result.steps.filter((step) => step.status !== 0);
  for (const step of failed) {
    lines.push("", `$ ${step.command}`, step.output.trimEnd());
  }

  return lines.join("\n");
};
