/**
 * 외부 도구와 생태계에 대한 사실. 모든 프로젝트에서 같고, 지원 범위가 넓어지면 항목이 늘어난다.
 *
 * 프로젝트마다 달라야 하는 값은 config 에, specthread 가 정한 약속은 constants 의 다른 파일에 둔다.
 */
import type { TidyEntry } from "../config.schema.ts";

// ---------------------------------------------------------------------------
// 에이전트 도구
// ---------------------------------------------------------------------------

/**
 * 편집 후 훅이 결과를 에이전트에게 돌려주는 방식.
 * - stderr-exit2: 실패를 stderr 와 종료 코드 `HOOK_BLOCK_EXIT` 로 돌려준다
 * - empty-json: 돌려줄 필드가 없다. `{}` 만 출력한다
 */
export type HookReply = "stderr-exit2" | "empty-json";

/** Claude Code·Codex 의 PostToolUse 가 stderr 를 에이전트에게 보여 주는 종료 코드 */
export const HOOK_BLOCK_EXIT = 2;

/** 도구가 AGENTS.md 대신 읽는 지시 파일. 이 파일에 AGENTS.md 를 불러오는 줄을 넣는다 */
export interface InstructionFile {
  path: string;
  importLine: string;
}

/** 편집 후 훅을 설정하는 프로젝트 파일. Claude Code·Codex 는 `hooks` 아래, Antigravity 는 훅 이름 아래에 이벤트를 둔다 */
export interface HookConfig {
  path: string;
  /** PostToolUse 목록까지의 키 */
  eventKeys: string[];
  /** 파일 편집 도구에 맞는 matcher. 세 도구 모두 정규식으로 본다 */
  matcher: string;
  /** 훅을 더한 뒤 사용자에게 알릴 것 */
  notice?: string;
}

export interface AgentTool {
  hookReply: HookReply;
  hook: HookConfig;
  /** 스킬 설치 폴더. 없으면 스킬을 설치하지 않는다 */
  skillsDir?: string;
  /** 없으면 AGENTS.md 를 직접 읽는다 */
  instructionFile?: InstructionFile;
}

export type AgentToolName = "claude" | "codex" | "antigravity";

/** 지원하는 에이전트 도구. `init --tools` 와 `tidy --hook` 이 이 목록을 함께 쓴다 */
export const AGENT_TOOLS: Record<AgentToolName, AgentTool> = {
  claude: {
    hookReply: "stderr-exit2",
    hook: {
      path: ".claude/settings.json",
      eventKeys: ["hooks", "PostToolUse"],
      matcher: "Edit|Write|MultiEdit",
    },
    skillsDir: ".claude/skills",
    instructionFile: { path: "CLAUDE.md", importLine: "@AGENTS.md" },
  },
  codex: {
    hookReply: "stderr-exit2",
    hook: {
      path: ".codex/hooks.json",
      eventKeys: ["hooks", "PostToolUse"],
      matcher: "apply_patch|Edit|Write",
      notice: "Codex 는 이 훅을 /hooks 에서 검토하고 신뢰해야 실행한다",
    },
  },
  antigravity: {
    hookReply: "empty-json",
    hook: {
      path: ".agents/hooks.json",
      eventKeys: ["specthread-tidy", "PostToolUse"],
      matcher: "write_to_file|replace_file_content|multi_replace_file_content",
      notice:
        "Antigravity 는 훅 결과를 에이전트에게 돌려주지 못한다. 린트 실패는 AGENTS.md 지시로 확인한다",
    },
  },
};

export const AGENT_TOOL_NAMES = Object.keys(AGENT_TOOLS) as AgentToolName[];

export const isAgentToolName = (name: string): name is AgentToolName =>
  Object.hasOwn(AGENT_TOOLS, name);

// ---------------------------------------------------------------------------
// 확장자
// ---------------------------------------------------------------------------

