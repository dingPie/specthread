/**
 * specthread/config.jsonc 스키마.
 *
 * 파싱과 검증은 `config-loader.ts` 가 한다. 규약 파일의 위치는 설정이 아니라
 * `constants/paths.ts` 가 갖는다.
 */
import {
  CODE_EXTENSIONS,
  MARKABLE_EXTENSIONS,
  type AgentToolName,
} from "./constants/ecosystem.ts";
import type { RuleGroup } from "./constants/rules.ts";

// ---------------------------------------------------------------------------
// 파일 종류
// ---------------------------------------------------------------------------

/**
 * 파일 종류별 확장자 매핑.
 *
 * - `doc`: 기획 소스. 풀파싱 대상 (헤딩, 링크, 목차, 참조절, 변경이력, 마커).
 * - `source`: 문서 외 참조 파일. 마커 + 절참조 스캔만.
 *
 * JSON 전용 `"_pending"` 키 패턴은 확장자로 내부 자동 분기.
 */
export interface FileKindsConfig {
  doc: string[];
  source: string[];
}

// ---------------------------------------------------------------------------
// 스캔 대상
// ---------------------------------------------------------------------------

/**
 * 프로젝트 경로. 자유 KV - 키는 용도 라벨, 값은 경로 배열.
 * 디렉터리면 재귀 스캔, 파일이면 직접 로드. 파싱 전략은 확장자로 결정.
 *
 * 병합 시 객체 전체를 교체한다. 키 단위로 병합하면 기본 키를 생략으로 지울 수 없다.
 * 규약 파일 (`constants/paths.ts`) 은 여기 적지 않아도 항상 색인한다.
 *
 * 예:
 *   "docs": ["docs/"]                          - docs-only 프로젝트
 *   "source": ["client/src/"], "data": ["data/"] - 소스+데이터
 *   "meta": ["CLAUDE.md", "AGENTS.md"]          - 루트의 개별 파일
 */
export type PathConfig = Record<string, string[]>;

// ---------------------------------------------------------------------------
// 기능 플래그
// ---------------------------------------------------------------------------

/**
 * 기능 단위 on/off. tsconfig 의 strict/noImplicitAny 모델.
 *
 * 규칙은 독립적이지 않다 (heading 이 깨지면 section-ref 가 깨짐).
 * 개별 레벨이 아닌 기능 플래그로 묶는다.
 */
export interface FeaturesConfig {
  /** 마커 체계 전체. false → marker/*, pending/* 검사 + pending 추적 비활성화 */
  markers: boolean;
  /** 참조 절 자동 생성. false → reference/* 검사 + gen references 스킵 */
  references: boolean;
  /** 코드 정리 명령 검사. false → tool/* 검사 비활성화 */
  tools: boolean;
}

// ---------------------------------------------------------------------------
// 코드 정리
// ---------------------------------------------------------------------------

/**
 * `specthread tidy` 가 실행하는 명령 하나. 저장소에 이미 있는 script·러너·도구 명령을 적는다.
 * specthread 는 명령의 의미를 모르고 실행만 한다.
 */
export interface TidyEntry {
  /** 전체 검사 명령. 그대로 실행한다 */
  all: string;
  /** 변경 파일 경로를 뒤에 붙여 실행하는 명령. 없으면 언제나 `all` 로 실행한다 */
  changed?: string;
  /** `changed` 에 넘길 파일의 확장자. 없으면 변경 파일을 모두 넘긴다 */
  extensions?: string[];
}

// ---------------------------------------------------------------------------
// 마커 체계
// ---------------------------------------------------------------------------

export interface MarkersConfig {
  /**
   * 마커 종류. "system" 은 코어 예약, 나머지는 프로젝트 정의.
   * 마커와 관리 문서 항목의 종류가 여기 없으면 `marker/unknown-type`.
   * 예: ["system", "design", "balance", "deps", "style"]
   */
  types: string[];
  /**
   * 처리 시점 라벨. 마일스톤 등.
   * 비어 있지 않으면 `해결 예정` 라벨이 여기 없을 때 `pending/unknown-timepoint`.
   * 비어 있으면 라벨을 검사하지 않는다.
   * 예: ["M1", "M2", "M3"]
   */
  timepoints: string[];
}

// ---------------------------------------------------------------------------
// 검사 제어
// ---------------------------------------------------------------------------

/**
 * skipCheck 항목의 객체 형태.
 * path 에 매칭되는 파일에 대해 only 에 지정한 군만 검사한다.
 */
export interface SkipCheckEntry {
  path: string;
  only: RuleGroup[];
}

// ---------------------------------------------------------------------------
// 루트 설정
// ---------------------------------------------------------------------------

export interface SpecthreadConfig {
  /**
   * init 이 지시 파일·스킬·훅을 만들고 갱신할 AI 도구. `init --tools` 를 주면 그 값이 우선한다.
   * 비어 있으면 기록이 없는 것으로 보고 init 이 프로젝트에서 감지한다.
   */
  agentTools: AgentToolName[];

  /** 스캔 대상 경로. 자유 KV */
  path: PathConfig;

  /** 파일 종류별 확장자 매핑 */
  fileKinds: FileKindsConfig;

  features: FeaturesConfig;
  markers: MarkersConfig;

  /** `specthread tidy` 가 차례로 실행하는 명령 */
  tidy: TidyEntry[];

  /**
   * 문서명 해소 시 무시할 단어.
   * 예: ["spec"] - "spec §4" 가 templates/spec.md 로 잘못 매칭되는 것 방지.
   */
  ignoreDocNames: string[];

  /**
   * 규칙 검사를 건너뛸 경로. 경로 아래 (디렉터리 경계) 의 파일에 적용한다.
   * - string: 해당 경로의 검사·생성을 전부 건너뛴다
   * - { path, only }: 해당 경로에서 지정한 군만 검사·생성한다
   */
  skipCheck: (string | SkipCheckEntry)[];
  /** 참조 절을 만들지 않을 경로. 경로 아래 (디렉터리 경계) 의 문서에 적용한다 */
  skipRefs: string[];

  /** 작업 문서 폴더. 흡수 후 사라지므로 보류 사항 절 생성·검사에서 뺀다 */
  work: string;
}

// ---------------------------------------------------------------------------
// 기본값
// ---------------------------------------------------------------------------

/** 언어 확장자와 마커를 넣을 수 있는 형식을 합친 값. 코드 판정은 이 값이 아니라 `CODE_EXTENSIONS` 를 본다 */
export const DEFAULT_FILE_KINDS: FileKindsConfig = {
  doc: [".md"],
  source: [...CODE_EXTENSIONS, ...MARKABLE_EXTENSIONS],
};

export const DEFAULT_CONFIG: SpecthreadConfig = {
  agentTools: [],
  path: {
    docs: ["docs/"],
  },
  fileKinds: DEFAULT_FILE_KINDS,
  features: {
    markers: true,
    references: true,
    tools: true,
  },
  markers: {
    types: ["system"],
    timepoints: [],
  },
  tidy: [],
  ignoreDocNames: [],
  skipCheck: [],
  skipRefs: [],
  work: "docs/work",
};
