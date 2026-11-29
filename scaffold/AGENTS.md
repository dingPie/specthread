# specthread

**목차**

- [1. 개요](#1-개요)
- [2. SDD 작업 흐름](#2-sdd-작업-흐름)
- [3. 문서 체계](#3-문서-체계)
- [4. 보류 마커](#4-보류-마커)
- [5. 문서 작성 컨벤션](#5-문서-작성-컨벤션)

## 1. 개요

Spec-Driven Development (SDD) 템플릿. 문서가 단일 진실 원천이고 코드는 문서를 구현한다. 설정(`config.jsonc`)과 도구(`check`/`gen`)로 문서 체계를 지원한다.

- **spec 이 정본이다.** 확정된 결정은 spec 에 기록한다. 코드와 spec 이 다르면 임의로 한쪽에 맞추지 않고 사용자에게 확인한다. 추천 기본값은 spec 이다. 진행 중인 plan(`docs/work/`)이 다루는 범위의 차이는 충돌로 보지 않는다.
- **spec 갱신 시점**: 코드 변경이 시스템 동작을 바꾸면 spec 을 갱신한다. plan 이 있는 작업은 plan-close 에서, 없으면 같은 커밋에서 갱신한다.
- **설정**: `config.jsonc` (프로젝트 공유) + `config.local.jsonc` (개인, gitignore 대상).
- **도구**: `npx specthread check` 는 규칙 위반과 해결 방법을 출력하고, `npx specthread gen` 은 참조 절·보류 사항 뷰를 생성한다.
- **코드 정리**: 코드 파일을 고친 뒤에는 매번 `npx specthread tidy` 를 실행하고, 실패하면 출력에 나온 위반을 고친다. 실행할 린터·포매터는 `config.jsonc` 의 `tidy` 가 정한다.

## 2. SDD 작업 흐름

```
1. 스펙 확인 → 2. 현황 점검(check) → 3. 계획 수립 → 4. 구현 → 5. 검증(check) → 6. spec 반영
```

- 구현 전에 spec 을 읽는다. spec 반영 시점은 개요의 "spec 갱신 시점"을 따른다.
- 확인이 필요한 것은 사용자에게 묻고, plan 이 있으면 확인 필요 절에 적는다. 이번 작업에서 하지 않기로 한 것만 `PENDING` 마커로 보류한다 (§4).

## 3. 문서 체계

아래 경로는 고정이다.

| 경로                    | 역할                               |
| ----------------------- | ---------------------------------- |
| `specthread/rules.md`   | 문서 형식 규칙 (코어)              |
| `specthread/project.md` | 설정값의 맥락과 프로젝트 고유 설명 |
| `specthread/pending.md` | 보류 사항 정본                   |

`docs/` 안 문서를 편집할 때는 `rules.md` 를 먼저 읽는다.

## 4. 보류 마커

다른 작업에서 바꿀 임시 코드·데이터·디자인은 `PENDING::<종류>::<slug>` 마커로 명시한다. slug 가 `specthread/pending.md` 항목 하나를 가리킨다.

위치별 표기:

```
코드 / CSS        // PENDING::design::slug
JSON 데이터       "_pending": "design::slug"
Markdown 문서     본문에 `PENDING::design::slug` 인용
```

- 형식·검사 규칙: `rules.md` §4
- 종류 값: `config.markers.types` (`system` 은 코어 예약)
- 시점 라벨: `config.markers.timepoints`
- 종류별 맥락·처리자: `project.md` §2

## 5. 문서 작성 컨벤션

`docs/` 안 문서에 적용되는 핵심 규칙. 전체 규칙은 `rules.md`.

- **목차**: 모든 `##` 헤딩을 나열한다. 꼬리 절 (참조, 보류 사항, 변경 이력) 은 무번호이고 이 순서로 둔다.
- **변경 이력**: 문서 하단에 `| 날짜 | 내용 |` 표. 한 커밋이 한 줄.
- **참조 절**: 도구가 본문 링크를 모아 생성한다. 사람이 쓰지 않는다.
- **빈 섹션**: `해당 없음 - <이유>`. 제목만 두지 않는다.
- **시점·버전 정보**: 본문이 아니라 변경 이력에 남긴다.
