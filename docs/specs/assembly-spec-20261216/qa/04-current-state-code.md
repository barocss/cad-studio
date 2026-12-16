# BaroCSS CAD / Studio 어셈블리 코드 기준 현재 수준 인벤토리

- **작성 역할**: Agent D (코드 기준 현재 수준 인벤토리)
- **기준 리포지토리 및 커밋**:
  - `barocss/cad` (`cad/`): `93152b5f09b1edfbde595895d2f6cf339d1bda5c` (2026-12-16 20:59:27 +0900)
  - `barocss/cad-studio` (`cad-studio/`): `15dc82e106a77f8e1cd14c06901abc5242b5d41a` (2026-12-16 19:35:12 +0900)
- **용어 기준**: `assembly-spec-20261216/00-glossary.md` (파트, 인스턴스, 베이스 파트, 메이트, 조인트, 자유도(DOF), 하위 어셈블리, 유연 하위 어셈블리, 메이트 커넥터, 구성, 인컨텍스트 편집, 경량 모드, 과구속, 참조 안정성(TNP), 간섭 검사, 틈새 검사, 분해 뷰, BOM, 어셈블리 컷, 접촉 세트, 에이전트 표면)
- **검증 원칙**: 모든 항목은 실제 코드 파일 경로와 줄 번호를 근거로 기록하며, 직접 실행·확인하지 못한 항목은 명시적으로 `미확인`으로 표기함. (`cad-studio` 소스는 `cad-studio/src`가 아니라 `cad-studio/apps/cad-studio/src/`에 위치함.)

---

## 핵심 요약 (Executive Findings)

1. **데이터 모델·솔버·BOM의 이중(또는 삼중) 분열**: 커널 SDK(`@barocss/cad/assembly`: 13종 메이트, SE(3) Levenberg-Marquardt 솔버, `AssemblyLike`), 모델 레이어(`@barocss/cad-model`: 16종 메이트, 위상 정렬 DAG 해석 솔버, `StudioDoc`), 그리고 모델 내부 미연결 고급 모듈(`mechanismSolver.ts` 폐루프 LM 솔버, `contactSolver.ts` 정밀 B-Rep 접촉 솔버, `partMateConnectors.ts` 등 총 6,147줄)이 분리되어 있으며, Studio의 `sdkAssemblyBridge.ts`는 `'root'` vs `'base'` 불일치로 베이스 파트 메이트를 묵시적으로 누락하고 16종 중 8종만 축약 변환함.
2. **스키마 선행 / Studio UI 미연결(Dead-wired) 갭**: `StudioDoc`에 정의된 21개 어셈블리 관련 필드 중 `instanceMirrors`, `linkedDesigns`, `designTable`, `assemblyPositions`, `activeAssemblyPositionId`, `explodedViews`, `frameIsolation`, `publishedElements`, `mateConnectors` 등 **9개 필드가 `cad-studio`에서 참조 0건**이며, `contactSets`는 UI에서 편집·저장만 되고 뷰포트 Contact Stop 런타임(`useInstanceGizmo.ts`)의 장애물 필터링에는 전혀 반영되지 않음.
3. **에이전트 표면 파편화**: Studio 내부 AI Chat 도구는 어셈블리 22개 + 로봇 15개(총 37개)를 갖추었으나, 외부 MCP 서버(`barocss-cad-cli/src/mcp.ts`, 총 61개 도구)에는 접촉 세트/링크드 디자인/물성 오버라이드 **9개만** 노출되어 있고 핵심 어셈블리(파트 추가·메이트·패턴·어셈블리 컷) 및 **로봇/모션 도구 15개 전체가 전무**함. React JSX DSL(`@barocss/cad-react`) 역시 어셈블리/메이트/조인트 프리미티브가 **0개**임.

---

## 1. `StudioDoc` 및 `@barocss/cad` 어셈블리 데이터 모델 인벤토리

### 1.1 이중 데이터 모델 아키텍처

| 레이어 | 핵심 타입 및 정의 위치 | 구조 요약 | 제한 / 특이사항 |
| :--- | :--- | :--- | :--- |
| **커널 SDK (`@barocss/cad/assembly`)** | `AssemblyLike` (`cad/packages/barocss-cad/src/assembly/types.ts:L228-L233`), `AssemblyMate` (`L76-L150`) | `parts`, `subassemblies`, `mates` (13종 `AssemblyMateKind`, `L76-L89`) | Studio `StudioDoc`과 직접 호환되지 않으며, `sdkAssemblyBridge.ts`를 통해 일방향 변환됨 |
| **커널 저수준 (`@barocss/cad/document`)** | `CadAssemblyV0` (`cad/packages/barocss-cad/src/document/cad-assembly.ts:L28-L31`) | 저수준 직렬화 어셈블리 컨테이너 | 하드 리미트 존재: 최대 파트 4종, 인스턴스 32개, 계층 깊이 16 (`cad-assembly.ts:L58`) |
| **모델/문서 (`@barocss/cad-model`)** | `StudioDoc` (`cad/packages/barocss-cad-model/src/doc/types.ts:L306-L401`), `STUDIO_DOC_FIELDS` (`L468-L469`) | 단일 `.bcad` 문서에 베이스 파트(`nodes`)와 어셈블리(`instances`, `mates`, `robot` 등)를 공존시키는 통합 스키마 | `PartInstance` (`L407-L447`), `Mate` 16종 (`doc/domainTypes.ts:L14-L70`), 구성/표시상태/분해뷰/접촉세트/메이트 커넥터 확장 필드 포함 |

### 1.2 `StudioDoc` 어셈블리 관련 필드별 연결 상태 감사

각 필드의 정의 위치와 `barocss-cad-model/src`, `barocss-cad-cli/src`, `cad-studio/apps/cad-studio/src` 기준 grep 파일 참조 수를 조사한 결과는 아래와 같음.

