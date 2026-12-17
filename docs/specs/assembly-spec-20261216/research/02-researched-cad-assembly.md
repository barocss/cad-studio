# B. 우리가 조사한 CAD들의 어셈블리 기능 정리

> 작성: 2026-12-16. 담당 B (PROMPT.md §2-B). 용어는 `00-glossary.md`를 따른다: 파트(Part)=부품 원본 정의, 인스턴스(Instance/Occurrence)=어셈블리 안에 배치된 파트 복사본, 메이트(Mate)=두 부품 사이 운동 제한 규칙, 조인트(Joint)=메이트 조합으로 만든 1자유도 관절, 자유도(DOF)=남은 이동·회전 수.
> 근거 원칙: 기존 내부 보고서(`~/workspace/research_notes/`)를 1차로 읽고, 부족한 부분만 웹으로 보완했다. 웹 출처는 URL + 접근 날짜(2026-12-16)를 붙였다. 확인 못 한 것은 **미확인**으로 명시한다. 이 문서는 조사·정리만 하며 GitHub 이슈 등록·코드 수정을 하지 않는다.
> BaroCSS 현재 수준의 확정 판정은 D(코드 인벤토리)·E(full QA) 담당이다. 본 문서의 "BaroCSS와 겹치는 것/없는 것"은 기존 보고서 시점의 확인분이며, 기준 시점을 각 항목에 적었다. main은 시간 단위로 움직이므로 현재 상태로 단정하지 않는다.

## 0. 요약 표

| 대상 | 어셈블리 유무 | 메이트/조인트 모델 | 에이전트 표면에서 어셈블리 선언·수정·검증 | 한 줄 판정 |
|---|---|---|---|---|
| SolidCraft | 있음 (중첩 컴포넌트/오커런스) | 조인트형: rigid/revolute/slider/cylindrical/pin-slot/planar/ball + gear/rack-pinion/screw/cam, 접촉 세트, 모션 스터디 | 있음 — "모든 것은 명령" + MCP/CLI/Python SDK 동일 명령, mechanisms 스킬 내장 | 우리와 가장 직접 겹치는 경쟁자. 에이전트 표면 어셈블리도 이미 있음 |
| AgentSCAD | 개념적 어셈블리만 (OpenSCAD 코드 안 다부품) | 없음 — 메이트/조인트 객체 없음. 배치는 코드의 transform | 코드(OpenSCAD) 선언 + 결정적 메시 검사·벤치마크. 메이트 선언 표면 없음 | 검증 방법론이 강점, 어셈블리 모델은 없음 |
| fab-agent | 없음 (단일 부품·FDM) | 없음 | 없음. `assembly_method` 미정이면 prepare 차단하는 요구사항 게이트만 | 어셈블리 비대상. intent 검사·승인 바인딩이 참고점 |
| Sculta | 다부품 씬 있음, 메이트 없음 | 없음 — 관계 배치 연산(`on`, `align`) + 접촉 그래프 lint | 있음 — Sculta-Pipe DSL + MCP 4도구(eval/inspect/tx/export), 접촉 상태 검증 | 선언·검증 표면은 강하나 운동 제한(메이트/조인트)은 없음 |
| ZeroCAD | 배관 체인형 (범용 어셈블리 아님) | 없음 — 구간 체인 + 노드 자동 분류(엘보/티), 치수 전파 | 미확인 (에이전트 표면 확인 못 함) | 연결을 "규칙"이 아니라 "체인 구조"로 푸는 대안 모델 |
| LeoCAD | 있음 (LDraw 부품 배치·서브모델·단계) | 없음 — 격자 스냅 배치, 변환 행렬 배치. 구속 솔버 없음 | 없음 (파일 포맷이 텍스트라 코드 생성은 가능하나 공식 에이전트 표면 없음) | 부품 카탈로그+단계+BOM의 UX 참고. 메이트는 없음 |
| PureCutCNC | 없음 (2.5D CAD/CAM, 판재 네스팅) | 없음 — 네스팅 인스턴스는 가공 배치 | 없음(검색 범위 내, §17) — 레포 MCP는 개발 에이전트 진입점, 제품 자동화는 CAM Plan 제안-승인 | 어셈블리 비대상. 네스팅·CAM Plan이 참고점 |
| Plasticity | 인스턴스 있음, 메이트/조인트 미확인(확인된 범위에서 없음) | 없음(확인 범위) — Place 스냅 배치, 라이브 인스턴스 | 공식 스크립팅/API/MCP 없음(비공식 MCP 시도 존재) | 인스턴스 UX는 강하나 운동 제한·에이전트 표면은 없음 |
| OCCT | 구조만 있음 (XCAF: 정의/인스턴스/위치 분리) | 없음 — 메이트/조인트 개념 자체가 커널에 없음 | C++ API로 구조 선언·교환(STEP) 가능. 검증은 형상 유효성·간섭 등 커널 연산 | 기반·오라클. 어셈블리 "구조 교환"의 기준선 |
| FreeCAD | 있음 (Assembly 워크벤치, 1.0부터 코어) | 조인트형 + 기하 구속 + 연동 조인트(gear/belt/rack/screw), Ondsel 솔버 | Python API로 조인트 객체 생성 가능(내부 속성 스키마 직접 기입, §19). 공식 MCP 없음(§16), 헤드리스는 공식 | 오픈소스 중 가장 완성된 메이트/조인트 솔버 참고 |
| build123d | 코드형 어셈블리 있음 | 조인트 쌍(pair) 모델: Rigid/Revolute/Linear/Cylindrical/Ball. 솔버 아님 — 1회 재배치 | 코드(Python) 선언 그 자체. 검증은 사용자가 코드로 작성 | "코드로 선언하는 조인트"의 가장 가까운 선례. 단 구속 유지 없음 |
| RonaldCAD | 해당 없음 (프리랜서 설계 서비스) | 해당 없음 | 해당 없음 | **참고 전용 — 백로그 금지** (사용자 결정 유지) |
| Mochi3D | 없음 (SVG/텍스트→puffy 3D 그래픽) | 없음 | 미확인 | **참고 전용 — 백로그 금지** (사용자 결정 유지) |

핵심 결론 먼저: 조사 대상 중 **메이트/조인트를 1급 객체로 갖고 에이전트 표면(MCP/CLI/코드)에서 선언·수정·검증까지 되는 곳은 SolidCraft뿐**이다. FreeCAD는 솔버와 Python API가 있으나 공식 에이전트 표면은 확인되지 않았고, build123d·Sculta·AgentSCAD는 코드 선언은 되나 운동 제한을 유지·해석하는 모델이 없다. 자세한 차별점 지점은 §14.

---

## 1. SolidCraft

근거: 내부 보고서 `research_notes/solidcraft-analysis-20261210-2158/report.md` (조사일 2026-12-11, 공식 사이트 verified live, GitHub/문서 2026-12-10 크롤). 아래 기능 주장은 그 보고서의 출처 표기를 따른다.

