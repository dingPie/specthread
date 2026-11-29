/**
 * 코드 정리 진입점. `specthread tidy [--all] [--hook <도구>] [파일...]`
 */
import { existsSync, statSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import {
  AGENT_TOOL_NAMES,
  AGENT_TOOLS,
  HOOK_BLOCK_EXIT,
  isAgentToolName,
  type AgentToolName,
} from "../constants/ecosystem.ts";
import { EXIT } from "../constants/exit.ts";
import { CONFIG_PATH } from "../constants/paths.ts";
import { formatTidy, runTidy, type TidyResult } from "../run-tidy.ts";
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

const isFile = (path: string): boolean =>
  existsSync(path) && statSync(path).isFile();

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
      paths.push(relative(root, abs).split(sep).join("/"));
    }
  }

  return paths;
};

/** 훅이 결과를 돌려줄 필드가 없는 도구인지. AGENTS.md 지시가 대신한다 */
const repliesEmpty = (hook: AgentToolName | null): boolean =>
  hook !== null && AGENT_TOOLS[hook].hookReply === "empty-json";

const reply = (result: TidyResult, hook: AgentToolName | null): number => {
  const text = formatTidy(result);

  if (hook === null) {
    console.log(text);
    return result.ok ? EXIT.OK : EXIT.FINDINGS;
  }
  if (repliesEmpty(hook)) {
    console.log("{}");
    return EXIT.OK;
  }
  if (result.ok) return EXIT.OK;

  console.error(text);
  return HOOK_BLOCK_EXIT;
};

const args = parseArgs(process.argv.slice(3));
const { root, config } = openProject();

if (config.tidy.length === 0) {
  if (repliesEmpty(args.hook)) {
    console.log("{}");
  } else if (args.hook === null) {
    const guide = `${CONFIG_PATH} 의 tidy 에 저장소의 린터·포매터 실행 명령을 적는다`;
    console.log(`[specthread] tidy 명령이 없다. ${guide}`);
  }
  process.exit(EXIT.OK);
}

const files = toRootPaths(root, args.files);
const result = runTidy({ root, entries: config.tidy, all: args.all, files });

process.exit(reply(result, args.hook));
