/**
 * git 조회. 저장소 파일 목록과 plan 종료 검사의 반영 확인이 쓴다.
 *
 * git 이 없거나 저장소가 아니면 모두 null 을 낸다. 호출하는 쪽은 git 없이 동작하는 판정으로 돌아간다.
 * 경로는 specthread 루트 기준 POSIX 상대 경로이고, 명령은 루트에서 실행한다.
 */
import { spawnSync } from "node:child_process";

import type { Range } from "../types.ts";

/** git 명령의 출력. git 이 없거나 저장소가 아니거나 명령이 실패하면 null */
export const git = (root: string, args: string[]): string | null => {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) return null;
  return result.stdout;
};

/** 커밋 해시. 가리키는 커밋이 없으면 null */
const commitOf = (root: string, rev: string): string | null => {
  const out = git(root, [
    "rev-parse",
    "--verify",
    "--quiet",
    `${rev}^{commit}`,
  ]);
  if (out === null) return null;
  return out.trim() || null;
};

/**
 * 파일을 추가한 커밋의 부모. 파일과 다른 변경을 한 커밋에 담아도 그 변경이 비교에 들어간다.
 * 커밋한 적이 없거나 추가한 커밋이 첫 커밋이면 null
 */
export const commitBeforeAdded = (
  root: string,
  path: string,
): string | null => {
  const out = git(root, [
    "log",
    "-1",
    "--diff-filter=A",
    "--format=%H",
    "--",
    path,
  ]);
  const added = out?.trim();
  if (!added) return null;
  return commitOf(root, `${added}^`);
};

/** 그 날짜(`YYYY-MM-DD`) 0시 전의 마지막 커밋. 없으면 null */
export const lastCommitBefore = (root: string, date: string): string | null => {
  // 날짜만 주면 git 이 지금 시각을 붙여 해석하므로 0시를 적는다
  const out = git(root, [
    "log",
    "-1",
    "--format=%H",
    `--before=${date} 00:00:00`,
  ]);
  const hash = out?.trim();
  if (!hash) return null;
  return hash;
};

/** 커밋 하나와 그 커밋에서 볼 파일 */
export interface FileAtCommit {
  root: string;
  base: string;
  path: string;
}

const existsAt = ({ root, base, path }: FileAtCommit): boolean =>
  git(root, ["cat-file", "-e", `${base}:./${path}`]) !== null;

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/**
 * 기준 커밋과 작업 트리 사이에 바뀐 줄 범위. 줄 번호는 작업 트리 기준이고, 커밋하지 않은 변경도 들어간다.
 * 지운 줄만 있는 곳은 그 앞 줄 하나로 낸다.
 *
 * 기준 커밋에 없던 파일은 `"new"`, git 을 쓸 수 없으면 null
 */
export const changedRanges = (at: FileAtCommit): Range[] | "new" | null => {
  if (!existsAt(at)) return "new";
  const { root, base, path } = at;

  const out = git(root, [
    "diff",
    "-U0",
    "--no-color",
    "--no-ext-diff",
    base,
    "--",
    path,
  ]);
  if (out === null) return null;

  const ranges: Range[] = [];
  for (const line of out.split("\n")) {
    const hunk = HUNK.exec(line);
    if (hunk === null) {
      continue;
    }
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    const end = count === 0 ? start : start + count - 1;
    ranges.push({ start, end });
  }

  return ranges;
};
