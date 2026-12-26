/**
 * 파일 시스템 읽기. 여러 곳이 같은 방식으로 파일을 확인할 때 쓴다.
 */
import { existsSync, readFileSync, statSync } from "node:fs";

import { isPlainObject } from "./type-guards.ts";

export const isFile = (path: string): boolean =>
  existsSync(path) && statSync(path).isFile();

/** JSON 객체로 읽는다. 파일이 없거나, JSON 이 아니거나, 객체가 아니면 null */
export const readJsonObject = (path: string): Record<string, unknown> | null => {
  if (!isFile(path)) return null;

  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));

    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
};
