import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readConfig } from "../config-loader.ts";
import { DEFAULT_CONFIG } from "../config.schema.ts";
import { EXIT } from "../constants/exit.ts";
import {
  CONFIG_PATH,
  LOCAL_CONFIG_PATH,
  PENDING_PATH,
  PROJECT_PATH,
  RULES_PATH,
  SPECTHREAD_DIR,
  TEMPLATES_DIR,
} from "../constants/paths.ts";
import {
  AGENT_TOOLS,
  SKILL_FILE,
  type AgentToolName,
  type InstructionFile,
} from "../constants/ecosystem.ts";
import {
  AGENTS_SECTION,
  SCAFFOLD_SKILLS_DIR,
  SKILLS,
} from "../constants/scaffold.ts";
import {
  formatToolList,
  resolveAgentTools,
  type ToolSource,
} from "./agent-tools.ts";
import { renderConfig } from "./config-template.ts";
import { installTidyHook, type HookStatus } from "./hooks.ts";
import { linkSkill, skillLayout, type LinkStatus } from "./skills.ts";
import { describeCandidate, tidyCandidates } from "../tidy-detect.ts";
import {
  renderUpgradePrompt,
  versionSteps,
  type AgentsStatus,
  type UpgradeContext,
} from "./upgrade/index.ts";
import { isLegacyAgents } from "./upgrade/v0.2.ts";
import { readJsonObject } from "../utils/fs.ts";
import { findRoot } from "../utils/root.ts";

/** 패키지 루트. scaffold 폴더가 있는 곳을 dist/commands, dist, tools/docs/commands (소스에서 실행) 순으로 찾는다 */
const packageRoot = (): string => {
  const thisFile = fileURLToPath(import.meta.url);
  const thisDir = dirname(thisFile);
  const candidates = [
    join(thisDir, "..", ".."),
    join(thisDir, ".."),
    join(thisDir, "..", "..", ".."),
  ];

  for (const dir of candidates) {
    const scaffold = join(dir, "scaffold");
    if (existsSync(scaffold)) return dir;
  }
  throw new Error("scaffold 디렉터리를 찾을 수 없다");
};

const scaffoldDir = (): string => join(packageRoot(), "scaffold");

type WriteStatus = "created" | "overwritten" | "unchanged" | "skipped" | "kept";

/**
 * 파일 소유. 패키지 파일은 `--force` 면 새 버전으로 바꾸고, 사용자 파일은 `--force` 여도
 * 있으면 건드리지 않는다. 사용자 파일은 처음에 틀만 주고 그 뒤로는 프로젝트 데이터다.
 */
type Owner = "package" | "user";

/** scaffold 에서 프로젝트로 복사할 파일 하나 */
interface ScaffoldFile {
  /** scaffold 안 원본의 절대 경로 */
  src: string;
  /** 프로젝트 루트 기준 대상 경로 */
  dest: string;
  owner: Owner;
}

/** 프로젝트에 쓸 파일 하나 */
interface WriteInput {
  /** 대상의 절대 경로 */
  dest: string;
  content: string;
  force: boolean;
  owner: Owner;
}

const putFile = ({ dest, content, force, owner }: WriteInput): WriteStatus => {
  const existed = existsSync(dest);
  if (existed && owner === "user") return force ? "kept" : "skipped";
  if (existed && !force) return "skipped";
  if (existed && readFileSync(dest, "utf8") === content) return "unchanged";

  const dir = dirname(dest);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(dest, content, "utf8");
  return existed ? "overwritten" : "created";
};

/** scaffold 원본을 읽어 쓴다. `dest` 는 절대 경로다 */
interface CopyInput extends Omit<WriteInput, "content"> {
  /** scaffold 안 원본의 절대 경로 */
  src: string;
}

const copyFile = ({ src, ...rest }: CopyInput): WriteStatus =>
  putFile({ ...rest, content: readFileSync(src, "utf8") });

