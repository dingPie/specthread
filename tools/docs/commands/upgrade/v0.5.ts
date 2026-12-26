/**
 * 0.5 에서 바뀐 것: 세 도구의 Stop 훅, Codex·Antigravity 스킬과 Claude 스킬 링크, 설정의 `agentTools`.
 *
 * 훅과 스킬은 `update`(`init --force`) 가 직접 바꾼다. 사람이 정할 것은 설정에 남길 도구다.
 */
import { AGENT_TOOL_NAMES } from "../../constants/ecosystem.ts";
import { CONFIG_PATH } from "../../constants/paths.ts";
import { DEFAULT_AGENT_TOOLS } from "../../constants/scaffold.ts";
import { detectAgentTools, formatToolList } from "../agent-tools.ts";
import type { Step, UpgradeContext, VersionUpgrade } from "./context.ts";

/** 설정에 `agentTools` 가 없으면, 감지한 도구로 추가하게 한다 */
const agentToolsSteps = (ctx: UpgradeContext): Step[] => {
  if (ctx.config.agentTools.length > 0) return [];

  const detected = detectAgentTools(ctx.root);
  const tools = detected.length > 0 ? detected : DEFAULT_AGENT_TOOLS;
  const value = formatToolList(tools);

  const step = [
    `\`${CONFIG_PATH}\` 에 \`agentTools\` 가 없어. init 이 갱신할 AI 도구를 설정에 남기도록 \`"agentTools": ${value}\` 를 추가해줘.`,
    `다른 도구도 쓰면 함께 적어줘 (${AGENT_TOOL_NAMES.join(", ")}).`,
  ];

  return [step];
};

export const v0_5: VersionUpgrade = {
  version: "0.5",
  steps: agentToolsSteps,
  staleText: [],
};
