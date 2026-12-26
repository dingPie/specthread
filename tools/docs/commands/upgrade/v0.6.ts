/**
 * 0.6 에서 바뀐 것: plan 확인 필요 표의 `상태`·`결정` 열 삭제, 작업 단계 상태 값, 검증 기준 절을
 * 종료 게이트로 통합, 설정의 `work` 제거, `path` 배열 형태, project.md 제거.
 *
 * 템플릿과 스킬은 `update`(`init --force`) 가 직접 바꾼다. 진행 중인 plan 의 옛 확인 필요 표는
 * `check --close` 가 확정된 행까지 남은 행으로 지적하므로 새 형식으로 옮기게 한다.
 * 옛 검증 기준 절은 지금 형식으로 끝내도 동작에 문제가 없어 안내하지 않는다.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { PLAN_CONFIRM } from "../../constants/docs.ts";
import {
  CONFIG_PATH,
  PENDING_PATH,
  SPECTHREAD_DIR,
  WORK_DIR,
} from "../../constants/paths.ts";
import type { IndexedFile } from "../../types.ts";
import { buildIndex } from "../../utils/scan.ts";
import { isWorkDoc } from "../../utils/scope.ts";
import { sectionTable } from "../../utils/section-table.ts";
import {
  bullets,
  type Step,
  type UpgradeContext,
  type VersionUpgrade,
} from "./context.ts";
import {
  MARKER_TYPES_COMMENT,
  PATH_COMMENT,
  REASON_COMMENT,
} from "../config-template.ts";
import { findRemovedKeys, removedKeyStep } from "./removed-keys.ts";

/** 0.5 까지 확인 필요 표에 있던 열 */
const OLD_CONFIRM_COLUMNS = ["상태", "결정"];

const hasOldConfirmTable = (file: IndexedFile): boolean => {
  const table = sectionTable(file, PLAN_CONFIRM.SECTION);
  if (table === null) return false;
  return OLD_CONFIRM_COLUMNS.every((column) => table.header.includes(column));
};

/** 옛 확인 필요 표가 남은 작업 문서 */
const oldConfirmDocs = (ctx: UpgradeContext): string[] => {
  const index = buildIndex(ctx.root, ctx.config);
  const docs: string[] = [];

  for (const file of index.files.values()) {
    if (!isWorkDoc(file.path) || !hasOldConfirmTable(file)) {
      continue;
    }
    docs.push(file.path);
  }

  return docs.sort();
};

const confirmTableSteps = (ctx: UpgradeContext): Step[] => {
  const docs = oldConfirmDocs(ctx);
  if (docs.length === 0) return [];

  const step = [
    "아래 plan 문서의 확인 필요 표를 새 형식으로 바꿔줘. 표에는 답을 받지 않은 행만 남겨. " +
      "`확정` 행은 결정이 본문에 반영됐는지 확인하고 지우고, `보류` 행은 pending id 와 함께 다루지 않는 항목 절로 옮긴 뒤 지워줘. " +
      "마지막으로 `상태`·`결정` 열을 지우고, 남은 행이 없으면 `해당 없음 - <이유>` 로 둬.",
    ...bullets(docs),
  ];

  return [step];
};

/** 0.6 에서 제거된 설정 키. 작업 문서 폴더는 스킬과 AGENTS.md 가 직접 적고 있어 고정했다 */
const REMOVED_KEYS = new Set(["work"]);

const removedKeySteps = (ctx: UpgradeContext): Step[] => {
  const removed = findRemovedKeys(ctx, REMOVED_KEYS);
  if (removed.length === 0) return [];

  const step = removedKeyStep(removed);
  const valueInUse = removed.some((entry) => !entry.commented);
  if (valueInUse) {
    step.push(
      `작업 문서 폴더는 \`${WORK_DIR}/\` 로 고정됐어. 다른 폴더를 적어 쓰고 있었다면 지우지 말고 먼저 알려줘. ` +
        `그 폴더의 문서를 \`${WORK_DIR}/\` 로 옮겨야 해.`,
    );
  }
  return [step];
};

