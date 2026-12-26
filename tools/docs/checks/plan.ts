/**
 * 작업 문서 종료 검사 - 닫으려는 plan 에 남은 확인 항목과 끝나지 않은 단계가 있는가,
 * 반영 대상 문서에 plan 의 결정을 반영했는가 (`specthread/rules.md` §6).
 *
 * 작업 중에는 셋 다 있는 것이 정상이라 `check --close` 로 지정한 문서만 본다.
 */
import { posix } from "node:path";

import {
  CLOSED_STEP_STATUSES,
  PLAN_CONFIRM,
  PLAN_REFLECT,
  PLAN_STEPS,
} from "../constants/docs.ts";
import { PENDING_PATH } from "../constants/paths.ts";
import { RULE } from "../constants/rules.ts";
import type { DocIndex, Finding, IndexedFile, Range } from "../types.ts";
import {
  changedRanges,
  commitBeforeAdded,
  lastCommitBefore,
} from "../utils/git.ts";
import { isWorkDoc } from "../utils/scope.ts";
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

const LINK = /\[[^\]]*\]\(([^)\s]+)\)/g;

export interface ReflectTarget {
  doc: IndexedFile;
  /** 반영 대상 표에서 이 문서를 적은 행 */
  line: number;
}

/**
 * 반영 대상 표의 `문서` 칸에 링크한 문서.
 * 관리 문서는 해결한 항목을 변경 이력에 적지 않아 날짜로 확인할 수 없으므로 뺀다.
 */
const reflectTargets = (
  file: IndexedFile,
  index: DocIndex,
): ReflectTarget[] => {
  const table = sectionTable(file, PLAN_REFLECT.SECTION);
  if (table === null) return [];
  if (!table.header.includes(PLAN_REFLECT.DOC)) return [];

  const targets = new Map<string, ReflectTarget>();
  for (const row of table.rows) {
    const cell = cellOf({ table, row, column: PLAN_REFLECT.DOC });

    for (const match of cell.matchAll(LINK)) {
      const [target] = match[1].split("#");
      const path = posix.normalize(
        posix.join(posix.dirname(file.path), target),
      );
      const doc = index.files.get(path);
      const skip =
        target === "" ||
        doc === undefined ||
        path === PENDING_PATH ||
        isWorkDoc(path) ||
        targets.has(path);

      if (skip) {
        continue;
      }
      targets.set(path, { doc, line: row.line });
    }
  }

  return [...targets.values()];
};

/** 반영 확인 대상과 기준. `check --close` 요약 줄에도 쓴다 */
export interface ReflectBasis {
  targets: ReflectTarget[];
  /** plan 시작일. 변경 이력의 가장 이른 날짜이고, 날짜가 없으면 null */
  start: string | null;
  /** git 비교 기준 커밋. git 을 쓸 수 없거나 찾지 못하면 null */
  base: string | null;
}

export const reflectBasis = (
  file: IndexedFile,
  index: DocIndex,
): ReflectBasis => {
  const targets = reflectTargets(file, index);
  const [start = null] = [...file.changeLogDates].sort();
  // 대상이 없으면 git 을 부르지 않는다
  if (targets.length === 0) return { targets, start, base: null };

  const added = commitBeforeAdded(index.root, file.path);
  if (added !== null) return { targets, start, base: added };

  // plan 문서를 커밋하지 않았으면 시작일 전 마지막 커밋과 비교한다
  const beforeStart =
    start === null ? null : lastCommitBefore(index.root, start);

  return { targets, start, base: beforeStart };
};

export const shortCommit = (hash: string): string => hash.slice(0, 7);

/** 변경 이력 절 밖에 바뀐 줄이 있는가 */
const bodyChanged = (ranges: Range[], log: Range | null): boolean =>
  ranges.some(
    (range) => log === null || range.start < log.start || range.end > log.end,
  );

interface ReflectInput {
  basis: ReflectBasis;
  target: ReflectTarget;
  root: string;
}

/**
 * 한 문서의 반영 확인. 날짜를 먼저 보고, 통과하면 git 으로 본문이 바뀌었는지 본다.
 * git 은 지적을 더할 뿐 날짜 판정을 뒤집지 않는다.
 */
const unreflectedMessage = ({
  basis,
  target,
  root,
}: ReflectInput): string | null => {
  const { start, base } = basis;
  const { doc } = target;

  const datedAfter =
    start === null || doc.changeLogDates.some((date) => date >= start);
  if (!datedAfter) {
    return `plan 시작일(${start}) 이후 변경 이력이 없다 - ${doc.path}`;
  }
  if (base === null) return null;

  const ranges = changedRanges({ root, base, path: doc.path });
  // 기준 커밋에 없던 문서는 이 작업에서 만든 것이라 반영한 것으로 본다
  if (ranges === null || ranges === "new") return null;
  if (bodyChanged(ranges, doc.changeLogRange)) return null;

  return `커밋 ${shortCommit(base)} 이후 본문이 바뀌지 않았다 - ${doc.path}`;
};

const unreflectedDocs = (file: IndexedFile, index: DocIndex): Finding[] => {
  const basis = reflectBasis(file, index);
  const findings: Finding[] = [];

  for (const target of basis.targets) {
    const message = unreflectedMessage({ basis, target, root: index.root });
    if (message === null) {
      continue;
    }
    findings.push({
      file: file.path,
      line: target.line,
      rule: RULE.PLAN.UNREFLECTED,
      message,
    });
  }

  return findings;
};

export const checkPlanClose = (
  file: IndexedFile,
  index: DocIndex,
): Finding[] => [
  ...unansweredRows(file),
  ...unfinishedSteps(file),
  ...unreflectedDocs(file, index),
];