/** 프로그래밍 언어 확장자. 저장소에 코드가 있는지 판단한다 */
export const CODE_EXTENSIONS: readonly string[] = [
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".vue",
  ".svelte",
  ".py",
  ".java",
  ".kt",
  ".kts",
  ".scala",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".cs",
  ".go",
  ".rs",
  ".swift",
  ".php",
  ".rb",
  ".dart",
  ".lua",
];

/** 코드는 아니지만 마커를 넣을 수 있는 형식. 코드 판정에는 쓰지 않는다 */
export const MARKABLE_EXTENSIONS: readonly string[] = [
  ".sh",
  ".json",
  ".jsonc",
  ".yaml",
  ".yml",
  ".toml",
  ".xml",
  ".html",
  ".css",
  ".scss",
  ".sql",
  ".graphql",
];

/** 주석을 쓸 수 없는 형식. 마커를 `"_pending"` 키로 적는다 */
export const UNCOMMENTABLE_EXTENSIONS: readonly string[] = [".json"];

// ---------------------------------------------------------------------------
// 폴더
// ---------------------------------------------------------------------------

/** 폴더를 읽을 때 항상 건너뛰는 폴더. 숨김 항목(`.` 으로 시작)도 건너뛴다 */
export const SKIP_DIRS: readonly string[] = ["node_modules"];

/** 코드 판정에서 더 건너뛰는 빌드 결과물·의존성 폴더. git 저장소가 아닐 때만 쓴다 */
export const BUILD_OUTPUT_DIRS: readonly string[] = [
  "dist",
  "build",
  "target",
  "vendor",
  "coverage",
];

// ---------------------------------------------------------------------------
// 패키지 매니저
// ---------------------------------------------------------------------------

/** 하위 명령의 대상(`run` 의 script, `exec` 의 실행 파일)을 확인할 패키지 매니저 */
export const PACKAGE_MANAGERS: readonly string[] = ["npm", "pnpm", "yarn", "bun"];

/** 로컬에 설치된 실행 파일을 실행하는 명령 */
export const LOCAL_RUNNERS: readonly string[] = ["npx", "pnpx", "bunx"];

export interface Lockfile {
  file: string;
  manager: string;
}

/** 패키지 매니저를 정하는 lockfile. 앞에 있는 것이 우선한다 */
export const LOCKFILES: readonly Lockfile[] = [
  { file: "pnpm-lock.yaml", manager: "pnpm" },
  { file: "yarn.lock", manager: "yarn" },
  { file: "bun.lock", manager: "bun" },
  { file: "bun.lockb", manager: "bun" },
  { file: "package-lock.json", manager: "npm" },
];

// ---------------------------------------------------------------------------
// 저장소의 실행 진입점 (`tidy` 후보)
// ---------------------------------------------------------------------------

/** tidy 후보로 보는 script·target 이름. 포맷을 린트보다 먼저 실행한다 */
export const FORMAT_TASKS: readonly string[] = ["format", "fmt"];
export const LINT_TASKS: readonly string[] = ["lint"];

export interface TaskFile {
  file: string;
  /** target 을 실행하는 명령 */
  runner: string;
}

/** 이름으로 작업을 실행하는 파일. 그 안의 target·recipe 이름을 `tidy` 후보로 본다 */
export const TASK_FILES: readonly TaskFile[] = [
  { file: "Makefile", runner: "make" },
  { file: "justfile", runner: "just" },
];

export interface Runner {
  /** 감지하는 설정 파일. 하나라도 있으면 후보로 본다 */
  configs: readonly string[];
  entry: TidyEntry;
}

/**
 * 여러 언어를 함께 실행하는 러너. 파일 목록을 끝에 붙여 받는 러너만 `changed` 를 둔다.
 * lefthook 은 파일마다 `--file` 을 반복해야 해서 전체 검사만 쓴다.
 */
export const RUNNERS: readonly Runner[] = [
  {
    configs: [".pre-commit-config.yaml"],
    entry: { all: "pre-commit run --all-files", changed: "pre-commit run --files" },
  },
  {
    configs: ["lefthook.yml", "lefthook.yaml", ".lefthook.yml", ".lefthook.yaml"],
    entry: { all: "lefthook run pre-commit --all-files" },
  },
];
