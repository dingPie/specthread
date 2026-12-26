import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

import type { SpecthreadConfig, SkipCheckEntry } from "./config.schema.ts";
import { DEFAULT_CONFIG } from "./config.schema.ts";
import { AGENT_TOOL_NAMES, isAgentToolName } from "./constants/ecosystem.ts";
import { CONFIG_PATH, LOCAL_CONFIG_PATH } from "./constants/paths.ts";
import { ALL_RULE_GROUPS } from "./constants/rules.ts";
import { normalizeConfigPath } from "./utils/path-match.ts";
import {
  isNonEmptyString,
  isPlainObject,
  isStringArray,
} from "./utils/type-guards.ts";

// ---------------------------------------------------------------------------
// JSONC 파싱
// ---------------------------------------------------------------------------

const stripJsonComments = (text: string): string => {
  let result = "";
  let i = 0;
  let inString = false;
  let escapeNext = false;

  while (i < text.length) {
    const ch = text[i];

    if (escapeNext) {
      result += ch;
      escapeNext = false;
      i++;
      continue;
    }

    if (inString) {
      if (ch === "\\") {
        escapeNext = true;
      }
      if (ch === '"') {
        inString = false;
      }
      result += ch;
      i++;
      continue;
    }

    if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") {
        i++;
      }
      continue;
    }

    // 블록 주석 안의 줄바꿈은 남긴다. 지우면 문법 오류의 줄 번호가 실제 파일과 어긋난다
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] === "\n") {
          result += "\n";
        }
        i++;
      }
      i += 2;
      continue;
    }

    if (ch === '"') {
      inString = true;
    }

    result += ch;
    i++;
  }

  return result;
};

/**
 * 닫는 괄호 앞 쉼표를 지운다. 주석을 지운 뒤에 돌린다.
 *
 * JSONC 는 trailing comma 를 허용하고, Prettier 도 .jsonc 를 저장할 때 기본으로 넣는다.
 * 이걸 막으면 포맷만 해도 설정 파일을 읽지 못한다.
 */
const stripTrailingCommas = (text: string): string => {
  let result = "";
  let inString = false;
  let escapeNext = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (escapeNext) {
      escapeNext = false;
    } else if (inString) {
      if (ch === "\\") {
        escapeNext = true;
      }
      if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
    } else if (ch === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) {
        j++;
      }
      if (text[j] === "}" || text[j] === "]") {
        continue;
      }
    }

    result += ch;
  }

  return result;
};

// ---------------------------------------------------------------------------
// 오류
// ---------------------------------------------------------------------------

/** 설정을 읽지 못한 이유 하나. 어느 파일 어느 키인지 함께 낸다 */
export interface ConfigProblem {
  file: string;
  /** 점으로 이은 키 경로. 파일 전체의 문제면 빈 문자열 */
  key: string;
  message: string;
}

/** `파일 키: 사유` 한 줄. 파일 전체의 문제면 키를 생략한다 */
export const formatProblem = (p: ConfigProblem): string => {
  const where = p.key === "" ? p.file : `${p.file} ${p.key}`;

  return `${where}: ${p.message}`;
};

/**
 * 설정을 쓸 수 없을 때 던진다.
 *
 * 문제를 하나씩 던지면 사용자가 고치고 다시 돌리기를 반복해야 한다. 한 번에 모아 낸다.
 */
export class ConfigError extends Error {
  readonly problems: ConfigProblem[];

  constructor(problems: ConfigProblem[]) {
    const problemStr = problems.map(formatProblem).join("\n");
    super(problemStr);

    this.problems = problems;
  }
}

const parseJsonc = (text: string, file: string): unknown => {
  try {
    return JSON.parse(stripTrailingCommas(stripJsonComments(text)));
  } catch (e) {
    throw new ConfigError([
      { file, key: "", message: `JSONC 문법 오류 - ${(e as Error).message}` },
    ]);
  }
};

// ---------------------------------------------------------------------------
// 검증
// ---------------------------------------------------------------------------

