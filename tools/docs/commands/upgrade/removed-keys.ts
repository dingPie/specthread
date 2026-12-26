/**
 * 설정에서 제거된 키 찾기. 값으로 남은 키와, init 이 주석 예시로 적어 둔 키를 함께 찾는다.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { ConfigKey } from "../../config-loader.ts";
import { CONFIG_PATH, LOCAL_CONFIG_PATH } from "../../constants/paths.ts";
import { bullets, type Step, type UpgradeContext } from "./context.ts";

export interface RemovedEntry extends ConfigKey {
  /** 주석으로만 남아 있는지 */
  commented: boolean;
}

/** 주석 줄에 `"키":` 로 남은 제거된 키 */
const commentedKeys = (text: string, keys: ReadonlySet<string>): string[] => {
  const inComment = (key: string): boolean => {
    const name = key.slice(key.lastIndexOf(".") + 1);
    const pattern = new RegExp(`^\\s*//.*"${name}"\\s*:`, "m");

    return pattern.test(text);
  };

  return [...keys].filter(inComment);
};

export const findRemovedKeys = (
  ctx: UpgradeContext,
  keys: ReadonlySet<string>,
): RemovedEntry[] => {
  const live = ctx.unknownKeys.filter((entry) => keys.has(entry.key));
  const found: RemovedEntry[] = live.map((entry) => ({
    ...entry,
    commented: false,
  }));

  for (const file of [CONFIG_PATH, LOCAL_CONFIG_PATH]) {
    const absolute = join(ctx.root, file);
    if (!existsSync(absolute)) {
      continue;
    }

    const text = readFileSync(absolute, "utf8");
    for (const key of commentedKeys(text, keys)) {
      const listed = found.some(
        (entry) => entry.file === file && entry.key === key,
      );
      if (!listed) {
        found.push({ file, key, commented: true });
      }
    }
  }

  return found;
};

const formatRemoved = (entry: RemovedEntry): string => {
  const note = entry.commented ? " (주석)" : "";

  return `${entry.file}: ${entry.key}${note}`;
};

/** 제거된 키를 지우는 단계. 버전마다 덧붙일 안내는 호출하는 쪽이 더한다 */
export const removedKeyStep = (removed: RemovedEntry[]): Step => {
  const lines = removed.map(formatRemoved);

  return [
    "설정 파일에서 제거된 키를 지워줘. 주석으로만 남은 키는 그 설명 주석까지 지워줘.",
    ...bullets(lines),
  ];
};