| `StudioDoc` 필드 | 정의 위치 (`cad/packages/barocss-cad-model/src/doc/`) | 역할 | 참조 파일 수 (`model` / `cli` / `studio`) | Studio UI / 런타임 연결 상태 |
| :--- | :--- | :--- | :---: | :--- |
| `instances` | `types.ts:L330`, `PartInstance` (`L407-L447`) | 배치된 파트/하위 어셈블리 인스턴스 목록 (`position`, `rotation`, `grounded`, `hidden`, `ghost`, `opacity`, `rigidity`, `flexible`, `joints`, `looks`, `part`, `pattern`, `physicalOverride`) | 다수 / 다수 / 168 | **연결됨** (핵심 어셈블리 렌더링·선택·편집·메이트 대상) |
| `mates` | `types.ts:L332`, `domainTypes.ts:L14-L70` | 16종 `MateKind` 구속 목록 (`a`, `b`, `at?: Connector` 인라인 커넥터 포함) | 다수 / 일부 / 55 | **연결됨** (`MatePanel`, `useAssembly`, `mates.ts` DAG 솔버) |
| `robot` | `types.ts:L335`, `domainTypes.ts:L108-L114` | `RobotSettings`: `base`, `joints`(한계/토크/속도), `frames`(툴/센서), `motions`(저장 모션/웨이포인트) | 다수 / 0 / 37 | **Studio 연결됨 / MCP 미연결** (`RobotInspector`, `JointsPanel`, `useJoints`) |
| `instancePatterns` | `types.ts:L333`, `L449-L450` | 인스턴스 선형/원형 패턴 (`seed`, `count`, `skip`, `orientation`) | 다수 / 0 / 10 | **연결됨** (`InstancePattern.tsx`, `InstanceInspector.tsx:L122-L124`) |
| `assemblyCuts` | `types.ts:L334`, `L452-L459` | 어셈블리 컷 (원형/사각형 관통·깊이 절삭, 원본 파트 미변경) | 다수 / 0 / 11 | **연결됨** (`AssemblyCutHud`, `OutlinerCuts.tsx`, `StudioInspectorColumn.tsx:L689-L699`) |
| `assemblySteps` | `types.ts:L336`, `L461-L466` | 조립 단계 지침 (`name`, `note`, `add`, `view`, `explode`) | 다수 / 0 / 10 | **연결됨** (`AssemblyStepsPanel.tsx`, 프레젠테이션 전용) |
| `pendingParts` | `types.ts:L331` | 레거시 파트 개정 대기 캐시 (`offerRevision` / `acceptRevision`) | 다수 / 0 / 9 | **연결됨 (레거시)** (`InstanceInspector.tsx:L120, L167-L189`) |
| `configurations` | `types.ts:L320` | 레거시 파라미터 딕셔너리 (`Record<string, Record<string, number>>`) | 다수 / 일부 / 14 | **연결됨 (레거시)** (`useVariants.ts`, `designTablePanelModel.ts:L83`) |
| `displayStates` / `activeDisplayStateId` | `types.ts:L358-L359`, `displayStateTypes.ts:L21-L45` | 표시 상태 (가시성/색상/셰이딩 오버라이드) | 다수 / 0 / 7 · 3 | **부분 연결** (이슈 `cad-studio#644`: 1차 클릭 시 셰이딩 미적용 결함 오픈) |
| `contactSets` | `types.ts:L368`, `L293-L304` | 접촉 세트 설정 (`enabled`, `scope: 'all' \| 'selected-pairs'`, `pairs`) | 다수 / 3 / 3 | **저장만 연결, 런타임 단절** (`ContactStopControl.tsx:L111-L237` 및 `v0524DocumentStates.ts`에서 문서 저장만 수행; `useInstanceGizmo.ts:L233-L242`는 무시) |
| `derivedLinks` | `types.ts:L349` | 파생 파트 링크 | 일부 / 0 / 1 | **최소 연결** (`DerivedPartPanel.tsx`) |
| `instanceMirrors` | `types.ts:L361`, `configurationTypes.ts:L128-L136` | 인스턴스 대칭 복사(미러) 정의 | 5 / 0 / **0** | **미연결** (스키마·모델만 존재) |
| `linkedDesigns` | `types.ts:L362`, `configurationTypes.ts:L98-L115` | 외부 링크드 디자인 정의 (구성/리비전 연계) | 5 / 2 / **0** | **Studio 미연결** (MCP 4개 도구만 연결; Studio는 레거시 `pendingParts` 사용) |
| `designTable` | `types.ts:L363`, `configurationTypes.ts:L69-L95` | `ConfigurationDesignTable` (구성 테이블·억제/인스턴스 제어) | 12 / 0 / **0** | **Studio 미연결** (`DesignTablePanel.tsx`는 `designTablePanelModel.ts:L82-L90`에서 레거시 `doc.configurations`만 사용) |
| `assemblyPositions` / `activeAssemblyPositionId` | `types.ts:L360`, `displayStateTypes.ts:L47-L66` | 어셈블리 위치 상태 스냅샷 | 3 · 2 / 0 / **0** | **미연결** (`useScenePoses.ts`는 런타임 FK/드래그/분해 행렬만 계산) |
| `explodedViews` | `types.ts:L361`, `displayStateTypes.ts:L68-L85` | 저장형 다단계 분해 뷰 스펙 | 3 / 0 / **0** | **미연결** (Studio `ExplodeButton.tsx`는 휘발성 단일 스칼라 `explodeStore`만 사용) |
| `frameIsolation` | `types.ts:L365` | 프레임 격리 상태 | 18 / 2 / **0** | **Studio 미연결** |
| `publishedElements` | `types.ts:L364`, `L257-L271` | 발행 요소 (인컨텍스트/하향식 설계용 인터페이스) | 10 / 0 / **0** | **미연결** |
| `mateConnectors` | `types.ts:L366`, `L113-L127` | 파트 수준 재사용 `PartMateConnector[]` | 4 / 0 / **0** | **Studio 미연결** (`MateConnector.tsx`는 `MateRef.at?: Connector` 인라인 오프셋만 편집) |

> **참고 (경량 모드 / 참조 안정성(TNP))**: `StudioDoc` 및 `barocss-cad-model`에서 어셈블리 전용 **경량 모드**(lightweight / envelope / LOD 부분 로드) 스키마나 로더는 확인되지 않았음 (`cacheStore.ts`는 `.bcad` 신뢰 캐시 저장용). 참조 안정성(TNP)은 파트 면 이름(`side[e3]` 등 스케치 에지 ID 태그, `MatePanel.tsx:L31-L33`) 및 `inspect_entity_provenance` / `rematch` 경로로 관리되나, 어셈블리 컷 이후 메이트는 여전히 원본 파트 정의의 면만 읽음 (`chat/assembly.ts:L552` "Mates still read the definition's faces (v1)").

---

## 2. 메이트 솔버 & 접촉 솔버 인벤토리

### 2.1 메이트 솔버 3분 구조 비교

