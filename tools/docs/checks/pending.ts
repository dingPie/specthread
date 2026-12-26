/**
 * 관리 문서 항목 형식 (`specthread/rules.md` §4-2).
 *
 * 이 검사는 관리 문서 한 파일에만 걸린다. 항목이 한곳에 모이는 것이 그 문서의 존재
 * 이유라서, 다른 문서에 같은 모양이 나타나면 그건 보류 사항 절 (생성 뷰) 이고
 * 형식이 다르다 - 뷰는 `li`, 정본은 `###` 헤딩이다.
 */
import { posix } from 'node:path';

import type { SpecthreadConfig } from '../config.schema.ts';
import { PENDING_PATH, WORK_DIR } from '../constants/paths.ts';
import { ITEM_AS_LI, ITEM_HEADING, TIMEPOINT_LINE, timepointGlobal } from '../constants/patterns.ts';
import { RULE } from '../constants/rules.ts';
import { summaryBlocks } from '../gen/summary.ts';
import { invertByTarget, pendingSectionBlock } from '../gen/pending-section.ts';
import { eachContentLine } from '../utils/parse.ts';
import { inChangeLog, isWorkDoc } from '../utils/scope.ts';
import type { DocIndex, Finding, IndexedFile } from '../types.ts';

/**
 * 문장이 끝난 흔적.
 *
 * 제목은 문장으로 끝나지 않는다. 헤딩에 종결이 나타나면 본문이 이어붙은 것이다.
 * 글자 수 상한을 쓰지 않는 이유는 그 숫자를 정하는 논쟁이 생기기 때문이다.
 */
const SENTENCE_END = /(다|음|함|것|임)\.(\s|$)|\.\s+\S/;

/** 한 줄 안의 선택지 표기. 둘 이상이면 `li` 로 내야 한다 */
const INLINE_OPTION = /[(（][a-zi0-9]{1,3}[)）]/g;

/** 헤딩 안에 남은 시점 표기. 앵커가 시점에 묶이므로 막는다 */
const TIMEPOINT_INLINE = timepointGlobal();

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 항목의 헤딩이나 본문 한 줄 */
interface ItemLine {
  path: string;
  line: number;
  text: string;
}

/**
 * 항목 헤딩 하나. 제목만 담고 시점·본문은 아래 줄이 갖는다.
 *
 * 시점을 헤딩에서 막는 이유는 앵커다. 헤딩 문자열이 앵커가 되므로 시점이 거기 있으면
 * 마일스톤이 밀릴 때마다 그 항목을 가리키는 링크가 전부 깨진다. `§4-1` 이 같은 이유로
 * 마커에서 시점을 뺐다.
 */
const inspectHeading = ({ path, line, text: title }: ItemLine): Finding[] => {
  const findings: Finding[] = [];
  const at = (rule: Finding['rule'], message: string) =>
    findings.push({ file: path, line, rule, message });

  TIMEPOINT_INLINE.lastIndex = 0;
  if (TIMEPOINT_INLINE.test(title)) {
    at(RULE.PENDING.TIMEPOINT, '작성일과 해결 예정은 헤딩 다음 줄에 적는다 - 헤딩은 앵커가 된다');
  }

  if (SENTENCE_END.test(title)) {
    at(RULE.PENDING.INLINE_BODY, '헤딩은 제목에서 끝난다. 본문은 아래 줄부터');
  }

  if ((title.match(INLINE_OPTION) ?? []).length >= 2) {
    at(RULE.PENDING.INLINE_OPTIONS, '선택지는 `li` 로 낸다');
  }

  return findings;
};

const inspectBody = ({ path, line, text }: ItemLine): Finding[] => {
  const findings: Finding[] = [];

  if (ITEM_AS_LI.test(text)) {
    findings.push({
      file: path,
      line,
      rule: RULE.PENDING.ITEM_SHAPE,
      message: '항목은 `###` 헤딩으로 낸다. `li` 는 앵커를 못 가져 가리킬 수 없다',
    });
  }

  if ((text.match(INLINE_OPTION) ?? []).length >= 2) {
    findings.push({
      file: path,
      line,
      rule: RULE.PENDING.INLINE_OPTIONS,
      message: '선택지는 `li` 로 낸다',
    });
  }

  return findings;
};