/** 값 하나를 본다. 맞으면 null, 틀리면 사유 */
type Check = (v: unknown) => string | null;

const stringArray: Check = (v) =>
  isStringArray(v) ? null : "문자열 배열이어야 한다";

// 문자열 "false" 는 참으로 읽히므로 받지 않는다
const bool: Check = (v) =>
  typeof v === "boolean" ? null : "true 또는 false 여야 한다 (따옴표 없이)";

const skipCheckList: Check = (v) => {
  if (!Array.isArray(v)) return "배열이어야 한다";

  const ok = v.every(
    (e) =>
      typeof e === "string" ||
      (isPlainObject(e) && typeof e.path === "string" && isStringArray(e.only)),
  );

  return ok
    ? null
    : '항목은 경로 문자열이거나 { "path": 문자열, "only": 문자열 배열 } 이어야 한다';
};

const TIDY_KEYS = new Set(["all", "changed", "extensions"]);

const extensionProblems = (entry: Record<string, unknown>): string[] => {
  if (entry.changed === undefined) {
    return ["extensions 는 changed 와 함께 쓴다"];
  }
  
  if (!isStringArray(entry.extensions)) {
    return ["extensions 는 문자열 배열이어야 한다"];
  }

  const noDot = entry.extensions.filter((ext) => !ext.startsWith("."));
  if (noDot.length === 0) return [];
  
  return [`extensions 는 점으로 시작한다 - ${noDot.join(", ")}`];
};

/** tidy 항목 하나의 문제. 오타 난 키가 무시되지 않게 모르는 키도 문제로 본다 */
const tidyEntryProblems = (entry: unknown): string[] => {
  if (!isPlainObject(entry)) {
    return ['{ "all": 문자열 } 형태의 객체여야 한다'];
  }

  const problems: string[] = [];
  const unknownKeys = Object.keys(entry).filter((k) => !TIDY_KEYS.has(k));

  for (const key of unknownKeys) {
    problems.push(`알 수 없는 키 ${key}`);
  }
  if (!isNonEmptyString(entry.all)) {
    problems.push("all 은 비어 있지 않은 문자열이어야 한다");
  }
  if (entry.changed !== undefined && !isNonEmptyString(entry.changed)) {
    problems.push("changed 는 비어 있지 않은 문자열이어야 한다");
  }
  if (entry.extensions !== undefined) {
    problems.push(...extensionProblems(entry));
  }

  return problems;
};

const tidyList: Check = (v) => {
  if (!Array.isArray(v)) return "배열이어야 한다";

  const messages: string[] = [];

  for (const [i, entry] of v.entries()) {
    for (const problem of tidyEntryProblems(entry)) {
      messages.push(`${i + 1}번째 항목 - ${problem}`);
    }
  }

  if (messages.length === 0) return null;
  return messages.join("; ");
};

/** 경로 배열. 0.5 까지의 객체 형태(`{ "docs": ["docs/"] }`)도 받는다 */
const pathList: Check = (v) => {
  if (isStringArray(v)) return null;

  const isObjectForm = isPlainObject(v) && Object.values(v).every(isStringArray);
  if (isObjectForm) return null;

  return "문자열 배열이어야 한다";
};

const agentToolList: Check = (v) => {
  if (!isStringArray(v)) return "문자열 배열이어야 한다";

  const unknownNames = v.filter((name) => !isAgentToolName(name));
  if (unknownNames.length === 0) return null;

  const known = AGENT_TOOL_NAMES.join(", ");

  return `지원하지 않는 도구 ${unknownNames.join(", ")} (${known})`;
};

/** 키 하나의 모양. 값을 직접 보거나, 하위 키를 갖는다 */
interface Field {
  check?: Check;
  fields?: Record<string, Field>;
}