/** 표식으로 감싼 specthread 섹션. 표식 사이만 패키지가 갱신한다 */
const wrapSection = (section: string): string =>
  `${AGENTS_SECTION.START}\n${section}\n${AGENTS_SECTION.END}`;

/** AGENTS.md 의 specthread 섹션을 맞춘다 */
const ensureAgentsMd = (cwd: string, scaffold: string): AgentsStatus => {
  const dest = join(cwd, "AGENTS.md");
  const section = readFileSync(join(scaffold, "AGENTS.md"), "utf8");

  if (!existsSync(dest)) {
    writeFileSync(dest, `${wrapSection(section)}\n`, "utf8");
    console.log("  AGENTS.md 생성");
    return "written";
  }

  const content = readFileSync(dest, "utf8");
  const start = content.indexOf(AGENTS_SECTION.START);
  if (start >= 0) {
    const end = content.indexOf(AGENTS_SECTION.END, start);
    // 끝 표식이 없으면 섹션이 어디서 끝나는지 알 수 없다. 추측해서 바꾸면 사용자 내용을 지운다
    if (end < 0) {
      console.log(`  AGENTS.md ${AGENTS_SECTION.END} 표식 없음. 건드리지 않음`);
      return "broken";
    }
    const after = content.slice(end + AGENTS_SECTION.END.length);
    writeFileSync(
      dest,
      `${content.slice(0, start)}${wrapSection(section)}${after}`,
      "utf8",
    );
    console.log("  AGENTS.md specthread 섹션 갱신");
    return "written";
  }

  // 0.1 이 표식 없이 만든 파일은 건드리지 않는다. 판별 기준은 upgrade/v0.2.ts 가 갖는다
  if (isLegacyAgents(content)) {
    console.log("  AGENTS.md 이전 버전 형식 (구분 표식 없음). 건드리지 않음");
    return "legacy";
  }

  writeFileSync(
    dest,
    `${content.trimEnd()}\n\n${wrapSection(section)}\n`,
    "utf8",
  );
  console.log("  AGENTS.md specthread 섹션 삽입");
  return "written";
};

/** 도구의 지시 파일이 AGENTS.md 를 불러오게 한다 */
const ensureInstructionFile = (cwd: string, file: InstructionFile): void => {
  const dest = join(cwd, file.path);

  if (!existsSync(dest)) {
    writeFileSync(dest, `${file.importLine}\n`, "utf8");
    console.log(`  ${file.path} 생성`);
    return;
  }

  const content = readFileSync(dest, "utf8");
  if (content.includes(file.importLine)) {
    console.log(`  ${file.path} 이미 ${file.importLine} 참조 포함`);
    return;
  }

  writeFileSync(dest, `${content.trimEnd()}\n\n${file.importLine}\n`, "utf8");
  console.log(`  ${file.path} ${file.importLine} 추가`);
};

const HOOK_LABEL: Record<HookStatus, string> = {
  added: "tidy 훅 추가",
  updated: "tidy 훅 갱신",
  unchanged: "tidy 훅 변경 없음",
  custom: "고쳐 쓴 specthread tidy 훅이 있음. 건너뜀",
  invalid: "JSON 객체로 읽지 못함. 건너뜀",
};

/** 편집 후 훅과 Stop 훅에 tidy 를 두고 결과를 알린다 */
const addTidyHook = (cwd: string, tool: AgentToolName): void => {
  const { hook } = AGENT_TOOLS[tool];
  const status = installTidyHook(cwd, tool);
  const changed = status === "added" || status === "updated";

  console.log(`  ${hook.path} ${HOOK_LABEL[status]}`);
  if (changed && hook.notice !== undefined) {
    console.log(`    ${hook.notice}`);
  }
};