| 구분 | 1) 커널 SE(3) LM 솔버 (`@barocss/cad`) | 2) 모델 위상 DAG 해석 솔버 (`@barocss/cad-model`) | 3) 모델 폐루프 메커니즘 솔버 (`@barocss/cad-model`) |
| :--- | :--- | :--- | :--- |
| **핵심 파일** | `cad/packages/barocss-cad/src/document/assembly-mate-solver.ts:L1-L1288`<br>`cad/packages/barocss-cad/src/assembly/solver.ts:L826-L1059` | `cad/packages/barocss-cad-model/src/assembly/mates.ts:L331-L662` | `cad/packages/barocss-cad-model/src/assembly/mechanismSolver.ts:L1-L804` |
| **Studio 실제 사용 여부** | `AssemblySdkInspectorSection` (간섭/BOM/AP242 텔레메트리 전용, `sdkAssemblyBridge.ts` 경유) | **Studio 라이브 메이트·배치·드래그의 실제 구동 엔진** (`useAssembly.ts`) | **미연결** (`cad-studio`, `cad-cli` 양쪽에서 import 0건) |
| **알고리즘** | 감쇠 Levenberg-Marquardt (SE(3) 반복 수치해법) + 소프트 드래그 후 하드 투영(`AssemblyDragTarget3D`, `L126-L131, L1121-L1186`) | 위상 정렬(Topological DAG) 순서대로 인스턴스별 해석적(비반복) 배치 계산 (`mates.ts:L418-L539`) | 동시 폐루프 SE(3) 감쇠 LM + SO(3) 지수 사상 + Householder QR 랭크 분석 (`mechanismSolver.ts:L1-L4`) |
| **지원 메이트 종류** | **13종 (`AssemblyMateKind`, `assembly/types.ts:L76-L89`)**: `rigid`, `coincident`, `concentric`, `distance`, `revolute`, `slider`, `gear`, `rack-pinion`, `screw`, `belt-pulley`, `width`, `slot`, `cam-follower`<br>(하위 `AssemblyMate3D` 10종: `coincident-point`, `coincident-plane`, `concentric`, `distance`, `parallel`, `perpendicular`, `angle`, `revolute`, `prismatic`, `fixed-transform`) | **16종 (`MateKind`, `doc/domainTypes.ts:L14-L70`)**: `coincident`, `concentric`, `distance`, `angle`, `tangent`, `lock`, `cam`, `fastened`, `ball`, `universal`, `cylindrical`, `path`, `slot`, `gear`, `rack-pinion`, `screw` | **7종 (`MechanismJointKind`, `mechanismSolver.ts:L26-L33`)**: `fastened`, `revolute`, `slider`, `cylindrical`, `ball`, `planar`, `distance` |
| **폐루프(Closed Loop) 처리** | 반복 수치해법으로 폐루프 해석 가능 (단, 90°~180° 둔각 정렬 정체 및 0° 야코비안 0 결함 존재: `cad#4327`, `cad#4215`) | **명시적 거부**: `LOOP_REASON = 'It closes a loop'` (`mates.ts:L257, L421-L426`). 폐루프 메이트는 `solveAssembly`에서 풀지 못함 | 4절 링크/크랭크-슬라이더/6절/공간 RSSR 폐루프 해석 지원 (단, Studio 미연결) |
| **자유도(DOF) 진단** | 컴포넌트별 접선 야코비안 Householder QR (`MAX_EXACT_QR_UNKNOWNS = 120`, `assembly-mate-solver.ts:L1213-L1258`). **미지수 120개 초과(20파트 초과) 시 단순 `Math.min(compUnknowns, compRes.length)` 폴백** | 인스턴스별 `Freedom { turns, slides }` 및 `FreedomAxes { slideAxes, turnAxis }` (`mates.ts:L269-L274, L654-L660`). 전역 야코비안 랭크 계산 없음 | Householder QR 야코비안 랭크 기반 이동도/특이점 진단 |
| **과구속 / 충돌 진단** | `status`: `fully-constrained` / `under-constrained` / `over-constrained` (`redundantMateIds`) / `conflicting` (`conflictingMateIds`) 및 `CadAssemblyDiagnosticCode` (`cad-assembly.ts:L8-L11`) | `Problem { mate, reason }[]` 자연어 문자열 반환 (`[CONNECTOR_KIND]` 접두어 예외, `mates.ts:L355`). 중복(redundant)과 충돌(conflicting)을 구조화된 enum으로 구분하지 않음 | 중복 구속 및 사점(dead-center) 특이점 진단 지원 |

### 2.2 유연 하위 어셈블리, 뷰포트 드래그 및 브리지 결함

- **유연 하위 어셈블리 (`flexible.ts`)**:
  - `cad/packages/barocss-cad-model/src/assembly/flexible.ts:L28-L240`에 `rigidity: 'rigid' | 'flexible'`, `flexible?: boolean`, `joints`, `setInstanceRigidity`, `setInstanceJoints`, `solveFlexibleOccurrenceMates`가 구현되어 있으며, `mates.ts:L429-L536` 및 Studio `InstanceInspector.tsx:L129-L152`와 `OutlinerInstances.tsx:L29, L39`(`Flex` 배지)에 연결됨.
  - **제약 (`flexible.ts:L9-L10`)**: v1은 직계 1단계 하위 어셈블리만 지원하며, 내부 기어 쌍은 미지원.
- **뷰포트 라이브 드래그**:
  - `cad/packages/barocss-cad-model/src/assembly/drag.ts:L38-L81`의 `gizmoAxes`가 `Freedom`/`FreedomAxes`를 기준으로 월드 X/Y/Z 기즈모 축을 필터링하고, `useInstanceGizmo.ts:L180-L253`와 `mates.ts:L675-L684`(`solveMechanicalLinkDrag`)가 기어/랙피니언/스크류 연동 드래그를 계산함. 커널 솔버의 `AssemblyDragTarget3D` 소프트 드래그는 Studio 라이브 드래그에 사용되지 않음.
- **`sdkAssemblyBridge.ts`의 치명적 번역 결함 (`cad-studio/apps/cad-studio/src/assembly/sdkAssemblyBridge.ts`)**:
  - **`'root'` vs `'base'` ID 불일치 (`L203-L208`)**: `resolveMatePartId`가 `partRef === 'root'`만 체크하지만, `@barocss/cad-model`의 베이스 파트 상수는 `BASE = 'base'` (`mates.ts:L56`)임. 결과적으로 베이스 파트에 걸린 모든 메이트가 `null`을 반환하며 SDK 어셈블리 평가에서 **묵시적으로 탈락**함.
  - **메이트 절반 누락 및 축약 (`L239-L275`)**: 16종 `MateKind` 중 8종만 번역하며(`tangent` → `coincident`, `ball`/`universal` → `revolute`로 축약), `angle`, `cam`, `path`, `slot`, `gear`, `rack-pinion`, `screw`는 묵시적으로 드롭함.
  - **UI 텔레메트리 절단**: `AssemblySdkInspectorSection.tsx:L176`은 간섭 쌍을 `.slice(0, 5)`로, `L237`은 BOM 행을 `.slice(0, 8)`로 잘라 표시함.

### 2.3 접촉 솔버 및 Contact Stop / 접촉 세트 인벤토리

