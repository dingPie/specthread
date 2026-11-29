/**
 * 코드 정리 명령 검사 (`specthread/rules.md` §5).
 *
 * 저장소 단위 검사라 파일 범위(skipCheck, 기본 제외)와 관계없다. 지적은 설정 파일에 단다.
 */
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { TidyEntry } from "../config.schema.ts";
import { CODE_EXTENSIONS } from "../constants/ecosystem.ts";
import { CONFIG_PATH, LOCAL_CONFIG_PATH } from "../constants/paths.ts";
import { RULE } from "../constants/rules.ts";
import type { DocIndex, Finding } from "../types.ts";
import { repoFiles } from "../utils/changed-files.ts";
import { missingExecutable } from "../utils/executable.ts";

/** 저장소에 있는 코드 확장자 */
const codeExtensions = (root: string): string[] => {
  const found = new Set<string>();

  for (const file of repoFiles(root)) {
    const ext = extname(file);
    if (CODE_EXTENSIONS.includes(ext)) {
      found.add(ext);
    }
  }

  return [...found].sort();
};

interface ConfigLine {
  file: string;
  line: number;
}

/** 설정 파일에서 이 문자열이 처음 나오는 줄. 못 찾으면 config.jsonc 1행 */
const configLine = (root: string, text: string): ConfigLine => {
  for (const file of [CONFIG_PATH, LOCAL_CONFIG_PATH]) {
    const abs = join(root, file);
    if (!existsSync(abs)) {
      continue;
    }

    const lines = readFileSync(abs, "utf8").split("\n");
    const index = lines.findIndex((line) => line.includes(text));
    if (index >= 0) return { file, line: index + 1 };
  }

  return { file: CONFIG_PATH, line: 1 };
};

const commandsOf = (entry: TidyEntry): string[] => {
  const commands = [entry.all];
  if (entry.changed !== undefined) {
    commands.push(entry.changed);
  }
  
  return commands;
};

const commandFindings = (root: string, tidy: TidyEntry[]): Finding[] => {
  const findings: Finding[] = [];

  for (const entry of tidy) {
    for (const command of commandsOf(entry)) {
      const missing = missingExecutable(root, command);
      if (missing === null) {
        continue;
      }

      const where = configLine(root, JSON.stringify(command));
      findings.push({
        ...where,
        rule: RULE.TOOL.COMMAND_MISSING,
        message: `실행 파일을 찾을 수 없다 - ${missing} (${command})`,
      });
    }
  }

  return findings;
};

export const checkTools = (index: DocIndex): Finding[] => {
  const { root, config } = index;

  if (config.tidy.length > 0) {
    return commandFindings(root, config.tidy);
  }

  const extensions = codeExtensions(root);
  if (extensions.length === 0) return [];

  return [
    {
      file: CONFIG_PATH,
      line: 1,
      rule: RULE.TOOL.UNCONFIGURED,
      message: `코드 파일이 있는데 tidy 명령이 없다 - ${extensions.join(", ")}`,
    },
  ];
};