/** 개인 설정이 커밋되지 않게 한다. 이미 적혀 있으면 건드리지 않는다 */
const ensureGitignore = (cwd: string): void => {
  const dest = join(cwd, ".gitignore");

  if (!existsSync(dest)) {
    writeFileSync(dest, `${LOCAL_CONFIG_PATH}\n`, "utf8");
    console.log("  .gitignore 생성");
    return;
  }

  const content = readFileSync(dest, "utf8");
  if (content.split(/\r?\n/).some((l) => l.trim() === LOCAL_CONFIG_PATH)) {
    console.log(`  .gitignore 이미 ${LOCAL_CONFIG_PATH} 포함`);
    return;
  }

  writeFileSync(
    dest,
    `${content.trimEnd()}\n\n# specthread 개인 설정\n${LOCAL_CONFIG_PATH}\n`,
    "utf8",
  );
  console.log(`  .gitignore ${LOCAL_CONFIG_PATH} 추가`);
};

/** 업데이트 프롬프트 구분선. 사용자가 이 사이를 복사해 AI 에 전달한다 */
const PROMPT_START =
  "── 업데이트 프롬프트: 아래를 AI 에게 그대로 전달한다 ──────────────";
const PROMPT_END =
  "──────────────────────────────────────────────────────────────";

const SOURCE_LABEL: Record<ToolSource, string> = {
  args: "--tools",
  config: "설정의 agentTools",
  detected: "프로젝트에서 감지",
  default: "기본값",
};

/** 순서와 관계없이 비교하기 위한 값 */
const toolKey = (tools: AgentToolName[]): string => {
  const sorted = [...tools].sort();
  return sorted.join(",");
};

const sameTools = (left: AgentToolName[], right: AgentToolName[]): boolean =>
  toolKey(left) === toolKey(right);

/**
 * 새로 만드는 config.jsonc. 고른 AI 도구를 적고, 저장소에서 찾은 tidy 후보가 하나면 값으로,
 * 여럿이면 주석으로 넣는다.
 */
const initialConfig = (cwd: string, tools: AgentToolName[]): string => {
  const candidates = tidyCandidates(cwd);
  const base = { ...DEFAULT_CONFIG, agentTools: tools };

  for (const candidate of candidates) {
    console.log(`  tidy 후보: ${describeCandidate(candidate)}`);
  }
  if (candidates.length === 1) {
    return renderConfig({ ...base, tidy: candidates[0].entries });
  }

  return renderConfig(base, candidates);
};

/** 링크 대신 실제 폴더로 남는 경우. 그 폴더의 사본도 원본과 같게 맞춘다 */
const KEEPS_FOLDER: readonly LinkStatus[] = [
  "copy",
  "needs-force",
  "has-extra",
];

const LINK_LABEL: Record<Exclude<LinkStatus, "copy">, string> = {
  linked: "링크 생성",
  unchanged: "링크 변경 없음",
  replaced: "실제 폴더를 링크로 바꿈",
  "needs-force": "실제 폴더. specthread update 로 링크로 바꾼다",
  "has-extra": "SKILL.md 외 파일이 있어 실제 폴더로 둠",
  foreign: "다른 곳을 가리키는 링크나 파일. 건너뜀",
};

interface SkillInstall {
  cwd: string;
  scaffold: string;
  /** 고른 도구의 스킬 폴더 */
  dirs: string[];
  force: boolean;
  put: (file: ScaffoldFile) => void;
}

/** 스킬 원본을 한 폴더에 두고, 다른 도구의 폴더에는 원본을 가리키는 링크를 둔다 */
const installSkills = ({
  cwd,
  scaffold,
  dirs,
  force,
  put,
}: SkillInstall): void => {
  const layout = skillLayout(dirs);
  if (layout === null) return;

  for (const skill of SKILLS) {
    const src = join(scaffold, SCAFFOLD_SKILLS_DIR, skill, SKILL_FILE);
    const target = `${layout.source}/${skill}`;
    put({ src, dest: `${target}/${SKILL_FILE}`, owner: "package" });

    for (const dir of layout.links) {
      const link = `${dir}/${skill}`;
      const status = linkSkill({ cwd, link, target, force });

      if (KEEPS_FOLDER.includes(status)) {
        put({ src, dest: `${link}/${SKILL_FILE}`, owner: "package" });
      }
      if (status !== "copy") {
        console.log(`  ${link} ${LINK_LABEL[status]}`);
      }
    }
  }
};

