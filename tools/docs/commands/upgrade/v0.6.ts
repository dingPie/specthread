/**
 * 0.6 에서 바뀐 것: plan 확인 필요 표의 `상태`·`결정` 열 삭제, 작업 단계 상태 값, 검증 기준 절을 종료 게이트로 통합.
 *
 * 템플릿과 스킬은 `update`(`init --force`) 가 직접 바꾼다. 진행 중인 plan 의 옛 확인 필요 표는
 * `check --close` 가 확정된 행까지 남은 행으로 지적하므로 새 형식으로 옮기게 한다.
 * 옛 검증 기준 절은 지금 형식으로 끝내도 동작에 문제가 없어 안내하지 않는다.
 */
import { PLAN_CONFIRM } from "../../constants/docs.ts";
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
    if (!isWorkDoc(file.path, ctx.config) || !hasOldConfirmTable(file)) {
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

export const v0_6: VersionUpgrade = {
  version: "0.6",
  steps: confirmTableSteps,
  staleText: [],
};
