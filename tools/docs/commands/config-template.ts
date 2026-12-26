/**
 * init 이 생성하는 config.jsonc 본문.
 *
 * 값은 DEFAULT_CONFIG 에서 보간한다. scaffold 에 사본을 두면 기본값이 두 곳이 되고,
 * 한쪽만 고쳐도 아무 곳에서도 드러나지 않는다.
 */
import type { SpecthreadConfig, TidyEntry } from "../config.schema.ts";
import { PENDING_PATH } from "../constants/paths.ts";
import type { TidyCandidate } from "../tidy-detect.ts";

/** 검사 경로 블록의 설명. 업그레이드 단계가 옛 설명을 이 문구로 바꾸게 한다 */
export const PATH_COMMENT = [
  "── 검사 경로 ───────────────────────────────────────────────────",
  "check·gen 이 읽는 경로. 디렉터리면 하위 파일 전체, 파일이면 그 파일만 읽는다.",
  "적으면 기본값을 통째로 교체한다. 기본값 docs/ 를 유지하려면 함께 적는다.",
  "specthread/ 의 rules·pending 은 여기 없어도 항상 읽는다.",
  'check 의 색인 요약에 경로마다 파일 수가 나오고, 없는 경로는 "없음" 으로 표시된다.',
  '예: ["docs/", "client/src/", "data/", "CLAUDE.md"]',
];

/** 머리 설명에 더하는 줄. 설정값의 이유는 따로 문서를 두지 않고 값 옆 주석에 적는다 */
export const REASON_COMMENT = "값을 정한 이유는 그 값 옆에 주석으로 남긴다.";

/** `markers.types` 설명에 더하는 줄 */
export const MARKER_TYPES_COMMENT = `종류의 의미와 처리자는 ${PENDING_PATH} 개요에 적는다.`;

/** 같은 들여쓰기의 주석 줄로 만든다 */
const commentLines = (lines: string[], indent: string): string => {
  const commented = lines.map((line) => `${indent}// ${line}`);

  return commented.join("\n");
};

/** 확장자 목록 한 줄의 최대 길이 */
const WRAP_WIDTH = 72;

/** 한 줄이 너무 길어지지 않게 확장자를 묶는다. 항목 추가 시 뒤쪽만 흐른다 */
const wrapList = (items: string[], indent: string): string => {
  const lines: string[] = [];
  let line = "";
  items.forEach((item, i) => {
    const piece = `"${item}"${i < items.length - 1 ? "," : ""}`;
    const next = line === "" ? piece : `${line} ${piece}`;
    if (indent.length + next.length > WRAP_WIDTH && line !== "") {
      lines.push(indent + line);
      line = piece;
      return;
    }
    line = next;
  });
  if (line !== "") {
    lines.push(indent + line);
  }
  return lines.join("\n");
};

const inlineList = (items: string[]): string =>
  `[${items.map((i) => `"${i}"`).join(", ")}]`;

const tidyEntry = (entry: TidyEntry): string => {
  const parts = [`"all": ${JSON.stringify(entry.all)}`];

  if (entry.changed !== undefined) {
    parts.push(`"changed": ${JSON.stringify(entry.changed)}`);
  }
  if (entry.extensions !== undefined) {
    parts.push(`"extensions": ${inlineList(entry.extensions)}`);
  }

  return `{ ${parts.join(", ")} }`;
};

const tidyValue = (entries: TidyEntry[]): string => {
  const lines = entries.map((entry) => `    ${tidyEntry(entry)}`);

  return `  "tidy": [\n${lines.join(",\n")}\n  ],`;
};

/** 값 블록의 각 줄을 같은 들여쓰기의 주석으로 바꾼다 */
const commentOut = (text: string): string => {
  const lines = text.split("\n").map((line) => `  // ${line.slice(2)}`);

  return lines.join("\n");
};

/** 감지한 후보가 여럿이면 하나를 고르도록 모두 주석으로 둔다 */
const candidateComments = (candidates: TidyCandidate[]): string => {
  const blocks = candidates.map(
    (c) => `  // 후보: ${c.source}\n${commentOut(tidyValue(c.entries))}`,
  );
  
  return `  // 저장소에서 찾은 후보가 여럿이다. 하나를 골라 주석을 푼다.\n${blocks.join("\n")}`;
};

/**
 * 항목이 있으면 값으로, 후보만 있으면 후보를 주석으로, 둘 다 없으면 예시를 주석으로 둔다.
 * 빈 배열을 값으로 쓰면 무엇을 적을지 알 수 없다.
 */