| 모듈 | 위치 | 구현 내용 | Studio 연결 여부 |
| :--- | :--- | :--- | :--- |
| **정밀 B-Rep/NURBS 접촉 솔버** | `cad/packages/barocss-cad-model/src/assembly/contactSolver.ts:L1-L3028` | 해석적 B-Rep/NURBS 접촉 정지 스윕, 캠-팔로워 스윕, CAE 하중 케이스 브리지, `ContactDiagnosticCode` (`L44-L54`) | **미연결** (`cad-studio`, `cad-cli` import 0건) |
| **접촉 세트 데이터 모듈** | `cad/packages/barocss-cad-model/src/assembly/contactSets.ts:L1-L338` | `doc.contactSets` 관리 (`all` / `selected-pairs`, 쌍 추가·삭제) | MCP 3개 도구(`contact.enable_sets`, `contact.add_pair`, `contact.list`) 및 Studio `ContactStopControl.tsx:L111-L237`의 **문서 저장 UI에만 연결** |
| **Studio 뷰포트 Contact Stop** | `cad-studio/apps/cad-studio/src/viewport/gizmoContactStop.ts:L65-L123`, `useContactStopController.ts:L32-L92`, `assembly/useInstanceGizmo.ts:L233-L245` | `@barocss/cad-model/app`의 `queryBodyContactStop`을 사용해 기즈모 이동 시 충돌 정지 및 간극 마진(`clearanceMm`) 적용 | **연결됨, 단 `doc.contactSets`와 완전히 단절**: `useInstanceGizmo.ts:L233-L236`은 `otherBodies`를 항상 전체 바디+타 인스턴스로 구성하며 `doc.contactSets` 필터링을 수행하지 않음 |

---

## 3. 로봇 & 모션 레이어 인벤토리

### 3.1 조인트 트리 생성 및 `MOTION_UNSUPPORTED` 정확한 거부 조건

- **구현 위치**: `cad/packages/barocss-cad-model/src/robot/joints.ts:L1-L594` (`jointTree` `L226-L384`).
- **분류 방식**: 두 파트 사이 메이트의 구속 행(row) 영공간(`freeTwists`, `motionOf` `L163-L191`)을 계산하여 `fixed`, `revolute`, `continuous`, `prismatic`으로 분류하고, 다자유도 메이트(`cylindrical`, `planar`, `ball`, `universal`)는 무질량 가상 링크(`part: null`)를 끼운 직렬 체인(`#0`, `#1`, …)으로 분해함.
- **`MOTION_UNSUPPORTED` 발생 조건 전수 목록** (`robot/joints.ts:L52, L178-L190, L262-L289, L311, L387-L440`):
  1. **`path` 또는 `slot` 메이트** (`L388-L391`): 로봇 조인트로 미지원.
  2. **`universal` 메이트**: 다른 메이트와 결합 시 (`L394`), 커넥터 축 불가/비직교 시 (`L397-L402`), 쌍 단위 `robot.joints[k]` 설정 존재 시 (`L262-L263`), **끝단 중 하나가 `grounded` 인스턴스일 때** (`L264-L265`), 폐루프/결합 루프 포함 시 (`L276-L288`).
  3. **`cylindrical` 메이트**:
     - 다른 메이트와 결합 시 (`L408`; `mates.ts:L370-L372`에서도 선행 거부).
     - 쌍 단위 키(`base~p`)로 `robot.joints` 설정이 들어온 경우 (`L266-L267`; 반드시 `base~p#0` 슬라이드·`base~p#1` 회전 축별 키 사용 필요, `o24d-cylindrical-robot.test.ts:L129-L132, L180`).
     - 폐루프/결합 루프 포함 시 (`L276-L288`) 또는 커넥터 Z축 불일치/비유효 시 (`L411-L416`).
     - **[중요 결함 단서] 단독 `cylindrical` 메이트라도 끝단 인스턴스가 `grounded: true`이면 무조건 `MOTION_UNSUPPORTED` 거부** (`joints.ts:L268-L270`, 테스트 `o24d-cylindrical-robot.test.ts:L179`): `grounded = instances.filter(i => i.grounded).map(i => i.id)`에 암묵적 `BASE = 'base'`는 포함되지 않으므로 `base ↔ p` 단독 `cylindrical`은 정상 2조인트 체인(`prismatic` + `revolute/continuous`)으로 동작하지만, Studio의 **"바디를 어셈블리 인스턴스로 변환"**(`StudioInspectorColumn.tsx:L880`: `idx === 0 ? { grounded: true }`)이나 사용자가 고정한 `inst1 (grounded) ↔ inst2` 사이에 단독 `cylindrical` 메이트를 걸면 `inst1`이 로봇 베이스 링크여도 `MOTION_UNSUPPORTED`가 발생함.
  4. **`motionOf` 자유 트위스트 불일치** (`L178-L190`): `screw` 피치 ≠ 0 (`L180`), 또는 회전+병진 자유도 조합이 0회전/1회전/순수 3회전(ball)에 해당하지 않는 경우(예: 원통-평면 `tangent` 메이트의 2회전+슬라이드 → `robot-joints.test.ts:L134`).

### 3.2 FK / IK / 모션·웨이포인트 / 작업공간 / 익스포터·임포터

| 기능 | 구현 파일 | 구현 수준 및 제한 |
| :--- | :--- | :--- |
| **정기구학 (FK)** | `cad/packages/barocss-cad-model/src/robot/fk.ts:L89-L104` | 공간 프레임 Product of Exponentials (PoE). 기어 mimic 및 캠 팔로워 연동 지원. NaN 가드 이슈 오픈 (`barocss/cad#4275`) |
| **역기구학 (IK)** | `cad/packages/barocss-cad-model/src/robot/ik.ts:L13-L232` | 감쇠 최소제곱 LM + 결정론적 mulberry32 15회 재시작, 특이점 판별 `SINGULAR_RATIO = 1e-4` |
| **모션 & 웨이포인트** | `cad/packages/barocss-cad-model/src/robot/motion.ts:L1-L136`, Studio `JointsPanel.tsx:L121-L149`, `useJoints.ts` | `trapezoid` / `s-curve` 프로파일, `poseAt`, `duration`, `checkPath` (보수적 전진 CCD `sweepTimed`), Studio 재생/스크럽/루프/배속(0.25×~2×)/WebM 비디오 녹화. 단, 조인트 포즈는 프리뷰이며 저장 시 문서에 반영되지 않음 (`JointsPanel.tsx:L82`) |
| **작업공간 (Workspace)** | `cad/packages/barocss-cad-model/src/robot/workspace.ts:L52-L84`, Studio `RobotWorkspacePanel.tsx` | Halton 준난수 복셀 맵 + 조작도 $w = \sqrt{\det(J J^T)}$ + 선택적 자체 접촉 필터 |
| **로봇 익스포터 (4종 완료)** | `robot/urdf.ts`, `robot/mjcf.ts`, `robot/sdf.ts` (SDF 1.11), `robot/usd.ts` (OpenUSD `UsdPhysics` `.usda`) | 4종 모두 `robotParts` (`urdf.ts:L81-L127`) 공유. `MOTION_UNSUPPORTED`, `LIMITS_BAD`, `LIMITS_MISSING`, `INERTIA`, `NO_HULL`, `EMPTY`, `CAM_UNSUPPORTED`, `FRAME_*` 시 타입화된 거부 반환. Studio `JointsPanel.tsx:L146-L149`에 4종 버튼 모두 노출됨 |
| **로봇 임포터 (부재)** | 없음 (`cad/packages/barocss-cad-cae/src/analysis/robotics-urdf-ik.ts:L759, L1124`에 저수준 테스트/검증용 `parseUrdfXml`, `parseMjcfInertials`만 존재) | **URDF / MJCF / SDF / USD → `StudioDoc` 임포터 없음** (Studio UI, CLI, MCP 모두 부재; 오픈 이슈 `barocss/cad#3717`) |