const STATUS_LABEL = {
  created: "생성",
  overwritten: "덮어씀",
  unchanged: "변경 없음",
  skipped: "이미 존재. 건너뜀",
  kept: "사용자 파일. 건너뜀",
} as const;

/** init 과 update 가 함께 쓰는 설치 과정의 입력 */
interface InstallInput {
  cwd: string;
  args: string[];
  /** 패키지 파일을 새 버전으로 덮어쓰고 업데이트 프롬프트를 출력한다 */
  force: boolean;
  /** 출력 첫 줄 */
  title: string;
}

const install = ({ cwd, args, force, title }: InstallInput): void => {
  const scaffold = scaffoldDir();
  console.log(`${title}\n`);

  const { config: current } = readConfig(cwd);
  const recorded = current.agentTools;
  const { tools, source } = resolveAgentTools({ args, cwd, recorded });
  const toolNames = tools.length > 0 ? tools.join(", ") : "없음";
  console.log(`  AI 도구: ${toolNames} (${SOURCE_LABEL[source]})`);

  const stDir = join(cwd, SPECTHREAD_DIR);
  if (existsSync(stDir)) {
    console.log(`  ${SPECTHREAD_DIR}/ 이미 존재 - 기존 설정 유지`);
  } else {
    mkdirSync(stDir, { recursive: true });
    console.log(`  ${SPECTHREAD_DIR}/ 생성`);
  }

  const configStatus = putFile({
    dest: join(cwd, CONFIG_PATH),
    content: initialConfig(cwd, tools),
    force,
    owner: "user",
  });
  console.log(`  ${CONFIG_PATH} ${STATUS_LABEL[configStatus]}`);

  // 설정은 사용자 파일이라 고치지 않고 알린다. 기록이 없는 프로젝트는 업데이트 프롬프트가 안내한다
  const differs = recorded.length > 0 && !sameTools(recorded, tools);
  if (source === "args" && differs) {
    const recordedList = formatToolList(recorded);
    const toolsList = formatToolList(tools);
    console.log(
      `    agentTools 가 ${recordedList} 다. 다음 init 에도 쓰려면 ${toolsList} 로 고친다`,
    );
  }

  // 내용이 바뀐 패키지 파일. 업데이트 프롬프트가 사용자 수정분 확인을 요청한다
  const overwritten: string[] = [];
  const put = ({ src, dest, owner }: ScaffoldFile) => {
    const status = copyFile({ src, dest: join(cwd, dest), force, owner });
    if (status === "overwritten") {
      overwritten.push(dest);
    }
    console.log(`  ${dest} ${STATUS_LABEL[status]}`);
  };

  // scaffold 원본은 고정 경로와 같은 파일 이름을 쓴다
  const docs: [string, Owner][] = [
    [RULES_PATH, "package"],
    [PROJECT_PATH, "user"],
    [PENDING_PATH, "user"],
  ];
  for (const [dest, owner] of docs) {
    put({ src: join(scaffold, basename(dest)), dest, owner });
  }

  for (const file of ["spec.md", "plan.md"]) {
    put({
      src: join(scaffold, "templates", file),
      dest: `${TEMPLATES_DIR}/${file}`,
      owner: "package",
    });
  }

  const agents = ensureAgentsMd(cwd, scaffold);
  ensureGitignore(cwd);

  const skillDirs: string[] = [];

  for (const name of tools) {
    const { instructionFile, skillsDir } = AGENT_TOOLS[name];

    if (instructionFile !== undefined) {
      ensureInstructionFile(cwd, instructionFile);
    }
    addTidyHook(cwd, name);
    if (skillsDir !== undefined) {
      skillDirs.push(skillsDir);
    }
  }

  installSkills({ cwd, scaffold, dirs: skillDirs, force, put });

  const { config, unknown } = readConfig(cwd);
  const ctx: UpgradeContext = {
    root: cwd,
    config,
    unknownKeys: unknown,
    agents,
    overwritten,
    // 이전 버전은 Claude 스킬만 설치했다. 업데이트 감지는 그 경로를 본다
    skills: tools.includes("claude") ? [...SKILLS] : [],
  };

  if (force) {
    console.log(
      `\n패키지 파일만 갱신한다. ${CONFIG_PATH}, ${PROJECT_PATH}, ${PENDING_PATH} 는 그대로 둔다.`,
    );
    console.log(`\n${PROMPT_START}`);
    console.log(renderUpgradePrompt(ctx));
    console.log(PROMPT_END);
    return;
  }

  if (agents === "broken") {
    console.log(
      `\nAGENTS.md 의 specthread 섹션 끝에 ${AGENTS_SECTION.END} 를 넣고 다시 실행한다.`,
    );
  }
  // 이전 버전의 흔적은 지우지 않는다. 사용자가 고쳤을 수 있어서 프롬프트로 확인을 맡긴다
  // 방금 만든 설정에서 나온 단계는 이전 버전의 흔적이 아니다
  if (configStatus !== "created" && versionSteps(ctx).length > 0) {
    console.log(
      "\n이전 버전에서 올린 프로젝트로 보인다. `npx specthread update` 로 패키지 파일을 갱신하면 남은 정리를 위한 프롬프트를 출력한다.",
    );
  }

  console.log("\n완료. npx specthread check 로 문서 정합성을 확인할 수 있다.");
};

