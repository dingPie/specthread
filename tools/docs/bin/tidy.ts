/**
 * 코드 정리 진입점. `specthread tidy [--all] [--hook <도구>] [파일...]`
 */
import { existsSync, statSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { CONFIG_PATH } from "../constants/paths.ts";
import { EXIT } from "../constants/exit.ts";
import { formatTidy, runTidy, type TidyResult } from "../run-tidy.ts";
import { openProject } from "./open-project.ts";

/** 훅을 설치하는 에이전트 도구. 결과를 돌려주는 방식이 도구마다 다르다 */
const HOOK_TOOLS = new Set(["claude", "codex", "antigravity"]);

/** Claude Code·Codex 의 PostToolUse 는 종료 코드 2 의 stderr 를 에이전트에게 보여 준다 */
const HOOK_BLOCK = 2;

interface Args {
  all: boolean;
  hook: string | null;
  files: string[];
}

const fail = (message: string): never => {
  console.error(`[specthread] ${message}`);
  process.exit(EXIT.FAILURE);
};

const parseArgs = (argv: string[]): Args => {
  const args: Args = { all: false, hook: null, files: [] };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === "--all") {
      args.all = true;
    } else if (arg === "--hook") {
      args.hook = argv[i + 1] ?? fail("--hook 뒤에 도구 이름이 필요하다");
      i++;
    } else if (arg.startsWith("-")) {
      fail(`알 수 없는 옵션 ${arg}`);
    } else {
      args.files.push(arg);
    }
  }

  if (args.hook !== null && !HOOK_TOOLS.has(args.hook)) {
    fail(`--hook 은 ${[...HOOK_TOOLS].join(", ")} 중 하나다`);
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

const reply = (result: TidyResult, hook: string | null): number => {
  const text = formatTidy(result);

  if (hook === "antigravity") {
    // 편집 후 훅이 결과를 돌려줄 필드가 없다. AGENTS.md 지시가 대신한다
    console.log("{}");
    return EXIT.OK;
  }
  if (hook !== null && result.ok) return EXIT.OK;
  if (hook !== null) {
    console.error(text);
    return HOOK_BLOCK;
  }

  console.log(text);
  return result.ok ? EXIT.OK : EXIT.FINDINGS;
};

const args = parseArgs(process.argv.slice(3));
const { root, config } = openProject();

if (config.tidy.length === 0) {
  if (args.hook === "antigravity") {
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
