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


## 통합 병합 부록 (자체 조사, 2026-12-16 승인 반영)

> ID 주의(D-1): 자체 조사의 ASM-BASE ID는 기준선과 의미가 달라 그대로 쓰지 않는다. 신규 항목만 ASM-BASE-046~055로 재번호했다.
## 8. 저장 후 어셈블리 소실(ASM-QA-801) 코드 원인 분석 (2026-12-16 심화)

결론 먼저: **직렬화 층에서 인스턴스·메이트가 빠지는 경로는 확인되지 않았다. 소실은 "저장 파일을 다시 연 것"이 아니라 "새로고침이 부트 스타터 문서로 돌아가고, 저장 시 복구본이 지워져 되돌릴 길이 없는" 세션/문서 수명 층의 문제로 특정된다.** 단, 실제 저장 파일 바이트를 열어본 것은 아니므로 파일 자체의 무결성은 미확인이다(아래 검증 방법 참조).

### 8.1 저장 경로 추적 — 인스턴스·메이트는 보존된다

1. Studio 저장 진입: `useStudioDocumentFiles.ts:186` `saveLocalFile(doc, ...)` → `documentFile.ts:34` `encodeDocumentWithStudioCache(doc, ...)` → `v0524DocumentStates.ts:141-154` `encodeStudioFile(normalizedDoc, ...)`. 정규화 `canonicalizeOutputsForSave`(v0524DocumentStates.ts:113-122)는 outputs만 재계산하고 인스턴스 문서를 재귀 정규화할 뿐, instances/mates를 제거하지 않는다.
2. 커널 인코딩: `container.ts:591-595` `encodeStudioFile`은 `storeAssembly(doc)` 후 인코딩한다. `assemblyFile.ts:36-76` `storeAssembly`는 중복 파트 문서가 있을 때만 테이블 형식(`barocss-cad-assembly`)으로 바꾸고, 인스턴스 메타데이터 전체를 유지한 채 `doc`만 인덱스로 교체한다(mapLinks :14-33). 중복이 없으면 문서를 그대로 반환한다(:74).
3. 읽기 경로: `migrate.ts:72-79` `readStudioDoc`이 `loadAssembly`로 테이블을 복원하고, 검증 후 `{ ...upgradedDoc, outputs }`로 반환한다(:286) — 화이트리스트 재구성이 아니라 스프레드라 instances/mates가 그대로 통과한다.
4. 왕복 테스트 존재: `container.test.ts:91-100` 인스턴스 2,047개 저장→재열기 개수 일치, `shared-assembly-file.test.ts` 공유 파트 문서 왕복. 즉 파일 왕복 자체는 테스트로 보장되는 영역이다.
5. 저장 전 검증(Safe Save)도 왕복 읽기를 강제한다(`container.ts:136-186` validateSerializedDocRoundTrip). 인스턴스가 빠지는 인코딩이었다면 이 검증에서 걸렸을 가능성이 높다(단, 검증은 "읽히는가"이지 "인스턴스 수가 같은가"는 아님 — 미확인).

### 8.2 토스트 "솔리드 0개"의 출처 — 파일 내용이 아니라 표시 수치

- 토스트 솔리드 수는 `useStudioDocumentFiles.ts:199,207`에서 `cached?.length ?? Object.keys(doc.outputs ?? {}).length`다. 즉 캐시된 평가 바디 수, 없으면 문서 outputs 키 수다. **인스턴스 수는 세지 않는다.**
- QA 흐름은 "Convert bodies to assembly parts"로 바디를 인스턴스로 변환한 상태였다. 베이스 노드가 인스턴스로 넘어가면 루트 문서의 outputs는 비거나 줄고, 캐시가 신선하지 않으면(`useStudioSessionController.ts:2270` getCachedBodies 조건) outputs 폴백이 0을 표시한다. 따라서 "솔리드 0개"는 파일에 어셈블리가 없다는 증거가 아니라, **어셈블리 문서에서 솔리드 수 표시가 인스턴스를 세지 않는 표시 결함**이다.

### 8.3 새로고침 시 소실의 실제 경로

1. 부트 문서는 항상 스타터다: `documentSlice.ts:69-72` `createDocumentSlice(initialDoc = starterDoc())`, fileName 'Bracket-01'. 새로고침 후 보인 64×32×8mm 박스+Ø8 홀은 이 스타터와 일치한다(QA 실측 수치와 동일).
2. 미저장 작업은 복구본(localStorage `studio.recovery`)으로만 이어진다. 복구본 자체는 문서 전체를 담는다(`recovery.ts:51` `{ ...doc, nodes }` 스프레드 — instances/mates 포함).
3. **저장이 성공하면 복구본을 지운다**: `useStudioDocumentFiles.ts:197,205` `setDirty(false); clearRecovery()`. 로컬 파일 저장은 브라우저 다운로드/파일 피커로 나가는 것이라, 새로고침 후 Studio가 그 파일을 자동으로 다시 열지 않는다.
4. 따라서 QA 시나리오(저장 → 새로고침)는 코드상 정확히 이렇게 동작한다: 파일은 다운로드되고, 복구본은 삭제되고, 새로고침은 스타터 문서로 부트한다. 인스턴스·메이트가 "사라진" 것이 아니라 **저장한 문서를 다시 여는 경로가 새로고침에 없고, 그 사실을 알리는 안내도 없다.** 탭 구성이 유지된 것은 탭 메타데이터가 별도 localStorage 키(`documentTabs.ts:19` `barocss.studio.documentTabs.v1:`)에 남기 때문이다.

### 8.4 판정과 남은 검증

- 층위: 커널/직렬화 아님. **UI/세션 층** — (a) 저장 토스트가 인스턴스를 세지 않아 "솔리드 0개"로 오해를 부르고, (b) 저장 후 복구본 삭제로 새로고침 시 작업 문서로 복귀할 길이 없으며, (c) 그 상태 전이가 사용자에게 설명되지 않는다.
- 미확인: 실제 다운로드된 `Bracket-01.bcad`(3KB) 안에 인스턴스·메이트가 들어 있는지. 검증 방법: 같은 흐름으로 저장한 파일을 Studio Open으로 다시 열어 인스턴스 2개·메이트 2개 유지 확인(E 담당 후속 케이스). 파일이 온전하면 ASM-QA-801은 "데이터 소실"이 아니라 "저장 후 복귀 경로 부재 + 표시 결함"으로 재분류해야 한다.
- 프로젝트 저장소(project store)가 연결된 경우(`useStudioDocumentFiles.ts:185` project.save)는 별도 경로라 이 분석 범위 밖이다.

## 9. 미확인 해소 심화 (2026-12-16, cad f264df3 / studio 15dc82e 정적 조사)

### 9.1 억제(suppress) — 인스턴스/메이트 억제 없음, 구성 행 억제는 UI 없음