/** 시점 줄을 찾기 시작할 항목 헤딩 */
interface HeadingAt {
  line: number;
  config: SpecthreadConfig;
}

/** 항목 헤딩 다음 첫 내용 줄이 시점인지, 해결 예정 라벨이 정의된 것인지 */
const inspectTimepoint = (file: IndexedFile, { line: at, config }: HeadingAt): Finding[] => {
  const { timepoints } = config.markers;
  for (let i = at; i < file.lines.length; i++) {
    const line = file.lines[i].trim();
    if (line === '') {
      continue;
    }

    const stamp = TIMEPOINT_LINE.exec(line);
    if (stamp === null) {
      return [
        {
          file: file.path,
          line: i + 1,
          rule: RULE.PENDING.TIMEPOINT,
          message: '항목 헤딩 다음 줄은 `작성일 <날짜>` 이고 `/ 해결 예정 <라벨>` 이 붙을 수 있다',
        },
      ];
    }
    if (stamp[2] !== undefined && ISO_DATE.test(stamp[2].trim())) {
      return [
        {
          file: file.path,
          line: i + 1,
          rule: RULE.PENDING.TIMEPOINT,
          message: `해결 예정에 달력 날짜를 쓰지 않는다 - ${stamp[2].trim()}`,
        },
      ];
    }
    // 목록이 비어 있으면 라벨을 자유롭게 쓰는 프로젝트다
    const label = stamp[2]?.trim();
    if (label !== undefined && timepoints.length > 0 && !timepoints.includes(label)) {
      return [
        {
          file: file.path,
          line: i + 1,
          rule: RULE.PENDING.UNKNOWN_TIMEPOINT,
          message: `해결 예정 ${label} 이 config.markers.timepoints 에 없다`,
        },
      ];
    }
    return [];
  }

  // 헤딩 뒤에 아무 줄도 없으면 시점 줄이 빠진 것이다
  return [
    {
      file: file.path,
      line: at,
      rule: RULE.PENDING.TIMEPOINT,
      message: '항목 헤딩 다음 줄은 `작성일 <날짜>` 이고 `/ 해결 예정 <라벨>` 이 붙을 수 있다',
    },
  ];
};

/**
 * 절 머리 요약 표 ↔ 항목 일치.
 *
 * 목차·참조 절과 같은 구조다. 생성물이라 손으로 고치면 어긋나고, 어긋남 자체가
 * `docs:generate` 를 돌려야 한다는 신호다.
 */
const inspectSummary = (file: IndexedFile, index: DocIndex): Finding[] => {
  const findings: Finding[] = [];

  for (const { blockStart, blockEnd, block } of summaryBlocks(file.lines, index)) {
    const actual = file.lines.slice(blockStart - 1, blockEnd);
    const rows = (lines: string[]) => lines.filter((l) => l.startsWith('| [')).length;

    if (rows(actual) === 0) {
      findings.push({
        file: file.path,
        line: blockStart,
        rule: RULE.PENDING.SUMMARY_MISSING,
        message: `절 머리에 요약 표가 없다 - 항목 ${rows(block)} 개`,
      });
      continue;
    }
    if (actual.join('\n') !== block.join('\n')) {
      findings.push({
        file: file.path,
        line: blockStart,
        rule: RULE.PENDING.SUMMARY_STALE,
        message: `요약 표가 항목과 어긋난다 - 적힌 것 ${rows(actual)} / 항목 ${rows(block)}`,
      });
    }
  }

  return findings;
};

/**
 * 문서 보류 사항 절 ↔ 관리 문서 백링크 일치.
 *
 * 목차·참조 절과 같은 구조다. 관리 문서를 제외한 모든 문서가 대상이다 -
 * 절 자체가 없는 문서는 `gen/pending-section.ts` 가 건드리지 않으므로 지적도 없다.
 */