const tidyBody = (entries: TidyEntry[], candidates: TidyCandidate[]): string => {
  if (entries.length > 0) return tidyValue(entries);
  
  if (candidates.length > 0) return candidateComments(candidates);

  return `  // "tidy": [
  //   { "all": "pnpm format", "changed": "pnpm exec prettier --write --ignore-unknown" },
  //   { "all": "pnpm lint" }
  // ],`;
};

export const renderConfig = (
  c: SpecthreadConfig,
  candidates: TidyCandidate[] = [],
): string => `{
  // ── specthread 설정 ──────────────────────────────────────────────
  // 생략한 키는 기본값이 적용된다. 개인 설정은 config.local.jsonc (gitignore 대상).
  // ${REASON_COMMENT}

  // ── AI 도구 ──────────────────────────────────────────────────────
  // init 이 지시 파일·스킬·훅을 만들고 갱신할 도구. claude, codex, antigravity 중에서 고른다.
  // init --tools 를 주면 그 값을 쓰고, 생략하면 이 값을 쓴다.
  "agentTools": ${inlineList(c.agentTools)},

  // ── 파일 종류 ────────────────────────────────────────────────────
  // 확장자 → 종류 매핑. 아래는 기본값이고, 필요한 확장자를 더하거나 뺄 수 있다.
  // doc: 기획 소스. 풀파싱 대상 (헤딩, 링크, 목차, 참조절, 마커).
  // source: 문서 외 참조 파일. 마커 + 절참조 스캔만.
  "fileKinds": {
    "doc": ${inlineList(c.fileKinds.doc)},
    "source": [
${wrapList(c.fileKinds.source, "      ")}
    ]
  },

${commentLines(PATH_COMMENT, "  ")}
  "path": ${inlineList(c.path)},

  // ── 기능 플래그 ──────────────────────────────────────────────────
  // 기능 단위 on/off. 개별 규칙이 아닌 기능 묶음으로 제어한다.
  "features": {
    // 마커 체계 전체. false → marker/*, pending/* 검사 + pending 추적 비활성화
    "markers": ${c.features.markers},
    // 참조 절 자동 생성. false → reference/* 검사 + gen references 스킵
    "references": ${c.features.references},
    // 코드 정리 명령 검사. false → tool/* 검사 비활성화
    "tools": ${c.features.tools}
  },

  // ── 코드 정리 명령 (기본값: []) ─────────────────────────────────
  // specthread tidy 가 차례로 실행한다. 저장소에 이미 있는 script·러너·도구 명령을 적는다.
  // all: 전체 검사 명령. changed: 변경 파일 경로를 뒤에 붙여 실행하는 명령 (선택).
  // changed 가 없으면 언제나 all 로 실행한다. extensions: changed 에 넘길 확장자 (선택).
${tidyBody(c.tidy, candidates)}

  // ── 마커 체계 ────────────────────────────────────────────────────
  "markers": {
    // 마커 종류. "system" 은 코어 예약, 나머지는 프로젝트 정의.
    // 여기 없는 종류의 마커·항목은 marker/unknown-type 으로 지적한다.
    // ${MARKER_TYPES_COMMENT}
    // 예: ["system", "design", "balance", "deps"]
    "types": ${inlineList(c.markers.types)},
    // 처리 시점 라벨. 마일스톤 등. 비어 있으면 해결 예정 라벨을 검사하지 않는다.
    // 예: ["M1", "M2", "P01-123"]
    "timepoints": ${inlineList(c.markers.timepoints)}
  }

  // ── 문서명 해소 무시 (기본값: []) ────────────────────────────────
  // 절 참조가 파일명과 잘못 매칭되는 것을 방지한다.
  // "ignoreDocNames": ["spec"]

  // ── 검사 제외 (기본값: []) ───────────────────────────────────────
  // 경로 아래의 검사·생성을 전부 건너뛰거나, 특정 군만 남긴다.
  // specthread/templates/ 와 설정 파일은 적지 않아도 항상 제외한다.
  // "skipCheck": [
  //   "docs/legacy/",
  //   { "path": "docs/drafts/", "only": ["heading", "link"] }
  // ]

  // ── 참조 절 생성 제외 (기본값: []) ──────────────────────────────
  // 이 경로 아래의 문서에는 참조 절을 생성하지 않는다.
  // "skipRefs": ["CLAUDE.md", "docs/drafts/"]
}
`;
