/**
 * 패키지가 사용자 저장소에 설치하는 것. init 이 설치하고, 업데이트 감지는 이 값을 현재 값으로 본다.
 */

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
  "convention-check",
];

/** 편집 후 훅이 실행하는 명령. 이미 설치되었는지는 `TIDY_HOOK_MARK` 로 본다 */
export const tidyHookCommand = (tool: string): string =>
  `npx specthread tidy --hook ${tool}`;

/** 사용자가 명령을 고쳐 써도(`pnpm exec` 등) 설치된 것으로 보는 부분 */
export const TIDY_HOOK_MARK = "specthread tidy";