const inspectPendingSection = (index: DocIndex): Finding[] => {
  const pending = index.files.get(PENDING_PATH);
  if (pending === undefined) return [];

  const byTarget = invertByTarget(pending);
  const findings: Finding[] = [];

  for (const file of index.files.values()) {
    if (file.path === PENDING_PATH || file.pendingSection === null) {
      continue;
    }
    // 작업 문서는 생성 대상이 아니다 (pendingSectionBlock 과 같은 조건).
    if (isWorkDoc(file.path)) {
      continue;
    }

    const expected = pendingSectionBlock(file, byTarget);
    const actual = file.lines.slice(file.pendingSection.start - 1, file.pendingSection.end);
    const count = (lines: string[]) => lines.filter((l) => l.startsWith('- [`')).length;

    if (actual.join('\n') !== expected.join('\n')) {
      findings.push({
        file: file.path,
        line: file.pendingSection.start,
        rule: RULE.PENDING.SECTION_STALE,
        message: `보류 사항 절이 관리 문서와 어긋난다 - 적힌 것 ${count(actual)} / 관리 문서 ${count(expected)}`,
      });
    }
  }

  return findings;
};

/**
 * 마크다운 링크 전체. 경로 언급을 찾기 전에 지워 같은 링크를 두 번 지적하지 않는다.
 * 라벨에도 경로를 적는 경우가 있어(``[`docs/work/a.md`](...)``) 대상만 지우면 부족하다.
 */
const WHOLE_LINK = /\[[^\]]*\]\([^)\s]+\)/g;

/**
 * 링크가 아닌 작업 문서 파일 경로. 폴더만 적은 언급(`docs/work/`)은 규칙을 설명하는
 * 문장에 쓰이고, `<이름>` 같은 자리표시는 실제 파일이 아니라 보지 않는다.
 */
const WORK_DOC_MENTION = new RegExp(`${WORK_DIR}/[^\\s\`'"()<>\\[\\]]+\\.md\\b`);

/** 링크 대상이 작업 문서 폴더 안인지. 색인 경로는 OS 와 관계없이 `/` 로 잇는다 */
const linksWorkDoc = (from: string, target: string): boolean => {
  const rel = posix.normalize(posix.join(posix.dirname(from), target)).replace(/\/$/, '');

  return rel !== WORK_DIR && isWorkDoc(rel);
};

/**
 * 관리 문서가 작업 문서를 가리키는 곳.
 *
 * 작업 문서는 흡수 후 삭제되므로 항목의 근거를 둘 곳이 아니다. 링크는 삭제 뒤
 * `link/target` 이 잡지만 경로 언급은 잡을 검사가 없어서, 둘 다 삭제 전에 본다.
 * 변경 이력은 과거 기록이라 흡수한 작업 문서 이름이 남는 것이 정상이다.
 */
const inspectWorkRefs = (file: IndexedFile): Finding[] => {
  const findings: Finding[] = [];
  const at = (line: number, message: string) =>
    findings.push({ file: file.path, line, rule: RULE.PENDING.WORK_LINK, message });

  for (const link of file.links) {
    const isWorkLink =
      link.target !== null && !inChangeLog(file, link.line) && linksWorkDoc(file.path, link.target);
    if (isWorkLink) {
      at(link.line, `작업 문서를 링크한다 - ${link.target}`);
    }
  }

  const inspectMention = (raw: string, i: number) => {
    const line = i + 1;
    if (inChangeLog(file, line)) return;
    const mention = WORK_DOC_MENTION.exec(raw.replace(WHOLE_LINK, ''));
    if (mention) {
      at(line, `작업 문서 경로를 적었다 - ${mention[0]}`);
    }
  };

  eachContentLine(file.lines, inspectMention);
  return findings;
};

export const checkPending = (index: DocIndex): Finding[] => {
  const file: IndexedFile | undefined = index.files.get(PENDING_PATH);
  if (file === undefined) return [];

  const findings: Finding[] = [];

  // 코드블록 안은 항목 형식을 보여주는 예시다
  eachContentLine(file.lines, (raw, i) => {
    const line = i + 1;
    if (inChangeLog(file, line)) return;

    const item = ITEM_HEADING.exec(raw);
    if (item) {
      findings.push(...inspectHeading({ path: file.path, line, text: item[2] }));
      findings.push(...inspectTimepoint(file, { line, config: index.config }));
      return;
    }
    findings.push(...inspectBody({ path: file.path, line, text: raw }));
  });

  return [
    ...findings,
    ...inspectWorkRefs(file),
    ...inspectSummary(file, index),
    ...inspectPendingSection(index),
  ];
};
