/**
 * 코드 정리 진입점. `specthread tidy [--all] [--hook <도구>] [파일...]`
 *
 * 편집 후 훅과 Stop 훅은 같은 명령으로 부른다. 어느 이벤트인지는 훅 입력(stdin)에서 읽는다.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  AGENT_TOOL_NAMES,
  AGENT_TOOLS,
  HOOK_BLOCK_EXIT,
  isAgentToolName,
  type AgentToolName,
} from "../constants/ecosystem.ts";
import { EXIT } from "../constants/exit.ts";
import { CONFIG_PATH } from "../constants/paths.ts";
import {
  formatTidy,
  recordPass,
  runTidy,
  unchangedSincePass,
} from "../run-tidy.ts";
import { isFile } from "../utils/fs.ts";
import { toRootPath } from "../utils/path-match.ts";
import { isPlainObject } from "../utils/type-guards.ts";
import { openProject } from "./open-project.ts";

interface Args {
  all: boolean;
  hook: AgentToolName | null;
  files: string[];
}

const fail = (message: string): never => {
  console.error(`[specthread] ${message}`);
  process.exit(EXIT.FAILURE);
};

const parseHook = (name: string | undefined): AgentToolName => {
  if (name !== undefined && isAgentToolName(name)) return name;
  return fail(`--hook 은 ${AGENT_TOOL_NAMES.join(", ")} 중 하나다`);
};

const parseArgs = (argv: string[]): Args => {
  const args: Args = { all: false, hook: null, files: [] };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === "--all") {
      args.all = true;
    } else if (arg === "--hook") {
      args.hook = parseHook(argv[i + 1]);
      i++;
    } else if (arg.startsWith("-")) {
      fail(`알 수 없는 옵션 ${arg}`);
    } else {
      args.files.push(arg);
    }
  }

  return args;
};

/**
 * 인자로 받은 파일을 루트 기준 경로로 바꾼다. 없는 파일은 뺀다.
 * 인자가 없으면 null 이고, 실행은 git 변경 파일을 쓴다.
 */
const toRootPaths = (root: string, files: string[]): string[] | null => {
  if (files.length === 0) return null;

  const paths: string[] = [];

  for (const file of files) {
    const abs = resolve(file);
    if (isFile(abs)) {
      paths.push(toRootPath(root, abs));
    }
  }

  return paths;
};

/** 훅 입력에서 읽은 것 */
interface HookInput {
  stop: boolean;
  /** 이 응답에서 Stop 훅으로 이미 한 번 더 진행했는지 */
  continued: boolean;
}

/** 입력을 읽지 못하면 편집 후 훅으로 보고, Stop 이더라도 다시 진행시키지 않는다 */
const UNREADABLE: HookInput = { stop: false, continued: true };

/** Stop 훅으로 이미 한 번 더 진행했는지. Claude Code·Codex 는 플래그, Antigravity 는 이어 간 횟수를 준다 */
const isContinued = (raw: Record<string, unknown>): boolean => {
  if (raw.stop_hook_active === true) return true;

  const count = raw.executionNum;

  return typeof count === "number" && count >= 1;
};

/** 이벤트 이름. Claude Code·Codex 는 hook_event_name, Antigravity 는 hookEventName 이다 */
const eventNameOf = (raw: Record<string, unknown>): unknown =>
  raw.hook_event_name ?? raw.hookEventName;

/** 훅 입력(stdin 의 JSON)에서 이벤트와 진행 여부를 읽는다 */
const readHookInput = (): HookInput => {
  if (process.stdin.isTTY) return UNREADABLE;

  let raw: unknown;

  try {
    const text = readFileSync(0, "utf8");
    raw = JSON.parse(text);
  } catch {
    return UNREADABLE;
  }
  if (!isPlainObject(raw)) return UNREADABLE;

  const stop = eventNameOf(raw) === "Stop";
  const continued = isContinued(raw);

  return { stop, continued };
};

/** 훅에 돌려줄 응답 */
interface HookResponse {
  stdout: string;
  stderr: string;
  exit: number;
}

/** 실패를 알릴 때 붙이는 머리말. 편집이 적용되었다고 적어, 실패를 편집 거부로 읽지 않게 한다 */
const FAILURE_HEADER =
  "specthread tidy 가 실패했다. 편집은 적용되었고, 아래 위반이 남아 있다.";

const EMPTY_JSON: HookResponse = { stdout: "{}", stderr: "", exit: EXIT.OK };

const passResponse = (hook: AgentToolName, input: HookInput): HookResponse => {
  if (input.stop) return EMPTY_JSON;
  if (AGENT_TOOLS[hook].postEditReply === "none") return EMPTY_JSON;

  return { stdout: "", stderr: "", exit: EXIT.OK };
};

interface FailureInput {
  hook: AgentToolName;
  input: HookInput;
  text: string;
}

/** Stop 은 한 응답에서 한 번만 에이전트를 더 진행시킨다. 그래도 실패하면 그대로 끝낸다 */
const stopFailure = ({ hook, input, text }: FailureInput): HookResponse => {
  if (input.continued) return EMPTY_JSON;

  const reply = {
    decision: AGENT_TOOLS[hook].stopDecision,
    reason: `${FAILURE_HEADER}\n${text}`,
  };
  const stdout = JSON.stringify(reply);

  return { stdout, stderr: "", exit: EXIT.OK };
};

const postEditFailure = ({ hook, text }: FailureInput): HookResponse => {
  const mode = AGENT_TOOLS[hook].postEditReply;

  if (mode === "stderr-exit2") {
    return { stdout: "", stderr: text, exit: HOOK_BLOCK_EXIT };
  }
  if (mode === "none") return EMPTY_JSON;

  const reply = {
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: `${FAILURE_HEADER}\n${text}`,
    },
  };
  const stdout = JSON.stringify(reply);

  return { stdout, stderr: "", exit: EXIT.OK };
};

const send = (response: HookResponse): never => {
  if (response.stdout !== "") {
    console.log(response.stdout);
  }
  if (response.stderr !== "") {
    console.error(response.stderr);
  }
  process.exit(response.exit);
};

const args = parseArgs(process.argv.slice(3));
const { root, config } = openProject();
const files = toRootPaths(root, args.files);
const entries = config.tidy;
const noCommands = entries.length === 0;

// 훅 없이 직접 실행하면 항상 명령을 실행하고 결과를 그대로 출력한다
if (args.hook === null && noCommands) {
  const guide = `${CONFIG_PATH} 의 tidy 에 저장소의 린터·포매터 실행 명령을 적는다`;
  console.log(`[specthread] tidy 명령이 없다. ${guide}`);
  process.exit(EXIT.OK);
}
if (args.hook === null) {
  const manual = runTidy({ root, entries, all: args.all, files });
  console.log(formatTidy(manual));
  process.exit(manual.ok ? EXIT.OK : EXIT.FINDINGS);
}

const hook = args.hook;
const input = readHookInput();
const pass = passResponse(hook, input);
// 파일을 지정한 실행은 일부만 본 결과라 통과 상태로 쓰지 않는다
const wholeRun = files === null;

if (noCommands) {
  send(pass);
}
if (wholeRun && unchangedSincePass(root, entries)) {
  send(pass);
}

const result = runTidy({ root, entries, all: args.all, files });

if (result.ok && wholeRun) {
  recordPass(root, entries);
}
if (result.ok) {
  send(pass);
}

const failure = { hook, input, text: formatTidy(result) };
const response = input.stop ? stopFailure(failure) : postEditFailure(failure);
send(response);