### 3.3 로봇 샘플 vs 6-DOF 어셈블리 템플릿 격차

- **8개 로봇 샘플 (`cad-studio/apps/cad-studio/src/samples/robots/` & `index.json`)**:
  - `arm-2r.bcad`, `scara.bcad`, `arm-6r.bcad`, `gantry-ppp.bcad`, `pan-tilt.bcad`, `gripper.bcad`, `four-bar.bcad`, `gear-joint.bcad`.
  - **8개 모두 실제 `instances`, `mates`, `robot.joints`, `robot.motions`를 보유** (`pan-tilt.bcad`는 `robot.frames: ['camera']` 포함). 단, 8개 샘플에 사용된 메이트는 전부 `concentric`과 `coincident` 조합뿐임.
- **6-DOF 산업용 로봇암 템플릿 (`ASSEMBLY_TEMPLATES[0]`)**:
  - `cad-studio/apps/cad-studio/src/app/templates.ts:L39-L44`는 `buildRoboticsArmStudioDoc(ROBOT_POSE_PRESETS[0])`를 호출함.
  - `cad/packages/barocss-cad-model/src/app/roboticsUrdfIkStress.ts:L278-L315` 확인 결과, 이 함수는 **7개의 정적 `base-feature` B-Rep 노드를 `doc.nodes`/`doc.outputs`에 기록할 뿐, `instances`, `mates`, `robot` 필드가 완전히 비어 있는 정적 멀티바디 파트**를 생성함.

---

## 4. Studio UI 인벤토리 (`cad-studio`)

### 4.1 워크스페이스·리본·탑바·탭 스트립 구조

| 영역 | 파일 및 라인 | 노출된 어셈블리 UI 요소 | 누락 / 결함 단서 |
| :--- | :--- | :--- | :--- |
| **Assemble 커맨드 레일** | `ui/ModelTools.tsx:L457, L579-L667, L1494-L1495` | `ASSEMBLE_RAIL_CMD_IDS` 8개(`assembly-cut`, `interference`, `measure`, `align`, `distribute`, `center-between-faces`, `snap-move`, `place-on-face`) + 커스텀 버튼 4개(`Steps`, `Clearance`, `BOM`, `Joints`) + `Variants` + `Command Palette` | **리본에 `Insert part`, `Add mate`, `Explode` 버튼이 없음**. `Insert part`는 상단 탑바(`StudioTopBar.tsx:L546`)에, `Add mate`는 우측 `MatePanel` 또는 팔레트(`StudioStageOverlays.tsx:L1264-L1273`)에, `Explode`는 하단 뷰 표시 컨트롤(`ViewDisplayControls.tsx:L850`)에 흩어져 있음 |
| **상단 탑바 (`Insert part`)** | `ui/StudioTopBar.tsx:L546-L547, L577-L581`, `app/studioPartInsertion.ts:L43-L105` | 숨겨진 `<input type="file" accept=".bcad,.json">` 클릭을 통해 `.bcad`/`.json` 파일만 인스턴스로 삽입 (오른쪽 바운딩 +20 mm 오프셋 배치, `L71-L77`). 좌측 프로젝트 패널에서도 삽입 가능 (`StudioLeftPanel.tsx:L325`) | STEP/STL 직접 인스턴스 삽입 불가(`.bcad`/`.json` 한정). 숨겨진 file input 의존으로 자동화/빈 상태에서 무반응 신고 존재 (`cad-studio#620`). 프로젝트 외 현재 문서의 다른 파트 탭을 인스턴스로 넣는 UI 없음 |
| **하단 문서 탭 스트립 (`DocumentTabStrip`)** | `ui/DocumentTabStrip.tsx:L23-L35`, `app/controllers/StudioStageOverlays.tsx:L513-L625` | `P`(Part Studio), `A`(Assembly), `D`(Drawing), `B`(Variables & BOM) 탭 추가/전환/이름변경/복제/삭제 | **구조적 결함 2건**:<br>1) **어셈블리 탭 독립 문서 부재 (`L558-L585`)**: `part` 탭은 `partTabDocsRef`로 별도 `StudioDoc`을 전환하지만, `assembly` 탭 선택/추가는 `c.requestWorkspace('Assemble')`만 호출하여 현재 `StudioDoc`을 그대로 재사용함.<br>2) **`B 변수·BOM` 탭 미연결 (`L563-L565, L578-L580`)**: 클릭 시 `c.showLeftTab('specs')`만 호출하고 `BomPanel`을 열지 않음 (`cad-studio#589` 직접 원인) |
| **뷰포트 하단 컨트롤** | `ui/ViewDisplayControls.tsx:L770, L850`, `ui/ExplodeButton.tsx:L20-L60`, `ui/ContactStopControl.tsx:L82-L237` | `ExplodeButton`(인스턴스 ≥ 1개일 때만 표시, 0/0.5/1/2 순환 + 0~100% 슬라이더, 휘발성 `explodeStore`), `ContactStopToolbarChip`(Contact Stop 토글·간극 + `doc.contactSets` 편집 팝오버) | `ExplodeButton`은 `doc.explodedViews`에 저장되지 않음. `ContactStopControl`의 `doc.contactSets` 편집은 `useInstanceGizmo.ts`에 반영되지 않음 |

### 4.2 좌측 브라우저 & 우측 인스펙터 패널

