/**
 * 0.4 에서 바뀐 것: 코드 정리 명령 `tidy` 와 `tool/*` 검사, 편집 후 훅, convention-check 스킬.
 *
 * 훅과 스킬은 `update`(`init --force`) 가 직접 설치한다. 사람이 정할 것은 `tidy` 명령이다.
 */
import { CONFIG_PATH } from "../../constants/paths.ts";
import {
  codeExtensions,
  describeCandidate,
  tidyCandidates,
} from "../../tidy-detect.ts";
import {
  bullets,
  type Step,
  type UpgradeContext,
  type VersionUpgrade,
} from "./context.ts";

/** 코드가 있는데 tidy 가 없으면, 찾은 후보를 주고 고르게 한다 */
const tidySteps = (ctx: UpgradeContext): Step[] => {
  const { config, root } = ctx;
  if (config.tidy.length > 0 || !config.features.tools) return [];
  if (codeExtensions(root).length === 0) return [];

  const lead = `\`${CONFIG_PATH}\` 에 \`tidy\` 가 없어.`;
  const optOut = "쓰지 않을 거면 `features.tools` 를 false 로 둬줘.";
  const candidates = tidyCandidates(root).map(describeCandidate);

  if (candidates.length === 0) {
    return [[`${lead} 저장소의 린터·포매터 실행 명령을 찾아 \`tidy\` 에 적어줘. ${optOut}`]];
  }

  const step = [
    `${lead} 아래 후보 중 저장소에 맞는 것을 \`tidy\` 에 적어줘. ${optOut}`,
    ...bullets(candidates),
  ];

  return [step];
};

export const v0_4: VersionUpgrade = {
  version: "0.4",
  steps: tidySteps,
  staleText: [],
};
