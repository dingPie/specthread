/**
 * 문서 체계 값 - 여러 곳이 같은 값을 봐야 하는 것들.
 *
 * 두 곳에 같은 값을 두면 한쪽만 고쳤을 때 생성기와 검사기가 어긋난다.
 *
 * 규칙 본문은 `specthread/rules.md` 가 갖는다. 여기는 그 규칙이 쓰는 값만 담는다.
 */

/**
 * 꼬리 절 예약어 (`rules.md` §2-5).
 *
 * 파서가 꼬리 절 경계를 잡는 데 쓰고, 검사기가 본문 절이 이 이름을 쓰는지 본다.
 * 순서가 곧 문서 안 등장 순서다.
 */
export const TAIL = {
  REFS: '참조',
  PENDING: '보류 사항',
  CHANGELOG: '변경 이력',
} as const;

export const TAIL_NAMES = [TAIL.REFS, TAIL.PENDING, TAIL.CHANGELOG] as const;

/**
 * plan 템플릿(`templates/plan.md`)의 절과 열 이름. `check --close` 가 이 이름으로 표를 찾는다.
 * 템플릿과 어긋나면 표를 찾지 못해 검사가 지나가므로, 패키지 테스트가 템플릿과 대조한다.
 */
export const PLAN_CONFIRM = { SECTION: '확인 필요', ITEM: '항목' } as const;

export const PLAN_STEPS = { SECTION: '작업 단계', TASK: '작업', STATUS: '상태' } as const;

/** 예상 산출물 절의 반영 대상 표. `문서` 칸에 링크한 문서를 반영 확인 대상으로 본다 */
export const PLAN_REFLECT = { SECTION: '예상 산출물', DOC: '문서' } as const;

/** plan 을 닫을 수 있는 작업 단계 상태 */
export const CLOSED_STEP_STATUSES: readonly string[] = ['완료', '건너뜀'];