| 패널 | 파일 및 라인 | 기능 및 조건부 노출 규칙 | 확인된 한계 / 결함 |
| :--- | :--- | :--- | :--- |
| **모델 브라우저 / 인스턴스 트리** | `ui/ModelBrowser.tsx:L56-L175`, `ui/OutlinerInstances.tsx:L28-L128` | 가상화된 통합 트리(`ModelTree`). 최상위 인스턴스(숨김/고스트/`Flex` 배지/투명도%/더블클릭 인컨텍스트 편집), 중첩 하위 어셈블리(`InstanceNestedRow`), 베어링 행(`InstanceBearingRow`), 어셈블리 컷(`OutlinerCuts`) | 인스턴스 다중 선택 시 좌측 트리 상단 일괄 액션 바는 바디 선택(`multiBodySummary`, `ModelBrowser.tsx:L71-L125`) 전용이며 인스턴스 다중 선택 액션은 우측 `SelectedInstancesPanel`로 분리됨 |
| **메이트 패널 (`MatePanel`)** | `ui/MatePanel.tsx:L86-L450`, `ui/MateConnector.tsx:L8-L30` | 빠른 선택 4종(`Auto`, `Coincident`, `Concentric`, `Offset`) + 드롭다운 전체 15종(`lock` 제외 16종 중 15종, `lock`은 별도 `LockRow` `L126`), 2단계 가이드(1. Stays → 2. Moves), `PlanePicker`/`ReferencePicker`, `ConnectorEditor`(인라인 `MateRef.at`: point/offset/turn/flip), `path`/`slot`/`gear`/`rack-pinion`/`screw` 드라이브 슬라이더, 충돌 목록 | `StudioInspectorColumn.tsx:L749`에서 `!!doc.instances?.length`일 때만 렌더링됨(인스턴스 0개면 미노출). 3D 뷰포트 직접 클릭으로 2단계 타 부품 면 선택 불가 이슈 오픈 (`cad-studio#722`). 재사용 `doc.mateConnectors` UI 없음 |
| **인스턴스 인스펙터 (`InstanceInspector` / `InstancePanel`)** | `ui/InstanceInspector.tsx:L84-L194`, `ui/InstancePanel.tsx:L13-L109` | 이름·바디 수·부피·월드 바운딩, 위치/회전 수치 입력 및 초기화, 고정(`grounded`), 숨김/고스트/투명도, 복제/삭제, **인컨텍스트 편집**(`startInPlace`, `L121`), 파트 개정 수락/거부/독립화(`makeIndependent`), 인스턴스 패턴, **Rigid/Flexible 전환**(`L129-L149`), 하위 어셈블리 조인트 포즈(`L150-L152`), COTS 물성 오버라이드(`L158-L164`), 인스턴스별 외관(`looks`) | `InstanceInspector` 기능은 매우 풍부하나, 링크드 디자인(`doc.linkedDesigns`) 대신 레거시 `pendingParts` 파일 업로드 방식(`L167-L189`)에 의존 |
| **조립 단계 (`AssemblyStepsPanel`)** | `ui/AssemblyStepsPanel.tsx:L117-L200` | 선택 파트로 단계 생성, Prev/Next/키보드 탐색, 재생/반복/배속, 단계별 `explode` 슬라이더(`0~MAX_STEP_EXPLODE`), 카메라 캡처/복원, 메이트 연결 상태 표시 | 프레젠테이션 전용이며, 조립 매뉴얼 내보내기 미구현 (`barocss/cad#3754`, `#3466`) |
| **BOM 패널 (이중 구현)** | 1) `ui/BomPanel.tsx:L26-L109`<br>2) `ui/AssemblySdkInspectorSection.tsx:L38-L298` | `surface === 'bom'`일 때 **두 패널이 동시에 위아래로 렌더링됨** (`StudioInspectorColumn.tsx:L633-L658`).<br>- `BomPanel`: `@barocss/cad-model/bom/bom` 비동기 워커 평가(`bomPanelData`), 구매/제작 토글, CSV 내보내기<br>- `AssemblySdkInspectorSection`: `@barocss/cad/assembly` 동기 평가(`evaluateStudioSdkAssembly`), `indented \| flat \| per-parent` 롤업, press-fit 추론, 간섭 쌍(상위 5건), BOM(상위 8행), 분해 슬라이더, STEP AP242 내보내기 | 두 엔진의 부품 집계 기준이 달라 수량 불일치 및 `BomPanel` 비동기 워커 대기 고착(`t('bom.working')`, `L68`) 발생 (`cad-studio#659`) |
| **조인트 / 로봇 인스펙터** | `ui/JointsPanel.tsx:L48-L238`, `robot/RobotInspector.tsx`, `StudioInspectorColumn.tsx:L821-L898` | 베이스 링크 선택, 조인트 슬라이더/수치 입력/단일 재생, 기어 백래시·위상, 툴/센서 프레임, 웨이포인트·모션 재생·WebM 녹화, 경로 충돌 검사(`Check path`), 작업공간, 4종 익스포트(URDF/MJCF/SDF/USD), 링크 질량/관성, 중력 토크(`GravityExperimentPanel`). 인스턴스가 0개이고 바디 ≥ 1개일 때 **바디→인스턴스 일괄 변환 버튼** 제공 (`L854-L894`) | 바디→인스턴스 변환 시 `idx === 0`에 `grounded: true`를 자동 부여(`L880`)하여 이후 단독 `cylindrical`/`universal` 메이트 시 `MOTION_UNSUPPORTED` 함정을 유발할 수 있음 |
| **라이브러리 & 공급자 카탈로그** | `ui/LibraryPanel.tsx:L58-L198`, `ui/SupplierCatalogBrowser.tsx:L74-L244`, `catalog/supplierPartCatalogBridge.ts:L140-L250` | Built-in/Team/User JSON 파트 라이브러리(Insert into part / Place as instance), 스타터 카탈로그 일괄 로드, `SupplierCatalogBrowser`(McMaster-Carr, 80/20, MISUMI, TraceParts 내장 카탈로그 검색 및 외부 STEP URL 파싱 → `insertSupplierPartIntoDoc`) | 표준 부품(축·베어링/기어) 뷰 밖 생성 및 인스펙터 미갱신 이슈 오픈 (`cad-studio#725`, `#654`). `SupplierCatalogBrowser.tsx:L96`은 `'mc-active'` 플레이스홀더 ID로 삽입 페이로드를 생성 |
| **설계 테이블 (`DesignTablePanel`)** | `ui/DesignTablePanel.tsx`, `ui/designTablePanelModel.ts:L82-L104` | 파라미터 및 피처 억제(`$STATE@<feature>`) 행 편집, CSV 입출력 | `doc.designTable`이 아니라 레거시 `doc.configurations`에서 시드하며, 인스턴스 구성/억제 연동 없음 |

---

## 5. 에이전트 표면 인벤토리 (MCP / CLI / Chat / Model API / JSX DSL)

### 5.1 표면별 어셈블리·로봇 기능 커버리지 비교

