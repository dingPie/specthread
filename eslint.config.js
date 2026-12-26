// 이 저장소의 코드 컨벤션 중 린터로 검사할 수 있는 것만 둔다.
// 형식(줄 길이, 따옴표 등)은 Prettier 기본 설정이 맡는다.
import stylistic from "@stylistic/eslint-plugin";
import { defineConfig } from "eslint/config";
import { importX } from "eslint-plugin-import-x";
import tseslint from "typescript-eslint";

const IF_BRACES = "if 본문은 단순 return 한 줄이 아니면 중괄호를 쓴다";
const ELSE_BRACES = "if/else 로 나누면 양쪽 모두 중괄호를 쓴다";
const LOOP_BRACES = "반복문 본문은 한 줄이어도 중괄호를 쓴다";
const LOOPS =
  "ForStatement, ForInStatement, ForOfStatement, WhileStatement, DoWhileStatement";
const RETURN_CALL =
  "return 하는 객체 안에서 함수를 호출하지 않는다 - 결과를 변수에 받고 { name } 으로 넣는다";

export default defineConfig([
  { ignores: ["dist/", "scaffold/"] },
  {
    files: ["**/*.ts", "**/*.js", "**/*.mjs"],
    languageOptions: { parser: tseslint.parser },
    plugins: {
      "@typescript-eslint": tseslint.plugin,
      "@stylistic": stylistic,
      "import-x": importX,
    },
    rules: {
      "func-style": ["error", "expression"],
      "max-params": ["error", 2],
      "@typescript-eslint/consistent-type-definitions": ["error", "interface"],
      // 선언과 return 사이에 빈 줄을 두어 계산과 반환을 나눠 보이게 한다
      "@stylistic/padding-line-between-statements": [
        "error",
        { blankLine: "always", prev: ["const", "let"], next: "return" },
      ],
      // node 내장과 외부 패키지, 경로 별칭(internal), 상대 경로 순서로 묶고 묶음 사이에 빈 줄을
      // 둔다. 이 레포는 경로 별칭을 쓰지 않아 internal 묶음은 비어 있다
      "import-x/order": [
        "error",
        {
          groups: [
            ["builtin", "external"],
            "internal",
            ["parent", "sibling", "index"],
          ],
          "newlines-between": "always",
        },
      ],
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
        {
          selector:
            "ReturnStatement > ObjectExpression > Property > CallExpression.value",
          message: RETURN_CALL,
        },
        {
          selector: [
            "ReturnStatement > ObjectExpression > Property > :matches(LogicalExpression, ConditionalExpression, ArrayExpression).value > CallExpression",
            "ReturnStatement > ObjectExpression > Property > ArrayExpression.value > SpreadElement > CallExpression.argument",
          ].join(", "),
          message: `${RETURN_CALL}. &&, ??, 삼항, 배열 안의 호출도 같다`,
        },
        {
          selector:
            "ReturnStatement > ObjectExpression > SpreadElement > CallExpression.argument",
          message:
            "return 하는 객체 안에서 함수 호출 결과를 바로 펼치지 않는다 - 변수에 받은 뒤 ...name 으로 펼친다",
        },
        {
          selector: "ConditionalExpression > ObjectExpression",
          message:
            "삼항 연산자 안에서 객체를 만들지 않는다 - if 와 return 으로 나누거나 이름 붙인 함수로 뺀다",
        },
      ],
    },
  },
]);
