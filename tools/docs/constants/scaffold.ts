/**
 * 패키지가 사용자 저장소에 설치하는 것. init 이 설치하고, 업데이트 감지는 이 값을 현재 값으로 본다.
 */
import type { AgentToolName } from "./ecosystem.ts";

/** AGENTS.md 안에서 패키지가 관리하는 구간의 표식. 이 사이만 갱신한다 */
export const AGENTS_SECTION = {
  START: "<!-- specthread:start -->",
  END: "<!-- specthread:end -->",
} as const;

/** scaffold 안 스킬 원본 폴더. 스킬마다 `<이름>/SKILL.md` 를 두고, 도구마다 설치 폴더로 복사한다 */
export const SCAFFOLD_SKILLS_DIR = "skills";

/** 패키지가 설치하는 스킬 */
export const SKILLS: readonly string[] = [
  "plan-open",
  "plan-run",
  "plan-close",
  "decision-interview",
  "convention-check",
];

/** 편집 후 훅과 Stop 훅이 실행하는 명령. 이벤트는 tidy 가 훅 입력에서 읽는다 */
export const tidyHookCommand = (tool: string): string =>
  `npx specthread tidy --hook ${tool}`;

/** 사용자가 명령을 고쳐 써도(`pnpm exec` 등) specthread 훅으로 알아보는 부분 */
export const TIDY_HOOK_MARK = "specthread tidy";

/** 설정에 기록도 없고 설치된 파일로도 알 수 없을 때 init 이 다루는 AI 도구 */
export const DEFAULT_AGENT_TOOLS: readonly AgentToolName[] = ["claude"];