- `PartInstance`에 suppressed 필드 없음(hidden/ghost/opacity뿐, types.ts:407-447). `Mate`에도 suppressed/enabled 없음(domainTypes.ts:31-69) — 메이트를 끄는 방법은 삭제뿐이다.
- 구성 행 occurrence 억제는 엔진에 있다: `ConfigurationOccurrenceOverride.suppressed`(configurationTypes.ts:20-21), `applyConfigurationToDoc`가 억제 인스턴스를 제외(configurations.ts:643,724), BOM 반영(:939), CSV `$occSuppress:` 왕복. 단 (a) Studio UI 진입점 없음(studio grep 0건), (b) materialize 시 메이트는 걸러지지 않아 억제 파트의 메이트가 "One of its parts was removed." 문제로 보고된다(mates.ts:340), (c) 평가 경로는 구성을 자동 적용하지 않는다.

### 9.2 경량 모드 — 사용자-facing 없음

- PartInstance에 표현/LOD/지연 로딩 필드 없음, 인스턴스 문서는 항상 임베드(types.ts:409). 있는 것은 GPU 인스턴싱+250개 이상 컬링 텔레메트리(studio meshAssembly.ts:15-16,332-346, 풀 메시 배칭일 뿐 간략화 아님), Labs 감사 패널(AssemblyPreviewScalingPanel), 미연결 PLM HLOD 스트리밍 플러그인(cad barocss-plugin-plm-streaming, 액션은 `{ready:true}` 스텁, studio grep 0건).

### 9.3 linkedDesigns — 엔진+MCP 완비, Studio UI 전무

- 삽입 clobber 가드(linkedDesign.ts:448-452), refresh(:1430 — canonical 교체, rev 자동 증가, 전 occurrence 재materialize, 메이트 TopoKey 재타깃, 미해결 메이트 진단 반환), relink(:988, 형제 격리). 단 기대 rev/digest precondition이 없어 낡은 문서로 덮어도 막지 않고, 동일 문서 재refresh도 rev가 오른다(멱등 아님). stale 검사는 없고 구조 검증만 있다(linkedDesignCheck.ts).
- 진입점은 MCP 전용(insert_linked_design/refresh_linked_designs/relink_occurrence/set_occurrence_configuration, cad-cli mcp.ts:2741-2894). Studio에는 linkedDesign 관련 문자열 자체가 0건 — 링크 삽입/갱신/재연결 UI가 없다.

### 9.4 mechanismSolver/contactSolver UI 연결 재확인 — 미연결 확정, contactSets는 죽은 설정

- 두 솔버 export 전수 grep: 비테스트 호출처는 contactSolver→mechanismSolver 내부 호출과 재export뿐, studio 0건. 실사용은 테스트 2개뿐.
- ContactStopControl 실제 경로: ViewDisplayControls/Hud → useContactStopController.ts:65-76 → gizmoContactStop.ts:65,87 → cad-model `analysis/contactStop.ts:49` queryBodyContactStop (contactSolver 아님).
- UI가 편집하는 `doc.contactSets`(ContactStopControl.tsx, v0524DocumentStates.ts:351-399)를 소비하는 코드는 미연결 contactSolver 내부뿐이라, UI에서 켠 contactSets는 실행되지 않는 죽은 설정이다.

### 9.5 에이전트 도구·CLI·JSX 보완 (조사 2)

- 간섭/BOM 전용 도구는 존재하나 `chat/assembly.ts`가 아닌 다른 chat 파일에 있다: `interference`(toolDefinitions.ts:368)는 베이스 파트 바디 쌍 범위라 배치 인스턴스 간 간섭이 아니다. 인스턴스 간은 `output_clearance`(outputDefinitions.ts:13, outputs.ts:79-82)인데 겹침 부피가 pending으로 남을 수 있다. BOM은 `output_bom`/`output_purchase_csv`(outputDefinitions.ts:11-12). 전부 Studio chat 전용이고 독립 MCP(structured 61종)에는 노출되지 않는다(mcp.ts:3459-3464).
- CLI `check` 한계: 간섭 검사가 루트 평가 바디끼리만이라 배치 인스턴스 겹침을 보지 않고, `assemblyOk`는 솔브 문제만으로 판정해 겹침이 있어도 게이트를 통과한다(check.ts:255,310-331).
- JSX DSL은 컴포넌트 34종 전부 단일 파트 피처, 중첩 Part도 불가(dsl-compiler.ts:1609-1635). 어셈블리 표현 없음 확정.
- 열린 이슈 목록은 §6-5와 동일 범위(제목 키워드 기준, 본문 언급 누락 가능). cad 쪽 솔버 결함 이슈 다수가 커널 SDK 층(solveAssemblyMates3D/flattenAssembly) 소속이라는 점이 이중 구현 문제의 증거다.

## 7. 미확인 항목 (다음 회차)

- (해소 2026-12-16) mechanismSolver/contactSolver 스윕 계열은 비테스트 호출처가 없어 UI 미연결(§2.3). ContactStopControl은 별도 `queryBodyContactStop` 경로로 연결·기본 꺼짐(§2.4).
- (해소 2026-12-16) 간섭/BOM 에이전트 도구 존재(§5.1), CLI는 검사·내보내기만(§5.3), JSX DSL은 파트 전용(§5.4), 독립 MCP에 배치·메이트·로봇 도구 없음(§5.2). 열린 이슈 목록 §6-5.
- (해소 2026-12-16) 억제·경량·linkedDesigns·솔버 연결 심화는 §9. 요지: 인스턴스/메이트 억제 없음(구성 행 억제는 UI 없음), 경량 모드 없음, linkedDesigns는 MCP 전용·Studio UI 전무, contactSets UI는 죽은 설정.
- (해소 2026-12-16) cad 커널 `src/assembly` SDK와 cad-model 주 솔버의 관계는 §11. 요지: 솔버가 3개(배치 정본은 cad-model 순차 솔버, 커널 LM 솔버는 손실 변환 브리지 경유 보고 전용, mechanismSolver는 미연결)이고, 브리지가 베이스 파트 메이트를 전부 버리는 결함이 있다.
- ASM-QA-801 실제 저장 파일 바이트 무결성(§8.4) — 저장 파일을 Open으로 다시 여는 E 후속 검증 필요.
- 타임라인 스크립트 재생의 어셈블리 충실도, 접촉 정지가 메이트 구속 드래그에도 적용되는지.

## 10. 성능·TNP 측정 (2026-12-16 22:14 KST, cad f264df3 클론 코드 실행)

실행 범위: cad-model 소스를 esbuild로 번들해 Node v24에서 직접 실행. 공유 CPU(1.5 vCPU)라 절대값은 상대 비교용. 장면: 베이스 플레이트 + 동일 박스 파트(20×10×4) 인스턴스 N개. 솔브는 워밍업 3회 후 반복 중앙값(p50)/p95. 면 테이블(faceTableOf)은 캐시된 상태(최초 1회 약 80ms, 이후 동일 파트 재사용 시 ~0ms).