| 에이전트 표면 | 진입 파일 | 전체 규모 | 어셈블리 지원 | 로봇 / 모션 지원 | 핵심 갭 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **외부 MCP 서버 (`barocss-cad mcp`)** | `cad/packages/barocss-cad-cli/src/mcp.ts:L643-L3456` | **61개 도구** | **9개만 노출**: `contact.enable_sets`, `contact.add_pair`, `contact.list`, `insert_linked_design`, `set_occurrence_configuration`, `relink_occurrence`, `refresh_linked_designs`, `get_physical_overrides`, `set_physical_override` | **0개 (전무)** | `get_assembly`, `add_part`, `place_part`, `delete_part`, `add_mate`, `edit_mate`, `delete_mate`, `lock_part`, `pattern_part`, `cut_parts`, `add_assembly_step` 및 로봇 도구 15개 전체 미노출 (`barocss/cad#3718`) |
| **CLI (`barocss-cad`)** | `cad/packages/barocss-cad-cli/src/cli.ts:L75-L168, L338-L1670` | 18개 상위 서브커맨드 (`check`, `compare-bodies`, `export`, `export-variants`, `export-snapshot`, `export-script`, `replay-script`, `run-script`, `design-forms`, `apply-design-form`, `export-command-script`, `commands`, `run`, `mcp`, `init`, `studio`, `plugin`, `cache`, `session`) | 어셈블리 전용 서브커맨드 없음 (`export`는 `step\|stl\|glb\|svg\|dxf\|pdf` 지원; `run`/`replay-script` 스크립트 경유만 가능) | `urdf` / `mjcf` / `sdf` / `usd` CLI 서브커맨드 **없음** (`chat/robot.ts:L51` 주석에 `cad-cli urdf` 언급이 있으나 `cli.ts`에는 미구현) | 헤드리스 CLI에서 어셈블리 검사(DOF/간섭/BOM) 및 로봇 익스포트 직접 호출 불가 |
| **Studio 내부 AI Chat 도구** | `cad/packages/barocss-cad-model/src/chat/assembly.ts:L512-L615`<br>`cad/packages/barocss-cad-model/src/chat/robot.ts:L30-L109`<br>`cad/packages/barocss-cad-model/src/chat/variability.ts:L118-L123` | 어셈블리 **22개** (20개 + 가변성 2개 `set_inputs`/`set_variants`) + 로봇 **15개** = **37개** | `get_assembly`, `add_part`, `place_part`, `delete_part`, `add_mate`(전체 16종 `KIND_LABEL`), `edit_mate`, `delete_mate`, `lock_part`, `snap_part`, `pattern_part`, `edit_pattern`, `delete_pattern`, `cut_parts`, `add_assembly_step`, `list_library`, `insert_part`, `add_library`, `add_library_part`, `check_printability`, `orient_for_print`, `set_inputs`, `set_variants` | `get_joints`, `set_joints`, `set_frames`, `forward_kinematics`, `link_inertia`, `export_urdf`, `export_mjcf`, `sweep_path`, `gravity_torques`, `motion_torques`, `size_actuators`, `set_pose`, `set_waypoint`, `check_path`, `play_motion` | **가장 완성도가 높으나 외부 MCP와 단절됨**. 또한 로봇 Chat 도구에는 `inverse_kinematics`, `workspace`, `export_sdf`, `export_usd`가 빠져 있음 |
| **TypeScript Model API (`@barocss/cad-model/api`)** | `cad/packages/barocss-cad-model/src/api/assembly.ts:L73-L379`<br>`cad/packages/barocss-cad-model/src/api/robot.ts:L14-L92`<br>`api/index.ts:L4, L52-L53` | `Assembly`, `Robot`, `RobotPath` 불변 퍼사드 클래스 | `addPart`, `place`, `setPartRigidity`, `setPartJoints`, `setPartLook`, `addMate`, `pattern`/`editPattern`/`deletePattern`/`skipOccurrence`, `cut`/`editCut`/`deleteCut`, `step`/`editStep`/`deleteStep`/`moveStep` | `joints`, `setJoints`, `pose`, `path`, `motion`, `withMotion`, `inertia`, `gravity`, `gravityExperiment`, `urdf`, `mjcf`, `sdf`, `usd` | 프로그래밍 표면으로는 가장 정합적(4종 익스포트 모두 포함). 단, `inverseKinematics`와 `workspace` 메서드는 `Robot` 퍼사드에 미노출 |
| **React JSX DSL (`@barocss/cad-react`)** | `cad/packages/barocss-cad-react/src/dsl-components.tsx:L35-L443`, `components.tsx:L117-L160`, `sdk-drawing-sheet.tsx:L59-L60` | 34개 단일 파트/스케치/피처 JSX 컴포넌트 (`Part`, `Box`, `Cylinder`, `Extrude`, `Revolve`, `Hole`, `Union`, `Difference`, `Fillet`, `Loft`, `Sweep`, `LinearPattern` 등) | **0개** (`<Assembly>`, `<Instance>`, `<Mate>`, `<MateConnector>` 전무; 도면 시트용 `DrawingBomRow` 표시 프로퍼티만 존재) | **0개** (`<Joint>`, `<Robot>` 전무) | 코드-우선(Code-CAD) React JSX 워크플로우에서 어셈블리/로봇 선언 불가 |
| **Studio 양방향 MCP 라이브 브리지** | `cad-studio/apps/cad-studio/src/app/useMcpLiveBridge.ts:L1-L150` | SSE(`/api/mcp-live-doc/stream`) + 선택 동기화(`/api/mcp-live-selection`) | 선택 페이로드에 `instances: string[]` 포함 (`L51, L102`) — 외부 MCP의 `studio_selection`으로 선택 인스턴스 ID 전달 가능 | 없음 | 문서 동기화/선택 전달 채널은 이미 존재하므로 MCP에 어셈블리·로봇 도구만 추가하면 Studio 라이브 반영 가능 |

### 5.2 에러 / 거부(Refusal) 계약

- **CLI / MCP 표준 거부 스키마**: `cad/packages/barocss-cad-cli/src/refusal.ts:L10-L79`의 `CliRefusal { code: string; message: string; details?: Record<string, unknown>; hint?: string }` 및 `CliRefusalError`. `@barocss/cad-model/engine/refusal`의 `BarocssError`와 `[CODE]` 접두어 오류를 정규화함.
- **메이트 솔버 에러 비대칭**: 커널 솔버(`CadAssemblyDiagnosticCode`), 로봇 조인트 트리(`MOTION_UNSUPPORTED`, `LIMITS_BAD`, `LIMITS_MISSING` 등), `api/assembly.ts`(`PART_AMBIGUOUS`, `PART_UNKNOWN`, `NAME_TAKEN`, `VALUE`)는 구조화된 에러 코드를 반환하지만, Studio 라이브 메이트 솔버(`mates.ts`)의 `Problem`은 `[CONNECTOR_KIND]` 외 대부분 비구조화된 영어 문장으로 반환됨.

---

## 6. 오픈 GitHub 이슈 인벤토리 (Read-Only 조회 기준)

2026-12-16 기준 `gh issue list`로 조회한 `barocss/cad` 및 `barocss/cad-studio`의 어셈블리·메이트·로봇·BOM·간섭·UI 관련 오픈 이슈는 아래와 같음.

### 6.1 `barocss/cad` 오픈 이슈

