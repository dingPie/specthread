/**
 * init 이 다룰 AI 도구를 정한다. 인자, 설정의 `agentTools`, 프로젝트 감지, 기본값(claude) 순이다.
 *
 * 감지는 설정에 기록이 없는 프로젝트(0.4 이전)를 위한 것이다. `.agents/skills/` 는 여러 도구가
 * 함께 읽어서 어느 도구를 골랐는지 알려 주지 않으므로 감지에 쓰지 않는다.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  AGENT_TOOL_NAMES,
  AGENT_TOOLS,
  SHARED_SKILLS_DIR,
  SKILL_FILE,
  isAgentToolName,
  type AgentToolName,
} from "../constants/ecosystem.ts";
import { DEFAULT_AGENT_TOOLS, SKILLS } from "../constants/scaffold.ts";
import { hasTidyHook } from "./hooks.ts";

export type ToolSource = "args" | "config" | "detected" | "default";

export interface ResolvedTools {
  tools: AgentToolName[];
  source: ToolSource;
}

/** 설정에 적는 모양. 예: `["claude", "codex"]` */
export const formatToolList = (tools: readonly string[]): string => {
  const quoted = tools.map((tool) => `"${tool}"`);

  return `[${quoted.join(", ")}]`;
};

/** `--tools` 의 도구. 인자가 없으면 null. 모르는 이름은 알리고 건너뛴다 */
const parseToolsArg = (args: string[]): AgentToolName[] | null => {
  const flagIndex = args.indexOf("--tools");
  if (flagIndex === -1 || flagIndex + 1 >= args.length) return null;

  const value = args[flagIndex + 1];
  const tools: AgentToolName[] = [];

  for (const part of value.split(",")) {
    const trimmed = part.trim();
    const name = trimmed.toLowerCase();

    if (isAgentToolName(name)) {
      tools.push(name);
      continue;
    }

    const known = AGENT_TOOL_NAMES.join(", ");
    console.log(`  --tools ${name}: 지원하지 않는 도구. 건너뜀 (${known})`);
  }

  return tools;
};

const hasInstructionImport = (cwd: string, tool: AgentToolName): boolean => {
  const file = AGENT_TOOLS[tool].instructionFile;
  if (file === undefined) return false;

  const path = join(cwd, file.path);
  if (!existsSync(path)) return false;

  const content = readFileSync(path, "utf8");

  return content.includes(file.importLine);
};

/** 그 도구만 읽는 스킬 폴더에 패키지 스킬이 있는지 */
const hasOwnSkills = (cwd: string, tool: AgentToolName): boolean => {
  const dir = AGENT_TOOLS[tool].skillsDir;
  if (dir === undefined || dir === SHARED_SKILLS_DIR) return false;

  for (const skill of SKILLS) {
    const path = join(cwd, dir, skill, SKILL_FILE);
    if (existsSync(path)) return true;
  }

  return false;
};

const isInstalled = (cwd: string, tool: AgentToolName): boolean =>
  hasTidyHook(cwd, tool) ||
  hasInstructionImport(cwd, tool) ||
  hasOwnSkills(cwd, tool);

/** 프로젝트에 설치된 파일로 도구를 감지한다 */
export const detectAgentTools = (cwd: string): AgentToolName[] =>
  AGENT_TOOL_NAMES.filter((tool) => isInstalled(cwd, tool));

interface ResolveInput {
  args: string[];
  cwd: string;
  /** 설정의 `agentTools`. 비어 있으면 기록이 없는 것이다 */
  recorded: AgentToolName[];
}

export const resolveAgentTools = ({
  args,
  cwd,
  recorded,
}: ResolveInput): ResolvedTools => {
  const fromArgs = parseToolsArg(args);
  if (fromArgs !== null) return { tools: fromArgs, source: "args" };
  if (recorded.length > 0) return { tools: recorded, source: "config" };

  const detected = detectAgentTools(cwd);
  if (detected.length > 0) return { tools: detected, source: "detected" };

  return { tools: [...DEFAULT_AGENT_TOOLS], source: "default" };
};