### 10.1 솔버 소요 (solveAssembly, mates.ts:331)

| 인스턴스 | 메이트 | 별형(전부 베이스에 메이트) p50/p95 | 체인형(인스턴스끼리 직렬) p50/p95 | 문제 수 |
|---|---|---|---|---|
| 10 | 20/10 | 0.38 / 0.88 ms | 0.22 / 0.30 ms | 0 |
| 50 | 100/50 | 1.35 / 1.86 ms | 1.44 / 1.95 ms | 0 |
| 100 | 200/100 | 1.83 / 8.01 ms | 7.98 / 11.71 ms | 0 |
| 500 | 1000/500 | 28.51 / 41.75 ms | 736 / 896 ms | 0 |

- 별형은 대략 선형(100→500에서 약 16배, 메이트 5배). 체인형은 이차 이상으로 폭증(100→500에서 약 92배). 직렬 의존 깊이가 솔버 비용을 지배한다. 500 체인 0.74초는 드래그·편집 반응 예산을 크게 넘는다.
- 수렴 개념 없음: 해석적 순차 솔브라 반복 수렴이 아니라 문제(problems) 목록 반환. 전 단계 문제 0건.

### 10.2 간섭 전체 쌍 검사 (assemblyPlacedBodies + clearanceMap, team/clearanceMap.ts:86,172)

x축 정렬 가지치기(clearanceMap.ts:174-178) 후 후보 쌍만 메쉬 거리(meshClearance, BVH) 계산. 겹침 부피의 정확 Boolean은 pending으로 미룸(같은 파일 머리 주석). 측정에는 배치 바디 평가(evaluatePart) 포함.

| 인스턴스 | 간격 배치(겹침 없음) p50/p95 | 밀집 배치(겹침 쌍 다수) p50/p95 | 겹침 쌍(pending) |
|---|---|---|---|
| 10 | 9.9 / 28.0 ms | 9.3 / 33.7 ms | 9 |
| 50 | 19.1 / 58.1 ms | 21.2 / 81.6 ms | 48 |
| 100 | 37.1 / 94.7 ms | 24.0 / 59.5 ms | 96 |
| 500 | 152.8 / 210.7 ms | 185.1 / 368.8 ms | 480 |

- 가지치기가 동작해 전체 쌍 O(N²) 폭발은 없다. 500개에서도 0.15~0.19초. 단 겹침 부피 확정(fillOverlap, 쌍당 Boolean)은 측정 밖이며 pending 480쌍을 전부 채우는 비용은 별도다(곡면 파트는 쌍당 약 0.5초라는 코드 주석).
- p95가 p50의 2~4배로 흔들리는 것은 공유 CPU 영향이 크다. 회귀 판정은 중앙값 비율로.

### 10.3 TNP(참조 안정성, ASM-BASE-024) 메커니즘과 근거

