/**
 * 문서 검사기 진입점. `specthread check [--close <plan 문서>]`
 */
import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import type { PathConfig } from '../config.schema.ts';
import { reflectBasis, shortCommit } from '../checks/plan.ts';
import { EXIT } from '../constants/exit.ts';
import { WORK_DIR } from '../constants/paths.ts';
import { runCheck } from '../run-check.ts';
import type { DocIndex, IndexedFile } from '../types.ts';
import { normalizeConfigPath, underPath } from '../utils/path-match.ts';
import { buildIndex } from '../utils/scan.ts';
import { report } from '../utils/report.ts';
import { isWorkDoc } from '../utils/scope.ts';
import { openProject } from './open-project.ts';

interface PathCountInput {
  root: string;
  path: PathConfig;
  files: string[];
}

/**
 * `config.path` 의 경로마다 색인한 파일 수. 없는 경로는 `없음` 으로 낸다.
 *
 * 규약 파일은 `path` 와 관계없이 색인되므로 전체 문서 수로는 `path` 가 틀린 것을 알 수 없다.
 * 새 프로젝트에는 `docs/` 가 아직 없을 수 있어서 실패로 처리하지 않고 표시만 한다.
 */
const pathCounts = ({ root, path, files }: PathCountInput): string => {
  const entries = [...new Set(path)];
  const parts = entries.map((entry) => {
    if (!existsSync(join(root, entry))) return `${entry} 없음`;
    const base = normalizeConfigPath(entry);

    return `${entry} 파일 ${files.filter((f) => underPath(f, base)).length}`;
  });

  return `검사 경로 ${parts.join(' / ')}`;
};

const fail = (message: string): never => {
  console.error(`[specthread] ${message}`);
  process.exit(EXIT.FAILURE);
};

/** `--close` 다음 인자. 옵션이 없으면 null */
const closeArg = (argv: string[]): string | null => {
  const flagIndex = argv.indexOf('--close');
  if (flagIndex === -1) return null;

  const value = argv[flagIndex + 1];
  if (value === undefined || value.startsWith('--')) {
    return fail('--close 다음에 닫을 plan 문서 경로를 적는다');
  }
  return value;
};

interface CloseInput {
  root: string;
  index: DocIndex;
  arg: string;
}

/** 종료 검사할 plan 문서. 없거나 작업 문서 폴더 밖이면 실행 실패로 끝낸다 */
const closeTarget = ({ root, index, arg }: CloseInput): IndexedFile => {
  const absolute = resolve(process.cwd(), arg);
  const fromRoot = relative(root, absolute);
  const path = normalizeConfigPath(fromRoot);

  if (!existsSync(absolute)) return fail(`plan 문서가 없다 - ${arg}`);
  if (!isWorkDoc(path)) return fail(`작업 문서 폴더(${WORK_DIR}) 밖의 문서다 - ${path}`);

  const file = index.files.get(path);
  if (file === undefined) return fail(`검사 경로(config.path)에 없는 문서다 - ${path}`);
  return file;
};

const { root, config } = openProject();
const index = buildIndex(root, config);
const args = process.argv.slice(2);
const close = closeArg(args);

let closeFile: IndexedFile | undefined;
if (close !== null) {
  closeFile = closeTarget({ root, index, arg: close });
}

// 색인 규모를 먼저 찍는다. 지적 수만 보면 검사가 실제로 대상을 훑었는지 알 수 없다
const counts = { doc: 0, source: 0 };
let headings = 0;
let links = 0;
let sectionRefs = 0;
let markers = 0;
let pendingItems = 0;
for (const f of index.files.values()) {
  counts[f.kind]++;
  headings += f.headings.length;
  links += f.links.length;
  sectionRefs += f.sectionRefs.length;
  markers += f.markers.length;
  pendingItems += f.pendingItems.length;
}

/** 반영 확인 대상 수와 기준. 어느 기준으로 확인했는지 보여 git 단계를 건너뛴 것을 알 수 있게 한다 */
const reflectLabel = (file: IndexedFile): string => {
  const { targets, start, base } = reflectBasis(file, index);
  if (targets.length === 0) return '반영 확인 대상 없음';

  const basis: string[] = [];
  if (start !== null) {
    basis.push('날짜');
  }
  if (base !== null) {
    basis.push(`git ${shortCommit(base)} 이후`);
  }
  const shown = basis.length === 0 ? '확인 기준 없음' : basis.join(', ');

  return `반영 확인 ${targets.length}개: ${shown}`;
};

let ignoredLines = 0;
for (const f of index.files.values()) {
  ignoredLines += f.ignored.size;
}

const indexedPaths = [...index.files.keys()];
const summary = {
  title: '색인',
  lines: [
    `문서 ${counts.doc} / 소스 ${counts.source}`,
    pathCounts({ root, path: config.path, files: indexedPaths }),
    `헤딩 ${headings} / 링크 ${links} / 절 참조 ${sectionRefs}`,
    `마커 ${markers} / 보류 항목 ${pendingItems}`,
    `인라인 억제 ${ignoredLines}`,
  ],
};
if (closeFile !== undefined) {
  summary.lines.push(`종료 검사 ${closeFile.path} (${reflectLabel(closeFile)})`);
}

const findings = runCheck(index, closeFile);
process.exit(report(findings, summary));
