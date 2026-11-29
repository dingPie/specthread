/**
 * 코드로 보는 확장자. 저장소에 코드가 있는지 판단할 때만 쓴다.
 *
 * 데이터·설정 형식(JSON, YAML 등)은 넣지 않는다. 문서만 있는 저장소가 그 파일 때문에
 * 코드 저장소로 판정되면 안 된다. 실행할 도구는 정하지 않는다.
 */
export const CODE_EXTENSIONS: ReadonlySet<string> = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".vue",
  ".svelte",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".kts",
  ".scala",
  ".swift",
  ".rb",
  ".php",
  ".cs",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".dart",
  ".lua",
]);