- 메이트 참조는 `MateRef { part, face, at?, sig?, was? }`(doc/domainTypes.ts:24-29). face는 `n1.top` 같은 피처 노드 기반 이름이다. 솔버는 이름으로 면 테이블을 조회할 뿐(mates.ts:357-359), sig/was는 솔브 경로에서 읽지 않는다(assembly/*.ts 전수 grep 0건).
- 이름이 사라지면 메이트는 그 건만 문제로 지목된다: "One of its faces is no longer on the part (a feature was edited or removed)."(mates.ts:282). 전부 깨지지 않고 건별 지목은 된다.
- 기하 재매칭은 링크 갱신 경로에만 있다: `rematchFaceKey`(assembly/linkedDesign.ts:761-801)가 정확 이름 → 기하 점수(종류·축·위치·반경) 순으로 preserved/retargeted/broken 3등급 진단(RELINK_MATE_*)을 낸다. 호출처는 relinkOccurrence(:1176)와 refreshLinkedDesigns(:1636)뿐이라, 인컨텍스트 편집·일반 파트 수정에는 재매칭이 적용되지 않는다.
- 실측(같은 스크립트 실행): 박스 크기 변경, 구멍 추가, 구멍 이동·반경 변경 3개 시나리오에서 기존 면 이름 유지율 19/19, 19/19, 22/22, 메이트 2건 모두 문제 0으로 재솔브. 노드 기반 이름이라 파라미터 수정·피처 추가에는 강하다.
- 근거 수준: 메커니즘(노드 이름 + 건별 지목 + 링크 경로 재매칭)은 코드로 확인, 단순 수정 유지율은 소규모 실측 3건. 피처 삭제·순서 변경·필렛 반경 변경·면 분할/병합 시나리오의 유지율은 미측정. design/06 024는 "미확인"에서 "부분"으로 올릴 근거가 있으나, 유지율 수치 확정은 표준 시나리오 집합(09 K01, 최소 10종) 측정이 선행돼야 한다.

## 11. 솔버 3중 구조와 sdkAssemblyBridge 손실 변환 (2026-12-16, cad 06ab6ea / studio 15dc82e 정적 조사)

§7 미확인 해소. 결론: **어셈블리 솔버가 3개 있고, 배치 정본은 가장 약한 것(cad-model 순차 솔버)이며, 가장 강한 것(커널 LM 동시 솔버)은 손실 변환 브리지를 거쳐 보고 전용으로만 쓰인다. 그 브리지는 베이스 파트에 걸린 메이트를 전부 버린다.**

### 11.1 솔버 3개의 역할 분담

| 솔버 | 위치 | 방식 | 실제 사용처 |
|---|---|---|---|
| cad-model `solveAssembly` | `packages/barocss-cad-model/src/assembly/mates.ts:331` | 방향성·순차·트리 전제, 루프 거부 (§2.2) | Studio 배치·드래그 정본 (`useAssembly.ts:78,149,161`) |
| cad-model `mechanismSolver` | `packages/barocss-cad-model/src/assembly/mechanismSolver.ts` (804줄) | 동시 SE(3) LM, QR rank DOF·잉여 진단 | 비테스트 호출처 없음 (§2.3) |
| 커널 `@barocss/cad/assembly` `solveAssembly` | `packages/barocss-cad/src/assembly/solver.ts:850` → `document/assembly-mate-solver.ts:871` `solveAssemblyMates3D` (1,287줄) | BFS 시딩 + SE(3) LM 동시 솔브, rank 기반 DOF | Studio 인스펙터 보고·도면 BOM (아래 11.3), 외부 SDK 소비자 |

- 커널 SDK는 공개 서브패스다: `packages/barocss-cad/package.json` exports `./assembly`, 진입 `src/assembly/index.ts:1-8` ("Parametric Assembly Constraint Solver SDK, M4.1"). cad 레포 안에서 `@barocss/cad/assembly`를 import하는 비테스트 코드는 없고, 소비자 스모크(`scripts/consumer.mjs:42,44`)와 적합성 테스트(`test/assembly-constraint-solver.test.mjs`)만 있다. 즉 내부 사용처는 cad-studio 브리지뿐이다.
- `solveAssemblyMates3D`의 다른 호출처는 cad-model 샘플 생성기 `app/assemblyKinematicsStress.ts:147,242,487`(슬라이더-크랭크 샘플 문서를 LM 솔브로 포즈 잡음)뿐이다. 사용자 문서 배치에는 쓰이지 않는다.

### 11.2 커널 SDK가 주 솔버보다 강한 지점 (전부 코드 확인)

- 메이트 13종: rigid/coincident/concentric/distance/revolute/slider/gear/rack-pinion/screw/belt-pulley/width/slot/cam-follower (`assembly/types.ts:76-89`). cad-model 16종과 집합이 다르다 — 커널에만 belt-pulley·width·revolute·slider가 있고, cad-model에만 angle/tangent/lock/ball/universal/cylindrical/path가 있다. 두 메이트 체계가 서로 번역 불가능한 부분을 가진다.
- **한계(limits)가 메이트 자체에 있다**: revolute `limitsDeg`, slider `limitsMm`, 구동값 `angleDeg`/`travelMm`, 솔브 옵션 `drives`(mate ID별 구동), `clampLimits`(types.ts:141-167, 228-237). cad-model 메이트에는 한계 필드가 없다(§2.1). 상용 기준선의 관절 한계가 문서 모델이 아닌 커널 SDK에만 있는 셈이다.
- **과구속 진단이 잉여/충돌을 구분한다**: 결과 `status: fully/under/over-constrained/conflicting`, `redundantMateIds`, `conflictingMateIds`, `underConstrainedBodyIds`, rank·DOF·잔차(`document/assembly-mate-solver.ts:144-179`, `assembly/types.ts:274-291`). 주 솔버에 없는 구분이다(§2.2).
- 닫힌 루프를 푼다(LM 동시 솔브, solver.ts:1-2 머리 주석). 주 솔버는 루프를 거부한다(§2.2).
- 분석도 SDK에 있다: 정확한 Boolean 간섭 부피+의도적 간섭 분류(press-fit/fastener/thread/weld, types.ts:293-358), 최소 간극, 계층 BOM(indented/flat/per-parent, types.ts:380-413), 분해 변환, STEP AP242 어셈블리 내보내기/가져오기(index.ts:29-43).
- 단, 커널 SDK의 파트는 B-rep+앵커 기반(`AssemblyPartRecord`, types.ts:196-208)이라 StudioDoc 인스턴스(임베드 문서·구성·링크)를 직접 표현하지 못한다. 문서 모델과 SDK 모델 사이에 변환 층이 필수인 구조다.

### 11.3 브리지 `sdkAssemblyBridge.ts` — 보고 전용 + 손실 변환 + 베이스 메이트 소실

- 호출처는 둘뿐이다: `ui/AssemblySdkInspectorSection.tsx:59`(솔버 상태·DOF·간섭·BOM·분해·STEP 표시, :283에서 `solved.status`와 DOF만 표시)와 `ui/drawing/projectionSheetBridge.ts:325`(도면 BOM). **`solved.poses/transforms`를 문서에 되쓰는 코드는 studio 전수 grep 0건** — SDK 솔브 결과는 배치를 바꾸지 않는다. 두 솔버가 다른 배치를 내도 화면 배치는 주 솔버 것이고, 인스펙터 DOF·간섭·BOM은 SDK 것이라 서로 어긋날 수 있다.
- 메이트 변환은 16종 중 9종만, 그마저 손실 변환이다(sdkAssemblyBridge.ts 메이트 루프): lock/fastened→rigid, coincident/tangent→coincident, concentric/cylindrical→concentric, distance→distance, ball/universal→revolute. **angle/cam/gear/rack-pinion/screw/path/slot 7종은 else 없이 조용히 버려진다.** ball(3DOF 회전)→revolute(1DOF)는 DOF를 실제보다 적게 보고하는 방향의 왜곡이다.
- **베이스 파트 메이트 전량 소실**: Studio는 베이스 파트 메이트를 `a.part = 'base'`로 만든다(`useAssembly.ts:241`, 상수 `BASE='base'` mates.ts:56). 브리지 `resolveMatePartId`는 `''`와 `'root'`만 `body_1`로 매핑하고(sdkAssemblyBridge.ts:204), `'base'`는 `instancePartId`에 없어 null → 해당 메이트를 `continue`로 건너뛴다. 베이스에 거는 메이트가 가장 흔한 경우이므로, 인스펙터의 DOF·과구속 상태는 사실상 메이트 없는 어셈블리 기준으로 계산된다. 하위 어셈블리 내부 경로(`sub/part`) 참조도 같은 이유로 버려진다(최상위 인스턴스 ID만 맵에 있음).
- 물성도 근사다: 밀도 고정 2700kg/m³, 재질 기본 'Aluminum 6061'(sdkAssemblyBridge.ts `DEFAULT_DENSITY_KG_M3`), 인스턴스 `physicalOverride`(COTS 질량, §1)는 브리지가 읽지 않는다. BOM 질량은 이 근사 기준이다.
- 예외는 전부 삼킨다: 메이트 변환 try/catch, `evaluateStudioSdkAssembly` 전체 try/catch → null. 실패해도 사유가 UI에 남지 않는다.

### 11.4 판정 (갭 분석 입력)

- 층위 문제 확정: 닫힌 루프·과구속 잉여/충돌 구분·메이트 한계·정확 간섭 부피는 **엔진에 이미 있으나 배치 정본이 아닌 층**에 있고, 연결 브리지가 손실·소실을 일으킨다. §6-5에서 열린 결함 이슈가 양쪽 솔버에 갈라져 있던 이유가 이것이다.
- 선택지는 셋으로 좁혀진다(결정은 규격 단계 몫): (a) 주 솔버를 커널 LM 솔버로 교체하고 문서 모델 메이트를 SDK 메이트로 번역 가능하게 확장, (b) mechanismSolver를 주 솔버 뒤에 붙여 루프·진단만 보강, (c) 현 구조 유지하되 브리지 손실(특히 'base' 소실)을 고치고 보고 수치의 신뢰 범위를 명시. 어느 쪽이든 'base' 소실은 단독 결함으로 먼저 고칠 수 있는 크기다 — 단, 이 단계에서는 등록하지 않는다(공통 규칙).
- 미확인: 두 솔버 배치 불일치가 실제로 화면에서 드러난 사례(E 담당 QA에서 인스펙터 DOF 대조로 확인 가능), 커널 SDK 솔버의 대형 어셈블리 성능(§10 측정은 주 솔버 기준; SDK는 메이트 없는 바디를 Jacobian에서 제외하는 최적화가 solver.ts에 있으나 실측 없음).

## 12. main 델타 — cad-studio #760 (2026-12-16 23:14 KST, `1118edb`) 이후 재확인

기준 갱신: cad `edd82b1`(2026-12-16 23:10 KST, `06ab6ea` 이후 3커밋 전부 엔진 QA 수정으로 어셈블리 파일 변경 0건 — §1–3·5·9–11 cad 쪽 결론 유지), cad-studio `1118edb`(#739 규격 문서 커밋 + #760 `feat(assemble): overhaul Assemble ribbon CTAs, inspector exclusivity, unified BOM, solver bridge & KO i18n (ASM-03/04/05)`, 22파일 +1203/−315). 정적 diff 대조만 수행, 라이브 재검증은 E 담당.

### 12.1 해소된 것 (§4·§11.3 정정)

- **베이스 파트 메이트 소실 해소**: 브리지 `resolveMatePartId`가 `BASE`('base')를 `body_1`로 매핑하도록 수정됐다(`sdkAssemblyBridge.ts:224`, cad-model에서 `BASE` import). §11.3의 "인스펙터 DOF가 사실상 메이트 없는 기준"은 더 이상 성립하지 않는다. 단 루트 바디가 없으면(`rootBreps.length === 0`, 예: 전 바디를 인스턴스로 변환한 문서) 여전히 null이라 베이스 메이트가 버려진다 — 조건부 잔존.
- **면 앵커 기하 전달**: 브리지가 `faceTableOf`로 면 중심·법선/축을 읽어 SDK 타깃 origin/axis로 넘긴다(같은 파일 buildMateTarget 확장). 이전의 면 이름만 넘기던 방식보다 SDK 솔브 입력이 실제 기하에 가까워졌다. 면 테이블 조회 실패는 try/catch로 삼켜 기존 경로로 폴백한다.
- **동심+일치 쌍 → revolute 병합**: 같은 파트 쌍의 concentric/cylindrical + coincident(distance 0) 조합을 단일 revolute로 합쳐 SDK가 잉여 기울기 식을 과구속으로 오판하지 않게 했다(같은 파일 consumed 병합 로직, 축-평면 수직 조건 |dot|>0.999). §6-2의 MOTION_UNSUPPORTED(로봇 층)와는 별개 층의 수정이다.
- **삽입·메이트 리본 CTA 신설**: Assemble 리본에 Insert Part·Mate 1급 버튼이 생겼다(`ModelTools.tsx` `data-assemble-cta="insert-part"|"mate"`). Insert는 라이브러리 패널 토글, Mate는 인스턴스 0개면 라이브러리+안내 토스트, 있으면 메이트 초안을 바로 시작한다(`App.tsx:1668-1685`). §4.4 "삽입이 리본에 없다 / 메이트 진입점이 화면에 없다"는 해소. 단 명령 팔레트 insert 명령 부재(§6-3)는 이번 diff에 팔레트 파일이 없어 미확인 잔존.
- **인스펙터 상호 배제 명시화**: `dismissExclusiveInspectors`(라이브러리·BOM 닫기)가 CTA·패널 전환에 연결됐다(`App.tsx`). §4.4의 단일 표면 경합 자체는 구조가 같으나, 전환 시 이전 패널이 남는 경로는 줄었다. 간극 패널이 인스턴스 선택에 밀리는 거동(§4.2)은 diff 범위 밖이라 잔존 추정(미확인).
- **BOM 단일화**: SDK 인스펙터의 BOM 표가 BomPanel 열림 시 숨겨져(`hideBomTable`) 2단 중복 표가 사라졌다. §4.4의 "같은 정보가 다른 기준으로" 중 BOM 중복은 해소, DOF 3중 표시(MATES Freedom / SDK DOF / 로봇)는 잔존.
- **KO i18n**: en/ko 로케일에 어셈블리 키 217줄씩 추가, MatePanel 포함 패널 문구가 로케일 경유로 전환됐다(§4.4 영어 하드코딩 지적 해소 방향). 전수 패리티는 테스트 `asm-ui-ux-pr1.test.ts` ASM-05가 검사한다. 실제 화면 한국어 렌더링은 E 재확인 필요.

### 12.2 잔존하는 것

- 브리지 메이트 변환은 여전히 9종(lock/fastened/coincident/tangent/concentric/cylindrical/distance/ball/universal, `sdkAssemblyBridge.ts:371-399`)뿐이고 angle/cam/gear/rack-pinion/screw/path/slot 7종은 else 없이 버려진다. ball/universal→revolute 왜곡도 그대로다.
- 물성 근사 그대로: 밀도 2700 고정(`sdkAssemblyBridge.ts:55,119,156,194`), `physicalOverride` 미반영. SDK 솔브 결과의 문서 되쓰기 없음(보고 전용)도 diff에 되쓰기 코드가 없어 유지.
- 하위 어셈블리 내부 경로(`sub/part`) 메이트는 여전히 `instancePartId`에 없어 버려진다.
- 미러 UI 부재(§4.3), 메이트 억제/이름/한계 부재(§2.1), mechanismSolver/contactSolver 미연결(§2.3), 독립 MCP 배치·메이트 부재(§5.2)는 이번 diff 범위 밖이라 전부 잔존.
- 검증 근거는 신규 테스트 4건(`asm-ui-ux-pr1.test.ts`: 로봇 샘플 8개 false conflicting 없음, i18n 패리티, 리본 CTA·상호배제·Esc, BOM 단일화)이며, 이 회차에서 테스트를 실행하지는 않았다(미확인: CI 통과 여부).

### 12.3 판정

§11.4 선택지 (c)의 첫 단계(브리지 'base' 소실 수정)가 실제로 이행됐고, §4의 UI 진입점 지적 2건(삽입·메이트 리본 부재)도 해소됐다. 남은 층위 문제는 솔버 3중 구조 자체(배치 정본이 가장 약한 솔버, 7종 메이트 브리지 소실, 보고 전용 SDK)와 표면 부재(미러·MCP·억제)다. 갭 분석(F)은 §4·§11.3을 이 절 기준으로 읽어야 한다.

## 13. 미확인 해소 2건 — 타임라인 스크립트 재생 충실도·접촉 정지 적용 범위 (2026-12-16 23:46 KST 회차, cad `20044b8` / cad-studio `1118edb` 정적 조사)

기준 갱신: cad `edd82b1`→`20044b8`(엔진 QA 배치 #16·#17) 사이 어셈블리·CLI 경로(`packages/barocss-cad-model/src/assembly`, `packages/barocss-cad/src/assembly`, `packages/barocss-cad-cli/src`) diff 0건 — §1–3·5·9–11 cad 결론 유지. cad-studio main은 `1118edb`에서 정지(§12 기준과 동일). 코드 실행 없음, 정적 분석만.

### 13.1 타임라인 스크립트(export-script/replay-script) 어셈블리 충실도 — 핵심 구조는 재생, 부가 상태는 대량 소실

§5.2·§7 미확인 해소. 구현은 `cad:packages/barocss-cad-model/src/chat/timelineScript.ts`(841줄), 내보내기 `buildTimelineScript`(:374), 재생 `replayTimelineScript`(:721).

- **재생되는 것**: 인스턴스(패턴 파생 제외, :401 — 패턴은 `pattern_part`로 재생성), 인스턴스 내부 피처·스케치·파라미터, 위치/회전/grounded(:407-412), hidden/ghost/opacity/joints/looks(:423-443, `place_part` 단계), 메이트 전 종류(:450-460 — lock은 `lock_part`, 나머지는 `add_mate`로 종류·양단 참조·커넥터 `at`·전용 파라미터 16키 `MATE_OPTIONAL_KEYS`(:368-372) 포함), 패턴(:463-486), 어셈블리 컷(:489-505), 조립 단계 이름+추가 부품(:508-520). 면 참조는 피처 ID 재매핑(`remapFace`, :341-346), 인스턴스 ID는 재생 시 `partIdMap`으로 치환된다(:699-717, :786-795).
- **조용히 소실되는 것** (파일 전수 grep 0건으로 확인): `instanceMirrors`(미러 정의 자체가 없고, 미러 파생 인스턴스는 일반 `add_part`로 굳어 재생됨 — 원본 수정 전파 관계 소실), `contactSets`, `configurations`/`designTable`, `displayStates`, `assemblyPositions`, `explodedViews`, `mateConnectors`, `linkedDesigns`, `doc.robot`(관절 한계·웨이포인트), 인스턴스의 `rigidity`/`flexible`(flexible 하위 어셈블리가 rigid로 재생), `physicalOverride`/`collisionOverride`, `partNumber`, `configurationRowId`, 배치 `expressions`, 메이트 `expressions`와 기계 링크 `home`(위상 기준점), 조립 단계의 카메라·분해 계수.
- **lock 상대 변환 소실**: lock 메이트는 `{part, to}`만 내보내고 `rel{position,rotation}`을 버린다(:335-339). 재생 시 `lock_part`가 그 시점의 상대 위치로 rel을 다시 잡는 구조로 보이므로(미확인: lock_part 구현 대조 필요), 원본에서 메이트 솔브로 이동한 뒤 잠근 경우 재생 배치가 달라질 수 있다.
- **실패 거동은 명시적이다**: 재생 중 한 단계라도 실패하면 단계 번호·도구·사유를 담아 전체를 거부한다(:772-784). 부분 재생 문서를 조용히 반환하지 않는다. 단, 위 소실 항목들은 경고 없이 빠지므로 "재생 성공 = 원본과 동일"이 아니다. 메타데이터의 instanceCount/mateCount(:534-535)만으로는 소실을 탐지할 수 없다.
- 판정: 선언적 재구성 표면으로서 인스턴스·메이트·패턴·컷 골격은 충실하나, 구성·표시 상태·로봇·링크·미러·flexible을 쓰는 문서는 재생 시 의미가 바뀐다. §5.5의 "선언적 코드 표면은 타임라인 스크립트와 채팅 도구뿐"이라는 판정에 이 손실 목록을 붙여야 한다.

### 13.2 접촉 정지(contact stop)의 메이트 구속 드래그 적용 범위 — 직선 이동만, 회전·연동 부품은 무보호

§2.4·§7 미확인 해소. studio `1118edb` 기준.

- 접촉 정지는 기즈모 `onMove`에서 `place()` 호출 **전에** 이동 델타를 자른다(`studio:apps/cad-studio/src/assembly/useInstanceGizmo.ts:230,241` — `contactStop.resolveMove`로 직선 스윕 접촉 지점까지만 허용). 따라서 메이트 구속 여부와 무관하게 직선 이동 드래그는 보호되고, path/slot 드래그와 기계 링크(gear/rack-pinion/screw) 드래그도 잘린 델타를 후보로 받아 솔브한다(같은 파일 `place`의 pathSlot/link 분기).
- **회전 드래그(`onTurn`)에는 접촉 정지가 없다**(같은 파일 :246-249 onTurn 핸들러 — `place({kind:'turn'})` 직행). 즉 회전 조인트(힌지)를 기즈모로 돌릴 때는 접촉 정지를 켜도 관통을 막지 못한다. 상용 CAD의 충돌 감지 드래그가 회전에도 적용되는 것과 대비되는 지점이다.
- 보호 범위의 한계 셋: (a) 검사는 선택 인스턴스 바디의 직선 이동 스윕만 본다 — 링크 메이트로 연동해 움직이는 다른 부품(coupledTransforms)의 관통은 검사하지 않는다. (b) 잘린 델타를 메이트 솔버가 다시 배치하므로, 최종 솔브 포즈가 접촉 지점을 넘어설 수 있는지는 코드만으로 확정 불가(미확인, E 실측 필요). (c) 기본 꺼짐(`useContactStopController.ts:33` enabled 초기값 false)이라 사용자가 켜야 동작한다.
- `doc.contactSets`와의 단절은 §9.4 그대로다: 접촉 정지는 씬 전체 바디를 장애물로 삼고, contactSets에 정의한 쌍/제외는 반영되지 않는다.

### 13.3 판정

- 두 미확인 모두 "부분 동작"으로 확정됐다. 타임라인 재생은 골격 충실+부가 상태 무경고 소실, 접촉 정지는 직선 이동 한정+회전 무보호. 둘 다 신규 공백이 아니라 기존 ASM 이슈 범위(에이전트 표면 완결성, 드래그/솔버 거동)의 보강 근거다.
- 남은 미확인: lock_part 재생 시 rel 재계산 여부, 솔브 후 포즈의 접촉 초과 여부(E 실측), ASM-QA-801 저장 파일 바이트 무결성(§8.4).

### 13.4 main 델타 추가 — cad-studio #763 (ASM-07, `302f852`, 2026-12-17 00:18 KST)

이 회차 조사 중 main이 `1118edb`→`302f852`로 이동했다(13파일 +1170/−150, 정적 diff 대조만, 라이브 재검증은 E 담당).

- **메이트 UX 개편**: 신규 `assembly/mateUx.ts`(216줄) — 면 드롭다운 라벨에서 커널 토폴로지 ID(`n1.side0` 등)를 숨기고 사람이 읽는 라벨+순번으로 표시(`formatFaceOptionLabels`), gear/rack-pinion/slot 메이트의 전제 조건(축·지지 메이트·핀) 사전 점검 리포트(`MatePrereqReport`, ready/warn/missing). `MatePanel.tsx` 대폭 개편(+357/−). §6-5의 cad-studio #722(Add mate 2단계 뷰포트 클릭으로 타 부품 면 선택 불가) 수정이 커밋 제목에 명시됐다 — 실측 해소 여부는 E 재확인 필요.
- **트리 DOF 배지**: 아웃라이너 인스턴스 행에 DOF 배지(grounded/full/conflict 등, `ui/OutlinerInstances.tsx:20,30,41-46`)가 붙어, §4.4의 "자유도 정보가 패널마다 흩어짐" 중 트리 표시 부재가 해소 방향이다. MATES Freedom·SDK DOF와의 수치 일치는 미확인.
- **바디→인스턴스 변환 분리**: `assembly/convertBodiesToInstances.ts`(190줄) 신규 — §8의 "Convert bodies to assembly parts" 경로가 별도 모듈로 정리됐다. 저장 토스트·복구본 거동(§8.2-8.3)이 바뀌었는지는 diff 범위(문서 파일·세션 컨트롤러 2줄)상 미확인.
- 검증 근거는 신규 테스트 `test/asm-mate-ux-pr2.test.ts`(282줄)이며 이 회차에서 실행하지 않았다(CI 통과 여부 미확인).
## 14. 로봇 층 심화 + lock 재생·Cylindrical 불인정 확정 (2026-12-17 00:43 KST 회차, cad `b7cb029` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `20044b8`→`b7cb029`(v0.5.33 준비, 어셈블리 경로 diff는 mcp.ts 버전 문자열 1줄뿐), cad-studio `302f852`→`c08cca6`(#765 규격 문서 병합, 코드 변경 없음). §1–13 결론 유지. 코드 실행 없음.

### 14.1 관절 도출 — 메이트 종류가 아니라 자유 트위스트의 귀결

- 조인트 트리는 메이트 종류를 직접 번역하지 않는다. 솔브된 포즈에서 각 파트 쌍 메이트의 1차 구속 행의 영공간(자유 트위스트)을 구해(`robot/joints.ts:3-9,89-162`), `motionOf`(:163-196)가 이를 1자유도 단계 열로 분해한다: 순수 슬라이드→prismatic, 단일 회전→revolute, 한 점 둘레 3회전(볼)→더미 링크 경유 revolute 3단 체인. 나사 운동(pitch≠0, :183-184)이나 그 외 2회전 조합은 추측하지 않고 `MOTION_UNSUPPORTED`로 typed 거부한다.
- 관절 타입은 fixed/revolute/continuous/prismatic 4종뿐이다(joints.ts:30). `Joint`는 key(`base~p1` 쌍 키, 체인은 `#0`,`#1`…), origin/axis(월드), limit{lower,upper,effort,velocity}, 구성 메이트 ID 목록, mimic(기어 결합), cam 리프트를 담는다(:35-51). 한계·정격은 메이트가 아니라 `doc.robot.joints[key]` 설정에서 온다(§2.1과 연결 — 메이트 자체에는 한계 없음).
- 트리 전체 구조: links(더미 포함), joints, loops(그래프를 다시 잇는 쌍 — 루프 폐합으로 보존), couplings(기어), fits(동심 메이트 러닝핏), cams, problems/notes(typed 코드), frames(:60-74). 진단 코드는 11종+프레임 코드(:52).
- **§6-2 Cylindrical 불인정의 코드 확정**: 명시 cylindrical은 (a) 다른 메이트와 결합하면 불인정(joints.ts:408), (b) grounded 끝점이 있으면 불인정(:268-269, "grounding은 자유 슬라이드+회전 체인이 아니다"), (c) 쌍 단위 한계 설정도 불인정하고 축별 키(`#0` 슬라이드/`#1` 회전) 설정을 요구한다(:266-267), (d) 닫힌/결합 루프 안에서도 불인정(:287). 즉 2026-12-16 실측은 결함이 아니라 명시적 설계 거부이며, 우회 경로는 concentric+coincident 조합(§13.4의 브리지 revolute 병합과 같은 조합)이다. 다만 거부 사유가 UI에서 이 수준으로 안내되는지는 미확인(E 영역).

### 14.2 FK/IK/동역학/워크스페이스

- FK: `forwardKinematics`(robot/fk.ts:89), mimic 팔로워 전파(:66), 한계 밖 값은 미리보기에서는 유지·내보내기에서는 거부(:19 주석).
- IK: 감쇠 최소제곱(Levenberg–Marquardt), 위치 허용 1e-4m·각도 1e-3rad, 특이 판정 σmin/σmax<1e-4, 재시작 포함(robot/ik.ts:1-20,179-198). pose/position 모드, 툴 포인트·프레임 타깃 지원(:25,165-172).
- 동역학: 중력 토크, RNEA 역동역학, 질량 행렬(robot/dynamics.ts:51,136,173), 액추에이터 사이징·모터/감속기 검사(robot/actuators.ts:238,281). 워크스페이스 맵은 복셀+조작성(manipulability) 기록(robot/workspace.ts:23-52). 모션은 웨이포인트 경로의 시간 파라미터화·경로 검사(robot/motion.ts:42-95), 스윕 충돌 검사(robot/sweep.ts:265), 루프 폐합 솔브(robot/loop.ts:74,306)까지 있다.
- 즉 로봇 층은 "메이트에서 도출되는 트리 + FK/IK/동역학/스윕"으로 엔진 완성도가 높다. 갭은 엔진이 아니라 표면이다: 채팅 도구 15종(get_joints/forward_kinematics/export_urdf/export_mjcf/sweep_path/gravity_torques/motion_torques/size_actuators/set_frames/set_joints/set_pose/set_waypoint/check_path/play_motion/link_inertia, chat/robot.ts:35-105)이 전부 Studio 채팅 전용이고 독립 MCP에는 없다(§5.2, cad #3718).

### 14.3 내보내기 4종과 가져오기 부재

- URDF/MJCF/SDF/USD 내보내기는 공통 `robotParts` 게이트를 공유한다(robot/urdf.ts:81): MOTION_UNSUPPORTED·LIMITS_BAD·프레임 오류는 typed 거부로 모아서 반환하고, 캠은 `withoutCams`로 분리해 노트로 남긴다(:76). MJCF/SDF/USD는 같은 거부 체계를 재사용한다(mjcf.ts:36-38, sdf.ts:25-27, usd.ts:41-43). 검증기(urdfCheck/mjcfCheck/modelCheck)는 내보낸 파일을 다시 읽어 대조하는 왕복 검증용이다.
- 가져오기(외부 URDF/MJCF를 어셈블리로 읽어오기)는 없다 — parse/import 계열은 검증기 내부와 스트레스 샘플에만 있고 문서 생성 경로가 아니다(전수 grep). cad #3717이 이 갭을 이미 지목한다(§6-5).

### 14.4 lock 재생 rel 재계산 확정 (§13.3 미확인 해소)

- `lockPart`는 호출 시점의 현재 배치에서 `lockRel`로 rel을 계산한다(assembly/edit.ts:308-323). 타임라인 재생은 인스턴스를 최종 솔브 위치에 배치한 뒤 메이트를 순서대로 적용하므로(§13.1), lock 재생 시 rel은 최종 상대 배치에서 재계산된다. lock이 강제하는 상대 배치가 곧 최종 상대 배치이므로, 정상 솔브 문서에서는 원본 rel과 일치한다 — §13.1의 "재생 배치가 달라질 수 있다" 우려는 lock이 미충족(problem) 상태인 문서로 한정된다. 단 재생 중 lock 이전 메이트가 파트를 옮기면 그 시점 배치 기준으로 rel이 잡히므로, 메이트 순서 의존성은 남는다(미확인: 순서가 바뀐 문서에서의 실측).

### 14.5 판정

- 로봇 층은 이 문서에서 가장 완성도 높은 층이다(도출·진단·FK/IK·동역학·내보내기 거부 체계). 남은 갭은 (a) MCP 미노출, (b) URDF/MJCF 가져오기 부재, (c) cylindrical 등 명시 거부의 UI 안내 수준, (d) 템플릿이 정적 바디로 제공되는 진입 문제(§6-1)다. 전부 기존 ASM 이슈 범위(로봇 템플릿·에이전트 표면·메이트 인정 규칙)의 보강 근거이며 신규 공백은 아니다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), cylindrical 거부 사유의 UI 안내 문구(E).
## 15. 구성·표시 상태·명명 포즈·분해·패턴/미러 엔진 심화 (2026-12-17 00:46 KST 회차, cad `b7cb029` / cad-studio `c08cca6` 정적 조사, main 델타 없음)

### 15.1 구성(configuration)은 엔진 완비 + UI 존재 — 단 어셈블리 억제는 구성 행 경유만

- 스키마 `doc/configurationTypes.ts:37-136`: 행(row)은 불변 `rowId`(삭제 시 `retiredRowIds`로 재사용 금지), 부모 행 상속(`parentId`), 파라미터+식(무eval), 피처 억제, 바디 외관, **occurrence 오버라이드**(자식 구성 선택·파라미터·`suppressed`·hidden·위치/회전·재질·partNumber), 표시 상태 바인딩, ERP 속성까지 담는다.
- 엔진 `engine/configurations.ts`(1,833줄): 레거시 마이그레이션(:114), 검증(:325), 상속 해소(:505), 적용(:643 — occurrence 억제 시 인스턴스를 평가에서 제외 :724, 자식 문서 재귀 적용), 구성별 BOM(:939), 전 구성 평가(:1047-1092), CSV/JSON 왕복(:1497-1833). 즉 §9.1 "구성 행 억제는 UI 없음" 중 엔진 쪽은 완비다.
- UI: `DesignTablePanel.tsx`(589줄)가 좌측 패널에 lazy 마운트된다(`StudioLeftPanel.tsx:17,291`). 다만 이 패널이 occurrence 오버라이드·억제까지 편집하는지, 파라미터 표 편집만인지는 미확인(E/다음 회차). 채팅 도구에는 구성 편집 도구가 없고(compare_versions의 configurations는 읽기 전용 diff, toolDefinitions.ts:572), MCP는 occurrence 구성 선택(set_occurrence_configuration, §5.2)과 export_variants만 있다 — 구성 행 자체의 생성·편집은 에이전트 표면에 없다.

### 15.2 표시 상태가 두 벌이다 — 문서 필드 vs localStorage 프리셋

- 문서 모델 쪽: `doc.displayStates/activeDisplayStateId` + `engine/displayStates.ts`(845줄) — 검증·upsert·전환·구성 바인딩·격리(isolation) 스택·유효 상태 해소(:106-845), 스키마는 occurrence 키(`sub1/p2` 경로 포함) 기반(`doc/displayStateTypes.ts:16-31`).
- Studio UI 쪽: 별도 `DisplayStatePreset`(렌더 모드 shaded/wireframe/xray + 바디 오버라이드, `selectionSetsAndDisplayStates.ts:43-56`)을 **localStorage**에 문서 키별로 저장한다(:234-256, `StudioStageOverlays.tsx:230`). cad-studio 전수 grep에서 `doc.displayStates`를 읽거나 쓰는 UI 코드는 확인되지 않았다 — 사용자가 S키 바에서 만드는 표시 상태는 파일에 저장되지 않고 브라우저를 바꾸면 사라지는 구조로 보인다(미확인: v0524DocumentStates 경유 동기화 여부).
- 같은 이중 구조가 §11 솔버 3중 구조와 같은 패턴이다: 문서 모델·엔진에는 정본이 있으나 UI는 별도 로컬 구현을 쓴다.

### 15.3 명명 포즈(assemblyPositions)·분해 뷰 규격(explodedViews)은 도면 전용 소비

- 스키마와 엔진 CRUD는 있다(`displayStateTypes.ts:58-85`, `displayStates.ts:453-501` upsert, 검증 :140-225). 그러나 비테스트 소비처는 도면 뷰 상태뿐이다(`drawing/viewState.ts:322,349,383` — 도면 뷰가 포즈/분해 규격을 참조해 렌더). cad-studio UI grep에서 assemblyPositions/explodedViews 언급 0건, 채팅·MCP 도구도 없다(§5.1 빈틈과 일치).
- 실제 분해 동작은 규격과 무관한 방사형 오프셋이다: `assembly/explode.ts:28-42` 전체 바운딩박스 중심에서 인스턴스 중심 방향으로 k배 이동(중심과 겹치면 +Z로 size*0.5*k), 축/거리/단계 오버라이드(:44-66)와 트레일 라인(:67-)은 있으나 조립 축 방향 분해(예: 볼트 축 따라 빼기)는 오버라이드를 누가 만드는지 UI 경로 미확인. §4.3의 Explode 버튼 순환(0→×0.5→×1→×2)이 이 k를 바꾼다.

### 15.4 패턴/미러 엔진 — 미러는 엔진 완비, 표면만 부재 재확인

- `assembly/patterns.ts`(451줄): `expandPatterns`(:153)가 패턴·미러 파생 인스턴스를 평가 시 전개하고, 선형/원형 패턴 추가·편집·삭제·occurrence 건너뛰기(:263-323), 미러 추가·삭제(:340-386, `handed`면 반대손 지오메트리까지 — instances.ts:48, linkedDesign.ts:332에서 평가 반영), 구동 인스턴스 편집 거부·시드 메이트 거부 등 typed 거부(:387-451)까지 있다.
- 즉 §4.4 "미러 UI 없음"은 엔진 부재가 아니라 표면 부재다. 채팅 도구에도 mirror가 없어(§5.1) 미러 문서는 스크립트/수동 JSON으로만 만들 수 있고, 타임라인 재생에서는 관계가 소실된다(§13.1). 패턴은 UI(InstancePattern)·채팅(pattern_part) 양쪽에 있다.

### 15.5 판정

- 구성·표시 상태·포즈·분해·미러 전부 "엔진/스키마는 상용 수준에 근접, 표면 연결이 부분적"이라는 같은 결론으로 수렴한다. 특히 표시 상태 이중 구현(localStorage 프리셋 vs 문서 필드)은 저장·공유 시 사용자 체감 결함이 될 수 있는 지점이다.
- 신규 공백이 아니라 기존 ASM 범위(구성/표시 상태/에이전트 표면 완결성) 보강 근거다. 남은 미확인: DesignTablePanel의 occurrence 오버라이드 편집 범위, 표시 상태 프리셋의 문서 동기화 여부, 분해 축 오버라이드 UI 경로.