const SCHEMA: Record<string, Field> = {
  agentTools: { check: agentToolList },
  path: { check: pathList },
  fileKinds: {
    fields: { doc: { check: stringArray }, source: { check: stringArray } },
  },
  features: {
    fields: {
      markers: { check: bool },
      references: { check: bool },
      tools: { check: bool },
    },
  },
  markers: {
    fields: {
      types: { check: stringArray },
      timepoints: { check: stringArray },
    },
  },
  tidy: { check: tidyList },
  ignoreDocNames: { check: stringArray },
  skipCheck: { check: skipCheckList },
  skipRefs: { check: stringArray },
};

/** 설정 파일에 있지만 스키마에 없는 키. 기존 config 가 깨지지 않게 경고만 하고 무시한다 */
export interface ConfigKey {
  file: string;
  /** 점으로 이은 키 경로 */
  key: string;
}

interface Validated {
  value: Record<string, unknown>;
  problems: ConfigProblem[];
  warnings: string[];
  unknown: ConfigKey[];
}

/** 스키마를 따라 내려가며 볼 객체 하나 */
interface WalkInput {
  obj: Record<string, unknown>;
  schema: Record<string, Field>;
  /** 점으로 이은 상위 키 경로. 최상위면 빈 문자열 */
  prefix: string;
}

/**
 * 한 계층을 검증하고, 모르는 키를 뺀 사본을 돌려준다.
 *
 * 병합 전에 계층마다 본다. 병합 뒤에 보면 틀린 값이 어느 파일에서 왔는지 알 수 없다.
 */
const validateLayer = (raw: unknown, file: string): Validated => {
  const problems: ConfigProblem[] = [];
  const warnings: string[] = [];
  const unknown: ConfigKey[] = [];

  if (!isPlainObject(raw)) {
    return {
      value: {},
      problems: [{ file, key: "", message: "최상위가 객체여야 한다" }],
      warnings,
      unknown,
    };
  }

  const walk = ({ obj, schema, prefix }: WalkInput) => {
    const out: Record<string, unknown> = {};

    for (const [key, v] of Object.entries(obj)) {
      const full = prefix === "" ? key : `${prefix}.${key}`;
      const field = schema[key];

      if (field === undefined) {
        unknown.push({ file, key: full });
        warnings.push(`${file}: 알 수 없는 키 ${full} - 무시한다`);
        continue;
      }

      if (field.check !== undefined) {
        const message = field.check(v);
        if (message === null) {
          out[key] = v;
        } else {
          problems.push({ file, key: full, message });
        }
        continue;
      }

      if (!isPlainObject(v)) {
        problems.push({ file, key: full, message: "객체여야 한다" });
        continue;
      }

      out[key] = walk({ obj: v, schema: field.fields ?? {}, prefix: full });
    }
    return out;
  };

  const value = walk({ obj: raw, schema: SCHEMA, prefix: "" });

  return { value, problems, warnings, unknown };
};

// ---------------------------------------------------------------------------
// Deep merge - 중첩 객체만 재귀, 배열은 덮어쓰기
// ---------------------------------------------------------------------------