export const init = (args: string[]): void => {
  const force = args.includes("--force");
  const title = force ? "specthread init --force" : "specthread init";
  install({ cwd: process.cwd(), args, force, title });
};

/** package.json 의 name 이 specthread 일 때 그 version. 아니면 null */
const ownVersion = (manifest: Record<string, unknown>): string | null => {
  if (manifest.name !== "specthread") return null;
  return typeof manifest.version === "string" ? manifest.version : null;
};

/** 실행 중인 패키지 버전. 찾지 못하면 null */
const packageVersion = (): string | null => {
  const manifestPath = join(packageRoot(), "package.json");
  const manifest = readJsonObject(manifestPath);
  if (manifest === null) return null;

  return ownVersion(manifest);
};

/** 현재 폴더에 프로젝트가 없을 때의 안내. 상위 폴더에 프로젝트가 있으면 그 루트를 알려 준다 */
const notProjectMessage = (cwd: string): string => {
  const missing = `현재 폴더에 ${CONFIG_PATH} 가 없다.`;
  const parentDir = dirname(cwd);
  const parentRoot = findRoot(parentDir);

  if (parentRoot === null) return `${missing} 먼저 specthread init 을 실행한다`;
  return `${missing} 프로젝트 루트 ${parentRoot} 에서 실행한다`;
};

/** update 는 도구를 인자로 받지 않는다. 설정의 agentTools 가 갱신할 도구를 정한다 */
const TOOLS_GUIDE = `update 는 --tools 를 받지 않는다. ${CONFIG_PATH} 의 agentTools 를 고친 뒤 update 하거나, init --tools 로 설치한다`;

/** 패키지 파일을 새 버전으로 갱신한다. init --force 와 같지만 현재 폴더에 프로젝트가 있어야 한다 */
export const update = (args: string[]): void => {
  if (args.includes("--tools")) {
    console.error(`[specthread] ${TOOLS_GUIDE}`);
    process.exit(EXIT.FAILURE);
  }

  const cwd = process.cwd();
  const configPath = join(cwd, CONFIG_PATH);
  if (!existsSync(configPath)) {
    console.error(`[specthread] ${notProjectMessage(cwd)}`);
    process.exit(EXIT.FAILURE);
  }

  const version = packageVersion();
  const basis = version === null ? "" : ` (${version} 기준으로 갱신)`;
  install({ cwd, args: [], force: true, title: `specthread update${basis}` });
};