| 이슈 | 우선순위/유형 | 요약 | 본 인벤토리 코드 단서 매핑 |
| :--- | :---: | :--- | :--- |
| `#4388` | **P0 (Regression)** | 커밋 `93152b5f`에서 `flattenAssembly`/`solveAssembly` 500-파트 간섭 검사 회귀 및 1.96s 성능 예산 초과 | §2.1 커널 어셈블리 솔버/간섭 경로 |
| `#4327` | **P1** | `solveAssemblyMates3D` 90°~180° 둔각 축 정렬 정체 및 0° 각도 야코비안 0 결함 | §2.1 `assembly-mate-solver.ts` |
| `#4215` | **P1** | `solveAssemblyMates3D` NaN / 영법선 입력 시 묵시적 `converged=true` 반환 | §2.1 `assembly-mate-solver.ts` |
| `#4328` | **P1** | `measureMinClearance`/`checkAssemblyInterference` 32각형 테셀레이션으로 인한 비축정렬 원통 오탐/미탐 | §2.1 커널 간섭·틈새 검사 |
| `#4212` | **P1** | 동일 평면 높이 겹침 ≤50% 시 간섭 미탐(`"contact"` 오분류) | §2.1 커널 간섭 검사 |
| `#4277` | **P1** | 캠-팔로워 MBD RK4 적분 발산 | §2.3 캠-팔로워 동역학 |
| `#4275` | **P2** | `solveForwardKinematics` NaN 가드 누락 | §3.2 `robot/fk.ts` |
| `#4270` | **P2** | `querySweptContact` NaN 가드 누락 | §2.3/§3.2 스윕 접촉 검사 |
| `#3717` | Feature | URDF / MJCF 임포트 지원 | §3.2 임포터 부재 (`cad-cae` 저수준 파서만 존재) |
| `#3718` | Feature | 로봇 도구를 외부 MCP 서버에 노출 | §5.1 `mcp.ts` 로봇 도구 0개 |
| `#3719` | Feature | 취미/소형 서보 카탈로그 (SO-101 등) | §3.3 / §4.2 카탈로그 |
| `#3720` | Feature | 액추에이터·댐핑·아마추어 익스포트 옵션 | §3.2 `robot/urdf.ts`, `mjcf.ts` (현재 passive 모델만 출력) |
| `#3459` | Feature | 원클릭 Sim2Real 익스포터 | §3.2 로봇 익스포트 파이프라인 |
| `#3451` | Feature | 인컨텍스트 형상 투영 (In-context geometry projection) | §1.2 `publishedElements` 미연결, 인컨텍스트 편집 |
| `#3466` / `#3754` | Feature | 키프레임/분해 애니메이션 및 조립 매뉴얼 익스포트 | §1.2 `explodedViews` 미연결, §4.2 `AssemblyStepsPanel` |
| `#3363` | Roadmap | v0.5.0 로드맵 | 전반 |

### 6.2 `barocss/cad-studio` 오픈 이슈

| 이슈 | 우선순위/유형 | 요약 | 본 인벤토리 코드 단서 매핑 |
| :--- | :---: | :--- | :--- |
| `#620` | **P1** | 어셈블리 `[부품 삽입]` 클릭 시 아무 반응 없음 | §4.1 `StudioTopBar.tsx:L546-L547, L577-L581` 숨겨진 file input 및 Assemble 리본 미노출 |
| `#662` | **P1** | 간섭 목록에 자기 간섭 쌍 표시 + `Pending` 상태 잔류 | §4.2 `MeasurementInspector.tsx:L325` (`InterferenceInspector`) |
| `#659` | **P1** | 어셈블리 BOM 부품 개수 불일치(2개 vs 3개) 및 "계산 중" 고착 | §4.2 이중 BOM 엔진(`BomPanel.tsx:L68` 비동기 워커 vs `AssemblySdkInspectorSection.tsx`) |
| `#592` | **P1** | 도면 BOM 활성화 시 SECTION / 자동 치수 소실 | 도면-BOM 상호작용 (세부 코드는 `미확인`) |
| `#653` | **P1** | `New part` 클릭 시 미저장 확인 다이얼로그 없음 | §4.1 `StudioTopBar.tsx:L517-L518` |
| `#722` | **P2** | `Add mate` 2단계(Moves)에서 3D 뷰포트 직접 클릭으로 타 부품 면 선택 불가 | §4.2 `MatePanel.tsx:L235-L236` (`useAssembly.ts` 픽 핸들러 세부 원인은 `미확인`) |
| `#663` | **P2** | 겹친 인스턴스 간섭 검사 `Pending` 잔류 | §4.2 `MeasurementInspector.tsx` |
| `#589` | **P2** | 하단 `B 변수·BOM` 탭 클릭 시 스펙 패널만 열리고 BOM 미표시 | §4.1 `StudioStageOverlays.tsx:L563-L565` (`c.showLeftTab('specs')`만 호출) |
| `#725` / `#654` | **P2** | 표준 부품(축·베어링/기어) 뷰 밖 생성 및 인스펙터 미갱신 | §4.2 `LibraryPanel.tsx` / `SupplierCatalogBrowser.tsx` |
| `#644` | **P2** | 표시 상태(Display State) 1차 클릭 시 셰이딩 미적용 | §1.2 `displayStates` |
| `#656` | **P2** | Production Sheet Add BOM 풍선(balloon) 위치 어긋남 | 도면 시트 BOM 풍선 (세부 코드는 `미확인`) |
| `#286` | Feature | Contact Sets / Motion Path Trace / Linked Design UI 통합 | §1.2 `contactSets` 런타임 단절, `linkedDesigns` Studio 미연결 |
| `#260` | Feature | 격자·연결점 스냅 배치 | §4.1/§4.2 배치 도구 |
| `#84` | Feature | v0.5.0 리본/인스펙터 배선 | §4.1 `ModelTools.tsx` Assemble 레일 |

---

## 7. 미확인 항목 (Scope / Verification Boundaries)

아래 항목은 본 정적 코드 인벤토리 범위에서 직접 실행·전수 추적하지 않았으므로 `미확인`으로 명시함:
1. **실제 런타임/테스트 실행 결과**: 단위 테스트(`node --test`) 및 브라우저 E2E 실행은 수행하지 않음 (정적 소스 코드 판독 기준).
2. **`InterferenceInspector` (`MeasurementInspector.tsx:L325-`) 내부의 자기 간섭/`Pending` 고착 세부 원인 (`cad-studio#662`, `#663`)**: 파일 위치와 마운트만 확인, 내부 워커 상태 머신은 `미확인`.
3. **도면(Drawing) BOM ↔ 단면/치수/풍선 연동 코드 (`cad-studio#592`, `#656`)**: `미확인`.
4. **3D 뷰포트 `Add mate` 2단계 레이캐스트/히트테스트 경로 (`cad-studio#722`)**: `MatePanel.tsx` 및 `useAssembly.ts` 상태만 확인, `Viewport.tsx` 내 메이트 드래프트 포인터 히트테스트 분기는 `미확인`.
5. **대규모 어셈블리(100+ 인스턴스) 실측 메모리/FPS 및 WebGPU 인스턴싱 배치 여부**: `useScenePoses.ts:L12-L21`의 메시 공유 주석(`G1`, `G10`)은 확인했으나 실제 렌더러 배칭 구현과 성능 수치는 `미확인`.
