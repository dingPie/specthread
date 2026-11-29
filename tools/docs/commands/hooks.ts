/**
 * 에이전트 도구의 편집 후 훅에 `specthread tidy` 를 더한다.
 *
 * 훅 설정 파일은 사용자 파일이다. 다른 내용은 바꾸지 않고 항목 하나만 더하며, 이미 있으면 두지 않는다.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { AGENT_TOOLS, type AgentToolName } from "../constants/ecosystem.ts";
import { TIDY_HOOK_MARK, tidyHookCommand } from "../constants/scaffold.ts";
import { readJsonObject } from "../utils/fs.ts";
import { isPlainObject } from "../utils/type-guards.ts";

export type HookStatus = "added" | "exists" | "invalid";

/** 설정 파일 내용. 없으면 빈 객체, JSON 객체가 아니면 null */
const readSettings = (path: string): Record<string, unknown> | null => {
  if (!existsSync(path)) return {};
  return readJsonObject(path);
};

/** 키를 따라 내려가 PostToolUse 목록을 찾는다. 없는 키는 만든다. 모양이 다르면 null */
const eventList = (
  settings: Record<string, unknown>,
  keys: string[],
): unknown[] | null => {
  let node = settings;

  for (const key of keys.slice(0, -1)) {
    const next = node[key] ?? {};
    if (!isPlainObject(next)) return null;

    node[key] = next;
    node = next;
  }

  const last = keys[keys.length - 1];
  const list = node[last] ?? [];
  if (!Array.isArray(list)) return null;

  node[last] = list;
  return list;
};

export const installTidyHook = (cwd: string, tool: AgentToolName): HookStatus => {
  const { hook } = AGENT_TOOLS[tool];
  const dest = join(cwd, hook.path);
  const settings = readSettings(dest);

  if (settings === null) return "invalid";

  const list = eventList(settings, hook.eventKeys);
  if (list === null) return "invalid";
  if (JSON.stringify(list).includes(TIDY_HOOK_MARK)) return "exists";

  list.push({
    matcher: hook.matcher,
    hooks: [{ type: "command", command: tidyHookCommand(tool) }],
  });

  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
  return "added";
};
