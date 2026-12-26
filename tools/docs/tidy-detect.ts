/**
 * 저장소에 이미 있는 린터·포매터 실행 진입점을 찾아 `tidy` 후보로 만든다.
 *
 * 진입점의 이름만 적는다. 린터 설정 파일을 해석해 명령을 만들지는 않는다.
 * init 의 설정 생성, check 의 `tool/unconfigured` 안내, 업데이트 프롬프트가 함께 쓴다.
 */
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";

import type { TidyEntry } from "./config.schema.ts";
import {
  CODE_EXTENSIONS,
  FORMAT_TASKS,
  LINT_TASKS,
  LOCKFILES,
  RUNNERS,
  TASK_FILES,
  type TaskFile,
} from "./constants/ecosystem.ts";
import { repoFiles } from "./utils/changed-files.ts";
import { readJsonObject } from "./utils/fs.ts";
import { isPlainObject } from "./utils/type-guards.ts";

/** 후보 하나. 한 곳에서 찾은 명령들이다 */
export interface TidyCandidate {
  /** 찾은 곳. 예: `package.json scripts` */
  source: string;
  entries: TidyEntry[];
}

/** 저장소에 있는 코드 확장자 */
export const codeExtensions = (root: string): string[] => {
  const found = new Set<string>();

  for (const file of repoFiles(root)) {
    const ext = extname(file);
    if (CODE_EXTENSIONS.includes(ext)) {
      found.add(ext);
    }
  }

  return [...found].sort();
};

const packageManager = (root: string): string => {
  const lock = LOCKFILES.find(({ file }) => existsSync(join(root, file)));

  return lock?.manager ?? "npm";
};

/** 이름 목록 중 처음으로 있는 것. 포맷과 린트에서 하나씩 고른다 */
const pickTasks = (has: (name: string) => boolean): string[] => {
  const tasks: string[] = [];
  const format = FORMAT_TASKS.find(has);
  const lint = LINT_TASKS.find(has);

  if (format !== undefined) {
    tasks.push(format);
  }
  if (lint !== undefined) {
    tasks.push(lint);
  }

  return tasks;
};

const scriptCandidate = (root: string): TidyCandidate | null => {
  const scripts = readJsonObject(join(root, "package.json"))?.scripts;
  if (!isPlainObject(scripts)) return null;

  const tasks = pickTasks((name) => typeof scripts[name] === "string");
  if (tasks.length === 0) return null;

  const manager = packageManager(root);
  const entries = tasks.map((task) => ({ all: `${manager} run ${task}` }));

  return { source: "package.json scripts", entries };
};

/** Makefile target·justfile recipe 이름 */
const taskNames = (text: string): Set<string> => {
  const names = new Set<string>();

  for (const line of text.split("\n")) {
    const m = /^([A-Za-z][\w-]*)(?:\s[^:=]*)?:(?!=)/.exec(line);
    if (m !== null) {
      names.add(m[1]);
    }
  }

  return names;
};

const taskFileCandidate = (root: string, taskFile: TaskFile): TidyCandidate | null => {
  const path = join(root, taskFile.file);
  if (!existsSync(path)) return null;

  const names = taskNames(readFileSync(path, "utf8"));
  const tasks = pickTasks((name) => names.has(name));
  if (tasks.length === 0) return null;

  const entries = tasks.map((task) => ({ all: `${taskFile.runner} ${task}` }));

  return { source: taskFile.file, entries };
};

const runnerCandidates = (root: string): TidyCandidate[] => {
  const candidates: TidyCandidate[] = [];

  for (const runner of RUNNERS) {
    const config = runner.configs.find((file) => existsSync(join(root, file)));
    if (config !== undefined) {
      candidates.push({ source: config, entries: [runner.entry] });
    }
  }

  return candidates;
};

/** 찾은 후보. 러너, package.json script, Makefile·justfile 순이다 */
export const tidyCandidates = (root: string): TidyCandidate[] => {
  const candidates = runnerCandidates(root);
  const scripts = scriptCandidate(root);

  if (scripts !== null) {
    candidates.push(scripts);
  }
  for (const taskFile of TASK_FILES) {
    const found = taskFileCandidate(root, taskFile);
    if (found !== null) {
      candidates.push(found);
    }
  }

  return candidates;
};

/** 한 줄 설명. 예: `package.json scripts (pnpm run format, pnpm run lint)` */
export const describeCandidate = (candidate: TidyCandidate): string => {
  const commands = candidate.entries.map((entry) => entry.all).join(", ");

  return `${candidate.source} (${commands})`;
};
