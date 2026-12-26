/**
 * 검사 결과 출력. 파일별로 묶고 규칙별 집계와 해결 방법을 붙인다.
 *
 * **터미널 꾸미기는 이 파일에만 둔다.** 다른 곳에서 ANSI 문자열을 만들면 제어 문자가
 * 소스 곳곳에 박혀 눈에 안 보이고, grep·sed 같은 도구가 그 파일을 못 다루게 된다.
 */
import { EXIT } from "../constants/exit.ts";
import { FIX } from "../constants/fixes.ts";
import type { RuleId } from "../constants/rules.ts";
import type { Finding } from "../types.ts";

/** 터미널 강조. 규칙 이름을 흐리게 두어 메시지가 먼저 읽히게 한다 */
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

export interface ColorEnv {
  isTTY: boolean;
  noColor: string | undefined;
}

/**
 * 색을 쓸지. 터미널이 아니면 쓰지 않는다 - 에이전트의 셸 도구와 파이프는 터미널이 아니고,
 * 규칙 이름에 붙은 제어 문자가 grep 과 줄 나누기를 어긋나게 한다.
 * `NO_COLOR` 가 비어 있지 않으면 터미널이어도 쓰지 않는다 (no-color.org).
 */
export const colorEnabled = ({ isTTY, noColor }: ColorEnv): boolean =>
  isTTY && (noColor === undefined || noColor === "");

const paint = (enabled: boolean) => (code: string, text: string) =>
  enabled ? `${code}${text}${RESET}` : text;

/**
 * 지적을 파일별로 묶어 출력하고 규칙별 집계를 붙인다.
 *
 * 종료 코드를 돌려준다 - 지적이 있으면 `EXIT.FINDINGS`.
 * 규칙별 집계가 있어야 어느 규칙이 소음을 내는지 보고 판단할 수 있다.
 * 해결 방법은 지적마다 반복하지 않고 규칙별로 한 번만 낸다.
 */
export const report = (
  findings: Finding[],
  summary: { title: string; lines: string[] },
): number => {
  const enabled = colorEnabled({
    isTTY: process.stdout.isTTY === true,
    noColor: process.env.NO_COLOR,
  });
  const style = paint(enabled);

  console.log(style(BOLD, summary.title));
  for (const line of summary.lines) {
    console.log(`  ${line}`);
  }

  if (findings.length === 0) {
    console.log(`\n${style(BOLD, "지적 없음")}`);
    return EXIT.OK;
  }

  const byFile = new Map<string, Finding[]>();
  for (const f of findings) {
    const list = byFile.get(f.file) ?? [];
    list.push(f);
    byFile.set(f.file, list);
  }

  console.log(`\n${style(BOLD, `지적 ${findings.length} 건`)}`);
  for (const [file, list] of [...byFile.entries()].sort()) {
    console.log(`\n  ${file}`);
    for (const f of list.sort((a, b) => a.line - b.line)) {
      console.log(
        `    ${String(f.line).padStart(5)}  ${style(DIM, f.rule)}  ${f.message}`,
      );
    }
  }

  const byRule = new Map<RuleId, number>();
  for (const f of findings) {
    byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
  }
  const width = Math.max(...[...byRule.keys()].map((rule) => rule.length));
  console.log(`\n${style(BOLD, "규칙별")}`);
  for (const [rule, n] of [...byRule.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(
      `  ${String(n).padStart(5)}  ${rule.padEnd(width)}  → ${FIX[rule]}`,
    );
  }

  return EXIT.FINDINGS;
};
