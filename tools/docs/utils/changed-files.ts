/**
 * 저장소 파일 목록. check 는 코드가 있는지 볼 때, tidy 는 변경 파일을 넘길 때 쓴다.
 *
 * 경로는 모두 specthread 루트 기준 POSIX 상대 경로다.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { join, relative, resolve, sep } from "node:path";

/** git 저장소가 아닌 곳에서 디렉터리를 읽을 때 건너뛰는 폴더 */
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "target",
  "vendor",
  "coverage",
]);

/** git 명령의 출력. git 이 없거나 저장소가 아니면 null */
const git = (root: string, args: string[]): string | null => {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) return null;
  return result.stdout;
};

const splitNul = (out: string): string[] =>
  out.split("\0").filter((s) => s !== "");

const toPosix = (path: string): string => path.split(sep).join("/");

const walk = (root: string, dir: string): string[] => {
  const files: string[] = [];

  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = dir === "" ? entry.name : `${dir}/${entry.name}`;
    const skip = entry.name.startsWith(".") || SKIP_DIRS.has(entry.name);

    if (entry.isDirectory() && !skip) {
      files.push(...walk(root, rel));
    }
    if (entry.isFile()) {
      files.push(rel);
    }
  }

  return files;
};

/**
 * 저장소의 파일. git 저장소면 추적 중이거나 무시되지 않은 파일, 아니면 디렉터리를 읽는다.
 */
export const repoFiles = (root: string): string[] => {
  const out = git(root, ["ls-files", "-co", "--exclude-standard", "-z"]);
  if (out === null) return walk(root, "");
  return splitNul(out);
};

/** porcelain 항목에서 경로만. 이름 바꾼 항목은 다음 칸의 원래 경로를 건너뛴다 */
const statusPaths = (out: string): string[] => {
  const tokens = splitNul(out);
  const paths: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const status = tokens[i].slice(0, 2);
    paths.push(tokens[i].slice(3));

    if (status.startsWith("R") || status.startsWith("C")) {
      i++;
    }
  }

  return paths;
};

const isFile = (path: string): boolean =>
  existsSync(path) && statSync(path).isFile();

const STATUS_ARGS = [
  "status",
  "--porcelain=v1",
  "-z",
  "--untracked-files=all",
  "--",
  ".",
];

/**
 * 작업 트리 상태의 해시. 명령이 파일을 고쳤는지 비교할 때 쓴다. git 저장소가 아니면 null.
 *
 * 추적 중인 파일은 `git diff` 로, untracked 파일은 내용으로 본다.
 */
export const worktreeState = (root: string): string | null => {
  const status = git(root, STATUS_ARGS);
  const diff = git(root, ["diff", "--binary", "--", "."]);
  const top = git(root, ["rev-parse", "--show-toplevel"]);

  if (status === null || diff === null || top === null) return null;

  const hash = createHash("sha1").update(status).update(diff);
  const untracked = splitNul(status).filter((entry) => entry.startsWith("??"));

  for (const entry of untracked) {
    const abs = resolve(top.trim(), entry.slice(3));
    if (isFile(abs)) {
      hash.update(readFileSync(abs));
    }
  }

  return hash.digest("hex");
};

/**
 * git 이 아는 변경 파일(staged, unstaged, untracked) 중 지금 있는 파일. 지운 파일은 뺀다.
 *
 * git 저장소가 아니면 null 이다. porcelain 경로는 저장소 최상위 기준이라 루트 기준으로 바꾼다.
 */
export const changedFiles = (root: string): string[] | null => {
  const top = git(root, ["rev-parse", "--show-toplevel"]);
  const out = git(root, STATUS_ARGS);

  if (top === null || out === null) return null;

  const base = realpathSync(root);
  const files: string[] = [];

  for (const path of statusPaths(out)) {
    const abs = resolve(top.trim(), path);
    const rel = toPosix(relative(base, abs));

    if (!rel.startsWith("..") && isFile(abs)) {
      files.push(rel);
    }
  }

  return files;
};
