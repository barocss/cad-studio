# 02. 조사 대상 CAD 12종 어셈블리 · 조인트 · 에이전트 표면 비교 분석

> 작성일: 2026-12-16  
> 담당: 에이전트 B (조사한 CAD 정리)  
> 용어 기준: [`00-glossary.md`](../00-glossary.md)  
> **조사 환경 고지**: 본 환경에는 `~/workspace/research_notes/` 디렉터리가 존재하지 않습니다. 이에 따라 모든 기능 기술은 `2026-12-16` 기준 1차 출처(공식 문서, GitHub 저장소 원문, 공식 제품 페이지) 웹 직접 조회와 `barocss/cad`·`barocss/cad-studio` 로컬 저장소 및 `barocss/cad` GitHub 이슈(읽기 전용) 검증 결과만을 근거로 작성했습니다. 1차 출처가 확인되지 않은 대상은 **"검색 결과 없음 / 미확인"**으로 명시하며 추측을 배제했습니다.

---

## 0. 비교 기준선: BaroCSS CAD / Studio 현재 어셈블리 현황 (코드 검증 기준)

각 조사 대상과의 "겹치는 것 vs 없는 것" 비교를 정확히 하기 위해, `2026-12-16` 시점 로컬 저장소에서 확인된 BaroCSS CAD/Studio 어셈블리 계층 현황을 먼저 고정한다.

- **코어 SDK (`cad/packages/barocss-cad/src/assembly/`)**:
  - `types.ts`·`builder.ts`·`solver.ts`·`analysis.ts`·`contact-sweep.ts`·`mechanical-couplers.ts` 존재.
  - 13종 **메이트**/**조인트**/커플러(`rigid`, `coincident`, `concentric`, `distance`, `revolute`, `slider`, `gear`, `rack-pinion`, `screw`, `belt-pulley`, `width`, `slot`, `cam-follower`), **자유도 (DOF)** 수렴·**과구속**·모순 구속(`overConstrainedMates`, `conflictingMates`)·한계 위반(`limitViolations`) 진단 지원.
  - **간섭 검사**(`clear` / `contact` / `intentional` / `collision` 4분류 + press-fit 깊이 추론), **틈새 검사**(`clearance`), **BOM**(`indented` / `flat` / `per-parent`, `perParentQuantity`·`totalQuantity`), **분해 뷰**(`exploded`), STEP AP214/AP242 어셈블리 내보내기 지원 (`cad/docs/qa/suites/05-assembly-container-interop.md`).
- **문서/모델 계층 (`cad/packages/barocss-cad-model/src/assembly/`)**:
  - `definitions.ts`, `instances.ts`, `mates.ts`, `connectors.ts`, `partMateConnectors.ts`(**메이트 커넥터**), `mechanicalLinks.ts`, `mechanismSolver.ts`, `contactSets.ts`, `contactSolver.ts`(**접촉 세트**), `flexible.ts`(**유연 하위 어셈블리**, `barocss/cad#1342`), `linkedDesign.ts`(외부 `.bcad` 링크·**구성** 바인딩·리링크, `barocss/cad#3870`), `cuts.ts`(**어셈블리 컷**), `patterns.ts`, `batchFasteners.ts`, `explode.ts`, `steps.ts`, `physicalProperties.ts`(Steiner 평행축 질량/관성/COTS 오버라이드).
- **스튜디오 내부 AI Chat 도구 (`cad/packages/barocss-cad-model/src/chat/assembly.ts`)**:
  - `ASSEMBLY_TOOL_NAMES` 22개(`get_assembly`, `add_part`, `place_part`, `delete_part`, `add_mate`, `edit_mate`, `delete_mate`, `lock_part`, `pattern_part`, `cut_parts`, `snap_part`, `add_assembly_step`, `set_inputs`, `set_variants` 등).
- **외부 에이전트 표면 (`cad/packages/barocss-cad-cli/src/mcp.ts`, `cad/docs/commands-reference.md`, `cad/packages/barocss-cad/src/language/`)**:
  - **MCP (`mcp.ts`)**: 외부 링크(`insert_linked_design`, `set_occurrence_configuration`, `relink_occurrence`, `refresh_linked_designs`), **접촉 세트**(`contact.enable_sets`, `contact.add_pair`, `contact.list`), 물리 오버라이드(`get_physical_overrides`, `set_physical_override`), 검증(`check`: 어셈블리 solve/간섭 포함), `export_step`, `batch`, `run_command_script`를 노출. **그러나 내부 파트/인스턴스 생성·배치, 메이트/조인트 생성·구동, 계층 경로 주소 지정(`"Parent/Child"`), 독립 BOM/분해 뷰/간섭 전용 MCP 도구는 아직 미노출 상태.**
  - **통합 커맨드 레지스트리 (`CadCommandRegistry`, 24개)**: 어셈블리 카테고리는 `contact.*` 3개만 등록.
  - **Code-CAD DSL (`packages/barocss-cad/src/language/`)**: 단일 파트 피처 중심이며 어셈블리·인스턴스·메이트 선언 구문 없음.

---

## 1. 12개 조사 대상 총괄 비교표

| # | 대상 | 분류 | 어셈블리 아키텍처 | 메이트/조인트 & 솔버 | 에이전트 표면 (MCP / CLI / DSL) | 비고 |
|---|---|---|---|---|---|---|
| 1 | **SolidCraft** | Rust 파라메트릭 CAD | 단일 `.sc` 및 링크 `.scprt`/`.scasm` 혼합, 컴포넌트·인스턴스 트리, 유연 하위 어셈블리 | 7종 조인트 + 6종 릴레이션 + 기어/랙/스크류/캠 + 폐루프 솔버 + 접촉 세트 | **최강급**: MCP(stdio/브리지/Streamable HTTP), 8개 코어 툴 + 505+ 커맨드 카탈로그 + 내장 Skill + 원자적 `batch` | `barocss/cad#201`, `#2168` 추적 대상 |
| 2 | **AgentSCAD** | AI-네이티브 OpenSCAD 에이전트 | OpenSCAD(`.scad`) 코드 + 내嵌/외부 `AssemblySpec` JSON + 부품별 STL 번들 | 기구 구속 솔버 없음; 6층(L1–L6) 5상태(`PASS/FAIL/SKIP/ERROR/NOT_RUN`) 사후 검증기 | MCP(`modeling`/`verification`/`agent`/`core` 프로파일), CLI(`--json`), TS SDK, Agent Skill | OpenSCAD 메쉬 기반, 생성·검증 분리 설계 주목 |
| 3 | **fab-agent** | AI 제조 파이프라인 에이전트 | **현재 단일 파트 전용** (다중 부품 어셈블리·BOM·체결물은 계획 단계) | 없음 (단일 파트용 표준 끼워맞춤 Fits 테이블만 보유) | CLI(`pixi run fab make/check/prepare/approve`), Python 스크립트(`part.py`) + `requirements.json` | 3D 프린트·슬라이서·프린터 제어 특화 |
| 4 | **Sculta** | Rust 헤드리스 폴리헤드럴 CAD | 다중 명명 파트 씬(단일 GLB 내보내기), Goal Planner 강체 어셈블리 레시피 | 기구 솔버 없음; 관계 배치(`on`, `align`) + 접촉 그래프(`INTERSECTING`/`CONTACT`/`NEAR_GAP`/`DISJOINT`) | **경량 특화**: 4-툴 MCP(900토큰), CLI, WASM/Edge JS, `Sculta-Pipe` DSL + GBNF 문법 | 폴리헤드럴 메쉬 기반(STEP AP214 리프팅 지원) |
| 5 | **ZeroCAD** | Black Zero Labs 파라메트릭 CAD | **미출시(개발 중/대기자 명단)** — 단일 모델 기반 파트·어셈블리·도면 계획 | 조인트·모션 검증 계획만 공개(실제 다운로드/스펙 미공개) | **Lab Partner** AI 제안/승인/실행 취소 계획(Claude 테스트 언급, 공개 API/MCP 없음) | ICCV 2025 `pattaramaneea/ZeroCAD`(9-DoF 포즈 정렬 연구)와는 별개 |
| 6 | **LeoCAD** | LDraw 기반 레고 CAD | LDraw 텍스트 포맷(`.dat`/`.ldr`/`.mpd`) 기반 서브모델 계층 | 솔버·충돌·자동 스냅 없음; 커스텀 피벗(`!LEOCAD PIECE PIVOT`) 및 키프레임 애니메이션 | 헤드리스 CLI(렌더·스텝별 이미지·OBJ/DAE/3DS·CSV BOM 내보내기); MCP 없음 | LDraw 텍스트 자체가 선언적 배치 포맷 |
| 7 | **PureCutCNC** | 브라우저 2.5D/3D CAD/CAM | **기계 어셈블리 없음** — STEP 다중 솔리드 개별 피처 임포트 + 2D 시트 네스팅만 지원 | 없음 | GUI 중심 (포스트프로세서 변환용 CLI 1종만 존재; 모델링/어셈블리 CLI·MCP 없음) | CNC 툴패스/시뮬레이션 특화 |
| 8 | **Plasticity** | Parasolid 직접 모델링 CAD | 비파라메트릭 다중 파트(Outliner 그룹, Live Instance v2025.3+, Assets v2026.2) | **기계 조인트/메이트 없음** (v2026.2 Studio는 서피싱 연속성 제약만, 미저장) | 공식 스크립팅·API·MCP 없음 (공식 Blender WebSocket 브리지, 비공식 Electron CDP MCP만 존재) | 아티스트/서피싱 지향, `barocss/cad#228` 참고 |
| 9 | **OCCT (XDE/OCAF)** | C++ B-Rep 커널·데이터 프레임워크 | `TDocStd_Document` + `TDF_Label` DAG (`XCAFDoc_ShapeTool`, `TopLoc_Location`) | **내장 메이트/기구 솔버 없음** (정적 배치·STEP AP214/AP242 메타데이터 교환 전담) | C++ API (+ 서드파티 Python 바인딩 `OCP`/`pythonOCC`), 내장 CLI/MCP 없음 | **기반·오라클 관점**: STEP AP242 어셈블리 DAG의 업계 사실상 표준 |
| 10 | **FreeCAD** | 오픈소스 파라메트릭 CAD | `Assembly::AssemblyObject` + `App::Link` (1.0+ 내장), Assembly4(LCS), A2plus(복사) | 내장 1.0+: **OndselSolver(LGPL-2.1)** 13종 조인트+구동; Assembly4: 수식; A2plus: Python 반복 솔버 | 풍부한 Python API(`AssemblyObject`, `JointObject`, `UtilsAssembly`), 헤드리스 `freecadcmd`; 공식 MCP 없음(서드파티만) | **기반·오라클 관점**: 오픈소스 기구 솔버·조인트 체계 레퍼런스 |
| 11 | **build123d** | Python Code-CAD 라이브러리 | `Compound` 계층 트리 + 파트 바인딩 `joints` 딕셔너리 | 5종 조인트(`Rigid`, `Revolute`, `Linear`, `Cylindrical`, `Ball`); **폐루프 솔버 없음**(쌍별 `.connect_to()` 순차 배치) | **Python 코드 DSL 자체가 1급 표면** (+ 외부 `agentcad` MCP 래퍼 존재) | **기반·오라클 관점**: 코드 기반 명시적 조인트 선언의 간결성 모델 |
| 12-A | **RonaldCAD** | **(참고 전용 — 백로그 금지)** | **CAD 엔진 검색 결과 없음 / 미확인** (`ronaldcad.com`은 SolidWorks 도면 판매 스튜디오) | 해당 없음 / 미확인 | 없음 / 미확인 | **참고 전용 — 백로그 금지** |
| 12-B | **Mochi3D** | **(참고 전용 — 백로그 금지)** | **CAD 엔진 검색 결과 없음 / 미확인** (`mochi3d.app`은 SVG→3D 변환 웹앱, iOS 위젯 앱 별존) | 해당 없음 / 미확인 | 없음 / 미확인 | **참고 전용 — 백로그 금지** |

