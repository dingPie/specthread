/**
 * 폴더 순회. 색인(`scan.ts`)과 코드 판정(`changed-files.ts`)이 함께 쓴다.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { SKIP_DIRS } from "../constants/ecosystem.ts";

const isSkipped = (name: string, extraSkip: readonly string[]): boolean =>
  name.startsWith(".") || SKIP_DIRS.includes(name) || extraSkip.includes(name);

/**
 * 폴더를 재귀로 읽어 파일의 절대 경로를 모은다.
 * 숨김 항목과 `SKIP_DIRS` 는 항상 건너뛰고, `extraSkip` 의 폴더는 더 건너뛴다.
 */
export const walkFiles = (
  dir: string,
  extraSkip: readonly string[] = [],
): string[] => {
  if (!existsSync(dir)) return [];

  const files: string[] = [];

  for (const name of readdirSync(dir)) {
    if (isSkipped(name, extraSkip)) {
      continue;
    }

    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      files.push(...walkFiles(full, extraSkip));
    } else {
      files.push(full);
    }
  }

  return files;
};
