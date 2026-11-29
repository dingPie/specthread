// 이 저장소의 코드 컨벤션 중 린터로 검사할 수 있는 것만 둔다.
// 형식(줄 길이, 따옴표 등)은 Prettier 기본 설정이 맡는다.
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

const IF_BRACES = "if 본문은 단순 return 한 줄이 아니면 중괄호를 쓴다";
const ELSE_BRACES = "if/else 로 나누면 양쪽 모두 중괄호를 쓴다";
const LOOP_BRACES = "반복문 본문은 한 줄이어도 중괄호를 쓴다";
const LOOPS =
  "ForStatement, ForInStatement, ForOfStatement, WhileStatement, DoWhileStatement";

export default defineConfig([
  { ignores: ["dist/", "scaffold/"] },
  {
    files: ["**/*.ts", "**/*.js", "**/*.mjs"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "func-style": ["error", "expression"],
      "max-params": ["error", 2],
      "@typescript-eslint/consistent-type-definitions": ["error", "interface"],
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "IfStatement[consequent.type!=/^(BlockStatement|ReturnStatement)$/]",
          message: IF_BRACES,
        },
        {
          selector: "IfStatement[alternate][consequent.type!='BlockStatement']",
          message: ELSE_BRACES,
        },
        {
          selector:
            "IfStatement[alternate.type!=/^(BlockStatement|IfStatement)$/][alternate]",
          message: ELSE_BRACES,
        },
        {
          selector: `:matches(${LOOPS})[body.type!='BlockStatement']`,
          message: LOOP_BRACES,
        },
      ],
    },
  },
]);
