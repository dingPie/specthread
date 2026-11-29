/**
 * 값의 자료구조 판별. 특정 영역의 규칙은 판단하지 않는다.
 *
 * 영역 규칙을 보는 판별(`isDoc`, `isAgentToolName` 등)은 그 영역의 파일에 둔다.
 */

/** 배열과 null 을 뺀 객체 */
export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

/** 공백만 있는 문자열은 빈 것으로 본다 */
export const isNonEmptyString = (v: unknown): v is string =>
  typeof v === "string" && v.trim() !== "";
