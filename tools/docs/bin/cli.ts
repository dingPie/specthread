#!/usr/bin/env node
import { EXIT } from "../constants/exit.ts";
import { AGENT_TOOL_NAMES } from "../constants/ecosystem.ts";
import { ALL_RULE_IDS } from "../constants/rules.ts";

const [command, ...rest] = process.argv.slice(2);

const usage = `specthread - 스펙(SSoT) 기반 AI 개발 워크플로우·검증 툴킷 (AI-Ready, Human-Readable)

사용법: specthread <command> [options]

commands:
  init [--tools <도구,...>]      프로젝트에 specthread 체계 초기화. 생략하면 설정의 agentTools,
                                 없으면 설치된 파일로 감지, 그것도 없으면 claude
  init --force                   update 와 같다. 현재 폴더에 프로젝트가 없으면 새로 만든다
  update                         패키지 파일(rules·템플릿·스킬·훅)을 새 버전으로 갱신하고
                                 남은 정리를 위한 업데이트 프롬프트 출력
  check                          문서 정합성 검사 (${ALL_RULE_IDS.length}개 규칙)
  check --close <plan 문서>      plan 을 닫기 전 남은 확인 항목, 끝나지 않은 단계,
                                 예상 산출물에 적은 문서의 반영도 검사
  gen [--write]                  참조 절·목차·보류 사항 요약 생성
  tidy [파일...]                 config 의 tidy 명령 실행 (changed 가 있으면 변경 파일만)
  tidy --all                     모든 tidy 명령을 전체 검사로 실행
  tidy --hook <도구>             에이전트의 편집 후 훅과 Stop 훅에서 실행
  help                           이 도움말 표시

도구: ${AGENT_TOOL_NAMES.join(", ")}

examples:
  npx specthread init            새 프로젝트에 specthread 초기화
  npx specthread check           문서 규칙 위반 검사
  npx specthread gen             변경 대상 미리보기
  npx specthread gen --write     실제 적용
  npx specthread tidy            코드를 고친 뒤 린터·포매터 실행

https://github.com/dingPie/specthread`;

const run = async () => {
  switch (command) {
    case "check":
      await import("./check.ts");
      break;
    case "gen":
      await import("./generate.ts");
      break;
    case "tidy":
      await import("./tidy.ts");
      break;
    case "init":
      await (await import("../commands/init.ts")).init(rest);
      break;
    case "update":
      await (await import("../commands/init.ts")).update(rest);
      break;
    case "help":
    case "--help":
    case "-h":
      console.log(usage);
      break;
    default:
      console.log(usage);
      process.exit(command === undefined ? EXIT.OK : EXIT.FAILURE);
  }
};

run();
