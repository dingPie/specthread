/**
 * 절 안의 마크다운 표 읽기. plan 종료 검사와 업그레이드 단계가 plan 문서의 표를 같은 방식으로 읽는다.
 */
import type { IndexedFile } from "../types.ts";

export interface TableRow {
  line: number;
  cells: string[];
}

export interface Table {
  header: string[];
  rows: TableRow[];
}

const isTableLine = (line: string): boolean => line.trimStart().startsWith("|");

const isFence = (line: string): boolean => /^\s*(```|~~~)/.test(line);

/** 칸으로 나눈다. `\|` 는 칸 안의 글자다 */
const splitCells = (line: string): string[] => {
  const trimmed = line.trim();
  const withoutStart = trimmed.replace(/^\|/, "");
  const inner = withoutStart.replace(/\|$/, "");
  const cells = inner.split(/(?<!\\)\|/);

  return cells.map((cell) => cell.trim());
};

const isSeparator = (cells: string[]): boolean =>
  cells.every((cell) => /^:?-+:?$/.test(cell));

/** `##` 절의 마지막 줄 번호. 다음 `#`·`##` 헤딩 앞까지다 */
const sectionEnd = (file: IndexedFile, start: number): number => {
  const next = file.headings.find(
    (heading) => heading.line > start && heading.level <= 2,
  );
  if (next === undefined) return file.lines.length;
  return next.line - 1;
};

/** 이름이 같은 `##` 절의 첫 표. 절이나 표가 없으면 null. 코드 블록 안 표는 예시라 보지 않는다 */
export const sectionTable = (
  file: IndexedFile,
  title: string,
): Table | null => {
  const heading = file.headings.find(
    (candidate) => candidate.level === 2 && candidate.title === title,
  );
  if (heading === undefined) return null;

  const end = sectionEnd(file, heading.line);
  const tableRows: TableRow[] = [];
  let fence = false;

  for (let line = heading.line + 1; line <= end; line++) {
    const text = file.lines[line - 1];
    if (isFence(text)) {
      fence = !fence;
      continue;
    }
    if (fence) {
      continue;
    }
    if (isTableLine(text)) {
      const cells = splitCells(text);
      tableRows.push({ line, cells });
      continue;
    }
    if (tableRows.length > 0) {
      break;
    }
  }

  if (tableRows.length === 0) return null;

  const [headerRow, ...rest] = tableRows;
  const rows = rest.filter((row) => !isSeparator(row.cells));

  return { header: headerRow.cells, rows };
};
