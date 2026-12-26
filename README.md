# specthread

[![npm](https://img.shields.io/npm/v/specthread)](https://www.npmjs.com/package/specthread) [![license](https://img.shields.io/npm/l/specthread)](https://github.com/dingPie/specthread/blob/main/LICENSE)

> **AI-Ready, Human-Readable** - AI가 판단하기 쉽고, AI 없이도 사람이 이해하고 결정할 수 있는 개발 체계

스펙(SSoT) 기반 AI 개발 워크플로우·검증 툴킷입니다.

- **둘 다 신뢰하는 공통 기반 (SSoT)**: 소스(문서·코드) 간 중복을 줄이고 현재 상태만 남깁니다. 미래 작업(보류)과 과거 이력을 분리하고, 정합성과 규칙 준수는 도구가 검증해 사람과 AI 모두 체계를 믿을 수 있게 합니다.
- **사람이 이해하고 결정에 집중하는 구조**: AI 없이도 맥락을 파악하고 최소한의 수정은 직접 할 수 있는 문서·코드를 유지합니다. 사실 확인은 AI가 맡고, 충돌·중요 결정·종료 조건처럼 사람만 정할 사항에 집중하게 합니다.
- **AI가 기계적으로 판단하고 컨텍스트를 아끼는 구조**: 기계가 검사·생성할 수 있는 일은 프롬프트 대신 도구와 자동화로 분리해 규칙 상주와 반복 확인 비용을 줄이고, 각 AI 도구에 맞는 커스텀셋을 제공합니다.

<br />

## 시작하기

```bash
npm install -D specthread
npx specthread init
npx specthread check
```

`init` 이 규칙 문서, 설정, AI 도구용 파일을 만들고 `check` 가 문서를 검사합니다. 지적은 파일과 줄 번호, 규칙 ID 와 함께 출력됩니다.

```
지적 4 건

  docs/spec/auth.md
        3  toc/stale  목차가 헤딩과 어긋난다 - 항목 2 / 헤딩 3
       10  link/target  대상이 없다 - ./session.md
       14  section-ref/unknown-doc  §3 없는 문서를 가리킨다 - api.md
       20  reference/missing  참조 절이 없다 - 본문 링크 1 대상
```

목차와 참조 절처럼 본문에서 만들 수 있는 부분은 `npx specthread gen --write` 로 고칩니다.

<details>
<summary>init 이 만드는 파일</summary>

```
specthread/
  config.jsonc     설정
  rules.md         문서 형식 규칙
  pending.md       보류 사항 정본
  templates/       spec·plan 문서 골격
AGENTS.md          AI 도구 진입점
CLAUDE.md          @AGENTS.md
.claude/skills/    Claude Code 스킬
.claude/settings.json   파일 수정 후와 응답 종료 시 tidy 를 실행하는 훅
```

기존 `AGENTS.md`, `CLAUDE.md`, 훅 설정 파일이 있으면 specthread 내용만 추가합니다. `--tools codex` 는 `.codex/hooks.json`, `--tools antigravity` 는 `.agents/hooks.json` 에 훅을 추가하고, 두 도구는 `.agents/skills/` 의 스킬을 읽습니다. Claude Code 와 함께 쓰면 스킬 원본은 `.agents/skills/` 에 두고 `.claude/skills/` 에는 원본을 가리키는 링크를 둡니다.

고른 도구는 `config.jsonc` 의 `agentTools` 에 남고, `update` 는 이 도구들을 갱신합니다. 도구를 바꿀 때는 `agentTools` 를 고친 뒤 `update` 를 실행합니다.

</details>

새 버전으로 올릴 때는 패키지를 갱신하고 프로젝트 루트에서 `update` 를 실행합니다. 규칙·템플릿·스킬·훅이 새 버전으로 바뀌고, 남은 정리를 위한 프롬프트가 출력됩니다. 이 프롬프트를 AI 에게 그대로 전달하면 됩니다.

```bash
npm install -D specthread@latest
npx specthread update
```

<br />

## 명령어

```bash
npx specthread init          # 프로젝트 초기화
npx specthread update        # 새 버전으로 갱신
npx specthread check         # 문서 검사
npx specthread check --close docs/work/<name>.md   # plan 종료 전 검사
npx specthread gen           # 생성 결과 미리보기
npx specthread gen --write   # 생성 결과 적용
npx specthread tidy          # 린터·포매터 실행
npx specthread tidy --all    # 모든 항목을 전체 검사로 실행
```

- `check`: 지적이 있으면 종료 코드 1, 설정을 읽지 못하면 2. 터미널이 아니거나 `NO_COLOR` 가 비어 있지 않으면 색 코드 없이 출력. `--close` 는 plan 문서에 남은 확인 항목, 끝나지 않은 작업 단계, 예상 산출물에 적은 문서의 반영 여부도 검사하고, `/plan-close` 가 실행
- `gen`: 목차, 참조 절, 보류 사항 목록 생성. `--write` 없이는 바뀔 파일 목록만 출력
- `tidy`: `config.jsonc` 의 `tidy` 명령을 차례로 실행. 하나라도 실패하면 종료 코드 1
- `update`: 패키지 파일(규칙·템플릿·스킬·훅) 갱신. `config.jsonc`, `pending.md` 는 덮어쓰지 않음. 프로젝트 루트에서 실행. `init --force` 도 같은 동작

규칙 전체와 규칙 ID 는 [`rules.md`](https://github.com/dingPie/specthread/blob/main/scaffold/rules.md) 에 있습니다. `init` 이 같은 파일을 `specthread/rules.md` 로 설치합니다.

<br />

## 작업 흐름

구현 전에 spec 을 읽습니다. 코드 변경이 시스템 동작을 바꾸면 spec 을 갱신하는데, 계획 문서가 있는 작업은 `/plan-close` 에서, 없으면 같은 커밋에서 갱신합니다. 코드와 spec 이 다르면 AI 가 임의로 한쪽에 맞추지 않고 사용자에게 확인합니다. 확인이 필요한 것은 사용자에게 묻고, 이번 작업에서 하지 않기로 한 것만 `PENDING::<종류>::<slug>` 마커로 남깁니다.

```
You: 소셜 로그인 계획 세워줘
AI:  docs/spec/auth.md 확인 후
     docs/work/social-login.md 작성

You: 진행해줘
AI:  세션 방식이 문서와 코드에서 달라 확인이 필요합니다 (추천: 토큰)

You: 이번엔 세션 유지, 토큰 전환은 다음 작업에서
AI:  OAuth 연동 구현, 토큰 전환은
     PENDING::design::oauth-session 으로 보류 등록

You: 정리해줘
AI:  작업 내용을 docs/spec/auth.md 에 반영,
     계획 문서 삭제, check 통과
```

Claude Code, Codex, Antigravity 에서는 아래 스킬로 같은 흐름을 실행합니다. Codex 에서는 `$plan-open` 처럼 부릅니다. 스킬 없이 자연어로 요청해도 `AGENTS.md` 에 적힌 흐름대로 진행합니다.

- `/plan-open`: 작업 계획 문서 작성·확정
- `/plan-run`: 계획에 따른 구현과 기록
- `/plan-close`: 완료된 작업을 spec 에 반영
- `/decision-interview`: 사람이 정해야 할 것(소스 간 충돌, 되돌리기 어려운 결정, 종료 조건, 근거가 없는 사항)을 찾아 번호 붙인 질문으로 확인
- `/convention-check`: 바뀐 코드가 린터로 검사하지 못하는 컨벤션을 지키는지 지침 문서와 대조

plan 스킬은 확인할 것을 `decision-interview` 스킬로 묻습니다. 코드와 명령으로 알 수 있는 사실은 직접 확인하고, 사람이 정해야 할 것만 묻습니다.

검사와 생성은 스킬 없이 `npx specthread check`, `npx specthread gen --write` 로 실행합니다. check 는 규칙별로 해결 방법을 함께 출력합니다.

Codex, Cursor, Copilot, Gemini 는 `AGENTS.md` 를 직접 읽습니다. `init --tools codex,antigravity` 처럼 쓰는 도구를 고르면 그 도구의 훅과 스킬을 설치하고, `claude` 를 빼면 `CLAUDE.md` 와 Claude Code 스킬을 만들지 않습니다.

<br />

## 린터·포매터 연결

린트와 포맷처럼 도구가 검사할 수 있는 규칙은 AI 에게 지시하지 않고 저장소의 린터·포매터가 검사합니다. specthread 는 `config.jsonc` 의 `tidy` 에 적힌 명령을 실행만 하고, 어떤 도구를 쓸지는 정하지 않습니다.

```jsonc
"tidy": [
  { "all": "pnpm run format", "changed": "pnpm exec prettier --write --ignore-unknown" },
  { "all": "pnpm run lint" }
]
```

- `all`: 전체 검사 명령. 저장소에 있는 script·러너를 그대로 기입
- `changed`: 변경 파일 경로를 뒤에 붙여 실행하는 명령. 없으면 언제나 `all` 로 실행
- `extensions`: `changed` 에 넘길 파일의 확장자

`init` 은 `package.json` 의 `format`·`lint` script, `Makefile`·`justfile` target, pre-commit·lefthook 설정을 찾아 `tidy` 후보로 넣습니다. 코드 파일이 있는데 `tidy` 가 없으면 `check` 가 `tool/unconfigured` 로 지적하고, 이 검사를 쓰지 않으려면 `features.tools` 를 `false` 로 둡니다.

AI 에이전트가 파일을 고친 뒤(편집 후 훅)와 응답을 마칠 때(Stop 훅) `npx specthread tidy --hook <도구>` 를 실행합니다. 셸 명령으로 고친 파일은 Stop 훅이 확인하고, 실패하면 에이전트가 한 번 더 진행합니다. 마지막으로 통과한 뒤 바뀐 것이 없으면 다시 실행하지 않습니다.

| 도구 | 훅 설정 파일 | 실패 결과 |
| --- | --- | --- |
| Claude Code | `.claude/settings.json` | 편집 후와 응답 종료 시 에이전트에게 전달 |
| Codex | `.codex/hooks.json` | 편집 후와 응답 종료 시 에이전트에게 전달. 프로젝트 신뢰와 `/hooks` 의 훅 신뢰 필요 |
| Antigravity | `.agents/hooks.json` | 응답 종료 시 에이전트에게 전달 |

린터가 검사하지 못하는 컨벤션은 `convention-check` 스킬이 지침 문서와 대조해 검토합니다. `/plan-run` 이 단계 끝에서 실행하고, 계획 없이 작업할 때는 `AGENTS.md` 안내에 따라 작업을 마치기 전에 실행합니다.

<br />

## 설정

`specthread/config.jsonc` 에서 스캔 경로, 파일 종류, 마커 종류 등을 정합니다. `init` 이 만든 파일에 모든 옵션이 주석으로 설명되어 있습니다.

```jsonc
{
  "path": ["docs/", "src/"],
  "markers": {
    "types": ["system", "design"]
  },
  "skipCheck": [
    // 작성 중인 초안 폴더라 현행 문서 검사에서 뺀다
    "docs/drafts/"
  ]
}
```

`path` 는 기본값과 합치지 않고 교체되므로 `docs/` 도 함께 적습니다. 값을 정한 이유는 그 값 옆에 주석으로 남깁니다. 개인 설정은 `specthread/config.local.jsonc` 에 둡니다.

<br />

## 요구 사항

- Node.js 18 이상
- 외부 의존성 없음

<br />

## 라이선스

MIT
