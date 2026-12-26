/**
 * 스킬 폴더의 형태. 고른 도구의 스킬 폴더가 하나면 그 폴더에 원본을 두고, 여럿이면 여러 도구가
 * 함께 읽는 `.agents/skills/` 에 원본을 두고 나머지 폴더는 원본을 가리키는 상대 링크로 둔다.
 * Claude Code 는 `.agents/skills/` 를 읽지 않아 링크가 필요하다.
 */
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";

import { SHARED_SKILLS_DIR, SKILL_FILE } from "../constants/ecosystem.ts";

export interface SkillLayout {
  /** 원본을 두는 폴더 */
  source: string;
  /** 원본을 가리키는 링크를 두는 폴더 */
  links: string[];
}

/** 고른 도구의 스킬 폴더로 형태를 정한다. 폴더가 없으면 null */
export const skillLayout = (dirs: string[]): SkillLayout | null => {
  const unique = [...new Set(dirs)];
  if (unique.length === 0) return null;
  if (unique.length === 1) return { source: unique[0], links: [] };

  const hasShared = unique.includes(SHARED_SKILLS_DIR);
  const source = hasShared ? SHARED_SKILLS_DIR : unique[0];
  const links = unique.filter((dir) => dir !== source);

  return { source, links };
};

/**
 * - linked: 링크를 만들었다
 * - unchanged: 이미 원본을 가리킨다
 * - replaced: SKILL.md 만 있는 실제 폴더를 링크로 바꿨다 (`--force`)
 * - needs-force: 실제 폴더라 두었다. `--force` 로 바꾼다
 * - has-extra: SKILL.md 외 파일이 있는 실제 폴더라 두었다
 * - foreign: 다른 곳을 가리키는 링크나 파일이라 두었다
 * - copy: 링크를 쓸 수 없다 (Windows, 권한). 호출하는 쪽이 복사한다
 */
export type LinkStatus =
  | "linked"
  | "unchanged"
  | "replaced"
  | "needs-force"
  | "has-extra"
  | "foreign"
  | "copy";

export interface LinkInput {
  cwd: string;
  /** 루트 기준 링크 경로. 예: `.claude/skills/plan-run` */
  link: string;
  /** 루트 기준 원본 경로. 예: `.agents/skills/plan-run` */
  target: string;
  force: boolean;
  /** 테스트에서 다른 OS 를 흉내 낼 때만 준다 */
  platform?: NodeJS.Platform;
}

/** 사용자가 더한 파일이 있으면 폴더를 지우지 않는다 */
const onlySkillFile = (dir: string): boolean => {
  const names = readdirSync(dir);

  return names.every((name) => name === SKILL_FILE);
};

const makeLink = (linkPath: string, relativeTarget: string): boolean => {
  const linkDir = dirname(linkPath);

  try {
    mkdirSync(linkDir, { recursive: true });
    symlinkSync(relativeTarget, linkPath, "dir");
    return true;
  } catch {
    return false;
  }
};

export const linkSkill = ({
  cwd,
  link,
  target,
  force,
  platform = process.platform,
}: LinkInput): LinkStatus => {
  // Windows 는 링크에 권한이 필요하고, git 도 core.symlinks 없이는 링크를 파일로 받는다
  if (platform === "win32") return "copy";

  const linkPath = join(cwd, link);
  const linkDir = dirname(linkPath);
  const targetPath = join(cwd, target);
  const relativeTarget = relative(linkDir, targetPath);
  const stat = lstatSync(linkPath, { throwIfNoEntry: false });

  if (stat === undefined) {
    return makeLink(linkPath, relativeTarget) ? "linked" : "copy";
  }
  if (stat.isSymbolicLink()) {
    const current = readlinkSync(linkPath);

    return current === relativeTarget ? "unchanged" : "foreign";
  }
  if (!stat.isDirectory()) return "foreign";
  if (!onlySkillFile(linkPath)) return "has-extra";
  if (!force) return "needs-force";

  rmSync(linkPath, { recursive: true });
  return makeLink(linkPath, relativeTarget) ? "replaced" : "copy";
};