---

## 2. 대상별 상세 조사

### 1. SolidCraft (`tangency-labs/solidcraft`)

- **출처**:
  - 공식 어셈블리 문서: https://docs.solidcraft.io/guide/assemblies.html (접근일: `2026-12-16`)
  - 공식 MCP 문서: https://docs.solidcraft.io/guide/mcp.html (접근일: `2026-12-16`)
  - GitHub 저장소: https://github.com/tangency-labs/solidcraft (접근일: `2026-12-16`)
  - BaroCSS 내부 추적 이슈: `barocss/cad#201` (SolidCraft 문서 33개 전수 검토), `barocss/cad#2168` (Multi-Repo CAD SDK Intelligence Cycle #12~#14, `v0.62.0` 기준)
- **어셈블리 유무 및 아키텍처**:
  - **완전한 통합 + 링크 혼합 어셈블리 아키텍처**. 설계 전체가 컴포넌트 트리이며 각 컴포넌트가 자체 원점·바디·스케치·타임라인을 보유.
  - **파일 모델**: 기본 단일 파일(`.sc`, Unified design)과 분리 파일(`.scprt` 파트 / `.scasm` 어셈블리 / `.scdwg` 도면, Linked design)을 자유롭게 혼용하고 `component.extract` / `component.save_part` / `component.split_all` / `File → Package…`로 양방향 전환.
  - **인스턴스**: `<component>:<n>` 명명 규칙의 오커런스(`Paste` = 공유 인스턴스, `Paste New` = 독립 복제). 중첩 **하위 어셈블리** 내부 인스턴스를 루트부터 슬래시 경로(`"Frame:1/Stop:1"`) 또는 `"path"` 배열로 직접 주소 지정(`solidcraft#31112`, `barocss/cad#2168` Cycle #14).
  - **유연 하위 어셈블리**: 오커런스별 강체/유연(`component.link_mode {flexible: true}`) 전환 지원, 다단계 중첩 유연 오커런스 지원, 링크 규모 가드(5,000 컴포넌트 또는 20,000 오커런스 초과 거부).
  - **BOM & 분해 뷰**: `assembly.bom`이 `top` / `all` / 파트 집계와 `finish`/`material`/`bom_type`/`virtual`/구성 억제 제외를 지원.
- **메이트/조인트 모델**:
  - **7종 기본 조인트**(`joint.create`): `Rigid`, `Revolute`, `Slider`, `Cylindrical`, `Pin-slot`, `Planar`, `Ball` + `As-built Joint`, `Rigid Group`.
  - **6종 부분 구속 릴레이션**: `parallel`, `perpendicular`, `angle`, `point_on_plane`, `point_on_line`, `line_on_plane` 및 2면 중앙 정렬(`assembly.constraint.create {type: "center"}`) — 여러 릴레이션이 누적되며 잔여 **자유도 (DOF)**가 자동 차감.
  - **기계 커플링(Motion Links)**: `joint.gear`, `joint.rack_pinion`, `joint.screw`, `joint.cam`(나이프/롤러/평면 종동절) 지원, 최대 64링크 연쇄 전파.
  - **솔버 & 자유도 처리**: 폐루프(4절 링크, 슬라이더-크랭크) 해석 및 조립 분기(assembly mode) 유지, `joint.drive` / `joint.reach`(역기구학 목표점 도달) / **접촉 세트** 정지(`stopped_by_loop`, `stopped_by_limit`, `stopped_by_contact`), 미접지 체인(`floating`) 진단, 모순(`conflicts`) 보고, 조인트 오프셋·한계값의 파라미터 수식 바인딩(`"offset": "gap + 2"`), URDF 내보내기.
  - **간섭/틈새 검사**: `inspect.clearance`(단일 호출로 `overlaps`, `near`, `nearest`, `unchecked` 반환 + `skip_within: "component"|"occurrence"` + `exclude_pairs` 의도된 간섭 선언 + 메쉬/오픈 바디 미검사 명시) 및 `inspect.interference`(`budget_s` 타임아웃 예산).
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **MCP (`solidcraft-cli mcp` / `uvx solidcraft mcp`)**: `stdio`(헤드리스), 실행 중 데스크톱 앱 라이브 브리지(`--connect 127.0.0.1:7878`), 워밍 공유 세션 **Streamable HTTP**(`--http`) 3모드 지원.
  - **도구 표면**: v0.59+ 기준 8개 경량 코어 MCP 도구(`find_commands`, `call_command`, `batch`, `inspect_design`, `measure`, `body_topology`, `skill_reference`, `pending`)로 UI와 동일한 505+ 커맨드 레지스트리 전체를 구동. `batch`는 실패 시 전체 롤백되는 원자적 트랜잭션.
  - **내장 Skill**: `skill_reference {"skill": "solidcraft-mechanisms"}`로 컴포넌트·그라운딩·조인트·모션 링크·폐루프 검증 규약을 에이전트에 주입.
  - **어셈블리 선언/수정/검증 완결성**: `component.create`, `occurrence.ground`, `occurrence.move`(파라미터 수식 포함), `occurrence.align`, `occurrence.drag`, `joint.create`, `joint.list`(필터/요약/DOF), `joint.inspect`, `joint.drive`, `joint.reach`, `motion.study`, `motion.interference`, `inspect.clearance`, `assembly.bom`, `edit.checkpoint`/`edit.restore_checkpoint`까지 **단일 커맨드/MCP 표면에서 100% 완결**.
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것**:
  - **겹치는 것**: 13종 메이트/커플러(기어/랙/스크류/캠 포함), 유연 하위 어셈블리(`flexible.ts`), 외부 링크 및 컨피규레이션 바인딩(`linkedDesign.ts`), 접촉 세트(`contactSets.ts`/`contactSolver.ts`), 의도된 간섭 구분(`intentional`/`press-fit`), BOM(`indented`/`flat`/`per-parent`), 분해 뷰, Streamable HTTP MCP 세션 데몬(`barocss/cad#3607`), 원자적 `batch` MCP, `skill_reference`.
  - **BaroCSS에 없는 것 (또는 표면 격차)**:
    1. **어셈블리 코어 명령의 MCP/통합 레지스트리 노출**: SolidCraft는 `component.*`/`occurrence.*`/`joint.*`/`motion.*`/`inspect.clearance`/`assembly.bom` 전부가 MCP에서 즉시 실행되나, BaroCSS MCP(`mcp.ts`)는 링크·접촉세트·물리오버라이드·`check` 위주이며 내부 파트/인스턴스·메이트 생성/구동·독립 BOM/분해뷰 MCP 도구가 빠져 있음.
    2. **계층 슬래시 경로 주소 지정(`"Frame:1/Stop:1"`)**: `barocss/cad#2168` Cycle #14에서 `GAP (P1)`으로 공식 식별됨.
    3. **역기구학 목표 도달 명령(`joint.reach`) 및 조인트 접촉 한계 스윕(`Find Limits`, `#30987`)**, **파라미터 수식 기반 오커런스 이동(`expressed_moves`)·조인트 한계 수식**, **단일 파일↔다중 링크 파일 자동 분해/패키징(`component.split_all` / `extract`)**, **미검사 메쉬/오픈 바디 명시 계약(`unchecked`)**.

---

### 2. AgentSCAD (`Kevoyuan/AgentSCAD`)

- **출처**:
  - GitHub 저장소: https://github.com/Kevoyuan/AgentSCAD (접근일: `2026-12-16`)
  - 기능 어셈블리 설계/진행 계획: https://raw.githubusercontent.com/Kevoyuan/AgentSCAD/main/docs/FUNCTIONAL_ASSEMBLY_PLAN.md (접근일: `2026-12-16`)
  - *(동명 혼동 주의: `https://github.com/GillesBouissac/agentscad`는 AI/MCP와 무관한 OpenSCAD 나사/스냅조인트 유틸리티 라이브러리임.)*
- **어셈블리 유무 및 아키텍처**:
  - **OpenSCAD(`.scad`) 코드 + 버전화된 어셈블리 명세(`AssemblySpec` JSON) 이중 표현**.
  - 자체 B-Rep 어셈블리 커널이 아니라 OpenSCAD를 런타임으로 사용하고, 소스 내 내嵌 선언(`embedded-spec.ts`)과 부품별 선택기(selector)를 통해 개별 부품 STL을 분리 렌더링한 뒤 매니페스트·해시·변환행렬·부품별 STL을 ZIP 번들(`assembly-bundle.ts`)로 패키징.
  - 단일 STEP 편집 시에는 Python 환경(`build123d==0.10.0`, `cadquery-ocp`, `trimesh`, `manifold3d`, `scipy`)을 보조 런타임으로 호출.
- **메이트/조인트 모델**:
  - **내장 기구 구속 솔버 없음**. SCAD 소스 코드의 파라미터/모듈 변환이 형상과 포즈를 직접 결정하며, AgentSCAD의 핵심 기여는 **사후 다층 기능 검증(Functional Assembly Verification)**에 있음.
  - **6층 검증 체계(L1–L6)** 및 **5상태 판정(`PASS`, `FAIL`, `SKIP`, `ERROR`, `NOT_RUN`)**:
    - L1 요구사항/의도 계약(`RequirementContract`), L2 부품 식별·독립 내보내기·해시 재구성, L3 조립/분해 경로·구멍/축 실측·간섭/틈새, L4 다포즈 운동 검증(힌지·4관절 슬라이더-크랭크·나사 회전 이탈 등), L5 실물 인쇄·조립, L6 비용/시간/실패율.
  - 2026-11~12 기준 13패밀리 126케이스 *Functional Assembly Benchmark* 운영; 다만 `FUNCTIONAL_ASSEMBLY_PLAN.md` 원문 자체가 "LLM 자율 생성 `measured-core` 통과율은 아직 0이며, 연구자 작성 픽스처 기준으로 4관절 슬라이더-크랭크 A001 PASS 달성"이라고 정직하게 경계를 명시.
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **MCP (`stdio`)**: 목적별 프로파일 분리 — `modeling`(기본 OpenSCAD), `verification`(어셈블리 검증), `agent`(잡/지식 관리), `core`(탐색), `full`, 별도 로컬 `cad-import`(도면/STEP).
  - **CLI (`--json`)**: `agentscad inspect`, `rebuild --set`, `validate`, `verify`, `render`, `drawing build --constraints`, `step inspect/edit`.
  - **TypeScript SDK (`createAgentSCAD`)** 및 **Agent Skill (`agent-skills/agentscad/`)**.
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것**:
  - **겹치는 것**: 5상태 증거 모델(`PASS/FAIL/SKIP/ERROR/NOT_RUN` — BaroCSS `check` MCP 스키마에도 5-state evidence 반영), CLI `--json`, MCP + Agent Skill 구조.
  - **AgentSCAD에 없고 BaroCSS에 있는 것**: 네이티브 정확 B-Rep 커널, 실시간 3D 기구 메이트/조인트 솔버, 인터랙티브 Studio UI, STEP AP242 어셈블리 그래프, BOM/도면/CAM/FEA 통합.
  - **BaroCSS가 참고할 차별점**: **"요구사항 계약(`RequirementContract`) ↔ 후보 명세(`AssemblySpec`) ↔ 독립 실측(`Observation`) ↔ 버전 바인딩 보고서(`ValidationReport`)"의 엄격한 분리**와, "위장 통과(pseudo-pass: 두 파일이 실은 통짜 메쉬, 미사용 각도 변수, 조립 중간 경로 충돌)"를 잡는 반례(adversarial) 테스트 설계.

---

### 3. fab-agent (`Yadunund/fab-agent`)

- **출처**:
  - GitHub 저장소: https://github.com/Yadunund/fab-agent (접근일: `2026-12-16`)
  - 명령/규칙 레퍼런스: https://raw.githubusercontent.com/Yadunund/fab-agent/main/docs/reference.md (접근일: `2026-12-16`)
  - *(동명 혼동 주의: `https://github.com/fab-agent/agentic-organization`은 Fabrika Yazılım의 엔터프라이즈 AI 에이전트 조직 관리 플랫폼으로 CAD 어셈블리 도구와 무관.)*
- **어셈블리 유무 및 아키텍처**:
  - **현재 다중 부품 어셈블리 미지원(단일 부품 3D 프린팅 제조 파이프라인 전용)**.
  - README에 따르면 "다중 부품 어셈블리(틈새, 체결물, 베어링, 조립 단계, BOM)"와 CNC는 향후 계획(planned)으로만 표기.
  - 세션 디렉터리(`out/sessions/SESSION/`)에 `part.py`(Python CAD 스크립트), `requirements.json`(조회된 규격 출처 기록), `checks.json`, `part.step`, `part.stl`을 저장. `fab import FILE.step --solid N`으로 다중 솔리드 STEP 중 단일 솔리드 하나를 선택해 수정 가능.
- **메이트/조인트 모델**:
  - **어셈블리 메이트/조인트 및 솔버 없음**.
  - 대신 단일 부품의 체결부 치수 검증을 위해 ISO 273/4032/4762, 608/625 베어링, 히트셋 인서트, OpenBuilds V-slot, Raspberry Pi 4 마운트 홀 패턴 등 **실제 제조 공차 기반 표준 Fits 테이블**(`docs/reference.md`)을 에이전트 규칙으로 강제.
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **CLI 기반 에이전트 하네스**(`pixi run fab make / answer / rules / import / check / prepare / serve / approve / status / look / stop`). 전용 MCP 서버는 미확인(코딩 에이전트가 CLI와 `part.py`를 호출하는 구조).
  - 강점: `fab check` / `fab prepare` 단계에서 원본 STEP 대비 비변경 영역 0.02 mm 이탈 거부, 빌드 볼륨·브리지(>30 mm 거부)·세장비(>20 거부)·베드 접착 면적·오버행·G-code MD5 일치까지 **승인 전 제조 게이트(Approval Gate)**를 강제.
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것**:
  - **겹치는 것**: STEP 임포트·분석, 3D 프린트 제조성(DFM/오버행) 검사, CLI JSON 결과 출력.
  - **fab-agent에 없고 BaroCSS에 있는 것**: 다중 부품 어셈블리 전체(인스턴스, 13종 메이트/조인트, 솔버, 간섭/틈새, BOM, 분해 뷰, MCP 서버, B-Rep 커널).
  - **BaroCSS가 참고할 점**: `requirements.json` 출처 추적 + 표준 체결부 Fits 허용치 테이블 + `fab import` 기반 "비수정 영역 불변성(0.02 mm 이내) 검증" 게이트.

---

### 4. Sculta (`wrong-nebula/sculta`, `sculta-3d`)

- **출처**:
  - GitHub 저장소 & README: https://raw.githubusercontent.com/wrong-nebula/sculta/main/README.md (접근일: `2026-12-16`)
  - npm 패키지: https://www.npmjs.com/package/sculta-3d (접근일: `2026-12-16`)
- **어셈블리 유무 및 아키텍처**:
  - 순수 Rust(~1.7 MB 네이티브 / ~0.8 MB WASM) 헤드리스 **배정밀도 폴리헤드럴 메쉬(watertight manifold)** 3D 엔진.
  - **경량 다중 파트 씬 지원**: 스크립트 내에서 여러 명명된 파트를 정의하고 단일 GLB로 다중 명명 파트 어셈블리를 내보내며, 크로스엔진 **Goal Planner**에서 강체 어셈블리(Rigid assembly) 레시피를 제공(형제 엔진 `Hullyeah` 충돌 헐 / `BoneDry` 리깅 / `Jolteon` 렌더 연동).
  - STEP AP214 내보내기 시 메쉬에서 평면·원통·원뿔·구·토러스 해석 곡면을 역추출(lifting)하여 OpenCASCADE 8.0 검증 통과. 그러나 **외부 링크 하위 어셈블리·유연 하위 어셈블리·구성·BOM 계층 모델은 없음**.
- **메이트/조인트 모델**:
  - **기구 메이트/조인트 솔버 없음**.
  - 대신 선언적 **공간 관계 배치**(`| on(base)`, `| align(axis, min|center|max, val)`), BVH 가속 3D `clearance(a, b)`, 2D `section(part, z)`, 결정론적 형상 사실 추출(`features(part)`: 평면·보어·보스·대칭·벽 두께), 그리고 **쌍별 어셈블리 접촉 그래프(`sculta lint` / MCP `inspect({ lint: true })`)**로 `INTERSECTING`, `CONTACT`, `NEAR_GAP`, `DISJOINT` 4상태를 자동 진단.
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **토큰 효율에 극한 최적화된 에이전트 표면**:
    - **DSL (`Sculta-Pipe`)**: `box(4, 2, 0.4) | bevel | shell | cut(...)` 파이프 문법 + 시맨틱 선택자(`top_rim`, `vertical`, `sides`) + `sculta spec --gbnf` 제약 디코딩 문법 제공.
    - **MCP (`sculta-mcp` / `npx -p sculta-3d sculta-mcp`)**: 단 **4개 도구(`eval`, `inspect`, `tx`, `export`)**로 전체 스키마 예산 **900 `o200k` 토큰**, delta-first `observe()`, 트랜잭션 스냅샷(`tx`), 엄격 부울 롤백(`SCULTA_BOOLEAN_APPROXIMATE`, 종료 코드 3), 0-GPU 4뷰 PNG(`~2.8 ms`)·치수 기입 SVG 블루프린트 생성.
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것**:
  - **겹치는 것**: 브라우저/WASM 실행, 결정론적 CLI/MCP, 트랜잭션 롤백, 4상태 간섭/접촉 분류(`INTERSECTING/CONTACT/NEAR_GAP/DISJOINT` ↔ BaroCSS `collision/contact/clear/intentional`), 시맨틱 면/모서리 쿼리, 0-GPU 헤드리스 렌더.
  - **Sculta에 없고 BaroCSS에 있는 것**: 네이티브 정확 B-Rep/NURBS 커널(폴리헤드럴 근사 아님), 13종 파라메트릭 메이트/조인트 및 기구 솔버, DOF/과구속 계산, 계층형 하위 어셈블리·외부 링크·구성·BOM·분해 뷰·도면·CAM/FEA·인터랙티브 Studio.
  - **BaroCSS가 참고할 점**: 초경량 토큰 예산 MCP 스키마 설계, `Sculta-Pipe` 스타일의 간결한 **어셈블리 선언 DSL**(`on`, `align` 같은 시맨틱 배치 + `lint` 0-토큰 클린 출력), 그리고 GBNF/스키마 기반 에이전트 오입력 방지.

---

### 5. ZeroCAD (`Black Zero Labs`)

- **출처**:
  - 공식 제품 페이지: https://blackzerolabs.com/elements/zerocad/ (접근일: `2026-12-16`)
  - 상위 스위트 페이지: https://blackzerolabs.com/ (접근일: `2026-12-16`)
  - *(동명 혼동 주의: `https://github.com/pattaramaneea/ZeroCAD` (`zerocad9d.github.io`)는 ICCV 2025 컴퓨터 비전 논문 "Zero-shot Inexact CAD Model Alignment from a Single Image"의 9-DoF 포즈 추정 코드이며 CAD 저작/어셈블리 소프트웨어가 아님.)*
- **어셈블리 유무 및 아키텍처**:
  - **미출시(개발 중 / 대기자 명단만 운영, 다운로드·구매 불가)** — 페이지 이미지도 실제 스크린샷이 아닌 컨셉 비주얼임을 명시.
  - **계획 아키텍처**: 단일 프로젝트 모델 안에서 파트·어셈블리·연관 2D 도면·시뮬레이션·영상(`Armature`, `Flowmotion`, `Cutroom`)·PCB(`Breadboard`)를 공유하는 크리에이티브/엔지니어링 통합 스위트 지향.
  - 개발 빌드에 언급된 현재 기능은 스케치·돌출·컷·구멍·STEP 내보내기 수준이며, **다중 부품 어셈블리·조인트·분해 뷰·ECAD 인클로저 체크는 모두 계획(planned) 상태**.
- **메이트/조인트 모델**:
  - "어셈블리가 조인트를 보유해 제조 전 끼워맞춤과 모션을 검증할 계획"이라고만 서술. 구체적 조인트 종류·솔버 방식·DOF 처리 스펙은 **미공개 / 미확인**.
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **Lab Partner**: 외부 AI(개발 빌드에서 Claude 테스트 언급)가 파트·도면·해석 변경을 제안하면 사용자가 검토·수락·실행 취소(undo)하는 감사 가능(traceable) 워크플로 계획. 공개 MCP 서버·CLI·코드 DSL 스펙은 **없음 / 미확인**.
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것**:
  - **겹치는 비전**: 단일 모델 내 파트·어셈블리·도면·해석 통합 및 AI 변경 제안/승인(BaroCSS `cad-model/src/chat/part/proposals.ts`의 L2 proposal 흐름과 유사).
  - **ZeroCAD에 없고 BaroCSS에 있는 것**: 이미 동작·검증 완료된 B-Rep 커널, 어셈블리 솔버, 간섭/BOM/분해 뷰, MCP/CLI, 실제 배포 가능한 웹/데스크톱 Studio.

---

### 6. LeoCAD (`leozide/leocad`)

- **출처**:
  - 공식 CLI 문서: https://www.leocad.org/docs/cli.html (접근일: `2026-12-16`)
  - 공식 회전 중심/메타 문서: https://www.leocad.org/docs/rotation.html, https://www.leocad.org/docs/meta.html (검색 요약 경유 확인, 접근일: `2026-12-16`)
  - GitHub 저장소: https://github.com/leozide/leocad (접근일: `2026-12-16`)
- **어셈블리 유무 및 아키텍처**:
  - LEGO 블록 설계용 오픈소스 CAD. **LDraw 텍스트 파일 체계**를 그대로 어셈블리 아키텍처로 사용:
    - `.dat`: 개별 블록 기하 라이브러리(`complete.zip`).
    - `.ldr`: 파트 참조 + 3×3 회전행렬 + 위치 + 색상의 평문 라인 리스트.
    - `.mpd`(Multi-Part Document): 메인 어셈블리와 여러 내장 **하위 어셈블리**(submodels) 및 조립 단계(`0 STEP`)를 단일 파일에 묶어 저장. 서브모델은 부품처럼 다중 인스턴스 배치 가능. 외부 `.ldr`/`.mpd` 라이브 링크는 미지원.
- **메이트/조인트 모델**:
  - **기계적 메이트/조인트 솔버, 물리 충돌 검사, 연결부 자동 스냅 모두 없음**.
  - 힌지·관절 표현은 (1) 보조 부품 중심 회전(`Ctrl`-클릭 포커스 파트), (2) 사용자 지정 피벗(`0 !LEOCAD PIECE PIVOT <x y z 3x3>`), (3) 관절 단위를 별도 서브모델로 묶기, (4) 키프레임 애니메이션(`0 !LEOCAD PIECE POSITION_KEY` / `ROTATION_KEY`)으로 처리.
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **헤드리스 CLI (`leocad [options] [file]`)**: 배치 이미지 렌더(`-i`, `-w`, `-h`, 카메라 각도/위치), 조립 단계별 출력(`-f`, `-t`), 특정 서브모델 대상(`-s`), 3D 메쉬 내보내기(`--export-wavefront` OBJ, `--export-collada` DAE, `--export-3ds`), **CSV 부품표 내보내기(`--export-csv`)** 지원.
  - **선언적 텍스트 포맷**: LDraw(`.ldr`/`.mpd`) 자체가 인간·에이전트가 직접 생성/편집 가능한 평문 텍스트이므로 코드 생성 친화적이나, 전용 MCP 서버나 파라메트릭 수정/검증 API는 없음.
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것**:
  - **겹치는 것**: 다중 인스턴스 서브모델 계층, 조립 단계(`steps.ts` ↔ `0 STEP`), CSV BOM 내보내기, 헤드리스 CLI 이미지 렌더.
  - **LeoCAD에 없고 BaroCSS에 있는 것**: 파라메트릭 B-Rep 모델링, 메이트/조인트 솔버, DOF/과구속, 간섭/틈새 검사, STEP/DXF 교환, MCP/SDK.
  - **BaroCSS가 참고할 점**: `0 STEP` 기반의 초단순 텍스트 조립 순서 모델과 CLI `-f`/`-t` 스텝별 조립 매뉴얼 렌더링 워크플로.

---

### 7. PureCutCNC (`PureCutCNC/purecutcnc`)

- **출처**:
  - GitHub 저장소 & README: https://raw.githubusercontent.com/PureCutCNC/purecutcnc/main/README.md (접근일: `2026-12-16`)
  - 공식 웹사이트: https://purecutcnc.github.io/ (접근일: `2026-12-16`)
- **어셈블리 유무 및 아키텍처**:
  - **기계 어셈블리 모델 없음**. 브라우저/데스크톱 기반 2.5D CAD/CAM 및 3D 메쉬 서피스 가공(황삭/정삭) 앱.
  - 다중 부품 처리는 (1) `.step`/`.stp` 임포트 시 각 솔리드를 개별 테셀레이션 모델 피처로 분리 로드하는 기능과, (2) 2D 판재 절단용 **시트 네스팅(Sheet Nesting)** 배치에 한정됨.
- **메이트/조인트 모델**:
  - **없음**. (2D 스케치 그리드/피처 스냅과 CNC 가공 좌표계/4축 로터리 인덱싱만 존재.)
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **모델링/어셈블리용 CLI·MCP·DSL 없음**.
  - 유일한 CLI 도구는 타사 CAM 포스트프로세서 변환기(`npm run convert-post-processor -- --input <file> --output <file>.json`)로, 벤더 스크립트를 실행하지 않고 변환 가능/불가능 항목 리포트를 생성하는 안전 계약(`PROJECT.md`)이 특징.
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것**:
  - **겹치는 것**: 브라우저 로컬 CAD/CAM, 2.5D 포켓/윤곽/V-카브/드릴, 시트 네스팅, 가공 시뮬레이션, 안전 계약 고지(`barocss/cad#3742` `NOT FOR PRODUCTION` 정책과 일맥상통).
  - **PureCutCNC에 없고 BaroCSS에 있는 것**: 3D 파라메트릭 솔리드/어셈블리/메이트/조인트/간섭/BOM/도면/MCP 전체.

---

### 8. Plasticity (`Plastic Software`)

- **출처**:
  - v2025.3 / v2026.1 / v2026.2 릴리스 보도: `80.lv` (Plasticity 2026.2 Assets & Constraints), `digitalproduction.com` (Live Instancing v2025.3, Place Instance v2026.1, Instance snapping v2026.2) (접근일: `2026-12-16`)
  - BaroCSS 내부 추적 이슈: `barocss/cad#228` (Plasticity 26.2 참고 — 직선 edge와 sketch 평면 교점 스냅), `barocss/barocss#2285`·`#2333` (Plasticity 참고 직접편집/배치 부품 스냅)
- **어셈블리 유무 및 아키텍처**:
  - Parasolid 커널 기반 **직접 모델링(Direct Modeling) NURBS CAD** ("CAD for artists"). 파라메트릭 피처 히스토리 트리 없음.
  - **부분적 다중 부품 조직화**: Outliner 그룹, **Live Instancing**(v2025.3+, `Create Instance` / `Realize Instances` / `Array` / `Live Mirror` / `Place Instance` v2026.1), **Assets 라이브러리**(v2026.2, 볼트·힌지·브래킷 등 재사용 부품 드래그 앤 드롭), STEP/Parasolid/`.plasticity` 입출력.
  - **부재 항목**: 외부 링크 **하위 어셈블리** 자동 업데이트, **BOM**, **분해 뷰**, 파라메트릭 **구성** 없음.
- **메이트/조인트 모델**:
  - **기계적 메이트/조인트, 자유도 구속, 기구 시뮬레이션 없음**. (`Join (J)` 명령은 곡선 병합 또는 시트 스티칭이지 기계 조인트가 아님.)
  - v2026.2(Studio 라이선스 전용)에 **Constraint System**이 추가되었으나 이는 Bridge Curve / Edge Align / Project Align 등 **서피싱 연속성 제약** 전용이며, v2026.2 시점에는 파일 저장 시 유지되지 않는 제한이 있음.
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **공식 스크립팅 언어, 공식 모델링 API, 공식 MCP 서버 모두 없음**.
  - 공식 외부 연동은 Blender용 **WebSocket 라이브 링크**(메쉬·씬 계층 동기화)뿐이며, 커뮤니티가 Electron Chrome DevTools Protocol(CDP) 루프백을 후킹하는 비공식 MCP(`plasticity-mcp`, `dsh-plasticity-plugin`)를 실험적으로 제작해 사용(버전 의존적).
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것**:
  - **겹치는 것**: 직접 모델링(Push-Pull/면 이동/Delete-and-Heal) + 하이브리드 워크플로(`barocss/cad#3008`), 다중 인스턴스, 재사용 부품 라이브러리, 배치 부품 위 스케치 스냅(`barocss/barocss#2333`).
  - **Plasticity에 없고 BaroCSS에 있는 것**: 파라메트릭 피처 히스토리, 13종 어셈블리 메이트/조인트 솔버, 간섭/틈새 검사, BOM, 분해 뷰, 공식 MCP/CLI/SDK.

---

### 9. OCCT — Open CASCADE Technology (XDE / OCAF) *(기반 · 오라클 관점)*

- **출처**:
  - OCCT 공식 사용자 가이드 및 API 레퍼런스 (`XCAFDoc_ShapeTool`, `XCAFDoc_DocumentTool`, `TDocStd_Document`, `STEPCAFControl_Reader` / `Writer`, `StepAP242`, `occt3d.com`) (접근일: `2026-12-16`)
  - Analysis Situs / Quaoar XDE 어셈블리 레슨 (`analysissitus.org`, 접근일: `2026-12-16`)
- **어셈블리 유무 및 아키텍처**:
  - 기본 `STEPControl_Reader`/`Writer`는 평탄화된 `TopoDS_Shape`만 다루어 계층을 잃으므로, 어셈블리는 **OCAF**(`TDocStd_Document`의 `TDF_Label` 트리) 위의 **XDE / XCAF** 계층으로 표현.
  - **DAG 인스턴싱 모델 (`XCAFDoc_ShapeTool`)**:
    - 최상위 프로토타입(`IsSimpleShape` 파트, `IsAssembly` 어셈블리)은 Shapes 루트 아래 라벨에 1회만 저장(기하 복제 없음).
    - 어셈블리 라벨의 자식 라벨(`IsReference`)이 `TDataStd_TreeNode`(`XCAFDoc::ShapeRefGUID()`)로 프로토타입을 참조하고, `TopLoc_Location`으로 상대 변환행렬을 보관.
    - 인스턴스 이름(`TDataStd_Name`)과 프로토타입(제품) 이름이 별도 라벨에 분리 저장됨 (`NAUO` ↔ `PRODUCT` 매핑).
  - **STEP AP242 교환**: `STEPCAFControl_Reader`/`Writer`에 `Interface_Static::SetCVal("write.step.schema", "AP242DIS")` 설정으로 어셈블리 계층·색상·레이어·재질·검증 속성·PMI/GD&T 교환. `XCAFPrs_DocumentExplorer`(OCCT 7.4+)가 누적 변환과 고유 경로 ID(`aNode.Id`) 순회 제공.
- **메이트/조인트 모델**:
  - **내장 메이트/조인트/기구 솔버 없음**. XCAF는 순수 정적 제품 구조(Product Structure) 및 위치 변환(`TopLoc_Location`)과 STEP 교환 메타데이터 저장소이며, 구속 솔빙·DOF·모션은 상위 애플리케이션(FreeCAD 등) 책임.
  - *(참고: `BRepExtrema_DistShapeShape`로 틈새 거리, `BOPAlgo_BOP` 불리언 교집합으로 간섭 체적을 계산할 수 있으나 어셈블리 레벨 통합 API는 앱이 구축해야 함.)*
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **C++ 라이브러리 전용** (커뮤니티 Python 바인딩 `OCP`, `pythonOCC` 존재). 내장 CLI·MCP·에이전트 프로토콜 없음.
  - 전역 `Interface_Static` 상태가 프로세스 전역 변수이므로 멀티스레드/다중 세션 에이전트 서버에서 동기화 주의 필요.
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것 (기반·오라클 관점)**:
  - **겹치는 것**: BaroCSS의 `definitions` ↔ `instances` + 4×4 `SE(3)` 변환행렬 DAG 구조와 STEP AP214/AP242 어셈블리 입출력(`step-assembly.ts`, `step-assembly-graph-internal.ts`)은 OCCT XDE의 프로토타입/오커런스 모델과 구조적으로 대응.
  - **오라클 활용 및 격차**:
    1. **STEP AP242 라운드트립 오라클**: OCCT `STEPCAFControl_Reader` / `XCAFPrs_DocumentExplorer`는 BaroCSS STEP 어셈블리 내보내기의 다단계 인스턴스 공유·누적 변환·이름(`PRODUCT.name` vs `NAUO.name`, `barocss/cad#2168` Cycle #13 `#30948`)·색상/재질/PMI 보존을 검증하는 산업 표준 오라클 역할.
    2. OCCT에 없는 기구 솔버·메이트 커넥터·BOM·간섭 분류·에이전트 MCP 표면은 BaroCSS가 순수 TS/Web 네이티브로 이미 우위에 있는 영역.

---

### 10. FreeCAD (Built-in Assembly Workbench 1.0+ Ondsel Solver / Assembly4 / A2plus) *(기반 · 오라클 관점)*

- **출처**:
  - FreeCAD 공식 위키 & 1.0/1.1 릴리스 문서: `freecad.org` (Assembly Workbench, Assembly4, A2plus, OndselSolver) (접근일: `2026-12-16`)
  - OndselSolver GitHub (`Ondsel-Development/OndselSolver`, LGPL-2.1) 및 FreeCAD 소스(`src/Mod/Assembly/JointObject.py`, `UtilsAssembly.py`) (접근일: `2026-12-16`)
- **어셈블리 유무 및 아키텍처 (3대 워크벤치 비교)**:
  1. **Built-in Assembly Workbench (FreeCAD 1.0+ 기본 탑재)**:
     - C++ `Assembly::AssemblyObject`(`App::Part` 상속) + `Assembly::JointGroup` 컨테이너.
     - 내부/외부 문서 부품을 `App::Link`(`AssemblyLink`)로 기하 복제 없이 라이브 참조.
     - 네이티브 **BOM**, **분해 뷰**, 실시간 3D 드래그, FreeCAD 1.1+ `Create Simulation`(`runKINEMATIC()`) 포함.
  2. **Assembly4 (외부 애드온)**:
     - `App::Link` 기반이지만 솔버 없이 **명시적 로컬 좌표계(LCS)**를 마스터 스케치/타 부품 LCS에 FreeCAD 수식 엔진(Expression Engine)으로 직접 부착.
     - **참조 안정성 (TNP)**에 매우 강하고 탑다운 스켈레톤 설계에 최적이나, 폐루프 기구 자동 해법 불가.
  3. **A2plus (외부 애드온)**:
     - `App::Link` 이전 세대 아키텍처. 외부 `.FCStd` 파일의 셰이프를 복사 임포트해 면/축 메이트 적용(원본 변경 시 수동 업데이트 필요).
- **메이트/조인트 모델**:
  - **Built-in 1.0+ (OndselSolver — C++ MbD 다물체 동역학/기구학 솔버, LGPL-2.1)**:
    - 면·모서리·정점 선택 시 자동 생성되는 **JCS(Joint Coordinate System)**(메이트 커넥터 유사) 기반.
    - `GroundedJoint` + `Rigid Group` + **13종 조인트**:
      - 표준 5종: `Fixed`(0 DOF), `Revolute`(1회전+각도한계), `Cylindrical`(2 DOF), `Slider`(1병진), `Ball`(3회전).
      - 기하 구속 4종: `Distance`, `Parallel`, `Perpendicular`, `Angle`.
      - 전동 커플링 4종: `RackPinion`, `Screw`, `Gears`, `Belt`.
  - **A2plus**: 자체 Python 반복 솔버로 전통 면/축 메이트 해결(대규모/동적 시뮬레이션 한계).
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **Python 스크립팅 API + 헤드리스 CLI (`freecadcmd`)**: `doc.addObject("Assembly::AssemblyObject", ...)`, `JointObject.Joint(obj, idx)`, `JointObject.GroundedJoint`, `joint.Proxy.setJointConnectors(joint, refs)`, `asm.solve()`로 완전한 헤드리스 조립·해석 가능.
  - **한계**: `Reference1`/`Reference2`가 여전히 `Edge3`/`Face6` 같은 서브요소 인덱스에 의존해 에이전트가 안정적으로 지목하기 까다롭고, FreeCAD 1.0에서는 자유 `Revolute`/`Slider` 각도를 Python에서 직접 구동할 때 `Fixed` 전환 우회가 필요(1.1+ `SimulationGroup`으로 개선). 공식 내장 MCP 서버는 없으며 서드파티 브리지에 의존.
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것 (기반·오라클 관점)**:
  - **겹치는 것**: BaroCSS의 13종 메이트/커플러 구성(`rigid`/`revolute`/`slider`/`gear`/`rack-pinion`/`screw`/`belt-pulley` 등), **메이트 커넥터**(JCS 대응), 외부 링크, BOM, 분해 뷰.
  - **FreeCAD에 있고 BaroCSS에 보강할 점**:
    1. **조인트 종류 공백**: FreeCAD 1.0+의 `Ball`(3회전 구면), `Cylindrical`(2 DOF), `Parallel`, `Perpendicular`, `Angle`이 BaroCSS `@barocss/cad/assembly` 13종(`AssemblyMateKind`)의 1급 타입에 직접 일치하지 않음(`cad-model/src/assembly/connectors.ts`에는 `ball`/`cylindrical`/`universal`/`fastened`/`path` 검증이 존재하므로 코어 SDK↔모델 계층 정합성 정리 필요).
    2. **기구 오라클 활용**: OndselSolver(LGPL-2.1)는 폐루프 기구·기어/랙/스크류/벨트 커플링의 포즈 검증용 독립 수치 오라클로 활용 가능.
  - **FreeCAD에 없고 BaroCSS에 있는 것**: 브라우저/WebGPU 네이티브 실행(설치 불필요), 공식 MCP + JSON Schema + 원자적 `batch`, 4분류 간섭/압입 검사, 시맨틱 면/앵커 주소 지정(취약한 `Face6`/`Edge3` 인덱스 탈피).

---

### 11. build123d (Joints) *(기반 · 오라클 관점)*

- **출처**:
  - 공식 소스 코드 (`joints.py`): https://raw.githubusercontent.com/build123d/build123d/main/src/build123d/joints.py (접근일: `2026-12-16`)
  - 공식 문서 (`build123d.readthedocs.io` 검색 요약, 접근일: `2026-12-16`)
- **어셈블리 유무 및 아키텍처**:
  - OpenCASCADE(`OCP`) 기반 Python Code-CAD 라이브러리.
  - 별도 어셈블리 파일 포맷 없이 `Compound(children=[...])` 계층 트리로 다중 부품 어셈블리를 구성하며, 각 `Solid`/`Compound`가 `.joints` 딕셔너리에 명명된 조인트 프레임(메이트 커넥터 성격)을 직접 보유.
- **메이트/조인트 모델**:
  - **`joints.py`에 정의된 5종 조인트 클래스**:
    1. `RigidJoint(label, to_part, joint_location)` — 0 DOF 고정.
    2. `RevoluteJoint(label, to_part, axis, angle_reference, angular_range)` — 1축 회전 + 각도 한계 검증.
    3. `LinearJoint(label, to_part, axis, linear_range)` — 1축 병진(`RigidJoint`와 결합 시 슬라이더, `RevoluteJoint`와 결합 시 핀-슬롯).
    4. `CylindricalJoint(label, to_part, axis, angle_reference, linear_range, angular_range)` — 1축 병진+회전(2 DOF).
    5. `BallJoint(label, to_part, joint_location, angular_range, angle_reference)` — 3축 짐벌 회전(3 DOF).
  - **솔버 유무 및 자유도 처리**: **제약 솔버 없음 (개방 연쇄 순차 변환 전용)**.
    - `partA.joints["hinge"].connect_to(partB.joints["mount"], angle=45)` 호출 시 즉시 `partB`의 `Location`을 계산해 이동시키며(`.relative_to()`는 비파괴 변환만 반환), 범위 밖 값은 `ValueError`를 발생.
    - 폐루프 기구(4절 링크, 슬라이더-크랭크), 과구속 진단, 다중 메이트 동시 수렴, 접촉 정지는 지원하지 않음.
- **에이전트 표면 (MCP / CLI / 코드 DSL)**:
  - **Python 코드 DSL 자체가 1급 표면**: 파트 생성(`with BuildPart() as base:`) 블록 안에서 조인트를 선언하면 `to_part`가 자동 바인딩되고, `.symbol`로 조인트 좌표축 시각화까지 즉시 제공. LLM이 Python 코드를 작성할 때 학습 데이터 친화성과 가독성이 매우 높음.
  - 자체 MCP 서버는 내장하지 않으나, 외부 오픈소스 래퍼(`agentcad` 등)가 `build123d`를 감싸 MCP/CLI·프리뷰·STEP/GLB 내보내기를 제공.
- **BaroCSS CAD/Studio와 겹치는 것 vs 없는 것 (기반·오라클 관점)**:
  - **겹치는 것**: 파트에 부착되는 명명된 앵커/조인트 프레임(`PartAnchor3D` / **메이트 커넥터** ↔ `build123d` `Joint`), 범위 한계 검증, STEP 어셈블리 내보내기.
  - **build123d에 없고 BaroCSS에 있는 것**: 폐루프 대응 3D 제약 솔버, DOF/과구속 진단, 기어/랙/스크류/캠 커플링, 접촉 세트, 4분류 간섭/틈새 검사, BOM/분해 뷰/도면, 내장 MCP 서버.
  - **BaroCSS가 참고할 점**: 파트 정의 블록 내부에서 `Joint` / **메이트 커넥터**를 이름(`label`)으로 선언하고 `partA.joints["hinge"].connect_to(partB.joints["mount"], angle=45)`처럼 1~2줄로 결합하는 **초고밀도 선언적 코드 DSL 인체공학**.

---

### 12. RonaldCAD & Mochi3D — **[참고 전용 — 백로그 금지]**

> [!CAUTION]
> **정책 준수**: `RonaldCAD` 및 `Mochi3D`는 본 프로젝트 규칙에 따라 **참고 전용 — 백로그 금지** 대상으로 유지합니다. 본 항목에서 어떤 기능도 BaroCSS 백로그/이슈/스펙 요구사항으로 승격하지 않습니다.

#### 12-A. RonaldCAD *(참고 전용 — 백로그 금지)*
- **출처 및 확인 결과** (`2026-12-16` 웹·GitHub 검색):
  - 오픈소스 또는 상용 **CAD 소프트웨어/어셈블리 엔진으로서의 `RonaldCAD`: 검색 결과 없음 / 미확인** (GitHub 저장소 0건).
  - 동명 웹사이트 `https://ronaldcad.com` (*Ronald Cad Design*)은 스페인어권 기계설계·FEA 스튜디오로, SolidWorks로 제작한 산업기계(크레인, 벤더, 펠릿기 등) 도면 패키지(PDF, STEP, IGS, DXF)를 판매하는 사이트임.
- **어셈블리·메이트·에이전트 표면**: 해당 없음 / 미확인.
- **BaroCSS 비교**: 소프트웨어 제품이 아니므로 비교 해당 없음. **(참고 전용 — 백로그 금지)**

#### 12-B. Mochi3D *(참고 전용 — 백로그 금지)*
- **출처 및 확인 결과** (`2026-12-16` 웹·GitHub 검색):
  - 파라메트릭/기계 **CAD 어셈블리 엔진으로서의 `Mochi3D`: 검색 결과 없음 / 미확인** (GitHub 저장소 0건).
  - 동명 웹 서비스 `https://mochi3d.app` (*Mochi — SVG to 3D*)은 SVG/아이콘/텍스트를 플러시·젤리·크롬 등 스타일화된 소프트 3D 오브젝트로 변환하는 디자인 웹앱이며, Apple App Store의 *3D Widget Showcase: Mochi3D*는 홈 화면 3D 위젯 앱임. *(유사명 NURBS CAD인 `MoI 3D`(`moi3d.com`)와는 별개 대상.)*
- **어셈블리·메이트·에이전트 표면**: 해당 없음 / 미확인.
- **BaroCSS 비교**: 기계 CAD 어셈블리 시스템이 아니므로 비교 해당 없음. **(참고 전용 — 백로그 금지)**

---

## 3. 종합 분석: 에이전트 관점 차별화 지점

12개 조사 대상을 **"AI 에이전트가 텍스트 / 코드 / MCP / CLI만으로 어셈블리를 선언 → 수정 → 구속 해석 → 간섭·틈새 검증 → BOM 집계 → STEP/도면 내보내기까지 완결할 수 있는가?"**라는 축으로 매핑하면, 현재 CAD 생태계에는 뚜렷한 **4가지 공백**이 존재한다.

### 3.1 생태계 표면 공백 매트릭스

| 단계 | SolidCraft | AgentSCAD | Sculta | build123d | FreeCAD 1.0+ | OCCT XDE | **BaroCSS 현재** | **BaroCSS 목표 차별화** |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| 정확 B-Rep + 브라우저/WASM 실행 | ✅ (Rust/WASM) | ❌ (OpenSCAD 메쉬) | ⚠️ (폴리헤드럴→STEP 리프트) | ❌ (Python/OCP 네이티브) | ❌ (C++/Qt 데스크톱) | ❌ (C++ 네이티브) | ✅ (순수 TS, 0외부바이너리) | **유지 + 경량 워커** |
| 선언적 코드 DSL 어셈블리 | ❌ (JSON 커맨드 스크립트) | ⚠️ (SCAD + JSON 분리) | ⚠️ (`Sculta-Pipe` 배치만) | ✅ (`Compound`+`Joint`) | ⚠️ (장황한 Python API) | ❌ (장황한 C++ OCAF) | ❌ (파트 DSL만 존재) | **코드 DSL 1급 어셈블리 신설** |
| MCP 어셈블리 CRUD + 조인트 구동 | ✅ (505+ 커맨드 통합) | ⚠️ (검증 중심) | ⚠️ (배치/린트만, 솔버 없음) | ❌ (외부 래퍼 필요) | ❌ (서드파티만) | ❌ | ⚠️ (링크/접촉만 노출, 내부 CRUD 누락) | **단일 레지스트리 기반 MCP 완결** |
| 폐루프 솔버 + DOF/과구속 구조화 진단 | ✅ | ❌ | ❌ | ❌ (개방 연쇄만) | ✅ (OndselSolver) | ❌ | ✅ (SDK 내장, MCP 미노출) | **MCP/CLI 직접 노출 + `joint.reach`** |
| 다층 기능/간섭/틈새 검증(의도 간섭 + 미검사 명시) | ✅ (`inspect.clearance`) | ✅ (6층 L1–L6, 5상태) | ✅ (4상태 접촉 그래프) | ❌ | ⚠️ (수동/플러그인) | ❌ (저수준 API) | ✅ (4분류+5상태 `check`) | **계약↔실측 분리 + 경로 충돌** |
| BOM · 분해 뷰 · 도면 · STEP AP242 일괄 완결 | ✅ | ⚠️ (매니페스트/STL만) | ⚠️ (SVG/STEP, BOM 없음) | ❌ (BOM/도면 없음) | ✅ (GUI/Python) | ⚠️ (STEP AP242만) | ✅ (SDK/Studio 존재, MCP 부분) | **에이전트 원샷 제조 패키지화** |

### 3.2 BaroCSS CAD/Studio의 4대 근거 기반 차별화 기회

1. **"단일 진실 원천(Single Source of Truth) 3중 표면": Studio GUI ↔ MCP/CLI ↔ 선언적 Assembly Code-CAD DSL**
   - **관측된 공백**: `SolidCraft`는 MCP·CLI·GUI 커맨드 통합에서 가장 앞서 있지만 인간·에이전트가 버전 관리(Git diff)하기 좋은 간결한 **선언적 코드 DSL**이 아니라 명령 JSON 로그 방식이다. 반대로 `build123d`와 `Sculta`는 코드 가독성이 뛰어나지만 **폐루프 기구 솔버·BOM·인터랙티브 GUI**가 없다.
   - **BaroCSS 차별화**: 이미 보유한 `@barocss/cad/assembly` 13종 솔버와 `@barocss/cad-model/src/assembly/` 엔진을 (a) `build123d` 수준의 간결한 선언적 Code-CAD 어셈블리 DSL(파트 내 명명 **메이트 커넥터** + `mate`/`joint` 선언), (b) `SolidCraft` 수준의 통합 커맨드 레지스트리·MCP 도구(`assembly.*`, `occurrence.*`, `mate.*`, `bom.*`, `explode.*`), (c) Studio 실시간 3D 뷰포트와 양방향 동기화하면 **코드-퍼스트 에이전트와 GUI 엔지니어가 같은 `.bcad` 어셈블리를 무손실 협업**하는 유일한 순수 웹/TS 플랫폼이 된다.

2. **토큰 효율 + 계층 경로 주소 지정 + 시맨틱 참조 안정성 (TNP 내성)**
   - **관측된 공백**: `FreeCAD` Python API는 `Face6`/`Edge3` 인덱스에 취약하고, `SolidCraft`는 505+ 명령을 `find_commands`/`call_command`로 검색해야 하며(`v0.59+`에서 8-툴로 압축), `Sculta`는 4개 도구 900토큰으로 에이전트 토큰을 3.5× 절감했지만 B-Rep 솔버가 없다.
   - **BaroCSS 차별화**:
     - `SolidCraft#31112` 패턴의 **계층 슬래시 경로 주소 지정(`"Arm:1/Wrist:2/Pin:1"`)**을 MCP·DSL·솔버 전역에 채택해 평탄 ID 배관 비용을 제거 (`barocss/cad#2168` Cycle #14 P1 갭 해소).
     - `TopoKey` + 시맨틱 면/축/슬롯 선택자(`face`, `anchor`, `side`)를 일관 노출해 치수 변경 후에도 에이전트의 메이트 수정이 깨지지 않는 **참조 안정성 (TNP)** 확보.
     - `Sculta`의 0-토큰 클린 린트·델타 응답과 `SolidCraft`의 `quiet: true` / `dof_free_only` / `summary: true` 필터를 결합해 대형 어셈블리에서도 에이전트 컨텍스트 폭주를 방지.

3. **"선언-실측 분리" 기반 5상태 에이전트 검증 게이트 (Anti-Hallucination Assembly Verification)**
   - **관측된 공백**: `AgentSCAD`의 `FUNCTIONAL_ASSEMBLY_PLAN.md`가 증명하듯, AI 에이전트는 "각도 변수만 선언하고 실제 부품을 회전시키지 않거나", "조립 최종 포즈만 겹치지 않고 삽입 중간 경로에서 충돌하거나", "부품 두 개가 실은 같은 통짜 메쉬"인 **위장 통과(pseudo-pass)**를 빈번히 만든다. 한편 `SolidCraft`는 `inspect.clearance`에서 메쉬/오픈 바디를 `unchecked`로 분리하고 `exclude_pairs`로 의도된 압입/나사 겹침을 구분한다.
   - **BaroCSS 차별화**: BaroCSS의 기존 `check`(5상태 `PASS/FAIL/SKIP/ERROR/NOT_RUN`) + 4분류 간섭(`clear`/`contact`/`intentional`/`collision`) + `contact-sweep.ts`를 결합해, 에이전트가 **단일 MCP 호출로 "DOF 수렴 + 폐루프 가동 범위 스윕 + 조립/분해 경로 간섭 + 비검사(메쉬/오픈 바디) 경고 + 표준 체결부 Fits(`fab-agent` 식) + BOM 수량/질량 교차검증"**을 구조화된 JSON 오류 코드로 받는 **제조 승인급 검증 표면**을 구축할 수 있다.

4. **엔진-표면 비대칭의 즉각적 해소 (최소 투자 대비 최대 레버리지)**
   - **관측된 사실**: 본 조사에서 확인된 가장 결정적인 사실은 **BaroCSS가 이미 코어 어셈블리 엔진의 대부분을 구현해 두었음에도 외부 에이전트 표면(MCP 24개 레지스트리 / Code-CAD DSL)에 연결하지 않아 외부 관점에서는 기능이 숨겨져 있다는 점**이다 (`cad/packages/barocss-cad/src/assembly/` 및 `cad-model/src/assembly/` 29개 모듈 vs `CadCommandRegistry` 내 어셈블리 명령 3개).
   - **즉시 실행 가치**: 새 커널을 처음부터 만드는 경쟁사들과 달리, BaroCSS는 기존 `cad-model/src/chat/assembly.ts`(22개 도구)와 `@barocss/cad/assembly` SDK를 통합 `CadCommandRegistry`와 MCP(`mcp.ts`)·CLI로 승격하고, 코어 `AssemblyMateKind`(13종)와 모델 `connectors.ts`(`ball`, `cylindrical`, `universal`, `path`) 간 타입 정합성만 맞추면 **단기간에 SolidCraft와 대등하거나 DSL·검증·웹 네이티브 측면에서 상회하는 에이전트 어셈블리 표면**을 완성할 수 있다.

---

## 4. 미확인 항목 및 출처 요약

### 미확인 / 검색 결과 없음 항목
1. **RonaldCAD** *(참고 전용 — 백로그 금지)*: CAD 소프트웨어/오픈소스 저장소 검색 결과 없음 (`ronaldcad.com`은 SolidWorks 설계 도면 판매 스튜디오).
2. **Mochi3D** *(참고 전용 — 백로그 금지)*: 기계 CAD 어셈블리 엔진 검색 결과 없음 (`mochi3d.app`은 SVG→스타일화 3D 웹앱, iOS 위젯 앱 별존).
3. **ZeroCAD (`Black Zero Labs`)**: 미출시 대기자 명단 단계로 실제 바이너리, 조인트 종류/솔버 스펙, `Lab Partner` 공개 API/MCP 프로토콜 미확인.
4. **fab-agent (`Yadunund/fab-agent`)**: 다중 부품 어셈블리·BOM 기능은 계획 단계로 구현 코드 미존재; 전용 MCP 서버 미확인.
5. **로컬 `~/workspace/research_notes/`**: 본 실행 환경에 디렉터리 자체가 존재하지 않아 조회 불가(모든 내용은 1차 출처 웹 및 `barocss/cad`·`barocss/cad-studio` 저장소 직접 검증으로 대체).

### 주요 1차 출처 목록 (접근일 공통: `2026-12-16`)
- SolidCraft: https://docs.solidcraft.io/guide/assemblies.html · https://docs.solidcraft.io/guide/mcp.html · https://github.com/tangency-labs/solidcraft · `barocss/cad#201`, `barocss/cad#2168`
- AgentSCAD: https://github.com/Kevoyuan/AgentSCAD · https://raw.githubusercontent.com/Kevoyuan/AgentSCAD/main/docs/FUNCTIONAL_ASSEMBLY_PLAN.md
- fab-agent: https://github.com/Yadunund/fab-agent · https://raw.githubusercontent.com/Yadunund/fab-agent/main/docs/reference.md
- Sculta: https://github.com/wrong-nebula/sculta · https://raw.githubusercontent.com/wrong-nebula/sculta/main/README.md · https://www.npmjs.com/package/sculta-3d
- ZeroCAD: https://blackzerolabs.com/elements/zerocad/ · https://blackzerolabs.com/
- LeoCAD: https://www.leocad.org/docs/cli.html · https://github.com/leozide/leocad
- PureCutCNC: https://github.com/PureCutCNC/purecutcnc · https://raw.githubusercontent.com/PureCutCNC/purecutcnc/main/README.md · https://purecutcnc.github.io/
- Plasticity: `80.lv` / `digitalproduction.com` (v2025.3–2026.2 릴리스) · `barocss/cad#228` · `barocss/barocss#2285`, `#2333`
- OCCT (XDE/OCAF): OCCT XDE User Guide & `XCAFDoc_ShapeTool` / `STEPCAFControl_Writer` API (`occt3d.com`) · Analysis Situs XDE Lesson (`analysissitus.org`)
- FreeCAD: FreeCAD 1.0/1.1 Assembly Workbench / Assembly4 / A2plus (`freecad.org`) · `OndselSolver` (LGPL-2.1)
- build123d: https://raw.githubusercontent.com/build123d/build123d/main/src/build123d/joints.py
- RonaldCAD / Mochi3D *(참고 전용 — 백로그 금지)*: https://ronaldcad.com · https://mochi3d.app (CAD 엔진 검색 결과 없음 확인)
- BaroCSS 내부 기준선: `cad/packages/barocss-cad/src/assembly/types.ts`, `cad/packages/barocss-cad-model/src/assembly/`, `cad/packages/barocss-cad-model/src/chat/assembly.ts`, `cad/packages/barocss-cad-cli/src/mcp.ts`, `cad/docs/commands-reference.md`, `cad/docs/qa/suites/05-assembly-container-interop.md`, `cad-studio/docs/qa/suites/05-mesh-subd-assembly-drawing-cam-cae.md`


## 통합 병합 부록 (자체 조사, 2026-12-16 승인 반영)

> ID 주의(D-1): 자체 조사의 ASM-BASE ID는 기준선과 의미가 달라 그대로 쓰지 않는다. 신규 항목만 ASM-BASE-046~055로 재번호했다.
## 16. 미확인 해소 보완 (2026-12-16 추가 조사)

상세 원본: `_parts/researched-unknowns.md`. 아래는 §1/§4/§5/§10/§14/§15의 해당 미확인을 갱신한다.

- **SolidCraft — 대체로 해소** (공식 문서 docs.solidcraft.io/guide/assemblies.html, 접근 2026-12-16): 조인트별 자유도는 rigid 0, revolute/slider 1, cylindrical/pin_slot 2, planar/ball 3이며 부분 구속 Relations 누적도 지원한다. 한계 설정 가능(숫자·파라미터 식, Find Limits 자동 탐색 + `joint.find_limits`). **에이전트 수치 조회가 있다**: `joint.list`가 오커런스별 `dof`(루프·motion link 반영), `conflicts`, `floating`을 반환하고 구동 응답에도 자유도가 기본 포함된다. 따라서 §14의 "자유도/과구속 진단 에이전트 노출이 승부처" 전제는 성립하지 않는다 — SolidCraft는 이미 노출하고 있다. 부분 미확인: 중복 구속 지목·제거 제안식 전용 과구속 진단 UX는 확인 못 함(충돌은 `conflicts` 목록 + `stopped_by_loop/limit/contact` + `moved:false` 사유로 보고).
- **Sculta — 해소, 상충 해소** (공식 GitHub wrong-nebula/sculta README, 접근 2026-12-16): analytic B-Rep STEP AP214 내보내기가 공식 명시됨(곡면 lift, OCCT 8.0 검증 주장, 패싯 폴백). 단 내부 커널은 다면체 메시/CSG이며 B-Rep은 내보내기 시 곡면 복원 방식이라 내부 보고서와 양립한다. "B-Rep 커널 CAD"로 읽으면 안 된다. 공식 저장소는 `wrong-nebula/sculta`이며 `RubelAhmed10/Sculta`는 확인 안 됐다. STEP 품질 자체는 미검증.
- **ZeroCAD — 미확인 유지**: iPad 앱 실체는 확인(판매원 Yukihiro Sakabe, 배관 CAD, 이음쇠 배치·재료표·절단표 PDF·DXF, App Store v1.0.5). 브라우저판 "ZeroCAD 2.0" 공식 페이지를 일본어/영어 검색 6종으로 찾지 못해 동일성·에이전트 표면 모두 미확인. 해소 조건은 브라우저판 URL 확보. 동명 별개 제품(Black Zero Labs ZeroCAD, RestCAD) 혼동 금지 재확인.
- **FreeCAD — 해소: 공식 MCP 없음으로 판정**: freecad.org·wiki.freecad.org·공식 GitHub 검색에서 MCP 근거 없음. 공식 표면은 Python API + 헤드리스(`FreeCADCmd`). 존재하는 MCP(neka-nat/freecad-mcp 등)는 전부 비공식 커뮤니티 프로젝트. 부재 판정은 검색 범위 내임을 명시한다.