- **어셈블리 유무: 있음.** 중첩 컴포넌트/오커런스(인스턴스), 모션 스터디·모션 링크, 접촉 세트, 간섭·클리어런스 검사, 질량 특성, BOM, 분해도를 `docs/features.md`(명령 레지스트리에서 생성) 기준으로 확인했다. STEP AP242로 바디명·색·어셈블리 구조를 내보내고, STEP 임포트 시 어셈블리·단위·이름·색을 읽는다. URDF/MJCF/SDF 내보내기도 있다.
- **메이트/조인트 모델: 조인트형(운동 종류 선언형).** rigid / revolute / slider / cylindrical / pin-slot / planar / ball의 기본 조인트와 gear / rack-pinion / screw / cam의 연동 조인트가 열거돼 있다. 즉 SolidWorks식 기하 메이트(coincident/concentric 등)를 쌓는 방식이 아니라, Fusion/FreeCAD식 "조인트 종류를 고르면 남은 자유도가 정해지는" 방식에 가깝다. 단, 각 조인트의 자유도 수·한계(limit) 설정·과구속 진단 UX의 세부 동작은 내부 보고서에서 확인되지 않았다 — **미확인**.
- **에이전트 표면: 있음, 가장 강함.**
  - "Everything the user can do is a *command* with JSON parameters" — 툴바·다이얼로그·스크립트·CLI·제어 채널·MCP가 같은 명령을 실행한다(https://docs.solidcraft.io/, 내부 보고서 경유).
  - MCP 서버(`solidcraft-cli mcp`, stdio/Streamable HTTP/브리지/헤드리스), 코어 도구 9개 기본 노출 + `find_commands`/`call_command`/`batch`(원자적, rollback 기본)/`measure`/`inspect_design`/`screenshot`.
  - 명령 스키마에서 생성되는 타입드 Python SDK(`pip install solidcraft`) — 모든 엔진 명령이 타입드 메서드.
  - MCP에 내장된 Agent Skills 6종 중 `solidcraft-mechanisms`가 "어셈블리·조인트(월드 좌표 배치), 모션 링크, 액추에이터 같은 닫힌 루프, 접촉 세트, 모션 스터디 — 해석값 대조"를 담당한다. 즉 에이전트에게 어셈블리 작성법을 스킬 문서로 가르치는 구조까지 있다.
  - 검증: `measure`, 간섭·클리어런스 검사 명령, 스크린샷, `view.pick`(월드 ray → 바디·면·법선). 조인트 자유도/과구속 상태를 에이전트가 수치로 조회하는 전용 명령이 있는지는 **미확인**.
- **BaroCSS와 겹치는 것:** 자체 커널 + 브라우저 실행 + MCP 에이전트 표면 + 어셈블리/조인트/BOM/분해/URDF·MJCF 내보내기라는 조합 자체가 겹친다(내부 보고서: "가장 직접적인 경쟁자"). 우리 쪽도 메이트+커넥터, 조립 단계, BOM이 구현돼 있음이 2026-12-14 클론 기준으로 확인돼 있다(§7 LeoCAD 항목의 내부 보고서 근거).
- **BaroCSS에 없거나 약한 것(내부 보고서 기준, 2026-12-11 시점):** 타입드 Python SDK, MCP 내장 스킬 조회(`skill_reference`), 공유 웜 세션 HTTP MCP, mechanisms 전용 스킬. 어셈블리 관점에서는 "에이전트가 조인트를 월드 좌표로 배치하는 법을 스킬로 문서화하고 해석값과 대조하는 검증 루프"가 우리에게 확인되지 않은 부분이다. 현재 main에서 해소됐는지는 D 담당 확인 필요 — **미확인**.

## 2. AgentSCAD

근거: 내부 보고서 `research_notes/agentscad-fabagent-20261214/report.md` (2026-12-14). 행동 주장은 저자 문서 기준, 코드 미실행이라고 보고서가 명시한다.

- **어셈블리 유무: 개념적으로만.** 자체 커널이 없고 OpenSCAD 위에 에이전트 하네스를 얹었다. 다부품 모델은 OpenSCAD 코드 안의 모듈+transform으로 표현되며, 어셈블리 문서/인스턴스/메이트 객체는 없다.
- **메이트/조인트 모델: 없음.** 배치는 코드 좌표가 전부다. 대신 **Functional Assembly Benchmark**(13 패밀리 126 케이스, 연구자 레퍼런스 27 + 적대적 제출 93 중 82 거부·11 명시적 unsupported, 모델 호출 0회)가 "어셈블리가 기능하는가"를 증거 레이어 12개, 5상태 PASS/FAIL/SKIP/ERROR/NOT_RUN(NOT_RUN 승격 금지), 해시 바인딩으로 검증한다. 예: 슬라이더-크랭크 과제에서 분해 순서(가이드를 키보다 먼저 빼야 함)가 막히는지까지 검사한다(https://github.com/Kevoyuan/AgentSCAD, 접근 2026-12-16).
- **에이전트 표면:** MCP 프로파일 계층(core 5 / modeling 14 / verification 18 / agent 28 / full 52), 단일 연산 레지스트리(CLI/MCP/SDK 동일 envelope, 종료 코드 0–10), 결정적 기하 검사 + 수리 예산. 어셈블리는 "OpenSCAD 코드로 선언 → 메시 측정으로 검증"이며, 메이트를 선언·수정하는 표면은 없다.
- **BaroCSS와 겹치는 것:** 에이전트 표면 + 결정적 검증 + 벤치마크라는 방향. 우리도 오라클/벤치/QA 레인이 있다(내부 보고서 대조).
- **BaroCSS에 없는 것:** 어셈블리 기능 검증에 특화된 적대적 벤치마크 방법론(거부되어야 할 제출을 거부하는지까지 채점). 반대로 AgentSCAD에 없고 우리에게 있는 것: B-Rep 커널, 메이트/인스턴스 문서 모델, STEP 어셈블리 교환. 즉 어셈블리 "모델"은 우리가 위, 어셈블리 "검증 방법론"은 배울 점이 있다.

## 3. fab-agent

근거: 내부 보고서 `research_notes/agentscad-fabagent-20261214/report.md` (2026-12-14).

- **어셈블리 유무: 없음.** "Describe a part. Get it made." — 단일 부품·FDM 전용. build123d(OCCT) 기반이라 기하 바닥은 빌려 쓴다.
- **메이트/조인트 모델: 없음.** 어셈블리와 닿는 유일한 지점은 요구사항 단계의 게이트다: `assembly_method`(조립 방법)가 미정이면 prepare를 차단하고, 막는 질문만 기본값 제안과 함께 던진다. 즉 어셈블리를 모델링하는 게 아니라 "어떻게 조립할 것인가"를 요구사항으로 확정시키는 장치다.
- **에이전트 표면:** intent 선언 검사(mirror/material_at/empty_at/tool_access를 선언하고 boolean 부피로 정량 검사, intent 없으면 그 자체가 실패), fit-case 레지스트리(실물과의 맞춤을 검사), 승인 바인딩(파일 sha256 + 기계 + 1회). 어셈블리 선언 표면은 없다.
- **BaroCSS와 겹치는 것/없는 것:** 어셈블리 기능으로는 겹치는 것이 없다. 참고점은 두 가지: (1) 조립 방법을 요구사항 게이트로 강제하는 패턴, (2) "유효하지만 틀린 형상"을 잡는 intent 선언 — 어셈블리에서는 "이 두 부품은 접촉해야 한다/간극이 있어야 한다" 같은 선언 검사로 번역될 수 있다(이는 본 문서의 해석이며 fab-agent의 기능 주장이 아니다).

## 4. Sculta

근거: 내부 스테이징 `research_notes/sculta-20261215/staged-issues.md` (2026-12-15, 출처 https://sculta3d.com/ 및 GitHub RubelAhmed10/Sculta) + 웹 보완(아래 URL, 접근 2026-12-16). 내부 보고서 시점 이후 기능이 빠르게 늘고 있어(아래 lint 등), 시점 차이를 감안해야 한다.

- **어셈블리 유무: 다부품 씬은 있음, 메이트 어셈블리는 없음.** MIT Rust/WASM 에이전트 우선 3D 엔진으로, 쿼드 메시/CSG/SDF 기반이며 B-rep/STEP 중심이 아니다(내부 보고서; 단 웹 보완 출처는 analytic B-Rep STEP 내보내기를 주장한다 — https://skillagent.dev/skill/wrong-nebula/sculta, 접근 2026-12-16. 내부 보고서와 상충하므로 **미확인**으로 둔다). 이름 붙은 파트 여러 개를 한 씬에 두고 `--scene`으로 함께 내보내는 다부품 구성이 있다.
- **메이트/조인트 모델: 없음.** 대신 관계 배치 연산이 있다: `| on(base)`, `| align(axis, min|center|max, val)` 같은 상대 배치와 `clearance(a, b)` 거리 질의(위 skillagent 출처). 이는 메이트(운동 제한 규칙)가 아니라 1회성 배치 연산이다 — 배치를 유지하며 드래그/재배치하는 솔버가 있다는 근거는 확인되지 않았다.
- **에이전트 표면: 있음, 선언·검증 중심.**
  - Sculta-Pipe DSL(선언적 파이프 언어, 의미 셀렉터 `top_rim`/`vertical` 등)로 파트를 코드처럼 작성. 공유 파라미터, `def` 매크로, 컴프리헨션으로 어셈블리 전체를 1–2회 eval로 배치하는 워크플로를 권장한다(https://www.vibeindex.ai/skills/wrong-nebula/sculta/sculta, 접근 2026-12-16).
  - MCP 4도구(eval/inspect/tx/export), strict 모드에서 non-manifold 결과 자동 롤백, delta-first 공간 diff 반환.
  - **어셈블리 검증:** `sculta lint` / `inspect({lint: true})`가 파트 쌍 접촉 그래프를 결정적으로 검사한다 — INTERSECTING / CONTACT / NEAR_GAP / DISJOINT 분류, 깨끗하면 추가 토큰 0(위 skillagent 출처; https://fervorai.dev/articles/sculta-lets-ai-agents-build-3d-parts-without-scripting-blender-blind/, 접근 2026-12-16). 즉 "부품들이 닿아야 할 곳에 닿고, 겹치지 않고, 떠 있지 않은가"를 에이전트가 수치로 받는 표면이 있다.
- **BaroCSS와 겹치는 것:** 에이전트 우선 표면, DSL, 스크린샷 자가 검증, 간섭/접촉 검사라는 방향. 내부 보고서 기준 우리도 렌더 스크린샷 검증·B-rep strict 검증·GLB 내보내기가 있다.
- **BaroCSS에 없는 것/약한 것:** 접촉 그래프 lint처럼 "어셈블리 상태 한 줄 요약"을 에이전트 응답에 기본 포함하는 형태는 우리에게 확인되지 않았다(**미확인**, D 담당). 반대로 Sculta에 없고 우리에게 있는 것: 메이트/조인트 운동 제한, B-rep 커널, 인스턴스 문서 모델. Sculta의 메시/SDF 접근 자체는 가져오지 않기로 이미 결정돼 있다(내부 보고서 경계).

## 5. ZeroCAD

근거: 내부 스테이징 `research_notes/chain-sweep-20261214/staged-issues.md` (2026-12-14) + 웹 보완.

- **주의 — 동명 제품이 여럿이다.** 우리가 조사한 ZeroCAD는 "일본 개인 개발, 브라우저 배관 CAD"(ZeroCAD 2.0)다. 웹 검색에서는 iPad 배관 CAD 앱(https://apps.apple.com/jp/app/zerocad/id6824132987, 접근 2026-12-16 — 배관 루트 작도, 엘보/티/플랜지 배치, 재료표·절단표 출력) 외에, 기계 CAD를 표방하는 별개 제품들(Black Zero Labs의 ZeroCAD, 구 ZeroCAD에서 개명한 RestCAD)도 나온다. 이들을 우리 조사 대상과 동일시하면 안 되며, 본 절은 배관 CAD 쪽만 다룬다. 브라우저판과 iPad 앱이 같은 제품인지는 **미확인**.
- **어셈블리 유무: 범용 어셈블리는 없음, 배관 체인이 그 역할.** 방향+길이 입력만으로 구간을 이어 붙이고, 꺾이는 곳에 엘보가 자동으로 들어가며, 중간 치수를 바꾸면 하류 전체가 따라 움직인다. 스케치 모드 진입이 없는 3D 직접 모델링이다(내부 보고서).
- **메이트/조인트 모델: 없음.** 연결은 규칙(메이트)이 아니라 구조(구간 체인 + 노드 자동 분류: 직선/엘보/티/끝단)로 표현된다. 치수 전파가 곧 구속 유지 역할을 한다.
- **에이전트 표면: 미확인.** MCP/CLI/코드 선언 표면을 확인하지 못했다.
- **BaroCSS와 겹치는 것/없는 것:** 우리에게 체인 데이터 모델(구간 목록이 1급 객체 + 치수 전파)은 2026-12-14 클론 기준 확인되지 않았고, 그래서 체인 스윕 이슈가 스테이징됐다. 어셈블리 규격 관점의 시사점: 모든 연결이 메이트 솔버를 거칠 필요는 없으며, 체인형 연결(배관·프레임·하니스)은 구조 자체가 구속인 모델이 더 단순할 수 있다. 단 이는 배관 도메인 특화이며 범용 어셈블리 대체재가 아니다.

## 6. LeoCAD

근거: 내부 보고서 `research_notes/leocad-purecutcnc-20261214/report.md` (2026-12-14, LeoCAD 자체보다 barocss 대조 중심) + 웹 보완.

- **어셈블리 유무: 있음 (부품 배치형).** LDraw 부품 라이브러리 기반 가상 LEGO CAD. 모델은 텍스트 파일(.ldr/.mpd)이며 각 행이 부품 하나를 색·위치·3×3 회전 행렬로 배치한다. 서브모델(중첩), 조립 단계(STEP), 단계별 부품표가 포맷 차원에서 지원된다(https://geekychris.github.io/tools/ldraw/, 접근 2026-12-16 — LDraw 포맷 설명). LeoCAD 자체의 단계 숨김(STEP_HIDE) 등 확장도 있다(https://github.com/TobyLobster/ImportLDraw/releases, 접근 2026-12-16).
- **메이트/조인트 모델: 없음.** 연결점 구속 솔버가 아니라 격자(스터드) 스냅 배치다. 부품 간 관계는 좌표로만 남고, 한 부품을 움직여도 연결된 부품이 따라오지 않는다(포맷에 구속 정보가 없음).
- **에이전트 표면: 공식 표면 없음.** 다만 포맷이 단순한 텍스트라 코드로 생성·파싱하기 쉽고, 서드파티 Python 라이브러리(pyldraw3 등)가 부품 배치·서브모델·단계·BOM을 코드로 다룬다(https://pypi.org/project/pyldraw3/, 접근 2026-12-16). 이는 LeoCAD의 에이전트 표면이 아니라 포맷 생태계다.
- **BaroCSS와 겹치는 것(내부 보고서, 2026-12-14 클론 기준):** 부품 카탈로그(`barocss-cad-parts`), mate+connector 연결 모델(`assembly/connectors.ts`, `partMateConnectors.ts`), 드래그 정렬 스냅, 조립 단계(`assembly/steps.ts`, 단 프레젠테이션 전용), BOM 모듈 — 즉 LeoCAD가 가진 것 대부분을 우리는 이미 갖고 있고 메이트까지 있다.
- **BaroCSS에 없는 것(내부 보고서):** 격자 단위 배치 모드(브릭식 grid placement + 연결점 근접 스냅), 조립 설명서 내보내기(인쇄용 PDF/HTML + 단계별 부품표), LDraw 가져오기/내보내기.

## 7. PureCutCNC

근거: 내부 보고서 `research_notes/leocad-purecutcnc-20261214/report.md` (2026-12-14) + 웹 보완.

- **어셈블리 유무: 없음.** 브라우저 2.5D CAD/CAM으로, 스케치 형상 → 가공 연산 → 툴패스 미리보기·시뮬레이션이 본체다(https://github.com/purecutcnc/purecutcnc/blob/HEAD/README.md, 접근 2026-12-16). STEP 임포트는 테셀레이션해 솔리드마다 모델 피처로 만들며, 어셈블리 구조를 메이트로 해석하지 않는다.
- **메이트/조인트 모델: 없음.** 닿는 지점은 판재 네스팅뿐이다: 부품 복사본을 스톡 위에 커터 간격·클램프 회피·큰 부품 구멍 속 배치까지 고려해 배열하고, 복사본은 원본 정의에 연결된 인스턴스다(https://github.com/PureCutCNC/purecutcnc/releases/tag/v0.5.0, 접근 2026-12-16). 이는 조립이 아니라 가공 배치다.
- **에이전트 표면: 미확인.** 공식 MCP/CLI 어셈블리 표면을 확인하지 못했다. CAM Plan(형상을 읽어 연산·공구를 제안하되 사용자가 검토·편집하기 전에는 만들지 않음)은 제안-승인 패턴으로 참고할 만하다(위 릴리스 노트).
- **BaroCSS와 겹치는 것/없는 것:** 어셈블리 기능으로는 겹치는 것이 없다. 내부 보고서의 갭(외부 포스트프로세서 변환기, CNC 안전 계약, SVG 임포트, 단일선 폰트)은 CAM 영역이며 본 문서 범위 밖이다.

## 8. Plasticity

근거: 내부 스테이징 `research_notes/nk-custom-solver-20261216/staged-issues.md` (2026-12-16, nk의 커스텀 솔버 실험 중심 — 어셈블리 기능 조사는 아님) + 웹 보완. Plasticity 자체의 어셈블리 기능은 이번에 웹으로 처음 확인한 부분이 많아, 확인 범위를 명시한다.

- **어셈블리 유무: 인스턴스 기반 다부품 구성은 있음, 메이트 어셈블리는 확인 범위에서 없음.**
  - 2025.3에서 인스턴스 시스템 도입: Solid/Sheet/Curve/Group의 라이브 인스턴스(원본 변경이 전파), Realize Instances로 개별 편집 가능한 바디로 변환, Mirror/Array도 인스턴스 지원(https://www.cgchannel.com/2025/12/plastic-software-releases-plasticity-2025-3/, 접근 2026-12-16).
  - 인스턴스는 변환(위치·피벗·회전·스케일)+재질+원본 참조만 저장하고 독립 편집 불가(https://plasticity-document-revisions.vercel.app/solid/create-solid-and-sheet-instance, 접근 2026-12-16).
  - Place 명령(Ctrl+D)으로 참조점 스냅 배치, `I` 토글로 인스턴스/독립 복사 전환, 스케일·회전·뒤집기 지원(https://plasticity-document-revisions.vercel.app/common/place, 접근 2026-12-16). 공식 채널 영상도 나사 인스턴스를 구멍 중심에 스냅해 복제하는 흐름을 보여준다(https://www.instagram.com/reel/DYONxcYtAtc/, 접근 2026-12-16).
  - 자산 팩(Assets): 미리 만든 객체 묶음을 드래그해 Place로 삽입, 링크된 자산 새로고침(https://plasticity-document-revisions.vercel.app/plasticity-essentials/plasticity-interface/assets, 접근 2026-12-16).
  - 메이트/조인트/자유도 솔버의 존재는 공식 매뉴얼 확인 범위에서 찾지 못했다. 일부 2차 사이트가 "assembly mates/constraints"를 주장하나(https://archivelabs.me/plasticity/, 접근 2026-12-16) 공식 문서로 뒷받침되지 않아 **미확인**으로 둔다. 상용 CAD식 어셈블리 구속이 없다는 쪽이 현재 근거에 부합한다.
- **에이전트 표면: 공식 표면 없음.** 공식 스크립팅/API/MCP가 없다는 비공식 MCP 프로젝트의 조사 기록이 있다(https://github.com/ozymandi/PlasticityMCP/blob/main/task.md, 접근 2026-12-16 — 비공식·버전 고정·내부 API 의존). nk의 글(전용 필렛 솔버 실험)도 제품 표면이 아니라 커널 알고리즘 논의다(원문 직접 접근 불가, 수치는 보도된 실험으로만 인용 — 내부 스테이징).
- **BaroCSS와 겹치는 것:** 인스턴스(원본 전파) 개념, 스냅 배치 UX, 자산/카탈로그 삽입 흐름.
- **BaroCSS에 없는 것/배울 것:** Place의 "참조점→목적지 참조점" 2클릭 복제+인스턴스 토글 같은 배치 UX의 단순함. 반대로 Plasticity에 없고 우리에게 있는 것: 메이트/조인트, 에이전트 표면(MCP/CLI), 브라우저 실행.

## 9. OCCT (기반·오라클 관점)

근거: 내부 보고서 `research_notes/barocss-cad-engine-analysis-20261210-2122/report.md` + 웹 보완. OCCT는 경쟁 제품이 아니라 커널/교환 기반이며, 우리도 OCP 오라클 리더 스크립트로 비교에 쓰고 있다(내부 보고서).

- **어셈블리 유무: 구조만 있음.** XDE/XCAF가 형상 정의와 위치를 분리한다: 셰이프는 위치 없는 정의로 저장되고, 어셈블리는 같은 셰이프를 서로 다른 위치로 참조하는 컴포넌트들의 집합이며, 인스턴스는 위치를 가진 복제다. 이름·색·재질·PMI 등 속성이 라벨 트리에 붙고, STEP/IGES로 읽고 쓴다(https://occt3d.com/dev/doc/overview/html/occt_user_guides__xde.html, 접근 2026-12-16).
- **메이트/조인트 모델: 없음.** OCCT에는 운동 제한 개념이 없다. 어셈블리는 "정의 + 인스턴스 + 변환"의 정적 구조이며, 구속 해석은 상위 애플리케이션(FreeCAD 등)의 몫이다.
- **에이전트 표면:** C++ API(및 바인딩)로 구조를 선언·순회·교환할 수 있다. 검증은 커널 연산(형상 유효성, 부피/면적/무게중심 같은 validation properties, 간섭 계산 등)으로 가능하나, "어셈블리가 올바르게 구속됐는가" 같은 의미 검증은 없다.
- **BaroCSS와의 관계:** 겹침/부재가 아니라 기준선이다. (1) STEP 어셈블리 교환 시 정의/인스턴스/위치 분리라는 XCAF 모델이 사실상 표준 형태이므로, 우리 문서 모델이 STEP AP242로 나갈 때 이 구조와 대응해야 한다. (2) 오라클 관점: 같은 STEP을 OCCT로 읽어 부피·면적·유효성을 대조하는 교차 검증이 가능하다(내부 보고서의 기존 사용 방식). OCCT 대비 정량 비교표는 내부 보고서 시점에 없었으며, 본 문서에서도 만들지 않는다.

## 10. FreeCAD (기반·오라클 관점)

근거: 웹 보완(내부 보고서에는 FreeCAD 어셈블리 전담 조사가 없음). 공식 위키가 아닌 문서 미러와 Ondsel 블로그를 썼으므로 출처 성격을 명시한다.

- **어셈블리 유무: 있음.** 1.0(2024-11-19)부터 Assembly 워크벤치가 코어에 들어갔고, Ondsel 솔버(다물체 동역학 솔버 MbD 계열)가 조인트 구속을 해석한다(https://w0rxbend.github.io/saltmere/articles/cad-3dprint/2026-07-26-freecad-1-0-assembly-workbench/, 접근 2026-12-16 — 2차 해설). 어셈블리는 문서 트리의 컨테이너 객체이며, 부품은 링크(기본) 또는 복사로 삽입되고, 최소 하나의 부품을 grounded로 고정한다.
- **메이트/조인트 모델: 조인트형 + 기하 구속 + 연동.**
  - 기본 조인트: Fixed(6자유도 제거), Revolute(회전 1), Slider(병진 1), Cylindrical(회전+병진 2), Ball(회전 3).
  - 기하 구속: Distance, Parallel, Perpendicular, Angle, (초기 목록에는 Planar, Tangent도 있었음 — https://www.ondsel.com/blog/assembly-workbench-preview/, 접근 2026-12-16).
  - 연동 조인트: Gears, Belt, Rack and Pinion, Screw — 새 기하 구속이 아니라 기존 두 조인트의 운동 비율을 묶는다.
  - 조인트는 두 부품의 기하 피처(면/모서리/좌표계)를 선택해 선언하고, 각 피처에 조인트 좌표계(JCS)가 생성·표시된다. Revolute/Slider에는 운동 한계(limit) 속성이 있다. 부품을 잡고 끌면 구속 하에서 움직인다(위 Ondsel 블로그).
  - (https://robertmassaioli.github.io/freecad-docs/assembly/concepts/joint-types/ 및 https://robertmassaioli.github.io/freecad-docs/assembly/tools/, 접근 2026-12-16 — 문서 미러)
- **에이전트 표면:** Python API로 조인트 객체를 문서에 추가할 수 있다(위 joint-types 문서의 Python API 절, 단 API 문서화는 새롭고 불완전하다고 2차 해설이 지적). 공식 MCP 표면의 존재는 **미확인**. 즉 코드 선언은 가능하나 에이전트 전용 표면(도구 스키마·거부 코드·검증 응답)은 확인되지 않았다.
- **BaroCSS와 겹치는 것:** 조인트 종류 체계, 연동 조인트, grounded 개념, 드래그 솔버라는 큰 그림. 우리 메이트 목록(PROMPT E절: Coincident/Distance/Angle/Cam/Fastened/Ball/Universal/Cylindrical/Gear/Rack and Pinion/Screw + Concentric/Tangent/Lock 노출 여부 미확인)과 비교하면 종류 폭은 비슷하거나 우리가 넓다.
- **BaroCSS에 없는 것/배울 것:** JCS를 화면에 표시해 "어디를 기준으로 구속됐는지"를 보이게 하는 UX, 연동 조인트를 "기하 구속이 아닌 운동 비율"로 분리한 모델, 과구속/부족구속을 자유도 계산으로 설명하는 문서화. 반대로 FreeCAD에 없고 우리에게 있는 것: 브라우저 실행, MCP 에이전트 표면, 에이전트 우선 검증 루프.

## 11. build123d (기반·오라클 관점)

근거: 웹 보완(공식 문서). fab-agent가 이 위에 서 있다.

- **어셈블리 유무: 코드형 어셈블리 있음.** 파트에 이름 붙은 조인트를 달고, 조인트 쌍을 연결해 상대 배치를 정한 뒤 Compound(어셈블리)에 담아 상대 위치를 유지한다(https://build123d.readthedocs.io/en/latest/how_to/joints.html, 접근 2026-12-16).
- **메이트/조인트 모델: 조인트 쌍(pair) 모델, 솔버 아님.**
  - 종류: RigidJoint(고정), RevoluteJoint(힌지, axis/angle_reference/angular_range), LinearJoint(슬라이더, linear_range), CylindricalJoint(회전+병진), BallJoint(짐벌, 3각도 범위).
  - 조인트는 항상 쌍으로 연결된다(예: RevoluteJoint는 RigidJoint에 attach, angle 인자로 현재 포즈 지정).
  - **핵심 한계(공식 문서 명시):** `attach`/`connect_to`는 1회성 재배치일 뿐 두 부품을 묶지 않는다. 이후 상대 위치 유지는 어셈블리(Compound)에 담거나 불리언으로 합치는 것으로만 이뤄진다. 즉 파라미터를 바꿔 재실행하면 배치가 다시 계산되지만, 실행 중 구속을 유지·해석하는 솔버나 과구속 진단은 없다.
- **에이전트 표면:** Python 코드 그 자체가 선언 표면이다. 에이전트가 코드를 쓰고 실행해 결과를 측정하는 루프는 가능하나, 검증(간섭·자유도·접촉)은 사용자가 코드로 작성해야 하며 구조화된 거부/진단 응답은 없다.
- **BaroCSS와 겹치는 것:** "조인트에 이름(label)을 붙이고 코드로 선언한다"는 형태, 조인트 종류 체계.
- **BaroCSS에 없는 것/배울 것:** 조인트 선언 문법의 간결함(라벨+축+범위). 반대로 build123d에 없고 우리에게 있는 것: 구속 유지 솔버, 문서 모델(인스턴스/메이트 영속), UI, MCP 표면, 거부 코드 체계. 코드 선언만으로는 "수정 시 메이트가 유지되는가"를 보장할 수 없다는 점이 build123d 모델의 경계다.

## 12. RonaldCAD — 참고 전용, 백로그 금지

근거: 내부 보고서 `research_notes/ronaldcad-reference-20261214/report.md` (2026-12-14). **사용자 결정: 백로그로 만들지 않고 참고로만 둔다. 이 표시를 유지한다.**

- 스페인어권 프리랜서 CAD 설계 서비스(SolidWorks 모델링, 공차·재료표 포함 제작 도면, FEA 구조 계산, 계산 보고서 "memorias de cálculo"). 제품이 아니라 서비스이므로 어셈블리 기능·메이트 모델·에이전트 표면은 해당 없음.
- 참고점(내부 보고서): 파는 것은 부품이 아니라 납품물 묶음(도면+BOM+계산 보고서+표준 근거)이라는 제품 형태. 어셈블리 규격과는 직접 관련이 없으며, 이 문서에서 백로그 후보로 전환하지 않는다.

## 13. Mochi3D — 참고 전용, 백로그 금지

근거: 사용자 공유 시점의 기록(2026-12-14, MEMORY.md) + 웹 검색. **사용자 결정: 백로그로 만들지 않고 참고로만 둔다. 이 표시를 유지한다.**

- mochi3d.app은 SVG/텍스트를 puffy(inflated) 또는 extruded 3D 그래픽으로 바꾸고 재질/모션 프리셋을 제공하는 도구로 기록돼 있다. 어셈블리·메이트·조인트 개념은 없다.
- 이번 웹 검색에서는 mochi3d.app 자체의 공식 설명을 직접 확인하지 못했다(검색 결과는 유사 도구들) — 세부 기능은 **미확인**. 어셈블리 규격과 관련이 없으므로 추가 조사는 하지 않았고, 백로그 후보로 전환하지 않는다.

---

## 14. 에이전트 관점 차별점 지점

조사 결과를 "텍스트/코드로 어셈블리를 선언·수정·검증하는 표면이 있는가"로 다시 자르면 네 층으로 갈린다.

1. **선언+수정+검증이 전부 있는 곳: SolidCraft뿐.** 명령 레지스트리 하나로 UI/CLI/MCP/Python SDK가 같은 어셈블리 명령을 실행하고, mechanisms 스킬이 작성법을 가르치며, measure/간섭/스크린샷으로 검증한다. 단, 자유도·과구속 상태를 에이전트가 수치로 조회하는 전용 표면이 있는지는 미확인이다. **여기가 우리와 정면으로 겹치는 지점이며, "에이전트 표면 어셈블리" 자체는 더 이상 차별점이 아니다.**
2. **선언은 코드로 되나 구속 유지가 없는 곳: build123d, Sculta, AgentSCAD.** 셋 다 에이전트가 텍스트로 다부품을 선언할 수 있지만, 메이트/조인트가 1급 객체로 남아 수정 시 재배치를 보장하지 않는다(build123d attach는 1회성, Sculta는 관계 배치 연산, AgentSCAD는 transform 코드). 검증은 각각 사용자 코드 / 접촉 그래프 lint / 메시 벤치마크로 흩어져 있다.
3. **솔버는 있으나 에이전트 표면이 없는 곳: FreeCAD.** 조인트 솔버와 Python API는 있으나 공식 MCP·거부 코드·검증 응답 체계는 확인되지 않았다.
4. **인스턴스/배치 UX만 있는 곳: Plasticity, LeoCAD.** 원본 전파 인스턴스와 스냅 배치는 강하지만 운동 제한이 없어 "조립된 기계"를 표현하지 못한다.

따라서 BaroCSS가 차별점을 만들 수 있는 지점은 "에이전트 표면이 있다"가 아니라, 아래 조합을 **하나의 문서 모델 위에서** 닫는 것이다. 각 항목은 조사 대상 중 어느 곳도 전부 갖추지 못했음을 위 절들에서 확인했다.

- **메이트/조인트가 영속 객체인 에이전트 표면:** 선언(인스턴스 배치+메이트 생성) → 수정(파라미터/파트 변경 시 메이트 유지·재배치) → 검증(자유도, 과구속 원인 지목, 간섭/접촉 상태)이 같은 표면에서 구조화된 응답(거부 코드 포함)으로 돌아오는 것. SolidCraft가 가장 가깝고, 자유도/과구속 진단의 에이전트 노출 여부가 승부처다(미확인이라 단정 불가).
- **브라우저 실행 + 자체 B-Rep 커널 + 위 표면의 결합:** SolidCraft는 Rust 네이티브/WASM, FreeCAD/build123d는 데스크톱/Python, Sculta/AgentSCAD는 메시/CSG다. 브라우저에서 도는 자체 커널 위에 메이트 솔버와 에이전트 표면이 함께 있는 조합은 조사 대상에 없다.
- **검증 응답의 기본 포함:** Sculta의 접촉 그래프 lint(깨끗하면 토큰 0)와 AgentSCAD의 5상태 증거 모델은, 어셈블리 수정 응답에 "접촉/간섭/자유도 상태"를 기본으로 실어 보내는 설계가 에이전트 루프를 짧게 만든다는 증거다. 우리 표면이 이를 갖추는지는 D 담당 확인 사항이다.
- **로봇 층과의 연결:** 조인트 트리에서 FK/IK·URDF/MJCF 내보내기까지 한 문서에서 이어지는 흐름은, SolidCraft(URDF/MJCF/SDF 내보내기 있음)와 겹치지만 에이전트 표면 노출 정도가 관건이다. 우리 쪽은 2026-12-14 클론 기준 chat 표면에 로봇 도구 15개가 있으나 MCP CLI 표면에는 없었다(내부 보고서 `robotics-backlog-20261214/staged-issues.md`) — 현재 상태는 미확인.

반대로 차별점이 **아닌** 것: 조인트 종류의 개수(FreeCAD/SolidCraft와 대동소이), 인스턴스/스냅 배치(Plasticity/LeoCAD가 이미 함), 코드 선언 그 자체(build123d/Sculta가 이미 함), STEP 어셈블리 교환(OCCT XCAF가 기준선).

## 15. 미확인 목록

- SolidCraft: 조인트별 자유도 수·한계 설정·과구속 진단 UX, 자유도/과구속 상태의 에이전트 조회 명령 유무.
- Sculta: analytic B-Rep STEP 내보내기 주장(내부 보고서와 상충), 관계 배치 연산의 구속 유지 여부.
- ZeroCAD: 브라우저판과 iPad 앱의 동일 제품 여부, 에이전트 표면 유무.
- PureCutCNC: 공식 MCP/CLI 표면 유무.
- Plasticity: 메이트/조인트 구속의 존재 여부(2차 사이트 주장만 있고 공식 문서 근거 없음).
- FreeCAD: 공식 MCP 표면 유무, Python 조인트 API의 완성도(2차 해설 기준).
- Mochi3D: 공식 설명 직접 확인 실패로 세부 기능 미확인(참고 전용이라 추가 조사 안 함).
- BaroCSS 현재 상태 전반: 본 문서의 대조는 2026-12-11~14 내부 보고서 시점 기준이며, 현재 main 기준 판정은 D/E 담당.

## 출처

내부 보고서:
- `~/workspace/research_notes/solidcraft-analysis-20261210-2158/report.md`
- `~/workspace/research_notes/agentscad-fabagent-20261214/report.md`
- `~/workspace/research_notes/sculta-20261215/staged-issues.md`
- `~/workspace/research_notes/chain-sweep-20261214/staged-issues.md`
- `~/workspace/research_notes/leocad-purecutcnc-20261214/report.md`
- `~/workspace/research_notes/ronaldcad-reference-20261214/report.md`
- `~/workspace/research_notes/nk-custom-solver-20261216/staged-issues.md`
- `~/workspace/research_notes/robotics-backlog-20261214/staged-issues.md`
- `~/workspace/research_notes/barocss-cad-engine-analysis-20261210-2122/report.md`

웹 (전부 접근 2026-12-16):
- https://github.com/Kevoyuan/AgentSCAD
- https://www.vibeindex.ai/skills/wrong-nebula/sculta/sculta
- https://skillagent.dev/skill/wrong-nebula/sculta
- https://fervorai.dev/articles/sculta-lets-ai-agents-build-3d-parts-without-scripting-blender-blind/
- https://apps.apple.com/jp/app/zerocad/id6824132987
- https://geekychris.github.io/tools/ldraw/
- https://github.com/TobyLobster/ImportLDraw/releases
- https://pypi.org/project/pyldraw3/
- https://github.com/purecutcnc/purecutcnc/blob/HEAD/README.md
- https://github.com/PureCutCNC/purecutcnc/releases/tag/v0.5.0
- https://www.cgchannel.com/2025/12/plastic-software-releases-plasticity-2025-3/
- https://plasticity-document-revisions.vercel.app/solid/create-solid-and-sheet-instance
- https://plasticity-document-revisions.vercel.app/common/place
- https://plasticity-document-revisions.vercel.app/plasticity-essentials/plasticity-interface/assets
- https://www.instagram.com/reel/DYONxcYtAtc/
- https://archivelabs.me/plasticity/ (2차 주장, 미확인 처리)
- https://github.com/ozymandi/PlasticityMCP/blob/main/task.md
- https://occt3d.com/dev/doc/overview/html/occt_user_guides__xde.html
- https://w0rxbend.github.io/saltmere/articles/cad-3dprint/2026-07-26-freecad-1-0-assembly-workbench/
- https://www.ondsel.com/blog/assembly-workbench-preview/
- https://robertmassaioli.github.io/freecad-docs/assembly/concepts/joint-types/
- https://robertmassaioli.github.io/freecad-docs/assembly/tools/
- https://build123d.readthedocs.io/en/latest/how_to/joints.html

---

## 16. 미확인 해소 보완 (2026-12-16 추가 조사)

상세 원본: `_parts/researched-unknowns.md`. 아래는 §1/§4/§5/§10/§14/§15의 해당 미확인을 갱신한다.

- **SolidCraft — 대체로 해소** (공식 문서 docs.solidcraft.io/guide/assemblies.html, 접근 2026-12-16): 조인트별 자유도는 rigid 0, revolute/slider 1, cylindrical/pin_slot 2, planar/ball 3이며 부분 구속 Relations 누적도 지원한다. 한계 설정 가능(숫자·파라미터 식, Find Limits 자동 탐색 + `joint.find_limits`). **에이전트 수치 조회가 있다**: `joint.list`가 오커런스별 `dof`(루프·motion link 반영), `conflicts`, `floating`을 반환하고 구동 응답에도 자유도가 기본 포함된다. 따라서 §14의 "자유도/과구속 진단 에이전트 노출이 승부처" 전제는 성립하지 않는다 — SolidCraft는 이미 노출하고 있다. 부분 미확인: 중복 구속 지목·제거 제안식 전용 과구속 진단 UX는 확인 못 함(충돌은 `conflicts` 목록 + `stopped_by_loop/limit/contact` + `moved:false` 사유로 보고).
- **Sculta — 해소, 상충 해소** (공식 GitHub wrong-nebula/sculta README, 접근 2026-12-16): analytic B-Rep STEP AP214 내보내기가 공식 명시됨(곡면 lift, OCCT 8.0 검증 주장, 패싯 폴백). 단 내부 커널은 다면체 메시/CSG이며 B-Rep은 내보내기 시 곡면 복원 방식이라 내부 보고서와 양립한다. "B-Rep 커널 CAD"로 읽으면 안 된다. 공식 저장소는 `wrong-nebula/sculta`이며 `RubelAhmed10/Sculta`는 확인 안 됐다. STEP 품질 자체는 미검증.
- **ZeroCAD — 미확인 유지**: iPad 앱 실체는 확인(판매원 Yukihiro Sakabe, 배관 CAD, 이음쇠 배치·재료표·절단표 PDF·DXF, App Store v1.0.5). 브라우저판 "ZeroCAD 2.0" 공식 페이지를 일본어/영어 검색 6종으로 찾지 못해 동일성·에이전트 표면 모두 미확인. 해소 조건은 브라우저판 URL 확보. 동명 별개 제품(Black Zero Labs ZeroCAD, RestCAD) 혼동 금지 재확인.
- **FreeCAD — 해소: 공식 MCP 없음으로 판정**: freecad.org·wiki.freecad.org·공식 GitHub 검색에서 MCP 근거 없음. 공식 표면은 Python API + 헤드리스(`FreeCADCmd`). 존재하는 MCP(neka-nat/freecad-mcp 등)는 전부 비공식 커뮤니티 프로젝트. 부재 판정은 검색 범위 내임을 명시한다.

## 17. 미확인 해소 2차 + A·B·C 입력 검수 (2026-12-17)

- **PureCutCNC — 공식 제품 에이전트 표면 없음으로 판정(검색 범위 내)**: 공식 GitHub README·사용자 가이드에서 MCP/CLI 어셈블리 표면 근거를 찾지 못했다(https://github.com/PureCutCNC/purecutcnc , https://purecutcnc.github.io/guide/ , 접근 2026-12-17). 레포의 `AGENTS.md`에 있는 MCP(`codebase-memory-mcp`)와 `.agents/skills`·`CLAUDE.md` 등은 **개발 에이전트용 진입점**이지 제품이 사용자에게 여는 에이전트 표면이 아니다 — 이 구분을 §14 비교에 명시해야 한다. 제품 쪽 자동화는 CAM Plan(형상을 읽어 연산·공구를 제안하되 사용자가 검토·편집하기 전에는 만들지 않음)이며, 이는 제안-승인 패턴으로만 참고한다. CLI는 포스트프로세서 변환기(`npm run convert-post-processor`) 같은 개발/변환 유틸리티 수준으로 확인됐다.
- **Plasticity — 메이트/조인트 미확인 유지, 근거 보강**: 공식 문서 사이트 검색(site:plasticity.xyz)에서 메이트/조인트 구속 문서를 찾지 못했고(접근 2026-12-17), 2차 해설은 파라메트릭 히스토리·구속 트리가 없는 직접 모델링임을 명시한다(https://nozzledown.com/use-plasticity-3d-printing-tutorial/ , 접근 2026-12-17). 따라서 "라이브 인스턴스+Place 스냅 배치는 있으나 운동 제한(메이트/조인트)은 확인 범위에서 없음" 판정을 유지한다. 2차 사이트의 assembly mates 주장은 여전히 공식 근거 없음.
- **A·B·C 입력 검수 결과**: 기준선 `03-commercial-baseline.md`의 정의 행 ID는 ASM-BASE-001~096까지 중복·결번 없이 연속임을 기계 확인했다(2026-12-17, 정의 행 추출 대조). 로컬 번호를 정본으로 유지하고 재번호하지 않는다(사용자 지시 2026-12-17 00:59 KST). 남은 02 미확인: ZeroCAD 동일성·에이전트 표면(브라우저판 URL 확보가 해소 조건), Sculta 관계 배치의 구속 유지 여부, SolidCraft 중복 구속 지목·제거 제안식 과구속 진단 UX, Mochi3D 세부(참고 전용이라 조사 안 함), BaroCSS 현재 상태(D/E 담당).
- **검수에서 나온 구분 2건**을 기준선 ASM-BASE-097~098로 추가했다: (1) 개발 에이전트 표면과 제품 에이전트 표면의 구분+제안-승인, (2) 인스턴스 배치 능력과 운동 제한 능력의 분리 표시(Plasticity 반례).

## 18. 미확인 해소 3차 — SolidCraft 과구속 진단·Sculta 관계 배치 유지 (2026-12-17)

- **SolidCraft — 충돌 보고는 구체화, 중복 지목·제거 제안은 여전히 미확인**: mechanisms 스킬 사본(https://raw.githubusercontent.com/NeverSight/skills_feed/main/data/skills-md/tangency-labs/solidcraft/solidcraft-mechanisms/SKILL.md , 접근 2026-12-17, 공식 문서가 아닌 스킬 사본임을 명시)에 따르면 `joint.list`는 `fixed`·오커런스별 `dof`·`conflicts`·조인트·링크·명명 원점을 반환하고, 닫힌 루프를 만드는 조인트는 한 번에 하나씩 추가해 그 응답의 `conflicts`를 확인하는 절차가 권장된다. 닫히지 않는 루프는 `conflicts`에 오르고 그 안의 부품은 움직이지 않으며, 구동 중단은 `stopped_by_loop {joint, fraction}`으로 막은 조인트를 지목한다. 접지되지 않은 체인은 `floating`으로 분리 보고되고 구동 시 `moved:false`+사유+`unconnected`가 돌아온다. 즉 진단의 단위는 "충돌한 루프/막은 조인트/떠 있는 체인"까지이며, 중복(redundant) 구속 중 어느 것을 제거하면 풀리는지 제안하는 전용 UX의 근거는 이번에도 찾지 못해 **미확인 유지**한다. §16의 판정(에이전트 수치 조회 있음)은 그대로다.
- **Sculta — 관계 배치는 1회성 평가 연산으로 판정(문서 근거 범위)**: 공식 저장소 README(https://github.com/wrong-nebula/sculta , 접근 2026-12-17)는 `| on(base)`, `| align(axis, min|center|max, val)`를 "Relational placement"로, `clearance(a,b)`를 질의로 소개하고, 상태 관리는 트랜잭션 스냅샷(checkpoint/rollback/undo) 중심이다. 관계가 영속 구속 객체로 저장돼 기준 파트 이동 시 자동 재배치된다는 서술은 README 확인 범위에서 없으므로, §4의 "메이트가 아니라 1회성 배치 연산" 판정을 유지한다. 스크립트를 재실행하면 배치가 재계산되는 코드 선언형 유지(build123d attach와 같은 층)이며, 실행 중 솔버 유지는 **확인되지 않음**으로 명시한다.
- 위 두 건을 기준선 ASM-BASE-099~101로 추가했다: (1) 루프 닫기 단위 충돌 보고, (2) 떠 있는 체인 분리 보고, (3) 관계 배치의 유지 방식(솔버 유지/재실행 재계산/1회성) 명시.

## 19. 미확인 해소 4차 — FreeCAD Python 조인트 API 완성도 (2026-12-17)

§15의 "FreeCAD: Python 조인트 API의 완성도"를 공식 소스·공식 위키로 재확인했다(전부 접근 2026-12-17).

- **조인트는 전용 C++ 타입이 아니라 스크립트 객체다**: 공식 소스 `src/Mod/Assembly/JointObject.py`(1.0.2 태그, https://raw.githubusercontent.com/FreeCAD/FreeCAD/1.0.2/src/Mod/Assembly/JointObject.py )에서 조인트는 `App::FeaturePython` 객체에 Python 프록시 클래스 `Joint`를 붙인 형태이며, GUI 태스크가 이를 생성한다. 속성은 프록시가 동적으로 추가한다 — `JointType`(13종 열거: Fixed/Revolute/Cylindrical/Slider/Ball/Distance/Parallel/Perpendicular/Angle/RackPinion/Screw/Gears/Belt), 커넥터별 `Reference1/2`(PropertyXLinkSubHidden), `Placement1/2`, `Detach1/2`, `Offset1/2`, `Distance/Distance2`, `Activated`, 길이·각도 한계 활성 플래그와 값. 즉 코드로 조인트를 선언하는 것은 가능하지만, 공개 팩토리 API가 아니라 내부 속성 스키마를 직접 채우는 방식이다.
- **스키마 안정성 신호가 약하다**: 같은 파일에 `migrationScript`부터 `migrationScript7`까지(main 기준) 누적돼 있어 속성 스키마가 버전마다 바뀌어 왔음을 보여준다. 공식 위키에서 어셈블리 조인트 스크립팅 전용 문서는 이번 검색으로 찾지 못했다(문서 미러의 Python 예제는 비공식). 따라서 "코드 선언 가능하나 안정된 에이전트 표면 계약은 없음"으로 판정한다. §10의 판정(코드 선언 가능, 에이전트 전용 표면 미확인)을 이 근거로 확정한다.
- **커넥터 모델은 참고할 만하다**: JCS(조인트 좌표계)는 참조(객체+면/모서리/꼭짓점 요소명+꼭짓점명)에서 계산되며, `Detach`로 재계산을 끊고 사용자 지정 위치를 고정할 수 있고 `Offset`이 부착 오프셋을 분리한다. 참조-배치-오프셋 3층 분리는 메이트 커넥터 규격의 참고 패턴이다.
- **과구속 진단의 구조화 반환은 미확인 유지**: 공식 위키 개발 릴리스 노트(https://wiki.freecad.org/Release_notes/26.3 , 접근 2026-12-17)는 솔버 메시지(과구속 보고)가 어셈블리 태스크 패널에 추가됐다고 적는다(PR #24623). 이는 GUI 패널 표시이며, 에이전트가 구조화된 진단(원인 조인트 집합 등)을 API로 받는지는 확인되지 않았다.
- **헤드리스 실행은 공식 표면이다**: `FreeCADCmd`/`FreeCAD -c`와 Python 라이브러리 임포트가 공식 위키에 문서화돼 있다(https://wiki.freecad.org/Headless_FreeCAD , 접근 2026-12-17). 즉 실행 환경은 열려 있으나 조인트 선언·진단의 계약 층이 없는 구조다.
- 위를 기준선 ASM-BASE-102~104로 추가했다: (1) 에이전트 표면 스키마 버전 계약, (2) 커넥터 참조/배치/오프셋 분리, (3) 솔버 진단의 구조화 반환.


## 20. A·B·C 입력 검수 2차 + ZeroCAD 재시도 (2026-12-17)

로컬 누적만 수행했다. GitHub 반영 없음.

- **기준선 기계 검수**: `03-commercial-baseline.md` 정의 행 120건, ASM-BASE-001~120 중복·결번 없음(2026-12-17 추출 대조). 우선순위 분포 P0 22 / P1 74 / P2 24. 로컬 번호가 정본이며 재번호하지 않는다. 이번 검수 발견은 문서 위생 문제라 새 기준선 ID를 만들지 않았다(제품 요구가 아닌 것을 기준선에 넣으면 F 판정 분모가 오염된다).
- **낡은 머리말·요약 정정(이번 회차 적용)**: 01 머리말의 "Creo·CATIA 현재 미조사"는 §6·§7 조사 완료와 모순이라 정정하고, §1~§4 번호가 두 덩어리에서 중복되므로 인용 시 제품명 병기 규칙을 머리말에 넣었다. 02 §0 요약표의 PureCutCNC "미확인"·FreeCAD "MCP 미확인"은 §16·§17·§19 판정으로 갱신했다. 03 머리말 근거(상용 4제품)와 "미확인·후속" 절도 7제품·§8~§21 보완 반영 상태로 정정했다. §15 미확인 목록은 작성 시점 기록으로 남기되, 현행 미확인은 아래 목록이 정본이다.
- **F 전파 상태**: `design/06-gap-analysis.md`는 ASM-BASE-115까지 참조하고 116~120(SolidWorks 2026분)이 미전파다(2026-12-17 기계 대조, F 담당 파일이라 본 회차에서 수정하지 않음). F 다음 회차는 116~120 판정 추가가 필요하다. STATUS의 "097~120 전파 필요" 서술은 이 상태로 좁혀진다.
- **검증 문장 짧은 항목**: 검증 칸이 짧은 초기 항목(010 클릭 수 측정, 027 왕복 대조, 030 해석값 대조 등)은 요구 문장과 합쳐 읽으면 판정 가능해 그대로 둔다. 단 046·048 성능 상한 수치는 여전히 미확정이며 D/E 측정 후 F에서 확정한다는 기존 경계를 유지한다.
- **ZeroCAD 재시도 — 미확인 유지**: 일본어/영어 검색 3종(`ZeroCAD 2.0 ブラウザ 配管 CAD 日本`, `"ZeroCAD" 配管 ブラウザ CAD`, `"ZeroCAD 2.0" piping browser CAD Japan`, 접근 2026-12-17)으로 브라우저판 공식 페이지를 찾지 못했다. 확인된 것은 iPad 앱뿐이다(https://apps.apple.com/jp/app/zerocad/id6824132987 , 접근 2026-12-17 — 배관 루트 작도, 엘보/티/플랜지 배치, 재료표·절단표). 동명 별개 제품(Black Zero Labs ZeroCAD https://blackzerolabs.com/elements/zerocad/ , 접근 2026-12-17 — 기계 CAD, 미출시)과의 혼동 금지도 재확인했다. 해소 조건은 여전히 브라우저판 URL 확보이며, 그전까지 ZeroCAD 절은 내부 보고서 기반 체인 모델 서술 + 동일성·에이전트 표면 미확인으로 유지한다.
- **현행 미확인 정본 목록**: (1) ZeroCAD 브라우저판 동일성·에이전트 표면, (2) SolidCraft 중복 구속 지목·제거 제안식 과구속 진단 UX, (3) Plasticity 메이트/조인트 공식 근거, (4) FreeCAD 솔버 진단의 구조화 API 반환, (5) CATIA 대형 정량 상한·원클릭 balloon 공식 근거, (6) SolidWorks 선택 로딩 시 미로딩 부품의 솔브·BOM·간섭 처리, (7) 성능 상한 수치(046·048, D/E 측정 대기), (8) Mochi3D 세부(참고 전용 — 백로그 금지, 추가 조사 안 함), (9) BaroCSS 현재 상태(D/E 담당). RonaldCAD·Mochi3D 참고 전용 표시는 유지한다.

## 21. 미확인 해소 5차 — SolidCraft 중복 진단 경계·Plasticity Constraint 실체 (2026-12-17)

로컬 누적만 수행했다. GitHub 반영 없음.

- **SolidCraft — 어셈블리 중복(redundant) 지목·제거 제안은 여전히 미확인, 단 경계가 좁혀졌다**: 공식 어셈블리 가이드(https://docs.solidcraft.io/guide/assemblies.html , 접근 2026-12-17) 전문에서 `redundant` 언급이 없고, 진단은 (i) 닫히지 않는 루프를 `conflicts`에 올리고 그 안은 무이동, (ii) 구동 중단 시 `stopped_by_loop`로 막은 조인트 지목, (iii) 부분 구속 Relations(parallel/perpendicular/angle/point_on_plane/point_on_line/line_on_plane)는 누적 합산되며 만족 못 하는 관계는 강제하지 않고 보고, (iv) `joint.list` 필터(moving_only/exclude_rigid/kinds/occurrences/dof_free_only)와 `omitted`·`summary`로 대형 응답을 줄이는 구조다. 반면 스케치 층 공식 문서(https://docs.solidcraft.io/guide/sketching.html , 접근 2026-12-17)는 일관된 중복 구속을 redundant로 보고·유지하고 명령이 `if_redundant` 정책을 요청할 수 있으며, 충돌 구속은 항상 거부한다고 명시한다. 즉 중복/충돌 구분과 정책 파라미터는 스케치 솔버에는 있으나 어셈블리 솔버에 같은 층이 있는지는 **미확인 유지**한다. 스케치 정책을 어셈블리 정책으로 읽으면 안 된다.
- **SolidCraft 검사 응답의 미검사 명시(신규 확인)**: 같은 공식 가이드는 `inspect.clearance`가 overlaps/near/nearest와 함께 `unchecked`(계산 불가 쌍+사유), 메시 바디·열린 바디의 미검사 사유, 의도된 겹침(`intent`: 나사 체결·선언된 제외 쌍+사유)을 반환하고, `inspect.interference`는 시간 예산(budget_s, 기본 240초) 초과 시 미검사 쌍을 목록으로 남긴다고 명시한다. "겹침 0"과 "검사 못 함"을 구분하는 응답 설계다.
- **Plasticity — Constraint System은 어셈블리 메이트가 아님으로 판정**: 공식 매뉴얼 릴리스 노트(Plasticity 26.2, 2026-10-19, https://plasticity-document-revisions.vercel.app/whats-new , 접근 2026-12-17)는 Studio 전용 Constraint System이 명령 기반 Surface/Curve 구속을 변환 중 자동 유지하되 **아직 파일에 저장되지 않는다**고 명시한다. 연결된 Constraint System 장은 Sketching Essentials(https://plasticity-document-revisions.vercel.app/tool/sketching-essentials#constraint-system , 접근 2026-12-17)로 이어지며, 부품 간 운동 제한(메이트/조인트)·자유도·과구속 개념은 확인 범위에서 없다. 따라서 §8·§17 판정(라이브 인스턴스+Place 스냅 배치는 있으나 메이트/조인트 없음)을 유지하고, "Constraints"라는 이름만으로 어셈블리 구속 보유로 읽지 않는다. 2026.1에서 Place가 Mesh/Instance 배치를 지원하고 인스턴스 생성까지 가능해진 것(같은 매뉴얼 릴리스 노트, 접근 2026-12-17)은 배치 층 강화일 뿐이다.
- 위를 기준선 ASM-BASE-121~125로 추가했다: (1) 중복/충돌 구분+정책 파라미터, (2) 부분 관계의 미충족 보고(강제 금지), (3) 검사 미검사·의도 겹침 명시, (4) 미저장 구속 경고, (5) 에이전트 목록 응답 필터·생략 계수.
- 현행 미확인 갱신: §20 목록 중 (2) SolidCraft 중복 지목·제거 제안은 "스케치 층에만 정책 확인, 어셈블리 층 미확인"으로 좁혀지고, (3) Plasticity는 "메이트 없음 판정 + Constraint는 곡면/곡선·미저장"으로 해소에 가깝다(공식 매뉴얼 범위 내). 나머지는 §20 목록 유지. RonaldCAD·Mochi3D 참고 전용 표시 유지.

## 22. 미확인 해소 6차 — FreeCAD 솔버 진단의 구조화 실체 (2026-12-17)

로컬 누적만 수행했다. GitHub 반영 없음. §19·§20의 "FreeCAD 솔버 진단의 구조화 API 반환 미확인"을 공식 소스·공식 SourceDoc·공식 릴리스 노트로 재확인했다(전부 접근 2026-12-17).

- **내부 진단은 이미 구조화돼 있다(4분류+자유도+상태)**: 공식 소스 `src/Mod/Assembly/App/AssemblyObject.h`(1.1.1 태그, https://raw.githubusercontent.com/FreeCAD/FreeCAD/1.1.1/src/Mod/Assembly/App/AssemblyObject.h )는 마지막 솔브 결과를 `getLastDoF()`, `getLastSolverStatus()`, `getLastHasConflicts/Redundancies/PartialRedundancies/MalformedConstraints()`와 원인 목록 `getLastConflicting/Redundant/PartiallyRedundant/MalformedConstraints()`로 보관한다. 공식 SourceDoc(https://freecad.github.io/SourceDoc/dd/d79/classAssembly_1_1AssemblyObject.html )에서는 원인 목록이 문자열 벡터로 나타나며(1.1.1의 정수 벡터와 표기 차이 — 버전 차이로 추정, 단정하지 않음), GUI의 `ViewProviderAssembly::UpdateSolverInformation()`이 이를 소비한다고 참조 관계가 표시된다. 즉 충돌/중복/부분 중복/형식 오류(malformed)의 4분류는 솔버 내부에 실재한다.
- **그러나 Python 표면에는 노출되지 않는다**: 공식 SourceDoc의 `AssemblyObjectPy`(https://freecad.github.io/SourceDoc/d6/d50/classAssembly_1_1AssemblyObjectPy.html ) 메서드 목록은 solve/updateSolveStatus/undoSolve/isPartGrounded/isPartConnected/getDownstreamParts 등이며 속성은 `Joints`뿐이다. `getLast*` 진단 조회는 Python 메서드로 노출되지 않았고, `updateSolveStatus()`는 상태 갱신(void)일 뿐 진단 반환이 아니다. 따라서 §19 판정을 "GUI 패널 메시지 수준"에서 **"내부 구조화 진단은 있으나 에이전트/Python 표면에는 미노출"**로 정밀화한다. 구조화 API 반환은 여전히 **없음으로 판정(확인 범위 내)**한다.
- **GUI 보고는 최근 추가됐다**: 공식 위키 릴리스 노트(https://wiki.freecad.org/Release_notes/26.3 )는 솔버 메시지(과구속 보고)가 어셈블리 태스크 패널에 추가됐다고 적고(PR #24623), 공식 뉴스(https://www.freecad.org/news/wip-wednesday-28-january-2026/ )도 "과구속 보고 능력 추가"로 소개한다. 즉 진단 데이터는 있었으나 사용자 보고 층이 뒤늦게 붙은 구조이며, 에이전트 보고 층은 아직 없는 것으로 확인된다.
- 위를 기준선 ASM-BASE-126~127로 추가했다: (1) 진단 4분류(충돌/중복/부분 중복/형식 오류)+자유도·상태의 단일 응답, (2) 내부 진단과 에이전트 노출의 패리티(GUI에만 있는 진단 금지). §20 현행 미확인 목록의 (4)는 이로써 해소로 본다. RonaldCAD·Mochi3D 참고 전용 표시 유지.

## 23. A·B·C 입력 검수 3차 (2026-12-17)

로컬 누적만 수행했다. GitHub 반영 없음. 새 기준선 ID 없음(검수 발견은 문서 위생·전파 상태라 제품 요구로 만들지 않는다).

- **기준선 기계 검수**: `03-commercial-baseline.md` 정의 행 146건, ASM-BASE-001~146 중복·결번 없음, 전 행 요구·검증·우선순위 칸 비어 있지 않음, 본문 인용 ID 중 미정의 없음(2026-12-17 추출 대조). 우선순위 분포 P0 22 / P1 91 / P2 33. 로컬 번호가 정본이며 재번호하지 않는다. P0는 120건 시점 이후 늘지 않았다 — 최근 보완(121~146)은 전부 P1/P2로, 상용 필수 골격은 이미 닫혔고 이후는 경쟁력·차별화 층이라는 뜻이다.
- **낡은 머리말 정정(이번 회차 적용)**: 01 머리말 보완 범위 §15~§18 → §15~§22, 03 머리말 §8~§21·ASM-BASE-049~120 → §8~§28·049~146, 03 미확인·후속의 정본 참조 §20 → 본 §23. 01 §15~§22·02 §17~§22 각 절에 출처 URL이 있고 미확인이 명시돼 있음을 기계 확인했다(URL 없는 02 §15·§16은 작성 시점 목록·내부 보고서 기반 절이라 그대로 둔다).
- **F 전파 상태**: `design/06-gap-analysis.md`는 ASM-BASE-141까지 참조한다(2026-12-17 기계 대조). 남은 미전파는 142~146(Creo 멀티바디 변환·성능 귀속·무로딩 정의·어셈블리 맥락 해석·AI 단계 구분) 5건뿐이며 F 담당이다. STATUS의 "116~146 전파 대기" 서술은 이 상태로 좁혀진다.
- **현행 미확인 정본 목록(§20 이후 해소 반영)**: (1) ZeroCAD 브라우저판 동일성·에이전트 표면(URL 확보가 해소 조건), (2) SolidCraft 어셈블리 층 중복 지목·제거 제안(스케치 층 정책만 확인, §21), (3) CATIA 대형 정량 상한·원클릭 balloon 공식 근거(재시도 후에도 없음, §17 of 01), (4) SolidWorks 2026 Selective Loading의 미로딩 부품 BOM·간섭·솔브 처리(Selective Open과 구분, 01 §19), (5) Onshape 동적 억제 조건식 문법·충돌/순환 진단, 커넥터 참조 사슬 순환 방지(01 §20), (6) Fusion 자연어 교체의 메이트 유지·승인 흐름, 관계 미리보기 솔브 성능 상한(01 §20), (7) NX 구속 복사 보존의 도입 버전, CATIA 인터페이스 예측 정확도·실패 진단(01 §21), (8) Creo simplified rep 무로딩 생성 세부 절차, 전역 간섭 멀티스레딩 수치(01 §22), (9) 성능 상한 수치(ASM-BASE-046·048, D/E 측정 대기), (10) BaroCSS 현재 상태(D/E 담당). 해소로 닫힌 것: Plasticity Constraint 실체(§21), FreeCAD 진단 구조화·미노출(§22). RonaldCAD·Mochi3D 참고 전용 — 백로그 금지 표시 유지.
- **다음 판단 지점**: A·B의 제품별 미확인은 이제 세부 동작·수치 수준이라, 새 제품 조사보다 F의 142~146 판정과 D/E 측정(046·048 확정)이 기준선 완결에 더 직접적이다. research 회차는 미확인 재시도 1건씩만 좁혀 수행하는 편이 중복 누적을 막는다.