const deepMerge = (
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> => {
  const result = { ...base };

  for (const key of Object.keys(override)) {
    const baseVal = result[key];
    const overVal = override[key];

    if (isPlainObject(baseVal) && isPlainObject(overVal)) {
      result[key] = deepMerge(baseVal, overVal);
    } else if (overVal !== undefined) {
      result[key] = overVal;
    }
  }

  return result;
};

/** 객체 형태 `path` 를 배열로 바꾼다. 키는 쓰지 않으므로 값만 이어 붙인다 */
const pathAsArray = (value: Record<string, unknown>): Record<string, unknown> => {
  const groups = value.path;
  if (!isPlainObject(groups)) return value;

  const lists = Object.values(groups) as string[][];
  const path = lists.flat();

  return { ...value, path };
};

// ---------------------------------------------------------------------------
// 병합 후 처리
// ---------------------------------------------------------------------------

const ruleGroupSet = new Set<string>(ALL_RULE_GROUPS);

const unknownGroupWarning = (group: string, path: string): string =>
  `skipCheck: unknown rule group "${group}" in path "${path}". ` +
  `Valid groups: ${ALL_RULE_GROUPS.join(", ")}`;

/** 모르는 군은 경고만 한다. 그 군의 지적은 어차피 없으므로 걸러도 결과가 같다 */
const skipCheckWarnings = (items: (string | SkipCheckEntry)[]): string[] => {
  const warnings: string[] = [];

  for (const item of items) {
    if (typeof item === "string") {
      continue;
    }

    const unknownGroups = item.only.filter((group) => !ruleGroupSet.has(group));
    for (const group of unknownGroups) {
      warnings.push(unknownGroupWarning(group, item.path));
    }
  }

  return warnings;
};

const normalizeSkipEntry = (
  entry: string | SkipCheckEntry,
): string | SkipCheckEntry => {
  if (typeof entry === "string") return normalizeConfigPath(entry);

  const path = normalizeConfigPath(entry.path);

  return { ...entry, path };
};

/** 경로 값을 색인 경로와 같은 형태로 맞춘다. 소비처는 정규화된 값만 본다 */
const normalizePaths = (config: SpecthreadConfig): SpecthreadConfig => ({
  ...config,
  skipCheck: config.skipCheck.map(normalizeSkipEntry),
  skipRefs: config.skipRefs.map(normalizeConfigPath),
});

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** 설정을 읽은 결과. 문제가 있어도 쓸 수 있는 값만 병합해 함께 돌려준다 */
export interface ConfigReport {
  config: SpecthreadConfig;
  problems: ConfigProblem[];
  warnings: string[];
  unknown: ConfigKey[];
  /** `path` 를 0.5 까지의 객체 형태로 적은 설정 파일 */
  objectPathFiles: string[];
}

/**
 * 기본값 → config.jsonc → config.local.jsonc 순으로 병합한다. 출력도 예외도 없다.
 *
 * 쓸 수 없는 값은 병합에서 빼고 `problems` 에 담는다. 업데이트 프롬프트처럼 설정이 틀려도
 * 중단하지 않아야 하는 기능이 이 결과를 사용한다.
 */
export const readConfig = (root: string = process.cwd()): ConfigReport => {
  let merged = { ...DEFAULT_CONFIG } as unknown as Record<string, unknown>;
  const problems: ConfigProblem[] = [];
  const warnings: string[] = [];
  const unknown: ConfigKey[] = [];
  const objectPathFiles: string[] = [];

  for (const file of [CONFIG_PATH, LOCAL_CONFIG_PATH]) {
    const abs = join(root, file);
    if (!existsSync(abs)) {
      continue;
    }

    let raw;

    try {
      raw = parseJsonc(readFileSync(abs, "utf-8"), file);
    } catch (e) {
      if (!(e instanceof ConfigError)) {
        throw e;
      }
      problems.push(...e.problems);
      continue;
    }

    const layer = validateLayer(raw, file);
    problems.push(...layer.problems);
    warnings.push(...layer.warnings);
    unknown.push(...layer.unknown);

    if (isPlainObject(layer.value.path)) {
      objectPathFiles.push(file);
    }
    const value = pathAsArray(layer.value);
    merged = deepMerge(merged, value);
  }

  const config = normalizePaths(merged as unknown as SpecthreadConfig);
  warnings.push(...skipCheckWarnings(config.skipCheck));

  return { config, problems, warnings, unknown, objectPathFiles };
};

/**
 * 기본값 → config.jsonc → config.local.jsonc 순으로 병합한 설정.
 *
 * 쓸 수 없는 값이 하나라도 있으면 `ConfigError` 를 던진다. 경고는 출력만 하고 진행한다.
 */
export const loadConfig = (root: string = process.cwd()): SpecthreadConfig => {
  const { config, problems, warnings } = readConfig(root);

  for (const w of warnings) {
    console.warn(`[specthread] ${w}`);
  }

  if (problems.length > 0) {
    throw new ConfigError(problems);
  }

  return config;
};
