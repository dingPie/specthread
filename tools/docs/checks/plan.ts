/**
 * 작업 문서 종료 검사 - 닫으려는 plan 에 남은 확인 항목과 끝나지 않은 단계가 있는가
 * (`specthread/rules.md` §6).
 *
 * 작업 중에는 둘 다 있는 것이 정상이라 `check --close` 로 지정한 문서만 본다.
 */
import {
  CLOSED_STEP_STATUSES,
  PLAN_CONFIRM,
  PLAN_STEPS,
} from "../constants/docs.ts";
import { RULE } from "../constants/rules.ts";
import type { Finding, IndexedFile } from "../types.ts";
import {
  sectionTable,
  type Table,
  type TableRow,
} from "../utils/section-table.ts";

interface CellInput {
  table: Table;
  row: TableRow;
  column: string;
}

/** 열 이름으로 칸을 읽는다. 열이 없으면 행 전체를 낸다 */
const cellOf = ({ table, row, column }: CellInput): string => {
  const index = table.header.indexOf(column);
  if (index === -1) return row.cells.join(" | ");
  return row.cells[index] ?? "";
};

const unansweredRows = (file: IndexedFile): Finding[] => {
  const table = sectionTable(file, PLAN_CONFIRM.SECTION);
  if (table === null) return [];

  return table.rows.map((row) => {
    const item = cellOf({ table, row, column: PLAN_CONFIRM.ITEM });
    return {
      file: file.path,
      line: row.line,
      rule: RULE.PLAN.UNANSWERED,
      message: `확인 필요 항목이 남았다 - ${item}`,
    };
  });
};

const unfinishedSteps = (file: IndexedFile): Finding[] => {
  const table = sectionTable(file, PLAN_STEPS.SECTION);
  if (table === null) return [];
  if (!table.header.includes(PLAN_STEPS.STATUS)) return [];

  const findings: Finding[] = [];
  for (const row of table.rows) {
    const rawStatus = cellOf({ table, row, column: PLAN_STEPS.STATUS });
    const status = rawStatus.replace(/`/g, "");
    if (CLOSED_STEP_STATUSES.includes(status)) {
      continue;
    }

    const task = cellOf({ table, row, column: PLAN_STEPS.TASK });
    const shown = status === "" ? "빈칸" : status;
    findings.push({
      file: file.path,
      line: row.line,
      rule: RULE.PLAN.UNFINISHED_STEP,
      message: `끝나지 않은 단계 - ${task} (${shown})`,
    });
  }

  return findings;
};

export const checkPlanClose = (file: IndexedFile): Finding[] => [
  ...unansweredRows(file),
  ...unfinishedSteps(file),
];
