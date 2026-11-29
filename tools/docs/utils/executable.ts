/**
 * 명령의 실행 파일이 있는지. `tool/command-missing` 이 쓴다.
 *
 * 명령의 의미는 해석하지 않는다. 맨 앞 실행 파일과, 패키지 매니저의 `run`·`exec` 대상만 본다.
 */
import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";

const PACKAGE_MANAGERS = new Set(["npm", "pnpm", "yarn", "bun"]);
const LOCAL_RUNNERS = new Set(["npx", "pnpx", "bunx"]);

/** 실행 파일 이름에 붙여 볼 확장자. Windows 는 PATHEXT 를 쓴다 */
const pathExtensions = (): string[] => {
  if (process.platform !== "win32") return [""];

  const exts = (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";");
  return ["", ...exts];
};

const onPath = (name: string): boolean => {
  const exts = pathExtensions();

  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    for (const ext of exts) {
      if (existsSync(join(dir, name + ext))) return true;
    }
  }

  return false;
};

const localBin = (root: string, name: string): boolean =>
  existsSync(join(root, "node_modules", ".bin", name));

const hasScript = (root: string, name: string): boolean => {
  const path = join(root, "package.json");
  if (!existsSync(path)) return false;

  try {
    const pkg = JSON.parse(readFileSync(path, "utf8"));
    return typeof pkg.scripts?.[name] === "string";
  } catch {
    return false;
  }
};

/** 환경 변수 대입(`A=1 cmd`)을 뺀 명령 토큰 */
const commandTokens = (command: string): string[] => {
  const tokens = command.trim().split(/\s+/);
  const start = tokens.findIndex((t) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(t));
  if (start < 0) return [];
  return tokens.slice(start);
};

/** 옵션(`-` 로 시작)이 아닌 첫 토큰 */
const firstOperand = (tokens: string[]): string | undefined =>
  tokens.find((t) => !t.startsWith("-"));

/** 패키지 매니저 명령에서 찾을 수 없는 대상. `run` 은 script, `exec`·`bun x` 는 로컬 실행 파일 */
const missingPackageTarget = (root: string, tokens: string[]): string | null => {
  const [manager, sub, target] = tokens;
  if (target === undefined) return null;

  if (sub === "run" && !hasScript(root, target) && !localBin(root, target)) {
    return `${manager} run ${target}`;
  }

  const isExec = sub === "exec" || (manager === "bun" && sub === "x");
  if (isExec && !localBin(root, target)) {
    return target;
  }

  return null;
};

/**
 * 명령에서 찾을 수 없는 실행 파일이나 script. 모두 있으면 null.
 *
 * `pnpm lint` 처럼 하위 명령 없이 쓴 형태는 내장 명령과 구분할 수 없어서 보지 않는다.
 */
export const missingExecutable = (
  root: string,
  command: string,
): string | null => {
  const tokens = commandTokens(command);
  const [first] = tokens;
  if (first === undefined) return null;

  if (first.includes("/")) {
    return existsSync(join(root, first)) ? null : first;
  }
  if (!localBin(root, first) && !onPath(first)) {
    return first;
  }
  if (PACKAGE_MANAGERS.has(first)) {
    return missingPackageTarget(root, tokens);
  }
  if (LOCAL_RUNNERS.has(first)) {
    const target = firstOperand(tokens.slice(1));
    const found =
      target === undefined || localBin(root, target) || onPath(target);
    return found ? null : target;
  }

  return null;
};
