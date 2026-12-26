/**
 * 에이전트 도구의 훅 설정 파일에 `specthread tidy` 를 둔다. 편집 후 훅과 Stop 훅 두 개다.
 *
 * 훅 설정 파일은 사용자 파일이다. specthread 가 넣은 형태의 항목만 현재 값으로 바꾸고, 다른 항목과
 * 항목 순서는 그대로 둔다. Codex 는 훅 신뢰를 위치별로 기록해서, 순서가 바뀌면 다른 훅도 다시 신뢰해야 한다.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  AGENT_TOOLS,
  type AgentToolName,
  type HookEvent,
  type HookListForm,
} from "../constants/ecosystem.ts";
import { TIDY_HOOK_MARK, tidyHookCommand } from "../constants/scaffold.ts";
import { readJsonObject } from "../utils/fs.ts";
import { isPlainObject } from "../utils/type-guards.ts";

/**
 * - custom: 사용자가 고쳐 쓴 specthread 훅이 있어 파일을 수정하지 않았다
 * - invalid: JSON 객체가 아니거나 이벤트 모양이 달라 파일을 수정하지 않았다
 */
export type HookStatus =
  "added" | "updated" | "unchanged" | "custom" | "invalid";

/** 설정 파일 내용. 없으면 빈 객체, JSON 객체가 아니면 null */
const readSettings = (path: string): Record<string, unknown> | null => {
  if (!existsSync(path)) return {};
  return readJsonObject(path);
};

/** 키 경로에 있는 객체를 찾는다. 없는 키는 만들고, 객체가 아닌 값이 있으면 null */
const eventParent = (
  settings: Record<string, unknown>,
  keys: string[],
): Record<string, unknown> | null => {
  let node = settings;

  for (const key of keys) {
    const next = node[key] ?? {};
    if (!isPlainObject(next)) return null;

    node[key] = next;
    node = next;
  }

  return node;
};

const commandOf = (handler: unknown): string => {
  if (!isPlainObject(handler)) return "";
  return typeof handler.command === "string" ? handler.command : "";
};

/** specthread 가 넣은 형태 그대로인 명령인지. 고쳐 쓴 명령은 사용자 것으로 보고 바꾸지 않는다 */
const isOwnCommand = (command: string, tool: AgentToolName): boolean => {
  const trimmed = command.trim();

  return trimmed === tidyHookCommand(tool);
};

const isOwnHandler = (handler: unknown, tool: AgentToolName): boolean => {
  const command = commandOf(handler);

  return isOwnCommand(command, tool);
};

/** 목록 항목 하나의 처리기. `{ hooks: [...] }` 이면 그 안의 처리기, 아니면 항목 자신이다 */
const handlersOf = (item: unknown): unknown[] => {
  if (isPlainObject(item) && Array.isArray(item.hooks)) return item.hooks;
  return [item];
};

/** 이벤트 목록 전체의 처리기. 목록 항목마다 묶어서 돌려준다 */
const allHandlerGroups = (parent: Record<string, unknown>): unknown[][] => {
  const groups: unknown[][] = [];

  for (const list of Object.values(parent)) {
    if (!Array.isArray(list)) {
      continue;
    }
    for (const item of list) {
      groups.push(handlersOf(item));
    }
  }

  return groups;
};

const isEditedCommand = (command: string, tool: AgentToolName): boolean =>
  command.includes(TIDY_HOOK_MARK) && !isOwnCommand(command, tool);

/**
 * 사용자가 손댄 specthread 훅이 있는지. 명령을 고쳐 썼거나, 같은 항목에 다른 처리기를 넣은 경우다.
 * 이때 현재 값으로 바꾸면 사용자 설정을 잃으므로 파일을 두고 알린다.
 */
const hasCustomHook = (
  parent: Record<string, unknown>,
  tool: AgentToolName,
): boolean => {
  for (const handlers of allHandlerGroups(parent)) {
    const commands = handlers.map(commandOf);
    const own = commands.filter((command) => isOwnCommand(command, tool));
    const edited = commands.filter((command) => isEditedCommand(command, tool));

    if (edited.length > 0) return true;
    if (own.length > 0 && own.length < commands.length) return true;
  }

  return false;
};

const hasOwnHook = (
  parent: Record<string, unknown>,
  tool: AgentToolName,
): boolean => {
  const groups = allHandlerGroups(parent);
  const handlers = groups.flat();

  return handlers.some((handler) => isOwnHandler(handler, tool));
};

/** 이벤트에 둘 현재 항목 */
const currentEntry = (
  event: HookEvent,
  tool: AgentToolName,
): Record<string, unknown> => {
  const handler = { type: "command", command: tidyHookCommand(tool) };

  if (event.form === "flat") return handler;
  if (event.matcher === undefined) return { hooks: [handler] };

  return { matcher: event.matcher, hooks: [handler] };
};

interface EntryCheck {
  item: unknown;
  form: HookListForm;
  tool: AgentToolName;
}

const isOwnEntry = ({ item, form, tool }: EntryCheck): boolean => {
  if (form === "flat") return isOwnHandler(item, tool);

  // 처리기가 빈 항목은 사용자가 둔 것이다
  const handlers = handlersOf(item);
  if (handlers.length === 0) return false;

  return handlers.every((handler) => isOwnHandler(handler, tool));
};

interface PlaceInput {
  list: unknown[];
  event: HookEvent;
  tool: AgentToolName;
}

/** 첫 specthread 항목을 현재 값으로 바꾸고 나머지 specthread 항목은 지운다. 없으면 끝에 더한다 */
const placeEntry = ({ list, event, tool }: PlaceInput): unknown[] => {
  const out: unknown[] = [];
  let placed = false;

  for (const item of list) {
    if (!isOwnEntry({ item, form: event.form, tool })) {
      out.push(item);
      continue;
    }
    if (!placed) {
      out.push(currentEntry(event, tool));
      placed = true;
    }
  }

  if (!placed) {
    out.push(currentEntry(event, tool));
  }

  return out;
};

export const installTidyHook = (
  cwd: string,
  tool: AgentToolName,
): HookStatus => {
  const { hook } = AGENT_TOOLS[tool];
  const dest = join(cwd, hook.path);
  const settings = readSettings(dest);

  if (settings === null) return "invalid";

  const before = JSON.stringify(settings);
  const parent = eventParent(settings, hook.parentKeys);

  if (parent === null) return "invalid";
  if (hasCustomHook(parent, tool)) return "custom";

  const hadOwn = hasOwnHook(parent, tool);

  for (const event of [hook.postEdit, hook.stop]) {
    const list = parent[event.key] ?? [];
    if (!Array.isArray(list)) return "invalid";

    parent[event.key] = placeEntry({ list, event, tool });
  }

  const after = JSON.stringify(settings);
  if (after === before) return "unchanged";

  const dir = dirname(dest);
  const text = JSON.stringify(settings, null, 2);
  mkdirSync(dir, { recursive: true });
  writeFileSync(dest, `${text}\n`, "utf8");
  return hadOwn ? "updated" : "added";
};

/** 훅 설정 파일에 specthread 훅이 있는지. 고쳐 쓴 명령도 포함한다. `--tools` 를 생략했을 때 도구를 감지한다 */
export const hasTidyHook = (cwd: string, tool: AgentToolName): boolean => {
  const path = join(cwd, AGENT_TOOLS[tool].hook.path);
  const settings = readJsonObject(path);
  if (settings === null) return false;

  const text = JSON.stringify(settings);

  return text.includes(TIDY_HOOK_MARK);
};