/** 0.5 까지 init 이 적은 경로 블록 설명의 한 줄 */
const OLD_PATH_COMMENT = "자유 KV. 키는 용도 라벨, 값은 경로 배열.";

const configText = (root: string): string => {
  const absolute = join(root, CONFIG_PATH);
  if (!existsSync(absolute)) return "";
  return readFileSync(absolute, "utf8");
};

/**
 * 객체 형태 `path` 를 배열로 바꾸고, 설정 주석을 지금 init 이 만드는 문구로 맞추게 한다.
 * `path` 만 바꾸면 옛 설명 주석("자유 KV")이 형식과 어긋난다. 0.6 이전 설정에만 낸다.
 */
const configSteps = (ctx: UpgradeContext): Step[] => {
  const text = configText(ctx.root);
  const hasObjectPath = ctx.objectPathFiles.length > 0;
  const hasOldComment = text.includes(OLD_PATH_COMMENT);
  if (!hasObjectPath && !hasOldComment) return [];

  const lines: string[] = [];
  if (hasObjectPath) {
    const files = ctx.objectPathFiles.join(", ");
    lines.push(
      `- ${files}: \`path\` 를 배열로 바꿔줘. 값은 그대로 두고 키만 지워. ` +
        "`specthread/` 아래에 규약 파일과 템플릿 말고 검사할 문서가 없으면 `specthread/` 항목도 지워줘.",
    );
  }
  if (hasOldComment) {
    const block = PATH_COMMENT.map((line) => `  // ${line}`);
    lines.push("- `path` 위의 설명 주석을 아래 블록으로 바꿔줘.", ...block);
  }
  if (!text.includes(REASON_COMMENT)) {
    lines.push(
      `- 맨 위 설명 주석 끝에 이 줄을 더해줘: \`// ${REASON_COMMENT}\``,
    );
  }
  if (text.includes('"types"') && !text.includes(MARKER_TYPES_COMMENT)) {
    lines.push(
      `- \`markers.types\` 설명 주석에 이 줄을 더해줘: \`// ${MARKER_TYPES_COMMENT}\``,
    );
  }

  return [["설정 파일을 0.6 형식으로 바꿔줘.", ...lines]];
};

/** 0.5 까지 init 이 설치한 프로젝트 맥락 문서 */
const OLD_PROJECT_PATH = `${SPECTHREAD_DIR}/project.md`;

/** project.md 의 내용을 담을 곳으로 옮기게 한다. 사용자 파일이라 지우기 전에 묻는다 */
const projectSteps = (ctx: UpgradeContext): Step[] => {
  const absolute = join(ctx.root, OLD_PROJECT_PATH);
  if (!existsSync(absolute)) return [];

  const step = [
    `\`${OLD_PROJECT_PATH}\` 는 이제 쓰지 않아. 내용을 아래 위치로 옮기고 파일을 지울지 먼저 물어봐. ` +
      "템플릿 문구 그대로인 부분은 옮기지 않아도 돼.",
    ...bullets([
      `마커 종류의 의미와 처리자: \`${PENDING_PATH}\` 개요의 \`| 종류 | 의미 | 처리자 |\` 표. 표가 없으면 만들어줘`,
      `설정값을 정한 이유: \`${CONFIG_PATH}\` 의 해당 값 옆 주석`,
      "그 밖의 내용: 둘 곳을 물어봐",
      `옮긴 뒤 \`${OLD_PROJECT_PATH}\` 를 지우고, 이 파일을 가리키는 링크를 고쳐줘`,
    ]),
  ];

  return [step];
};

const steps = (ctx: UpgradeContext): Step[] => [
  ...confirmTableSteps(ctx),
  ...removedKeySteps(ctx),
  ...projectSteps(ctx),
  ...configSteps(ctx),
];

export const v0_6: VersionUpgrade = {
  version: "0.6",
  steps,
  staleText: [],
};
