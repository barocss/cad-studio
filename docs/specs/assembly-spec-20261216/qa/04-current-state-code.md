# D. 현재 수준 — 코드 인벤토리 (어셈블리)

- 기준 커밋: barocss/cad `06ab6ea` (2026-12-16 22:11 KST, origin/main = 클론 HEAD; §1–10은 `f264df3` 기준, 이후 2커밋 중 어셈블리 변경은 커널 `assembly/builder.ts` flatten fixed 전파뿐이라 §11에 반영), barocss/cad-studio `15dc82e` (2026-12-16 19:35 KST, origin/main; 로컬 클론은 feat/cpu-renderer 브랜치라 `git show origin/main:`으로 읽음)
- 작성: 2026-12-16, 정적 분석만 수행. 코드 실행·라이브 사이트 조작은 이 문서 범위 밖(E 담당).
- 용어는 00-glossary.md를 따른다.

## 1. 문서 모델

단일 파일 문서(`StudioDoc`) 안에 어셈블리가 들어간다. 인스턴스는 파트 문서를 통째로 품는다(`doc: StudioDoc` 재귀). 외부 파일 참조가 아니라 임베드 + 링크 메타데이터 방식이다.

| 필드 | 의미 | 근거 |
|---|---|---|
| `instances?: PartInstance[]` | 배치된 인스턴스 목록 | cad `packages/barocss-cad-model/src/doc/types.ts:356` |
| `mates?: Mate[]` | 메이트 목록 | types.ts:359 |
| `instancePatterns?` / `instanceMirrors?` | 선형·원형 패턴, 미러 파생 인스턴스 | types.ts:360,362 |
| `assemblyCuts?` | 배치된 부품들을 가로지르는 원/사각 프로파일 컷 | types.ts:363, 정의 452-459 |
| `assemblySteps?` | 조립 단계(이름, 추가 부품, 카메라, 분해 계수) | types.ts:364, 정의 461-466 |
| `linkedDesigns?` / `pendingParts?` | 외부 링크 설계 정의, 대기 중 파트 | types.ts:345,347 |
| `configurations?` / `designTable?` | 구성 파라미터 맵, 구성 매트릭스·디자인 테이블 | types.ts:339,341 |
| `mateConnectors?` | 파트에 정의된 메이트 커넥터 | types.ts:382 |
| `frameIsolation?` / `publishedElements?` | 파트 좌표계 격리(shared/local-only), 격리 경계를 넘는 공개 요소 | types.ts:384,386 |
| `contactSets?` | 접촉 세트(접촉 정지 솔버·모션 하중 케이스) | types.ts:388 |
| `displayStates?` / `assemblyPositions?` / `explodedViews?` | 표시 상태, 명명 포즈, 분해 뷰 규격 | types.ts:390,394,398 |

`PartInstance` 핵심 필드(types.ts:407-447): `doc`(임베드 문서), `position`/`rotation`(X→Y→Z도), `hidden`/`ghost`/`opacity`, `grounded`, `part{id,rev,source}`, `rigidity: 'rigid'|'flexible'`(+`flexible` 별칭), `joints`/`jointExpressions`, 배치 `expressions`, `looks`, `configurationRowId`/`configuration`/`parameterOverrides`, `linkedDesign`, `partNumber`, `physicalOverride`(COTS 질량·관성), `collisionOverride`(충돌 프록시), `pattern`/`mirror` 파생 표시, `savedPlacement`, `frameIsolation`.

관찰:
- 파트/어셈블리 파일 분리 없이 한 문서 타입으로 통일돼 있다. 상용 CAD의 외부 참조 파일 모델과 다르며, 링크는 `linkedDesigns`+`part.rev` 메타데이터로 표현된다. 링크 갱신·충돌 해결 흐름의 완성도는 미확인(linkedDesign.ts 1,759줄 존재).
- 억제(suppress)에 해당하는 전용 필드는 PartInstance에서 확인되지 않았다(hidden/ghost만). 미확인 — 다른 층에 있을 수 있다.

## 2. 메이트 솔버 (2026-12-16 심화 검증)

### 2.1 메이트 종류와 참조

- 메이트 종류 16종: coincident, concentric, distance, angle, tangent, lock, cam, fastened, ball, universal, cylindrical, path, slot, gear, rack-pinion, screw (`cad:packages/barocss-cad-model/src/doc/domainTypes.ts:14-18`, 라벨 `cad:.../assembly/mates.ts:57` KIND_LABEL 1:1 대응).
- 종류별 전용 파라미터(domainTypes.ts:31-71): distance=`distance`, angle=`angle`(0–180° 검증 mates.ts:325), lock=`rel{position,rotation}`, path/slot=`pathDistance/pathRatio`(+path는 `orientation: free|tangent|up-locked`, `upVector`), gear=`ratio/teethA/teethB/reverse`, rack-pinion=`pitchRadius/reverse`, screw=`pitchMmPerRev/hand`. 기계 링크 3종(gear/rack-pinion/screw)은 `driveAngle/driveDistance/home{a,b}`로 위상·다회전 상태를 저장한다(domainTypes.ts:62-67). 공통으로 `expressions`로 숫자 필드를 파라미터 식 구동 가능(domainTypes.ts:68-70).
- 메이트에 이름·억제·한계(limit) 필드는 없다(domainTypes.ts:31-71 전수). 한계는 로봇 층 `JointSettings`(domainTypes.ts:73-80)에만 있다.
- 참조 `MateRef{part, face, at?, sig?, was?}`(domainTypes.ts:23-29). `part`는 인스턴스 ID, `'base'`(mates.ts:56), 또는 하위 어셈블리 내부 경로(`sub/part` — mates.ts:343-350에서 경로가 끊기면 재지정하지 않고 문제로 보고). `at` 커넥터는 point(centre/start/mid/end/apex)+offset+turn+flip(domainTypes.ts:7-12). `sig/was`의 재연결 규칙은 미확인.
- 면 조합별 허용 종류는 `kindsFor(a,b)`/`mateKindsOf`(mates.ts:93,190), 부적합 사유는 `mateRefusal`(mates.ts:281-327)이 사람이 읽는 문장으로 반환한다(예: "Concentric needs two round faces…", 핀 반경 초과 시 수치 포함 mates.ts:299-301).

### 2.2 주 솔버 `solveAssembly` — 방향성·순차·트리 전제

- 진입점 `solveAssembly(instances, mates, tables, before?)`(mates.ts:331). Studio UI가 실제로 쓰는 솔버다: `studio:apps/cad-studio/src/assembly/useAssembly.ts:78,149,161`, 기즈모 `useInstanceGizmo.ts:100`.
- **방향성**: 메이트는 `a`(기준) → `b`(움직이는 쪽) 방향이다. `b`가 베이스 파트이거나 grounded이면 거부한다(mates.ts:356, flexible 자식은 예외). 즉 메이트를 거는 순서·방향이 솔버 의미를 결정한다 — 상용 CAD의 무방향 메이트와 다른 핵심 지점.
- **순차 배치**: `b` 쪽 인스턴스를, 자기가 메이트된 상대가 먼저 배치된 순서(위상 순서)로 하나씩 해석적으로 배치한다(mates.ts:425-446). 동시 연립 솔버가 아니다. `before`를 주면 기준 파트가 움직인 경우 자유 방향의 상대 위치를 유지하며 따라간다(`carried`, mates.ts:692-701).
- **루프 거부**: 위상 순서가 안 나오는 잔여 집합은 전부 `LOOP_REASON='It closes a loop'`(mates.ts:257)로 거부하고 원래 위치에 둔다(mates.ts:430-435). 닫힌 루프 기구(4절 링크 등)는 주 솔버로 풀 수 없다.
- **과구속 진단**: 인스턴스 단위 `solveOne`(mates.ts:722)이 방향 구속을 순서대로 수용/거부한다. 거부 시 먼저 수용된 메이트를 지목하고 어긋난 각도(°)·거리(mm)를 수치로 제시한다(mates.ts:800-816, 평행 동심축 간격 모순 mates.ts:847-850). lock이 있으면 lock 배치가 우선하고 나머지는 검사만 해 `Conflicts with Lock N: …`로 보고한다(mates.ts:454-468). 단, "어느 메이트를 지우면 풀리는가" 같은 해결 제안이나 잉여(redundant) vs 충돌(conflicting) 구분은 주 솔버에 없다(미확인 범위: mates.ts 전수 기준).
- **자유도**: 인스턴스별 `Freedom{turns, slides}`(mates.ts:273)와 기즈모용 `FreedomAxes{slideAxes, turnAxis}`(mates.ts:274, 663-670)를 반환한다. turns는 회전 프레임 고정 시 0, 힌지 1축 시 1, 방향 구속 없으면 3(mates.ts:829). 메이트 없는 인스턴스는 freedom에 항목이 없다(표시 쪽 기본값 처리는 UI 절에서 확인 필요).
- **명시적 미지원 조합**(추측 대신 거부): cylindrical+다른 메이트(mates.ts:372-374, 단독 cylindrical은 concentric 해석으로 변환 mates.ts:389), universal+다른 메이트(mates.ts:764-768), 서로 다른 점의 ball 복수(mates.ts:772-776), 커넥터를 단 cam/lock(mates.ts:357, `[CONNECTOR_KIND]`), `rel` 없는 lock(mates.ts:358).
- **cam은 주 솔버에서 아무것도 구속하지 않는다**(mates.ts:370-371 주석: 팔로워 배치는 그 자신의 메이트가, 결합은 로봇 조인트 트리 `robot/cam.ts`가 담당). UI에서 cam 메이트를 걸어도 배치 변화가 없는 것이 코드상 의도다.
- **기계 링크**(gear/rack-pinion/screw)는 별도 결합 패스 `solveLinkCouplings`로 처리되고, 그 결과로 움직인 파트에 매달린 screw 메이트는 2차 패스로 재해석된다(mates.ts:545-661, 구현 `mechanicalLinks.ts` 891줄). 드래그 연동은 `solveMechanicalLinkDrag`(mates.ts:675-684).
- 면 테이블이 아직 읽히는 중이면 `pending: true`로 아무것도 풀지 않고 반환한다(mates.ts:361, Solved 정의 258-272).

### 2.3 닫힌 루프·접촉 솔버 — 존재하나 UI 미연결 (정적 확인)

- `mechanismSolver.ts`(804줄): 동시 SE(3) 솔버 `solveClosedLoopMechanism`(:528), Jacobian rank 기반 DOF·잉여 구속 진단 `diagnoseMechanismDof`(:690, `redundantConstraints` :101-102), 모션 스윕 `sweepMechanismMotion`(:734).
- `contactSolver.ts`(3,028줄, 어셈블리 모듈 중 최대): B-rep 접촉 쌍 평가 `evaluateBrepContactPair`(:1698), 간섭 부피 `measureBrepInterferenceVolumeMm3`(:1875), 접촉 정지 스윕 `solveContactStopSweep`(:1992), 캠 팔로워 스윕(:2337), 모션 하중 케이스(:2622). 내부에서 mechanismSolver를 호출한다(:1961,2451).
- **호출처 전수(grep, 비테스트)**: `diagnoseMechanismDof`/`sweepMechanismMotion`/`solveContactStopSweep`/`solveCamFollowerContactSweep`의 비테스트 호출처는 cad·cad-studio 어디에도 없다(테스트 `mate-connectors-mechanisms-2173.test.ts`, `contact-sets-motion-cae-3862.test.ts`만 존재). 즉 닫힌 루프 해석·과구속 rank 진단·접촉 정지 드래그는 엔진에는 있으나 Studio 사용자 흐름에 연결돼 있지 않다. `contactSets` 문서 필드와 studio `ContactStopControl.tsx`가 있으나, 그 컨트롤이 실제로 무엇을 호출하는지는 UI 절에서 확인 필요(미확인).
- 커널 쪽에도 별도 어셈블리 SDK가 있다: `cad:packages/barocss-cad/src/assembly/`(builder, solver `solveAssembly` solver.ts:850, analysis, contact-sweep, mechanical-couplers, types). studio `sdkAssemblyBridge.ts:281`이 이쪽 `solveAssembly(asm)`를 호출한다. cad-model 솔버와의 관계(이중 구현인지, 어느 쪽이 정본인지)는 미확인 — 갭 분석에서 층위 문제로 다뤄야 한다.

### 2.4 flexible 하위 어셈블리·드래그

- `assembly/flexible.ts`(776줄): rigid 기본, flexible이면 내부 관절이 부모 메이트 안에서 풀린다(types.ts:403 주석). 이중 표현 우선순위는 `instanceRigidity`(flexible.ts:29-33): `rigidity`가 있으면 그쪽, 없을 때만 `flexible` 불리언. 인스턴스별 관절값은 `PartInstance.joints`에 저장되고, 솔버가 자식 링크에 걸린 부모 메이트를 `solveFlexibleOccurrenceMates`(flexible.ts:556)로 푼다(mates.ts:472-543). 하위 어셈블리에 인스턴스나 메이트가 없으면 조인트 트리가 null(flexible.ts:48-49) — flexible로 표시해도 내부 메이트가 없으면 관절이 생기지 않는다.
- 드래그: `assembly/drag.ts`(98줄)는 기즈모 축 필터(`gizmoAxes` :38-55 — freedom의 slideAxes/turnAxis로 허용 축만 노출, grounded/hidden이면 null), 미리보기 행렬, 바운딩박스 정렬 스냅(`alignMove` :88-98)만 담당한다. 드래그 중 메이트 재해석은 UI 쪽 `liveInstanceDrag` 등에서 `solveAssembly`를 다시 부르는 구조로 보이며(미확인).
- **접촉 정지 드래그는 별도 경로로 존재한다(2026-12-16 정정)**: studio `viewport/useContactStopController.ts`(기본 `enabled: false`, 간극 mm 설정) → `viewport/gizmoContactStop.ts`가 cad-model `analysis/contactStop.ts:49` `queryBodyContactStop`(스윕 접촉 질의)를 호출해 기즈모 이동을 접촉 지점에서 자른다. 즉 2.3의 `contactSolver` 스윕(미연결)과 달리, 단순 이동 기즈모용 접촉 정지는 UI에 연결돼 있으나 기본 꺼짐이다. 메이트로 구속된 드래그(회전·슬라이드)에도 적용되는지는 미확인.

## 3. 로봇 층

- 관절은 메이트가 남긴 자유도에서 도출된다: fixed/revolute/prismatic + dummy link 체인(cylindrical=1R1P, universal/ball=다축). 근거: `chat/robot.ts:36` 도구 설명, `robot/joints.ts:9` 주석.
- 진단 코드 체계: `NOT_CONNECTED`, `MOTION_UNSUPPORTED`, `LIMITS_MISSING`, `LIMITS_BAD`, `GEAR_NOT_COUPLED`, `CAM_NOT_SEATED` 등(`robot/joints.ts:52`). 추측하지 않고 typed 거부.
- 모듈: `robot/` 아래 fk, ik, dynamics, actuators, workspace, sweep, motion, ccd, inertia, frames 등. FK/IK 모두 존재(`robot/fk.ts`, `robot/ik.ts`).
- 내보내기: URDF(`robot/urdf.ts`, 거부 코드 체계 urdf.ts:28), MJCF(`robot/mjcf.ts:36`), SDF(`robot/sdf.ts:25`), USD(`robot/usd.ts`). 각 포맷 리더/검증기(mjcfCheck, modelCheck, urdfCheck)도 있어 왕복 검증 구조.
- 문서 설정: `StudioDoc.robot`(관절 한계·토크·속도, 프레임, 모션 웨이포인트) — domainTypes.ts JointSettings/RobotSettings.

## 4. UI 인벤토리 (cad-studio origin/main `15dc82e`, 2026-12-16 정적 전수)

### 4.1 워크스페이스와 리본

- 워크스페이스 6개 중 Assemble 전용 존재: Design/Assemble/Draw/Manufacture/Simulate/Render (`studio:apps/cad-studio/src/app/workspaceIa.ts:4,16-18`). 로봇(조인트)은 워크스페이스가 아니라 Domain Pack `robotics`로 분리돼 있다(workspaceIa.ts:69-79,130-132 — 조인트 트리나 `doc.robot`가 있으면 자동 감지).
- Assemble 리본은 명령 8개 + 패널 토글 4개가 전부다: `assembly-cut, interference, measure, align, distribute, center-between-faces, snap-move, place-on-face` (`studio:ui/ModelTools.tsx:457,579-583`) 뒤에 조립 단계·간극·BOM·조인트 버튼이 붙는다(ModelTools.tsx:593-645). **파트 삽입·메이트·패턴·미러·분해는 리본에 없다** — 각각 라이브러리 패널, 인스턴스 인스펙터, 표시 컨트롤로 흩어져 있다(아래 4.3).
- 리본 명령 가용 조건은 명령 정의의 `available(ctx)`가 정하고, 불가 시 사유 문구가 버튼에 붙는다(ModelTools.tsx:588-592). 조건 요지: assembly-cut은 배치 인스턴스 ≥1, interference는 바디+인스턴스 >1, measure는 항상 (`cad:packages/barocss-cad-model/src/app/commands.ts:2515-2523`); align은 바디/파트 2개 이상 또는 면 선택 또는 바디 1개(바닥 드롭), distribute는 3개 이상, snap-move는 정점/모서리 선택 (`cad:.../app/alignCommand.ts:617-625,864-871,1129-1134`), center-between-faces는 마주 보는 평면 쌍 선택(alignCommand.ts:1549-1563).
- 2026-12-16 라이브 실측(부모 세션 기록)과 리본 구성은 일치한다(어셈블리 컷/간섭 검사/측정/정렬/균등 배치/면 사이 중앙 정렬/스냅 이동/면 배치/조립 단계/간극/BOM/조인트).

### 4.2 우측 인스펙터 — 단일 표면 우선순위

- 우측 패널은 한 번에 하나의 표면만 보여준다. 우선순위는 `resolveInspectorSurface`가 결정한다(`studio:app/workspaceIa.ts:180-277`): 활성 명령 > … > 라이브러리 > (워크스페이스 패널) > BOM > 측정 > 어셈블리 컷 > 간섭 > 조립 단계 > 중첩 파트 > 메이트 초안 > 다중 인스턴스 > 단일 인스턴스 > 간극(Assemble에서만) > 로봇 > 선택 기본.
- 어셈블리 관련 표면과 노출 조건 (`studio:app/controllers/StudioInspectorColumn.tsx`):
  - `library`: 상단바 Library 토글(StudioTopBar.tsx:522-524). 워크스페이스 무관, 우선순위가 높아 열면 다른 패널을 가린다.
  - `bom`: 리본 BOM 토글(ModelTools.tsx:620-630). Assemble을 떠나면 자동으로 닫힌다(`useStudioSessionController.ts:2393`).
  - `interference`: 간섭 검사 결과가 있을 때(StudioInspectorColumn.tsx:735-743).
  - `assembly-steps`: 리본 단계 버튼으로 열 때(:745).
  - `mate`: 메이트 초안 진행 중이고 인스턴스가 있을 때(:749-756). 초안은 인스턴스 인스펙터의 Add mate에서 시작한다(아래).
  - `selected-instances`: 인스턴스 2개 이상 선택(:758-778) — 정렬/균등 배치 명령 연결, 일괄 고정·이동·회전·복제.
  - `instance`: 인스턴스 1개 선택(:780-805) — InstanceInspector 아래에 MatePanel이 함께 붙는 유일한 복합 표면.
  - `clearance`: Assemble 워크스페이스 + 간극 토글 on + 위 표면이 없을 때(:807-819, workspaceIa.ts:274). 인스턴스를 선택하면 간극 패널이 인스턴스 표면에 밀려 사라진다.
  - `robot`: robotics 팩 활성 + (조인트 트리 존재 또는 Assemble)(:821-898, workspaceIa.ts:275). 조인트 트리가 없으면 MatePanel을 대신 보여주고, 인스턴스가 없으면 "바디를 어셈블리 파트로 변환" 버튼을 보여준다(:843-897).
  - `selection`(기본): Assemble이면 AssemblySdkInspectorSection(솔버 상태·DOF·간섭·BOM·분해·STEP — §11.3의 손실 브리지 기반)이 붙는다(:900-913).

### 4.3 진입점별 클릭 경로

| 기능 | 클릭 경로 | 근거 |
|---|---|---|
| 파트 배치(라이브러리) | 상단바 Library → 파트 행 Place(인스턴스로) 또는 Insert(파트 안에) | StudioTopBar.tsx:522, `ui/LibraryPanel.tsx:186-187` |
| 공급사 파트 배치 | Library 패널 하단 SupplierCatalogBrowser → 메이트 커넥터에 삽입 | LibraryPanel.tsx:113-121,195 |
| 메이트 생성 | 인스턴스 1개 선택 → 인스펙터 하단 MATES → Add mate → 면 클릭(고정 쪽) → 다른 파트 면 클릭(이동 쪽) | MatePanel.tsx:123-127,235-236; 초안 기본값 `assembly/useAssembly.ts:358` |
| 메이트 종류 선택 | 초안 중 빠른 종류 4개(Auto/Coincident/Concentric/Offset) 또는 Type 드롭다운(lock 제외 15종) | MatePanel.tsx:86-91,160-195 |
| Lock | 인스턴스 선택 → MATES 상단 LockRow에서 상대 선택 | MatePanel.tsx:126, useAssembly.ts:363-369 |
| 자유도 확인 | 인스턴스 선택 → MATES의 Freedom 한 줄(고정/수치 배치/충돌/남은 slide·turn) | MatePanel.tsx:113-127 |
| 메이트 편집·삭제 | MATES 목록에서 메이트 클릭 → 종류·값·드라이브 슬라이더 편집 | MatePanel.tsx:256-276,341-346 |
| 인스턴스 편집 | 인스턴스 선택 → 이름·위치/회전 수치·고스트·불투명도·파트 편집·복제·숨기기·위치 고정·제거 | `ui/InstancePanel.tsx:43-105` |
| 패턴 | 인스턴스 선택 → 인스펙터 패턴 컨트롤(추가/편집/삭제/occurrence 건너뛰기) | `ui/InstanceInspector.tsx:122-124`, `ui/InstancePattern.tsx:62` |
| 미러 | **UI 진입점 없음** — studio 전수 grep에서 instanceMirror 관련 코드 0건. 문서 필드와 엔진만 존재(§1) | grep 전수(2026-12-16) |
| rigid/flexible 전환 | 인스턴스 선택 → Occurrence mode Rigid/Flexible 버튼 | InstanceInspector.tsx:132-142 |
| 하위 어셈블리 관절값 | flexible 인스턴스 선택 → InstanceJoints 값 입력·Reset(rigid면 잠김 안내) | InstanceInspector.tsx:151-152, `ui/InstanceJoints.tsx:27-47` |
| 인컨텍스트 편집 | 아웃라이너 인스턴스 더블클릭 또는 인스펙터 파트 편집 버튼 | `ui/OutlinerInstances.tsx:30`, InstancePanel.tsx:100 |
| 아웃라이너 | 왼쪽 트리에서 인스턴스 선택(Ctrl/Cmd 토글), 눈 아이콘 숨기기, 고스트 토글, 하위 파트 펼치기, Flex 배지 | OutlinerInstances.tsx:30-39, ModelBrowser.tsx:20,46 |
| BOM | 리본 BOM → 표(#/Item/Qty/Row/Source), 구매/제작 구분, 구매 목록 CSV 내보내기 | `ui/BomPanel.tsx:63-105` |
| 조립 단계 | 리본 단계 → 선택으로 새 단계, Prev/Next, 재생·반복·속도, 단계별 분해 계수 | `ui/AssemblyStepsPanel.tsx:186-245` |
| 간극 | 리본 간극 토글 → ClearancePanel(근접 거리 설정) | StudioInspectorColumn.tsx:807-819 |
| 간섭 | 리본 간섭 검사 → InterferenceInspector(쌍 목록, 선택 연동) | StudioInspectorColumn.tsx:735-743 |
| 분해 뷰 | 표시 컨트롤의 Explode 버튼(0→×0.5→×1→×2 순환)+슬라이더. 인스턴스가 있을 때만 노출 | `ui/ViewDisplayControls.tsx:850`, `ui/ExplodeButton.tsx:20-57` |
| 조인트/로봇 | 리본 조인트 버튼(robotics 팩 토글) → 조인트 트리 있으면 RobotInspector(JointsPanelLive), 없으면 MatePanel | ModelTools.tsx:631-645, StudioInspectorColumn.tsx:821-843, `robot/RobotInspector.tsx:44` |
| 어셈블리 컷 | 리본 어셈블리 컷 → AssemblyCutHud | commands.ts:2518, workspaceIa.ts:262 |

### 4.4 구조 관찰 (갭 분석 입력)

- **삽입이 리본에 없다.** Assemble 리본 12개 버튼 중 부품 삽입이 없고, 유일 경로는 상단바 Library 토글이다. 명령 팔레트에도 insert/place part 명령이 없다(palette 관련 파일 grep 0건) — §6-3 실측(삽입 전용 명령 부재)과 코드가 일치한다.
- **메이트 생성이 선택에 종속된다.** Add mate는 인스턴스를 1개 선택해야 MATES 패널이 나타나고, 그 패널은 인스펙터 하단에 붙는다. 빈 어셈블리나 인스턴스 미선택 상태에서는 메이트 진입점이 화면에 없다(로봇 표면 경유 시에만 예외적으로 MatePanel이 뜬다).
- **단일 표면 우선순위가 패널을 서로 가린다.** 라이브러리·BOM·간극·로봇이 같은 우측 열을 두고 경합해, 예컨대 간극을 보면서 인스턴스를 선택하면 간극 패널이 사라지고, BOM을 열면 조인트 표면이 밀린다(ModelTools.tsx:637-643에 BOM-조인트 상호 배제 로직이 명시돼 있다). 같은 자유도 정보가 MATES Freedom 줄, SDK 인스펙터 DOF(§11.3, 손실 변환 기반), 로봇 패널에 각각 다른 기준으로 표시된다.
- **미러는 엔진만 있고 UI가 없다.** 패턴은 인스펙터에 있으나 미러는 진입점 자체가 없어, 문서 모델의 `instanceMirrors`는 에이전트/스크립트로만 만들 수 있다(채팅 도구에도 mirror 없음 §5.1 — 즉 사용자·에이전트 모두 표면이 없다).
- 메이트 패널 문구는 영어 하드코딩이다(MATES, Add mate, Stays/Moves, Freedom — MatePanel.tsx:123-127,235-236). 한국어 로케일에서도 이 패널은 영어로 남는다(실측 대조는 E 담당).
- 미확인: 컨텍스트 메뉴·키보드 단축키로 여는 어셈블리 진입점 전수, 모바일/좁은 폭에서의 패널 거동, 각 패널의 실제 렌더링 겹침(E 담당 QA 영역).

## 5. 에이전트 표면 (2026-12-16 전수 확인)

표면이 셋으로 갈라져 있고 어셈블리 커버리지가 서로 다르다. 이 분리가 핵심 발견이다.

### 5.1 Studio 채팅 도구 (cad-model chat) — 어셈블리 완비에 가까움

- 도구 정의 `packages/barocss-cad-model/src/chat/assembly.ts:515-611` 20종: add_assembly_step, get_assembly, add_part, place_part, delete_part, pattern_part, edit_pattern, cut_parts, delete_pattern, add_mate, lock_part, edit_mate, list_library, insert_part, add_library, add_library_part, check_printability, orient_for_print, snap_part, delete_mate. 여기에 set_inputs/set_variants가 ASSEMBLY_TOOL_NAMES에 포함된다(assembly.ts:197).
- add_mate는 메이트 16종 전부 노출(`kind` enum = `Object.keys(KIND_LABEL)`, assembly.ts:561-565)하고, 방향 규칙(a 고정·b 이동, 고정 쪽과 자동 교환, gear/rack-pinion 예외)과 거부 사유를 설명문에 명시한다. 충돌 메이트는 사유와 함께 거부된다.
- 결과 피드백: add_mate/lock_part는 `freedom_left`(남은 자유도)를 반환하고(assembly.ts:376,383), 모든 변경 도구는 미충족 메이트 목록 `unmet_mates`를 함께 반환한다(assembly.ts:183-193). get_assembly는 인스턴스·메이트·미충족 메이트와 `faces_of`로 메이트 가능한 면/모서리 기술(평면 법선, 원통 축·반경·내/외, 구, 원뿔, 모서리)을 반환한다(assembly.ts:520-521).
- 검사 도구도 있다: `query.interference`(전 쌍 겹침 부피 + 최소 간극·위치, toolDefinitions.ts:368-371), `output_bom`(BOM 패널과 같은 생성기, bom.json+SHA-256, outputDefinitions.ts:11), `output_clearance`(어셈블리 간극 맵, outputDefinitions.ts:13), `output_purchase_csv`. 로봇 도구는 §3 참조(assembly 그룹 안에 joints/frames/pose/waypoint/check_path/play/inertia/urdf/mjcf/sweep/motion_clearance/gravity/move/size/set_joints — groups.ts assembly 그룹).
- 노출 방식: v2 그룹 도구 13개(toolset.ts:1-7, assembly 그룹 포함) + 워크스페이스 모드별 동적 바인딩. assembly 모드 코어 액션 15개에 get/add_part/place/add_mate/edit_mate/delete_mate/delete_part/snap/motion_clearance + query.interference가 직접 바인딩된다(dynamicToolset.ts MODE_CORE_ACTIONS.assembly). 단 BOM·로봇 관절/FK는 코어 바인딩에 없고 그룹 래퍼+describe 경유다.
- 빈틈(코드 전수 기준): 인스턴스 미러 도구 없음(pattern은 있으나 mirror_part 부재 — chat/*.ts에 mirror 도구 정의 없음), 분해 뷰·표시 상태·명명 포즈(assemblyPositions) 편집 도구 없음(렌더 시 explode 인자만 views.ts:267-273), 메이트 억제/이름/한계는 문서 모델 자체에 없음(§2.1), 인스턴스 억제(suppress) 도구 없음(place_part의 hidden/ghost만, assembly.ts:532). 피처 억제는 variability 바인딩(`to: 'suppress'`, assembly/variability.ts:23-24)으로 구성 변형에서만 다뤄진다.

### 5.2 독립 MCP 서버 (cad-cli `barocss-cad mcp`) — 어셈블리 배치·메이트 도구 없음

- MCP 카탈로그는 채팅 도구와 별개 구현이다(`packages/barocss-cad-cli/src/mcp.ts` 3,634줄, case 분기 전수). 기본 `--tools core`는 10개(doc_create/doc_open/doc_save/feature_add/feature_modify/parameter_set/check/export_snapshot/export_step/batch)만 노출하고(mcpHardening.ts:33-44), `--tools full`도 전체 목록에 add_mate/place_part/get_assembly/로봇 도구가 없다(mcp.ts case 전수: 643-3203).
- 어셈블리 관련으로 있는 것: `check`(어셈블리 솔브 문제+간섭 쌍 보고 — check.ts:80-87, solveDoc+interference 사용), contact.enable_sets/contact.add_pair/contact.list(mcp.ts:2697-2741), insert_linked_design/set_occurrence_configuration/relink_occurrence/refresh_linked_designs(mcp.ts:2741-2907), get/set_physical_override(mcp.ts:2632-2697). 즉 링크·구성·접촉 세트·물성 오버라이드는 MCP에 있으나, 정작 부품 배치와 메이트 걸기는 없다.
- batch도 같은 MCP 디스패치의 재귀라 우회로가 되지 않는다(mcp.ts:2317-). 스크립트 내보내기/재생(export-script/replay-script, cli.ts:505,1663)은 인스턴스·메이트를 타임라인 스크립트에 포함하므로(timelineScript.ts:400-450) 선언적 재구성은 가능해 보이나, 재생 충실도는 미확인.
- 열린 이슈 cad #3718 "로봇 도구를 MCP 표면에 노출"이 이 갭을 이미 지목한다(§6). 어셈블리 일반 도구까지 포함하는지는 이슈 본문 미확인.

### 5.3 CLI — 검사·내보내기 중심, 편집 명령 없음

- 서브커맨드 전수(cli.ts:340-1667): check, export, export-variants, export-snapshot, export-script, replay-script/run, run-script, design-forms, apply-design-form, export-command-script, commands, mcp, init, studio, plugin, session, compare-bodies, cache. 어셈블리 전용 편집 서브커맨드는 없다.
- `check`가 어셈블리 게이트다: 인스턴스/메이트 수, 솔브 문제(메이트별 코드·사유), 간섭 쌍·겹침 부피를 JSON으로 보고하고 종료 코드로 게이트한다(check.ts:80-87, CLI_USAGE cli.ts:72-78). `commands --schemas`로 어셈블리 포함 명령 스키마를 기계 판독 가능하게 낸다(cli.ts:553-560).

### 5.4 JSX DSL (@barocss/cad-react/dsl) — 파트 전용, 어셈블리 표현 없음

- 컴포넌트는 전부 단일 파트 피처다: Part/Box/Cylinder/Extrude/Revolve/Hole/Union/Difference/Fillet/Shell/Pattern/Mirror/Loft/Sweep/Rib 등(dsl-components.tsx:410-). dsl.ts/dsl-compiler.ts에 mate/instance 언급 0건(grep 전수). 컴파일 대상도 `CadPartDocument` 단일 파트다(dsl-compiler.ts:2-7).
- 즉 선언적 코드로 어셈블리를 쓰는 표면은 현재 타임라인 스크립트(JSON/JS, §5.2)와 채팅 도구뿐이고, JSX DSL은 어셈블리에 닿지 않는다.

### 5.5 요약 판정

- 배치·메이트·검사·BOM·로봇을 에이전트로 전부 할 수 있는 표면은 Studio 채팅 도구뿐이다. 독립 MCP/CLI(외부 에이전트·CI가 쓰는 표면)는 검사(check)와 링크/구성/접촉 설정만 되고 배치·메이트·로봇이 비어 있다. 상용 기준선 "MCP/CLI로 배치·메이트·검사·BOM 전부 가능" 대비 부분 충족이며, 갭은 솔버가 아니라 표면 노출 층에 있다.

## 6. 알려진 결함 (2026-12-16 실측 + 코드 대조)

1. 6-DOF Industrial Robot Arm 템플릿이 정적 바디 7개로, 관절 미연결 상태로 제공됨(실측). 변환 버튼은 있으나 메이트를 직접 걸어야 함.
2. Cylindrical 메이트 단독 + grounded 끝점에서 MOTION_UNSUPPORTED로 조인트 불인정(실측). 코드 설명(chat/assembly.ts:562)은 체인 변환 지원을 주장 — 버전 차이 또는 조건 차이 미확인.
3. 파트 삽입 전용 명령이 명령 팔레트 검색에서 안 나옴(실측). 라이브러리 Place가 사실상 유일 경로로 보임.
4. 빈 어셈블리 탭 전환이 화면에 반영되는지 미확인(실측).
5. 관련 열린 이슈(2026-12-16 21:46 조회만, 등록 없음; cad-studio 열린 167개·cad 열린 155개 전수 제목 키워드 필터 — 본문에만 어셈블리가 있는 이슈는 누락 가능):
   - cad-studio 결함: #722(P2 Add mate 2단계에서 뷰포트 클릭으로 타 부품 면 선택 불가), #663(P2 간섭 검사 Pending 잔류), #662(P1 자기 간섭 쌍+Pending 표시), #659(P1 BOM 개수 불일치·계산 중 문구 고착), #620(P1 [부품 삽입] 클릭 무반응 — 위 3번 실측과 동일 계열), #656/#592/#589(BOM·도면 연동 표시 결함).
   - cad-studio 기능: #286 접촉 집합·운동 궤적·링크 컴포넌트, #260 격자+연결점 스냅 배치.
   - cad 솔버/간섭 결함: #4396(P1 sweepJointContactLimits 충돌 누락), #4395(P1 flattenAssembly fixed 강제 전파), #4388(P0 500-부품 간섭 회귀), #4328(P1 비축정렬 원통 간섭 거짓 음성), #4327(P1 solveAssemblyMates3D 둔각 수렴 실패), #4215(P1 NaN 입력 무음 오판), #4212(P1 공면 겹침 간섭 거짓 음성). 주의: solveAssemblyMates3D/flattenAssembly는 커널 SDK 층(`packages/barocss-cad/src/assembly/`)으로 보이며 cad-model 주 솔버와 별개다(§2.3 이중 구현 문제와 연결).
   - cad 기능: #3718 로봇 도구 MCP 노출(§5.2 갭), #3717 URDF/MJCF 가져오기, #3754 조립 설명서 내보내기, #3466 키프레임 기구/분해 애니메이션, #3451 인컨텍스트 형상 투영, #3363 로드맵.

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

## 16. §15 잔여 미확인 해소 + main 델타 (2026-12-17 01:16 KST 회차, cad `c5d40b1` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `b7cb029`→`c5d40b1`(2026-12-17 01:17 KST, 엔진 QA 배치 #23·#24), cad-studio `c08cca6`에서 정지. 어셈블리 경로 변경은 커널 SDK `builder.ts`와 간섭/간극 `analysis/assembly-anchors.ts`뿐이라 §1–15의 cad-model·studio 결론은 유지된다. 코드 실행 없음.

### 16.1 커널 `flattenAssembly` DAG 예산 가드 신설 (배치 #23, `8aa66d5`)

- 하위 어셈블리 전개에 상한이 생겼다: 중첩 깊이 기본 64, 전개 리프 기본 50,000(`cad:packages/barocss-cad/src/assembly/builder.ts:301-322`, `FlattenAssemblyOptions`로 조정 가능). 메모이제이션 사전 카운트로 공유 DAG의 지수 전개를 전개 전에 차단하고, 순환 하위 어셈블리 참조는 typed `CadAssemblyError(HIERARCHY)`로 거부한다(같은 파일 countTree).
- 단 두 가지 조용한 열화가 있다: (a) 별칭(alias) 항목이 예산(`max(리프×8, 400,000)`)을 넘으면 이후 별칭 기록을 경고 없이 건너뛴다 — 이름 기반 occurrence 해석이 대형 어셈블리에서 조용히 실패할 수 있는 경로다. (b) 하위 어셈블리 별칭 접두사가 8개로 잘린다. 또 옵션 주석은 리프 기본값을 100,000이라 적었으나 상수는 50,000이라 문서-코드 불일치가 있다(builder.ts:302,308).
- 같은 배치에서 간섭/간극 판정도 손봤다(`analysis/assembly-anchors.ts`: 선분-삼각형 교차 추가, 점-내부 판정을 솔리드 각도 합 기준으로 교체). §6-5의 간섭 거짓 음성 계열(#4328, #4212)과의 관계는 미확인 — 커밋 메시지는 #4483/#4478을 지목한다.
- 이 가드는 커널 SDK `AssemblyLike` 층에만 있다. Studio 문서(cad-model 인스턴스 임베드) 경로는 이 전개를 거치지 않으므로, 대형 중첩 문서의 전개 폭주는 cad-model 쪽에 별도 가드가 있는지 미확인이다(§11 3중 구조의 또 다른 단면).

### 16.2 DesignTablePanel은 레거시 행 편집기 — occurrence 오버라이드 편집 없음 확정 (§15.1 미확인 해소)

- 패널이 다루는 것은 신규 구성 스키마(`configurationTypes.ts` 행·occurrence 오버라이드)가 아니라 레거시 `DesignConfigurationRow`(파라미터 맵 + 피처 억제)다(`studio:ui/designTablePanelModel.ts:1-16`, 패널·모델 전수 grep에서 occurrence/occSuppress 0건). 즉 §9.1·§15.1의 "구성 행 occurrence 억제는 UI 없음"이 확정됐다 — 어셈블리 인스턴스 억제를 사용자가 만들 표면은 여전히 없다.
- 행 상태는 패널 로컬 `useState`이고(`DesignTablePanel.tsx:53`), 초기값만 `doc.configurations` 레거시 맵에서 시드된다(designTablePanelModel.ts seedDesignTableRows). 행 편집·추가·CSV 가져오기는 문서에 되쓰지 않으며, "적용"도 파라미터와 노드 억제만 문서에 물질화한다(`cad:engine/designTables.ts:117-145` applyDesignConfiguration — configurations/designTable 필드 무변경). 따라서 패널에서 만든 구성 행은 CSV로 내보내지 않으면 패널 리셋·문서 재열기 시 사라지는 휘발성 상태다.
- 평가·비교·봉투(envelope) 감사·CSV 왕복은 패널에 완비돼 있어 "변형 평가 도구"로는 동작하나, 상용 CAD의 "구성이 문서에 영속하고 어셈블리 occurrence까지 제어"와는 거리가 있다.

### 16.3 표시 상태 — §15.2 정정: 문서 표시 상태 UI가 실제로 연결돼 있다

- §15.2의 "doc.displayStates를 읽거나 쓰는 UI 코드 확인되지 않음"은 틀렸다. 표시 컨트롤 팝오버 안에 "문서 표시 상태" 절이 있고(`studio:ui/ViewDisplayControls.tsx:544-659`, 저장/활성/삭제/기본 복원), `app/v0524DocumentStates.ts:199-345`의 list/save/activate/remove가 `doc.displayStates`를 직접 읽고 쓴다. S키 바의 localStorage 프리셋(`selectionSetsAndDisplayStates.ts`)과 별개로 두 체계가 공존하는 것은 맞으나, 문서 쪽이 죽은 필드는 아니다.
- 단 캡처 범위가 좁다: occurrence는 최상위 인스턴스의 `hidden`만 기록하고 ghost·불투명도·색은 빠지며, 하위 어셈블리 내부 경로(`sub/part`) occurrence는 캡처되지 않는다(v0524DocumentStates.ts saveNamedDisplayStateOnDoc). 바디는 hidden/color/opacity를 기록한다. 셰이딩 모드는 전용 필드가 아니라 description 문자열에 인코딩해 저장한다(같은 파일 encodeDisplayStateDescription) — 스키마 우회 흔적이다.
- 활성화 시 인스턴스 hidden을 전량 리셋 후 재적용하므로, 표시 상태에 없는 인스턴스는 보이게 된다. 두 체계(S키 프리셋 vs 문서 상태)의 이름·활성 표시가 서로 동기화되는지는 미확인이다.

### 16.4 분해 축 오버라이드는 엔진 전용 — UI·문서 경로 없음 확정 (§15.3 미확인 해소)

- `explodeStepOffsets`(축/거리/단계 오버라이드)와 `explodeTrailLines`(트레일)는 cad-model 테스트(`explode-eco-diff-1540.test.ts`) 외 호출처가 cad·cad-studio 어디에도 없다(전수 grep). Studio 실제 경로는 방사형 `explodeOffsets`뿐이다(`studio:viewport/instancePose.ts:56`). 오버라이드를 담을 문서 필드도 없어(§15.3 explodedViews 규격과도 무연결), 볼트 축 방향 분해는 사용자가 만들 방법이 없다.

### 16.5 판정

- §15 잔여 미확인 3건이 모두 해소됐다: 구성 패널은 레거시·휘발성(occurrence 제어 없음), 표시 상태는 문서 UI 존재하되 캡처 협소+이중 체계, 분해 오버라이드는 미연결 엔진. §15.2의 한 문장은 이 절로 정정한다.
- 패턴은 일관된다: 엔진/스키마 선행, 표면 연결 부분적, 그리고 레거시 표면(디자인 테이블 행, S키 프리셋)이 신규 스키마 옆에 병존. 신규 공백이 아니라 기존 ASM 범위(구성/표시 상태/분해·조립 문서화) 보강 근거다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), cylindrical 거부 사유의 UI 안내 문구(E), 표시 상태 두 체계의 동기화 여부, cad-model 쪽 대형 중첩 전개 가드 유무.

## 17. 표시 상태 동기화·cad-model 중첩 전개 가드 확정 + main 델타 (2026-12-17 01:46 KST 회차, cad `797fbaf` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `c5d40b1`→`797fbaf`(2026-12-17 01:44 KST, 엔진 QA 배치 #25·#26), cad-studio `c08cca6`에서 정지. 어셈블리 경로 변경은 커널 SDK `assembly/builder.ts`·`assembly/contact-sweep.ts` 2파일뿐이라 §1–16의 cad-model·studio 결론은 유지된다. 코드 실행 없음, 정적 분석만.

### 17.1 main 델타 — 커널 SDK 결함 2건 수정 (§6-5 대조)

- **#4395(flatten fixed 강제 전파) 수정**: `flattenAssembly`가 내부 메이트(중첩 포함)를 가진 하위 어셈블리를 `fixed: true`로 장착할 때, 내부 `fixed: false` 가동 파트를 전부 고정으로 만들던 전파를 끊었다(`cad:packages/barocss-cad/src/assembly/builder.ts:401-470` — `hasMechanism`이면 리프 fixed는 자기 값만, 로컬 고정 파트가 없으면 첫 직접 파트 하나만 접지, 자식 하위 어셈블리에는 부모 fixed를 전파하지 않음). 메이트 없는 강체 하위 어셈블리는 기존 전파 유지. 단 `hasInternalMatesDeep`는 메모이제이션·순환 가드 없는 재귀라, 방문 노드마다 부분 트리를 다시 스캔한다 — 순환은 사전 `countTree` 가드가 먼저 거부하지만(§16.1), 공유 DAG에서의 반복 스캔 비용은 미확인이다.
- **#4396(sweepJointContactLimits 충돌 누락) 수정**: 정적 쌍 필터의 표본 포즈가 시작·중간·끝 3점에서 시작·끝+무리수 분수 5점(`1/(3π)`, `1/e`, `0.5`, `1/√2`, `1-1/(5π)`)으로 늘어, 다회전(0–720°)·유리 기어비 운동이 표본에서 우연히 같은 상대 변환으로 접혀 정적 쌍으로 오분류되는 경로를 막았다(`cad:.../assembly/contact-sweep.ts:100-135`). 대가는 솔브 7회로 증가.
- 두 수정 모두 커널 SDK 층이라 Studio 배치 정본(cad-model 순차 솔버, §11) 거동은 바뀌지 않는다. 이슈 종료 여부는 조회하지 않았다(로컬 누적 지시).

### 17.2 표시 상태 두 체계는 동기화되지 않는다 확정 (§16.5 미확인 해소)

- **교차 참조 0건**: S키 프리셋 체계(`selectionSetsAndDisplayStates.ts`)의 소비처는 `StudioStageOverlays.tsx`·`SKeyShortcutBar.tsx`뿐이고, 문서 표시 상태 체계(`v0524DocumentStates.ts`)의 소비처는 `ViewDisplayControls.tsx`·`documentFile.ts`·`ContactStopControl.tsx`·`ExportMenu.tsx`뿐이다(studio 전수 grep). 어느 쪽도 상대 모듈을 import하지 않는다.
- **활성 표시가 따로 논다**: 프리셋 활성 ID는 `StudioStageOverlays.tsx:231`의 컴포넌트 로컬 `useState`로, 문서가 바뀌면 null로 리셋된다(같은 파일 :233-237). 문서 표시 상태의 활성 ID는 `doc.activeDisplayStateId`다(`v0524DocumentStates.ts:201-202`). 한쪽을 적용해도 다른 쪽 활성 마커는 지워지지 않으므로, 화면에 "활성" 표시 상태가 둘 동시에 존재할 수 있다.
- **캡처 범위가 서로 다르다**: 프리셋 저장은 루트 바디의 hidden/ghost/color만 기록하고 인스턴스는 아예 담지 않는다(`StudioStageOverlays.tsx:334-352` `handleSaveDisplayState` — `bodies.map(lookOf)`만, 스키마 `DisplayStatePreset`에도 occurrence 필드 없음 `selectionSetsAndDisplayStates.ts:43-53`). 적용도 바디 look·격리·표시 모드만 바꾼다(같은 파일 :353-379). 반면 문서 표시 상태는 최상위 인스턴스 hidden을 기록한다(§16.3). 즉 어셈블리에서 부품을 숨긴 상태는 S키 프리셋으로 저장·복원할 수 없고, 문서 표시 상태로만 가능하다 — 같은 이름의 기능이 진입점마다 다른 것을 저장한다.
- **프리셋 키는 파일명이다**: localStorage 키가 `barocss.studio.displayStates.v1:` + 정규화한 파일명(소문자화·특수문자 치환, `selectionSetsAndDisplayStates.ts:60-66,234-256`)이라, 같은 파일명의 다른 문서가 프리셋을 공유하고 파일을 이름 바꾸면 프리셋이 고아가 된다. 문서 표시 상태는 파일 안에 들어가므로 이 문제가 없다.

### 17.3 cad-model 중첩 전개 가드 — 검증 상한은 있으나 전개 자체에는 없다 (§16.5 미확인 해소)

- **문서 수 상한 2,048은 있다**: `MAX_ASSEMBLY_DOCUMENTS = 2048`(`cad:packages/barocss-cad-model/src/doc/validateHelpers.ts:6-11`)이 로드 검증(`engine/migrate.ts:239,255` 경유 `textDocumentProblem`/`rectangularPatternDocumentProblem`, `doc/validate.ts:291,434`)과 어셈블리 파일 테이블(`engine/assemblyFile.ts:60,83`)에 걸린다. 단 셈 방식이 객체 동일성(`seen` Set)이라, **메모리에 공유된 같은 문서 객체는 한 번만 세어진다**.
- **전개(flatten)에는 깊이·리프·노드 예산이 없다**: Studio 문서 경로의 전개는 커널 SDK가 아니라 cad-model `engine/flatten.ts:22-57` `flattenPlan`이다. 표시 인스턴스마다 `placedDoc`→`placedBase`→`flattenAssembly`로 재귀하며(`engine/placedDoc.ts:33-43`) 노드를 복사해 이어 붙이고, 파일 전수에 깊이/개수 가드가 없다(grep 0건). §16.1의 DAG 예산 가드(깊이 64·리프 50,000)는 커널 SDK `AssemblyLike` 층 전용이라 이 경로를 보호하지 않는다.
- **그래서 공유 DAG는 검증 상한을 우회한다**: 파트 정의 공유(`assembly/definitions.ts:37-64` — 같은 `doc` 객체를 여러 인스턴스가 참조)로 만든 중첩 구조는 검증에서 공유 문서를 1개로 세지만, 전개는 occurrence마다 노드를 복사하므로 공유 깊이에 지수적으로 커질 수 있다. 파일(JSON)로 저장·재열기하면 공유가 풀려 문서 수가 그대로 세어지므로, 이 우회는 인메모리 구성(라이브러리 배치·스크립트·에이전트 도구로 만든 문서)에서 성립한다. 실제 폭발 규모는 미측정이다.
- 부분 완화는 있다: BOM용 `evaluateTree`는 문서 객체 단위로 평가를 공유하고(`assembly/instances.ts:14-40`), occurrence 이름 해석은 `WeakMap`으로 문서별 전개 계획을 캐시한다(`engine/occurrences.ts:15-24`). 그러나 간섭 검사의 `assemblyPlacedBodies`는 최상위 인스턴스마다 `placedBase`를 새로 전개한다(`team/clearanceMap.ts:86-110`) — 캐시 없는 경로다. 또 `takeCuts` 재귀(`instances.ts:57-65`)에는 방문 가드가 없어 공유 하위 어셈블리를 occurrence마다 다시 걷는다.
- 깊이 자체도 무제한이다: 검증 스택은 반복문이라 깊이 2,048 체인도 통과할 수 있으나, 전개 재귀는 호출 스택을 쓰므로 깊은 체인에서 스택 오버플로가 가능한지는 미확인이다(실행하지 않음).

### 17.4 판정

- §16.5 잔여 미확인 중 코드로 답할 수 있는 2건이 해소됐다: 표시 상태 두 체계는 이름만 같고 저장 범위·활성 표시·영속 위치가 전부 갈라진 비동기 이중 구현이며, cad-model 전개에는 커널 SDK에 생긴 DAG 예산 가드에 대응하는 보호가 없어 인메모리 공유 DAG가 검증 상한(2,048)을 우회한다.
- 패턴은 §15.5·§16.5와 같다: 보호·스키마는 한 층에 먼저 생기고(커널 SDK 가드, 문서 표시 상태), 실제 사용자 경로(cad-model 전개, S키 프리셋)는 뒤처진다. 신규 공백이 아니라 기존 ASM 범위(표시 상태 통합, 대형 어셈블리 성능 예산) 보강 근거다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), cylindrical 거부 사유의 UI 안내 문구(E), 공유 DAG 전개 폭발 실측과 깊은 체인 스택 한계, `hasInternalMatesDeep` 반복 스캔 비용.

## 18. main 델타(배치 #27–29) + 전개 복잡도 정적 확정 (2026-12-17 02:16 KST 회차, cad `3a40d70` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `797fbaf`→`3a40d70`(2026-12-17 02:14 KST, 엔진 QA 배치 #27·#28·#29), cad-studio `c08cca6`에서 정지(델타 없음). 어셈블리 관련 변경은 아래 3파일뿐이라 §1–17 결론은 유지된다. 코드 실행 없음 — 복잡도는 정적 분석으로 확정하고 실측은 미확인으로 남긴다.

### 18.1 델타 — 커널 솔버 입력 가드와 URDF 순환 가드

- **커널 LM 솔버에 메이트 종류·바디 존재 가드 신설**(배치 #28): `solveAssemblyMates3D`가 솔브 전에 메이트 종류가 커널 SDK 10종(coincident-point/plane, concentric, distance, parallel, perpendicular, angle, revolute, prismatic, fixed-transform — cad-model 16종과 별개 체계, §11)인지와 `bodyA/bodyB`가 실재하는 바디인지를 검사한다(`cad:packages/barocss-cad/src/document/assembly-mate-solver.ts:882-914`). 이전에는 미지의 종류·없는 바디가 잔차 계산까지 흘러갈 수 있었다.
- 단 거부는 **전부 아니면 전무**다: 잘못된 메이트가 하나라도 있으면 `hasInvalidInput`으로 모든 컴포넌트 솔브를 건너뛰고(:916,928), 결과는 `maxResidual=Infinity`·`conflicting`에 해당 메이트 ID를 담아 반환한다(:1259-1267). 즉 무관한 컴포넌트의 정상 메이트까지 풀리지 않으며, 거부 사유는 종류 오류인지 바디 부재인지 구분되지 않고 ID만 남는다. Studio 보고 경로(§11.3 손실 브리지)가 이 ID를 사용자에게 어떻게 보여주는지는 미확인이다.
- **URDF 순환 가드는 CAE 층에 생겼다**(배치 #29): `barocss-cad-cae`의 FK와 중력 토크 계산이 방문 집합으로 관절 그래프 순환을 `RangeError`로 거부한다(`cad:packages/barocss-cad-cae/src/analysis/robotics-urdf-ik.ts:351,1294`). §3의 cad-model 로봇 층(`robot/urdf.ts` 내보내기·`urdfCheck.ts` 검증)과는 별도 구현이며, 이번 델타에서 cad-model 쪽 `urdfCheck.ts`는 XML 숫자 엔티티 범위·닫는 태그 가드만 받았다. 같은 URDF를 다루는 층이 최소 둘(cad-model, cad-cae)이라는 §11식 이중 구조가 로봇 층에도 있다.
- 두 가드 모두 커널/CAE 층이라 Studio 배치 정본(cad-model 순차 솔버)의 거동은 바뀌지 않는다. 이슈 종료 여부는 조회하지 않았다(로컬 누적 지시).

### 18.2 `hasInternalMatesDeep`는 §16.1 DAG 예산 가드를 우회한다 (§17.4 미확인 정적 확정)

- 가드 구조 재확인: `countTree`는 메모이제이션으로 공유 DAG를 O(고유 노드)에 세고 깊이 64·전개 리프 50,000을 강제한다(`cad:packages/barocss-cad/src/assembly/builder.ts:326-364`). 전개 `visit`도 방문 예산(기본 200,000)을 센다(같은 파일 visit 진입부).
- 그러나 #4395 수정이 넣은 `hasInternalMatesDeep`는 메모이제이션·예산 없이 매 `visit`마다 부분 트리 전체를 재귀 스캔한다(builder.ts:403-405). `some` 단락은 메이트를 찾았을 때만 유효하고, 메이트가 없는 강체 트리에서는 전개된 부분 트리 전부를 걷는다.
- **우회 경로**: 파트가 없는 빈 하위 어셈블리의 공유 이진 DAG(깊이 30, 고유 노드 31개)는 `countTree`를 리프 0으로 통과하고 깊이도 64 이내지만, 첫 `visit`의 스캔이 전개 기준 2^30회 노드 검사를 수행한다. 방문 예산은 `visit` 호출만 세므로 이 스캔은 예산 검사에 닿기 전에 폭발한다. 리프 상한이 실제로 묶는 경우에도 스캔 총량은 O(깊이 × 전개 노드 수)까지 커진다(매 방문이 자기 부분 트리를 다시 걷는 구조).
- 즉 §16.1의 "전개 전에 차단"은 리프·방문 수에는 성립하지만 메이트 유무 스캔에는 성립하지 않는다. `countTree`와 같은 `AssemblyLike` 키 메모이제이션으로 닫히는 형태이나, 수정 여부는 이 문서 범위 밖이다. 실제 소요 시간은 실행하지 않아 미측정이다.

### 18.3 cad-model 전개는 인스턴스 수에 이차 + 공유 DAG 지수 (§17.3 보강)

- `flattenPlan`은 인스턴스마다 누적 노드 배열 전체를 복사해 이어 붙이고(`cad:packages/barocss-cad-model/src/engine/flatten.ts:50` `nodes = [...nodes, ...]`), 매번 `nextSerial`이 누적 노드 전체를 스캔한다(같은 파일 :49, `doc/ids.ts:14-18`). 파트당 노드 k개·인스턴스 I개면 복사·스캔 총량은 O(k·I²)이다. §10.1의 체인형 솔브 이차 폭증과 별개로, 전개 자체에도 이차 항이 있다.
- 공유 DAG에서는 occurrence마다 `placedDoc`→`placedBase`→`flattenAssembly` 재귀가 공유 문서를 다시 전개한다(`engine/placedDoc.ts:33-43`, flatten.ts:45-50 — 이 경로에 메모이제이션 없음). 검증 상한 2,048은 고유 문서 수 기준이라(§17.3), 고유 문서 12개로 만든 이진 공유 구조(깊이 11)만으로 전개 인스턴스가 2,047개가 되고, 위 이차 복사까지 겹친다. 파일 왕복 시 공유가 풀려 검증에 걸리므로 이 경로는 인메모리 구성(라이브러리 배치·스크립트·에이전트 도구)에서 성립한다(§17.3과 동일 조건).
- 깊이 방향: 검증은 깊이 2,048 체인을 통과시킬 수 있고(§17.3), 전개 재귀는 레벨당 약 4프레임(flattenPlan→placedDoc→placedBase→flattenAssembly)이 쌓인다. 스택 오버플로 임계는 엔진 의존이라 실행 없이 확정하지 않는다(미확인 유지).

### 18.4 판정

- 배치 #27–29의 가드는 커널/CAE 층 입력 방어를 두텁게 했으나, 거부 단위가 전체 솔브이고 사유가 ID뿐인 점, URDF 처리가 두 층에 갈라진 점은 기존 패턴(§11, §15.5)의 반복이다.
- §17.4 잔여 중 코드로 답할 수 있는 2건이 정적으로 확정됐다: `hasInternalMatesDeep` 스캔은 DAG 예산 가드를 우회하는 지수 경로이고, cad-model 전개는 이차 복사 + 공유 DAG 지수 전개가 겹친다. 둘 다 신규 공백이 아니라 기존 ASM 범위(대형 어셈블리 성능 예산·솔버 층 통합) 보강 근거다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), cylindrical 거부 사유의 UI 안내 문구(E), §18.2·18.3 폭발의 실측 소요와 깊은 체인 스택 한계(실행 승인 필요), 커널 솔버 거부 ID의 Studio 표시 방식.

## 19. 메이트 커넥터·프레임 격리 심화 + main 델타 (2026-12-17 02:46 KST 회차, cad `b6e44e5` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `3a40d70`→`b6e44e5`(2026-12-17 02:41 KST, v0.5.35 준비 + 엔진 QA 배치 #30·#31), cad-studio `c08cca6`에서 정지. 어셈블리 경로 변경은 mcp.ts 버전 문자열과 STEP 어셈블리 그래프뿐이라 §1–18 결론은 유지된다. 코드 실행 없음, 정적 분석만.

### 19.1 main 델타 — STEP 어셈블리 그래프 반복 DFS (배치 #31)

- STEP 가져오기 occurrence 그래프의 순환 검사·도달 집합(`cad:packages/barocss-cad/src/io/step-assembly-graph-internal.ts` resolveStepAssemblyGraph)과 내보내기 정의 DAG 검증·서브트리 질량 집계(`cad:.../io/step-assembly.ts` exportStepAssembly)가 재귀 DFS에서 명시 스택 반복 DFS로 바뀌었다. 깊은 중첩 STEP 어셈블리에서 스택 오버플로 없이 순환을 typed 거부하는 방향이다.
- 대조: §17.3·§18.3의 cad-model 문서 전개(flattenPlan 재귀, 깊이 가드 없음)는 이번 델타 범위 밖이라 그대로다. 같은 "깊은 중첩" 보호가 STEP IO 층에만 먼저 생긴 §15.5 패턴의 반복이다.

### 19.2 파트 메이트 커넥터 — 엔진 완비, 그러나 솔버 테이블에 주입되지 않는다

- 스키마: `doc.mateConnectors`(`cad:packages/barocss-cad-model/src/doc/types.ts:90-127`) — 앵커 3종(explicit 좌표 / entity 면·모서리·데이텀 참조 / between 두 엔티티 중간점), offset·turnDeg·flipZ·realignX/Z까지 상용 메이트 커넥터 수준의 표현력을 갖는다.
- 엔진: `assembly/partMateConnectors.ts`(218줄) — 추가/삭제/수정 CRUD(:51-83, typed 거부 `CONNECTOR_INVALID`), 정규직교 프레임 해소(:85-183, 실패 시 `CONNECTOR_UNAVAILABLE`), 면 테이블 주입 `withPartMateConnectorsInFaceTable`(:206-218, `connector:<id>` 평면 면으로 등록). 공개 export도 있다(`assembly.ts:110`).
- **그런데 주입 호출처가 테스트뿐이다**: cad 전 패키지 비테스트 grep에서 `withPartMateConnectorsInFaceTable`·`addPartMateConnector` 호출처 0건, 유일 사용은 `test/mate-connectors-mechanisms-2173.test.ts:40-98`이 수동으로 주입하는 형태다. 실제 솔버 테이블 구성 `tablesFor`(`assembly/faces.ts:518-531`)는 데이텀(`datum:<id>`, :536-546)과 local-only 평면(§19.3)은 주입하면서 메이트 커넥터는 주입하지 않는다. `faceTableOf`(faces.ts:40-56)도 마찬가지다.
- 따라서 문서에 커넥터를 정의하고 메이트 참조를 `connector:<id>`로 걸어도, Studio·채팅 솔브 경로에서는 면을 찾지 못해 메이트가 문제로 보고되는 구조다(코드 경로 기준 확정, 실측은 E 영역). 커넥터를 만들 표면도 없다: Studio 전수 grep에서 `mateConnectors` 0건, 채팅·MCP 도구에도 없음. Studio의 "Mate Connector"는 별개 개념이다 — 호버 면에서 즉석 트라이어드를 만드는 `mateConnectorTriad.ts`와 공급사 부품 삽입 페이로드(`catalog/supplierPartCatalogBridge.ts:319-336`, 기본 ID `mc-origin` 문자열만 담고 문서 커넥터를 만들지 않음).
- 검증도 없다: `doc/validate.ts`·`engine/migrate.ts`에 mateConnectors 검증이 없어, 깨진 앵커 참조는 로드 시 통과하고 해소 시점에만 실패한다. 타임라인 재생에서도 소실된다(§13.1).
- 판정: §2.3 mechanismSolver, §15.3 분해 오버라이드와 같은 "엔진 완비·연결 부재" 계열이며, 특히 tablesFor 한 곳에 주입 한 줄이 빠진 형태라 연결 비용이 가장 낮은 축에 속한다. 상용 기준선의 자동 메이트·스마트 메이트 논의에서 "커넥터가 이미 있다"고 읽으면 안 되는 근거다.

### 19.3 프레임 격리(frameIsolation/publishedElements) — 검증은 강제, 전환·공개 표면은 없음

- 모델: 파트별 `shared|local-only`(types.ts:252,384,446), 경계를 넘는 요소는 `publishedElements`(kind 7종 sketch/plane/datum/body/axis/point/parameter, types.ts:254-271)로 명시 공개해야 한다. 검증기는 `doc/frameIsolation.ts`(919줄), 헬퍼는 `assembly/frameIsolation.ts`(295줄).
- **강제는 실제로 연결돼 있다** (§19.2와 다른 점): 로드 시 `engine/migrate.ts:101-102`, 저장 시 `engine/container.ts:568-569`가 위반을 typed 거부하고, 명령 층도 local-only 파트의 월드 참조를 막는다(`commands/commandRegistry.ts:698,758`). local-only 인스턴스에는 로컬 데이텀 평면 4종이 메이트 대상으로 주입된다(faces.ts:530, frameIsolation.ts:26-31 — 단 `local:zx`와 `local:xz`가 같은 평면 중복이다).
- 무효화 계획도 실사용된다: 정의 편집 시 local-only면 `computeAssemblyInvalidationRadius`로 영향 메이트만 재솔브한다(`assembly/definitions.ts:202-208`). 즉 격리가 성능 최적화(부분 재솔브)의 전제로 쓰이는 구조다.
- 그러나 **전환·공개 표면이 없다**: `setPartFrameIsolation`(definitions.ts:218-)·`publishElement`/`unpublishElement`(frameIsolation.ts:59-77)의 비테스트 호출처가 cad·cad-studio 어디에도 없고(테스트 `local-frame-isolation-3903.test.ts`뿐), Studio grep에서 frameIsolation 자체가 0건이다. 사용자는 파트를 local-only로 만들 수도, 요소를 공개할 수도 없으며, 격리 위반 거부 문구를 만날 경로는 외부에서 만든 문서를 열 때뿐이다.
- 판정: CATIA publication/skeleton(§01 조사)이나 NX WAVE 링크에 대응하는 개념이 엔진에 있으나, 저작 표면 부재로 현재는 "문서 무결성 가드 + 부분 재솔브 전제"로만 동작한다. 신규 공백이 아니라 기존 ASM 범위(인컨텍스트 편집·외부 참조 무결성·대형 어셈블리 성능) 보강 근거다.

### 19.4 판정

- 이번 절의 두 기능은 정반대 연결 상태다: 메이트 커넥터는 저작·주입 모두 미연결(솔버가 못 봄), 프레임 격리는 검증·무효화는 연결됐으나 저작 표면만 부재. 둘 다 "엔진 선행, 표면 후행" 패턴의 변형이며, 갭 분석(F)은 커넥터를 충족으로 세면 안 되고 격리는 부분 충족(가드만)으로 세야 한다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), cylindrical 거부 사유의 UI 안내 문구(E), `connector:` 메이트 실패의 실제 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요).

## 20. 어셈블리 컷·조립 단계 심화 + main 델타 (2026-12-17 03:16 KST 회차, cad `5174584` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `b6e44e5`→`5174584`(2026-12-17 03:15 KST, 엔진 QA 배치 #32–36). 어셈블리 경로 변경 없음(변경 파일 23개 중 어셈블리·메이트·로봇 없음; 물리 힌지 토크·메시 데시메이션 등)이라 §1–19 결론 유지. cad-studio `c08cca6` 정지. 코드 실행 없음, 정적 분석만.

### 20.1 어셈블리 컷(assemblyCuts) — 전 소비자 반영되는 실기능, 단 프로파일·대상 범위 제한

- 모델: `AssemblyCut{id, name?, profile, at, dir, depth, targets, expressions?}`(`cad:packages/barocss-cad-model/src/doc/types.ts:452-459`). 프로파일은 원(`circle{radius}`)과 직사각형(`rectangle{w,d}`) 두 종뿐 — 스케치 프로파일·임의 단면 컷은 없다. 깊이는 mm 또는 `'through'`.
- 적용 방식이 핵심이다: 컷은 문서 소유이고, 대상 인스턴스의 배치 문서에 컷 노드를 주입해 평가하므로(`assembly/cuts.ts:2-5` 헤더, `cutDocOf`/`withCutNodes` cuts.ts:138-150) 같은 정의의 두 occurrence가 서로 다르게 잘릴 수 있고, 뷰포트·도면·STEP·3MF·BOM·간극·분해 어느 소비자도 안 잘린 파트를 받지 않는다고 코드가 명시한다. 도면 스코프 해시에도 컷이 포함된다(`drawing/scope.ts:36`). 즉 표시 전용이 아니라 제조·검사까지 관통하는 실기능이다.
- 범위 제한(v1 명시, cuts.ts:40-47): 최상위 배치 파트만. 베이스 파트, 하위 어셈블리 내부 파트(`sub/part`), 하위 어셈블리 자체는 거부 문구와 함께 차단된다. `cutsOf`도 인스턴스에 하위 인스턴스가 있으면 빈 목록을 반환한다(`engine/assemblyCut.ts:24`). 상용 CAD의 어셈블리 피처(하위 어셈블리 전파·베이스 포함)와 비교하면 여기가 갭이다.
- 검증 연결은 §19.2 메이트 커넥터와 정반대로 완비돼 있다: 로드 시 형상 검증·중복 ID 거부(`engine/migrate.ts:122`, cuts.ts:58-72, 깊이 8까지 하위 문서 재귀), 편집 시 동기 시험 빌드 — 본체를 소멸시키거나 빌드 실패하는 컷은 문서에 들어가기 전에 거부(cuts.ts:86-98, `addAssemblyCut`/`editAssemblyCut` cuts.ts:114-128, typed 거부 `NO_CUT`/`VALUE`), 사후 검사 `assemblyCutProblems`(cuts.ts:152-190)가 removes-nothing/consumes-body/not-made/partial-through/leaves-bought 5종을 부피 대조로 보고하고 팀 검사(`team/assembly.ts:91`)와 채팅 도구(`chat/assembly.ts:412`)가 이를 소비한다.
- 주목할 세부: 구매 요소(키·베어링 등 bought element)는 잘리지 않고 whole로 남으며, 컷이 이를 가로지르면 leaves-bought로 알린다(cuts.ts:180-183, `boughtCrossed`). through 컷은 커널 도구 길이 10,000mm 한계가 있어 그보다 긴 파트는 partial-through로 보고된다(`engine/assemblyCut.ts:14`, cuts.ts:94,176). 대상이 사라진 컷은 파일에 남겨두고 not-made로 보고하는 §19와 같은 보존 정책이다.
- 표면: Studio 편집기 존재(`studio:app/useAssemblyCutEditor.ts`, `ui/AssemblyCutHud.tsx` 71줄, 초안 `app/assemblyCutDraft.ts:14-44` — 기본값 Ø10 원·-Z·through, 미리보기와 적용이 같은 경로), 채팅 도구로 추가/수정/삭제 가능(`chat/assembly.ts:413`). 타임라인 재생에서는 소실된다(§13.1 기존 기록).

### 20.2 조립 단계(assemblySteps) — 표시 전용, 재생은 간격 전환

- 모델: `AssemblyStep{id, name, note?, add, view?, explode?}`(types.ts:461-466). 단계마다 도입 occurrence 목록, 권장 카메라(eye/target/up), 분해 계수(0–2, `MAX_STEP_EXPLODE` steps.ts:15)를 기록한다. 헤더가 명시하듯 표시 전용이다: 배치·메이트·본체·BOM·내보내기를 바꾸지 않고 뷰어 단계 패널만 읽는다(steps.ts:2-6). 실제로 drawing/io 경로에서 assemblySteps 소비처는 0건이다(grep 확인) — 조립 지시서 도면/PDF 출력 경로는 없다.
- 상태 도출은 순수 함수다: `stepStateOf`(steps.ts:158-170)가 installed/active/waiting/unresolved/unassigned를 계산하고, 어느 단계에도 없는 파트는 마지막 단계에서만 나타나며 보고된다. 하위 어셈블리는 통째로 도입하거나 내부 occurrence를 개별 지정할 수 있고(steps.ts:107-117, 131-142), 한 파트는 한 단계에만 속한다(중복 시 로드 거부, steps.ts:80-99, `engine/migrate.ts:124`). 단계에 든 파트를 삭제하려 하면 단계 이름을 지목해 거부한다(steps.ts:119-129).
- 사후 검사 `assemblyStepProblems`(steps.ts:174-)가 missing-part/unlistable-part/unassigned를 보고하고, API(`api/assembly.ts:277`)와 채팅(`chat/assembly.ts:241`, add_step은 사용자 승인 제안형 `chat/groups.ts:91`)이 소비한다. 채팅에는 단계 프레젠테이션 읽기(`chat/assemblyStepPresentation.ts`, digest 고정·stale 거부)도 있다.
- Studio 표면은 갖춰져 있다: `ui/AssemblyStepsPanel.tsx`(351줄, Prev/Next·재생·반복·속도·대기 파트 페이드·카메라 캡처), `app/useAssemblyStepReview.ts`(407줄). 단 재생은 `playbackIntervalMs`(app/assemblySteps.ts:162) 간격으로 단계를 넘기는 전환이며, 부품이 날아 들어오는 삽입 애니메이션(위치 보간)은 확인되지 않았다 — 표시 상태는 숨김/페이드/분해 계수 전환뿐이다(app/assemblySteps.ts:52-77). 상용 조립 애니메이션(부품 이동 경로·궤적)과의 차이가 여기다.

### 20.3 판정

- 컷과 단계는 §19의 두 기능과 달리 엔진·검증·UI·채팅이 모두 연결된 완성 축이다. 갭은 연결 부재가 아니라 범위다: 컷은 프로파일 2종·최상위 파트 한정(베이스·하위 어셈블리 제외), 단계는 표시 전용이라 지시서 출력이 없고 재생에 부품 이동 애니메이션이 없다. F 갭 분석은 컷을 부분 충족(범위 제한 명시), 단계를 부분 충족(출력·애니메이션 부재)으로 세는 것이 맞다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), cylindrical 거부·`connector:` 메이트 실패의 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요), 컷 HUD의 실제 클릭 흐름과 단계 재생 체감(E).

## 21. BOM·간섭/간극 검사 엔진 심화 + main 델타 (2026-12-17 03:46 KST 회차, cad `e14cf44` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `5174584`→`e14cf44`(2026-12-17 03:44 KST, 엔진 QA 배치 #37·#38). 변경 11파일(DXF·CAE·CAM·FEA·시트메탈)에 어셈블리 경로가 없어 §1–20 결론 유지. cad-studio `c08cca6` 정지. 코드 실행 없음, 정적 분석만.

### 21.1 BOM 동일성 판정은 기하가 아니라 문서 텍스트 지문이다

- 그룹화 키는 `shape`(문서 지문)+`material`이다(`cad:packages/barocss-cad-model/src/bom/core.ts:267` `deriveBom`). 지문 `shapeOf`(core.ts:26)는 노드 JSON+파라미터 전체 사전의 문자열이며, 주석이 명시하듯 일반 기하 동등성 검사가 아니다. 따라서 같은 형상을 다른 피처 순서·다른 파라미터 이름으로 만든 두 파트는 별도 행이 되고, 반대로 지문이 같으면 이름이 달라도 한 행으로 합쳐지며 행 이름은 첫 occurrence의 이름을 쓴다.
- 지문에는 어셈블리 컷(core.ts place의 `cutShapeOf` 접합), 물성 오버라이드, 링크 구성(componentId/configurationRowId/parameterOverrides)이 접합돼, 다르게 잘리거나 다른 구성인 occurrence는 별도 행이 된다. 다중 바디 파트는 바디별 유효 재질까지 지문에 들어간다. 하위 어셈블리는 자식 지문+재질+위치/회전까지 같아야 한 행이다 — 즉 같은 하위 어셈블리라도 내부 배치가 다르면 별도 행이다.
- 패턴/미러 파생 occurrence는 BOM이 직접 전개하지 않는다. `bomViewOf`는 `doc.instances`를 그대로 읽고(core.ts:229), 파생 occurrence는 편집 시점에 `expandPatterns`(`assembly/patterns.ts:153`)가 인스턴스 목록에 물질화해 둔 것을 센다. 파일에 패턴 정의만 있고 파생 인스턴스가 낡은 상태로 들어오면 BOM 수량이 그 낡은 목록을 따르는 구조다(로드 시 재전개 여부는 미확인).

### 21.2 BOM 계층·숨김·실패 처리의 비대칭

- 다단계 BOM은 있다: 하위 어셈블리 행 뒤에 자식 행이 level/parent/perParent(부모당 수량)로 붙는다(core.ts:267-294). 총수량 `totalQty`는 최상위 occurrence 수, 총질량은 최상위 행 질량(하위 롤업 포함)+베이스 파트 질량이다(core.ts:318). 구매 요소·플레이트·프레임 멤버는 별도 행 계열로 합쳐지고, 도면 풍선은 BOM 행당 하나씩 연결된다(`drawing/balloons.ts:107`, `drawing/inputs.ts:32-35`). 구매 목록 CSV와 채팅 `output_bom`/`output_purchase_csv`도 같은 생성기를 쓴다(`chat/outputs.ts:75-76`).
- **숨김 처리가 층마다 다르다**: 최상위 인스턴스는 hidden이어도 BOM에 들어가고(core.ts:229에 필터 없음), 하위 어셈블리 내부의 hidden 파트는 빠진다(core.ts:173, 테스트 `bom-nested.test.ts:59`가 "전개가 빼는 대로" 의도임을 명시). 전개(`engine/flatten.ts:41`)와 간섭 검사(§21.3)는 최상위 hidden도 빼므로, 최상위에서 숨긴 부품은 화면·검사에서는 사라지지만 BOM 수량·질량에는 남는다. 상용 CAD의 억제(suppress)와 숨기기(hide) 구분이 없는 현재 모델(§9.1)에서 이 비대칭이 사용자에게 어떻게 보이는지는 미확인(E).
- **평가 실패는 거부로 전파된다**: `bomBodies`(core.ts:106)가 평가 실패 시 `BOM_EVALUATION` typed 거부를 던지고, 패널은 문서 키가 현재와 일치할 때만 결과를 표시하며 오류를 그대로 보여준다(`studio:ui/BomPanel.tsx:37-61`). 낡은 BOM을 조용히 보여주는 경로는 없다 — §6-5의 BOM 개수 불일치·문구 고착 이슈(#659 등)와의 관계는 미확인.

### 21.3 간섭/간극 검사는 두 경로가 공존하고 실패 처리가 정반대다

- **간극 맵 경로**(cad-model): `assemblyPlacedBodies`(`team/clearanceMap.ts:86`)가 베이스+표시된 최상위 인스턴스를 전개해 바디 목록을 만들고, `clearanceMap`(clearanceMap.ts:172)이 x축 정렬 가지치기 후 후보 쌍마다 메시 최소 거리를 정확히 계산한다. 접촉 쌍은 pending으로 남았다가 `fillOverlap`(clearanceMap.ts:250)의 해석적 Boolean 교집합 부피로 touching(≤1e-6mm³)/overlap이 갈리고, 포즈 키가 바뀐 fill은 `applyFill`(clearanceMap.ts:268)이 버린다. 설계상 맞물린 쌍(베어링-축/하우징, 키, O링 압착, 끼워맞춤 쌍)은 `designedSeats`(clearanceMap.ts:126)가 출처를 명시해 간섭에서 제외하되 O링은 압착 허용 부피를 넘으면 다시 overlap으로 승격된다. 상용 기준선의 "의도된 접촉과 간섭의 구분"에 해당하는 완성 축이다.
- 단 이 경로는 **평가 실패를 조용히 건너뛴다**: 베이스·인스턴스 평가가 실패하면 그 바디가 목록에서 빠질 뿐 보고가 없다(clearanceMap.ts:86-110의 `if (r?.ok)`). BOM의 거부 전파(§21.2)와 정반대로, 깨진 파트가 있으면 간섭 검사는 "간섭 없음"으로 보일 수 있다. 또 B-rep이 없는 메시 바디 쌍은 touching/overlap을 구분 못 한다고 refused로 남는다(clearanceMap.ts:172 부근 pair.overlap).
- **리본 간섭 검사 경로**(cad-studio): `checkInterferencePairs`(`studio:app/checkInterference.ts:30`)는 별도 구현이다. 평가된 바디 전 쌍(선택 시 선택 쌍)에 대해 네이티브 경계상자로 분리 증명이 안 되는 쌍마다 intersect 노드를 심은 프로브 문서를 워커로 평가해 교집합 부피를 얻고, 1e-6mm³ 초과를 clash로, 실패 쌍은 failures로 보고한다. 간극 맵의 designed 제외·최소 간극·최근접 면 정보가 이 경로에는 없고, 반대로 이 경로의 실패 보고가 간극 맵에는 없다. 같은 "간섭 검사"가 진입점(리본 vs 간극 패널)마다 다른 판정·다른 보고를 내는 §11식 이중 구조의 검사판이다.
- CLI `check`는 §9.5대로 루트 바디끼리만 봐서 배치 인스턴스 겹침을 놓친다. 즉 간섭 판정 경로가 최소 셋(리본 프로브, 간극 맵, CLI check)이고 각각 범위·실패 처리가 다르다.

### 21.4 판정

- BOM과 간극 맵은 엔진 완성도가 높은 축이다(다단계·perParent·컷/구성별 행 분리·풍선 연결·designed 접촉 제외·포즈 키 기반 stale 폐기). 갭은 기능 부재가 아니라 일관성이다: (a) 동일성이 기하가 아닌 문서 지문이라 같은 형상의 다른 저작이 행을 가르고, (b) 최상위 hidden이 BOM에만 남으며, (c) 간섭 판정이 세 경로로 갈라져 실패 처리(거부/조용한 제외/쌍별 보고)가 서로 다르다.
- F 갭 분석은 BOM을 부분 충족(지문 동일성·숨김 비대칭 명시), 간섭/간극을 부분 충족(경로 삼중화 명시)으로 세는 것이 맞다. 신규 공백이 아니라 기존 ASM 범위(검사·제조, 솔버 층 통합) 보강 근거다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), cylindrical 거부·`connector:` 메이트 실패의 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요), 최상위 hidden 부품의 BOM 잔류가 화면에서 어떻게 보이는지(E), 패턴 파생 인스턴스의 로드 시 재전개 여부.

## 22. 패턴/미러 파생 인스턴스 로드 시 재전개 여부 확정 + main 델타 (2026-12-17 04:16 KST 회차, cad `74a8b1c` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `e14cf44`→`74a8b1c`(2026-12-17 04:07 KST, v0.5.36 준비 + 엔진 QA 배치 #39 필렛). 어셈블리 경로 변경 없음(변경 45파일 중 어셈블리·메이트·로봇 없음; cad-model은 버전 문자열과 trustedCache뿐)이라 §1–21 결론 유지. cad-studio `c08cca6` 정지. 코드 실행 없음, 정적 분석만.

### 22.1 로드는 재전개하지 않는다 — 파생 occurrence는 파일에 물질화돼 그대로 읽힌다 (§21.4 미확인 해소)

- 설계 의도는 헤더에 명시돼 있다: 패턴 정의(`instancePatterns`)가 문서 소유이고 occurrence는 "편집 후마다 시드에서 재생성"되며 BOM·내보내기는 물질화된 인스턴스를 센다(`cad:packages/barocss-cad-model/src/assembly/patterns.ts:1-4`). 즉 파생 인스턴스는 캐시가 아니라 파일에 함께 저장되는 정본의 일부다.
- 로드 경로 `readStudioDocValue`(`engine/migrate.ts:81-294`)는 패턴을 **검증만** 하고 `expandPatterns`를 호출하지 않는다. 검증 범위는 값 범위·ID 중복·occurrence ID 충돌(`assembly/patternCheck.ts:35-48`, migrate.ts:119-121)과 circular-fixed의 저장 occurrence 정확성(개수·ID·회전 일치, patternCheck.ts:51-71)뿐이다. 반환 문서는 저장된 인스턴스 목록 그대로다(migrate.ts:276-294, withIds·구성 행 ID 부여만).
- 따라서 **정의와 파생이 어긋난 파일은 로드를 통과한다**: 예컨대 count를 키웠는데 파생이 모자란 파일, spacing과 파생 위치가 다른 파일(circular-fixed 회전만 예외로 강제), 시드가 사라진 패턴(patternCheck.ts:32가 "expandPatterns에 맡긴다"고 명시하나 로드는 그 전개를 하지 않음). 이 상태에서는 BOM(§21.1, `bom/core.ts:229` 인스턴스 직접 순회)·뷰포트·간섭 검사가 낡은 파생 목록을 그대로 쓴다.
- 재전개는 첫 편집에서 일어난다: cad-model 편집 경로(`assembly/edit.ts:32,36,42` solveDoc, `definitions.ts:71,143,193,261`, `looks.ts:241`)와 Studio 어셈블리 커밋(`studio:apps/cad-studio/src/app/studioAssemblyChanges.ts:23`)이 expandPatterns를 거친다. 즉 낡은 파일은 열람·검사·BOM 단계에서는 조용히 낡은 채로 보이고, 첫 어셈블리 편집 순간 파생이 재생성되며 위치·수량이 갑자기 바뀔 수 있다. 테스트도 이 구조를 전제한다: 재열기 후 `expandPatterns(reopened.doc)`를 수동 호출해 동일성을 확인한다(`test/instance-patterns.test.ts:129,309`).
- 저장 쪽도 대칭이다: `runPreSaveChecks`(`engine/container.ts:557-592`)에 패턴 검사가 없고, 인코딩 후 왕복 검증(readStudioDoc, container.ts:155)이 값 오류만 잡는다. 정의-파생 불일치는 저장도 막지 않는다.

### 22.2 미러는 Studio 커밋에서 재전개 조건에서 빠져 있다

- `expandPatterns`는 패턴과 미러를 함께 재생성한다(patterns.ts:153-180, 시드 없는 패턴/미러는 정의째 제거). 그러나 Studio 커밋의 재전개 조건은 `next.instancePatterns?.length`뿐이라(studioAssemblyChanges.ts:23), **미러만 있고 패턴이 없는 문서**에서는 Studio 인스턴스 커밋(배치·이동·메이트 커밋)이 미러 occurrence를 재생성하지 않는다. cad-model 편집 경로를 거치는 조작(정의 편집·looks 등)은 재전개하므로, 같은 문서라도 조작 경로에 따라 미러가 따라오거나 낡은 자리에 남는다.
- §15.4의 "미러는 엔진 완비, 표면 부재"에 더해, 미러 문서를 외부에서 만들어 열면 Studio 안에서는 미러 동기화가 보장되지 않는다는 뜻이다. 실제 화면 거동은 미확인(E 영역, 미러 저작 표면 자체가 없어 재현은 파일 주입 필요).

### 22.3 판정

- §21.4 잔여 중 패턴 로드 재전개가 확정됐다: **재전개 없음, 물질화 신뢰**. 정상 경로(Studio/cad-model 편집으로만 만든 파일)에서는 정의와 파생이 항상 일치하므로 문제가 없고, 위험은 외부 생성·수동 편집·구버전 파일처럼 정의와 파생이 갈라진 입력에서만 성립한다. 다만 그 경우에도 로드·BOM·검사가 불일치를 알리지 않는다는 점이 상용 기준선(외부 참조 무결성·문서 검증)의 갭이다. circular-fixed만 저장 정확성을 강제하는 비대칭이 그 증거다.
- 신규 공백이 아니라 기존 ASM 범위(문서 무결성·패턴/미러 표면) 보강 근거다. 닫는 방법은 로드 시 재전개 또는 불일치 보고 중 하나이나, 이는 규격 단계의 결정 사항이다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), cylindrical 거부·`connector:` 메이트 실패의 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요), 최상위 hidden 부품의 BOM 잔류 화면 표시(E), 미러만 있는 문서의 Studio 커밋 후 미러 위치(E, 파일 주입 필요).

## 23. 인컨텍스트 편집·공유 정의·리비전 수락 심화 + main 델타 (2026-12-17 04:46 KST 회차, cad `02d4b6d` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `74a8b1c`→`02d4b6d`(2026-12-17 04:35 KST, 엔진 QA 배치 #40·#41). 변경 10파일(브렙 힐링·다이렉트 모델링·IGES 가져오기)에 어셈블리 경로가 없어 §1–22 결론 유지. cad-studio `c08cca6` 정지. 코드 실행 없음, 정적 분석만.

### 23.1 공유 정의 모델 — `part.id`가 동일성, 문서는 occurrence마다 임베드

- 동일성은 파일 참조가 아니라 `PartInstance.part.id` 공유다: 같은 정의를 공유하는 occurrence는 `sharing()`으로 모이고(`cad:packages/barocss-cad-model/src/assembly/definitions.ts:64-65`), 각 occurrence는 정의 문서 전체를 임베드한다(§1). 복제 시 공유를 유지하고, 독립 복사는 `makeIndependent`가 새 `part.id`만 발급한다(definitions.ts:68-73) — 문서 객체는 그 시점 그대로 공유되다 이후 편집에서 갈라진다. Studio 표면은 공유 수 2 이상일 때만 인스펙터에 "독립 복사" 버튼을 보인다(`studio:ui/InstancePanel.tsx:72`, 연결 `ui/InstanceInspector.tsx:121`).
- 리비전은 문자(A→B…Z→AA)·숫자(01→02) 두 체계만 비교 가능하고, 섞이면 비교 불가로 취급한다(definitions.ts:56-61, `util/revision.ts` nextRevision). 파일이 더 새 리비전을 명시하면 그 값을, 아니면 배치된 리비전 다음 값을 대기 리비전으로 쓴다(definitions.ts:118). 즉 리비전은 내용 해시가 아니라 선언·순번 기반이라, 같은 리비전 문자열의 다른 내용이 들어와도 내용 차이만으로 대기열에 오른다(동일 내용이면 거부, definitions.ts:117).

### 23.2 인컨텍스트 편집은 실기능 — 단 맥락은 스냅샷 고스트, 하위 어셈블리 내부 직접 진입 불가

- 진입: 인스턴스 인스펙터 "파트 편집"(`studio:ui/InstanceInspector.tsx:121`)과 좌측 패널·오버레이(`app/controllers/StudioLeftPanel.tsx:259`, `StudioStageOverlays.tsx:1483`). 작업 문서가 인스턴스 정의 문서로 교체되고, 나머지 부품은 편집 파트 좌표계로 변환된 고스트로 그려진다(`studio:app/editInPlace.ts:11-13,86-109`, 합성 `useStudioSessionController.ts:3096`). 맥락 바디는 진입 시점 캐시된 배치 바디의 복사본이라 편집 중 형제 부품 변화가 반영되지 않으며, 선택 대상이 아니다(editInPlace.ts:20 "never picked"). 스케치 스냅용으로 직선 모서리에 nativeLine 표시를 붙이는 처리(snapReady, editInPlace.ts:55-58)는 있어 맥락 모서리 스냅 의도는 보이나, 실제 스냅·참조 투영이 되는지는 미확인(E).
- 진입 가드가 촘촘하다: 하위 어셈블리 내부 파트(`sub/part`)는 거부하고 하위 어셈블리를 통해 편집하라고 안내하며, 실행 중 명령·채팅·가져오기·프로젝트 열기와 동시 진행을 막고, 본인·맥락 바디 계산이 최신이 아니면 시작을 거부한다(editInPlace.ts:111-121, `app/editInPlaceActions.ts:39-57`). 세션 중 파일 열기·링크 검사도 차단된다(editInPlace.ts:157-163 openAccepted/turnMoved).
- 종료는 원자적 1커밋이다: 변경이 있으면 `editDefinition`으로 공유 occurrence 전부에 전파하고 어셈블리 Undo 스택에 세션 전 문서 1단계만 쌓이며, 취소는 변경 시 폐기 확인을 거친다(editInPlace.ts:138-151, editInPlaceActions.ts:73-112). 편집 중 Undo 스택은 파트 문서 기준으로 분리 보관된다(AssemblySaved, editInPlace.ts:16).

### 23.3 `editDefinition` 전파 규칙 — 메이트 재솔브까지, 그러나 리비전은 무조건 상승

- 전파 범위: 패턴 occurrence에서 시작하면 시드가 대표하고, 같은 `part.id` 공유 occurrence 전부가 새 문서를 받으며 위치·조인트·occurrence별 룩은 유지된다(definitions.ts:154-163,188-193). 대기 중 리비전은 편집으로 대체돼 제거된다(definitions.ts:191-193 — 수락이 편집을 조용히 되돌리는 경로 차단). 자기 자신을 포함하는 문서(어셈블리 자체·같은 파트 배치)는 깊이 8까지 검사해 거부한다(definitions.ts:179-180).
- 종료 시 부모 어셈블리 메이트를 자동 재솔브하고 충돌을 `problems`로 반환한다(definitions.ts:202-212). local-only 파트는 무효화 반경 안 메이트만 재솔브한다(§19.3 연결). Studio는 충돌 시 첫 사유만 토스트로 보여준다(editInPlaceActions.ts:92-95) — 전체 목록 표면은 미확인.
- 프로젝트 링크(`./path` source) 파트는 인컨텍스트 편집 시 링크가 끊기고 source가 `<path> (edited)`로 표시된다(definitions.ts:185-186). 이후 원본 파일이 바뀌어도 이 occurrence는 갱신 제안 대상이 아니다(§23.4 링크 검사는 `./` 접두사만 본다). 상용 CAD의 "인컨텍스트 편집 후 외부 파일에 저장"과 달리, 편집 결과가 원본 파트 파일로 되쓰이는 경로는 확인되지 않았다.
- 리비전 상승이 무조건이다: `part`가 있으면 내용 종류와 무관하게 다음 리비전이 된다(definitions.ts:183). 실제로 브리프 노트만 고치는 표면도 `editDefinition`을 경유하므로(`studio:state/instanceBriefNotes.ts:85,96`) 노트 편집이 파트 리비전을 올린다. 링크·패턴 파트는 그 표면에서 제외돼 있어(instanceBriefNotes.ts:53) 링크 절단은 일어나지 않으나, 리비전 의미가 "형상 변경"이 아니라 "정의 문서 변경"임은 규격에 명시할 지점이다.

### 23.4 리비전 대기·수락 — 제안은 자동, 수락은 메이트 재솔브 없음

- 제안 경로 둘: (a) 인스펙터에서 파일 업로드(`studio:ui/InstanceInspector.tsx:162-185`), (b) 프로젝트 링크 파트는 열기·검사 시 파일과 대조해 자동 제안(`studio:storage/linked.ts:28-46`, 호출 `storage/useProject.ts:126-141`). 사라진 링크 파일은 missing으로 보고된다(linked.ts:36). 수락 전까지 배치는 변하지 않고 대기 문서는 `pendingParts`에 영속된다(types.ts:345). 같은 파일 재제안은 건너뛴다(linked.ts:38-39).
- 수락(`acceptRevision`, definitions.ts:124-146)은 공유 occurrence 전부의 문서를 교체하고 패턴을 재전개하지만, **`editDefinition`과 달리 메이트를 재솔브하지 않는다**. Studio 커밋 경로(`commitParts`, `studio:app/studioAssemblyChanges.ts:18-35`)도 패턴 재전개만 하고 솔브하지 않는다. 따라서 새 리비전에서 메이트 앵커 면이 이동하면 occurrence는 옛 위치에 남고, 메이트 위반은 다음 솔브 유발 조작이나 문제 보고에서야 드러나는 구조다(코드 경로 기준 확정, 화면 거동은 E). §9.3의 linkedDesign refresh가 메이트 TopoKey 재타깃+미해결 진단까지 하는 것과 대조적이다 — 같은 "정의 교체"가 경로마다 사후 처리가 다르다.
- 수락·제안 모두 어셈블리 컷 차단(definitions.ts:116,137,143)과 프레임 격리 검증, 프레임 추종 스케치 보호(followedDefinitionProblem, definitions.ts:33-41)를 거치며, 룩이 사라진 occurrence는 버리지 않고 held로 보고한다(definitions.ts:121, InstanceInspector.tsx:187-189). 거부 사유는 토스트로 전달된다.

### 23.5 판정

- 인컨텍스트 편집·공유 정의·독립 복사·리비전 대기/수락은 엔진·UI·Undo·가드가 연결된 완성 축이다. F 갭 분석은 인컨텍스트 편집을 부분 충족으로 세되 제한을 명시해야 한다: 하위 어셈블리 내부 직접 진입 불가, 맥락은 진입 시점 고스트 스냅샷(형제 참조 투영 미확인), 편집 결과가 원본 파트 파일로 되쓰이지 않고 링크가 끊김.
- 일관성 갭 둘: (a) 수락 경로만 메이트 재솔브가 없어 정의 교체 후 위반이 조용히 남을 수 있고, (b) 노트 편집까지 리비전을 올려 리비전 의미가 형상과 어긋난다. 신규 공백이 아니라 기존 ASM 범위(인컨텍스트 편집·외부 참조 무결성) 보강 근거다.
- 에이전트 표면: `editDefinition`의 비테스트 호출처는 채팅 중첩 파라미터 제안(`chat/nestedParameterProposal.ts:47`)뿐이고, 수락·제안·독립 복사를 직접 부르는 MCP/채팅 도구는 확인되지 않았다(§5.2·§9.3의 linkedDesign MCP 도구와 별개 체계). 즉 에이전트는 링크 설계 refresh는 할 수 있어도 공유 정의 리비전 수락은 할 수 없는 비대칭이다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), cylindrical 거부·`connector:` 메이트 실패의 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요), 맥락 고스트 모서리 스냅·참조 투영 실동작(E), 수락 후 메이트 위반의 화면 표시 시점(E), 메이트 충돌 전체 목록 표면 유무.

## 24. main 델타 — grounded cylindrical/universal 인정 + CLI 간섭 게이트 (2026-12-17 05:16 KST 회차, cad `bef4835` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `02d4b6d`→`bef4835`(2026-12-17 05:11 KST). 델타 2커밋 중 어셈블리 관련은 엔진 QA 배치 #42(`df6047f`, grounded cylindrical/universal 조인트 #4411)와 #43(`bef4835`, CLI 어셈블리 간섭 게이트 #4442)이다. cad-studio는 `c08cca6` 정지라 §4 UI 인벤토리와 라이브 Studio의 cad 롤 버전은 그대로다. 코드 실행 없음, 정적 분석만(아래 테스트 인용은 레포 테스트 코드의 주장이며 이 회차에서 실행하지 않았다).

### 24.1 §14.1 정정 — grounded 끝점 cylindrical/universal이 인정된다

- 거부 조건이 "grounded 끝점이 하나라도 있으면"에서 "양 끝점이 모두 world-fixed(베이스 또는 grounded)일 때만"으로 바뀌었다(`cad:packages/barocss-cad-model/src/robot/joints.ts:254-273`). 즉 grounded 인스턴스에 자유 부품을 cylindrical/universal로 건 일반적인 로봇 베이스 구성이 이제 2축 체인(슬라이드+회전 / 2R)으로 분해된다. 양쪽 다 고정된 경우만 `MOTION_UNSUPPORTED`로 남는다.
- 레포 테스트가 이 거동을 고정한다: grounded 베이스 + 자유 자식 cylindrical이 축별 키(`#0` prismatic, `#1` revolute)로 한계·FK까지 동작하고, universal은 더미 링크 1개를 둔 2R 체인이 되며, 양쪽 grounded universal은 여전히 거부된다(`cad:packages/barocss-cad-model/test/engine-qa-batch42-asm08.test.ts:36,88,130`).
- 잔존 거부(§14.1 중 유효한 것): 쌍 단위 한계 설정(축별 키 요구, joints.ts:266,271), 다른 메이트와의 결합(pairMotion의 단독 요구), 닫힌/결합 루프 안의 명시 커넥터(joints.ts:290-293). §6-2 실측(grounded 끝점 cylindrical 불인정)은 엔진 기준으로는 해소됐으나, cad-studio가 아직 구 cad 롤이라 라이브 화면에서 같은 결과가 나오는지는 미확인(E, 롤 후 재확인 필요).

### 24.2 §9.5·§21.3 정정 — CLI `check`가 배치 인스턴스 간섭을 보고 게이트를 닫는다

- `checkDocument`가 솔브된 문서의 배치 솔리드를 재귀 수집해(베이스+인스턴스, 중첩 변환 합성, hidden 제외, `cad:packages/barocss-cad-cli/src/check.ts:399-423`) AABB 사전 필터 후 해석 불리언 교집합 부피를 쌍별로 합산한다(check.ts:434-468). 겹침이 있으면 `assemblyOk=false`에 거부 코드 `ASSEMBLY_INTERFERENCE`(쌍 목록·총 부피 포함)가 붙고 종료 코드가 1이 된다(check.ts:475-495). §9.5의 "배치 인스턴스 겹침을 보지 않고 겹쳐도 게이트 통과"는 해소됐다.
- 프로브 실패 처리가 §21.3의 "조용한 제외"에서 바뀌었다: 외곽 예외는 `interferenceProbeError`로 보고되고 증거 체크가 `NOT_RUN`이 되며, `--strict`에서는 게이트가 닫힌다(check.ts:472,627-635; 테스트 `cad:packages/barocss-cad-cli/test/check-interference-gate-4442.test.ts:56-73`). 비엄격 모드에서는 `NOT_RUN`이어도 게이트가 통과하는 것은 strict 의미론대로다.
- 허용 정책 `allowInterference` 옵션이 생겼으나(check.ts:51) CLI 플래그·MCP 인자로 노출되지 않았다 — `check` 서브커맨드는 `--strict`만 넘기고(cli.ts:346-359), MCP `check`도 `strict`만 넘긴다(mcp.ts:962-971). 즉 의도적 간섭(압입·나사 체결 등 설계상 겹침)이 있는 어셈블리는 CLI/MCP 사용자에게는 끌 수 없는 게이트 실패가 된다. 간극 맵의 designed 접촉 제외(§21.3)에 해당하는 제외 규칙도 이 경로에는 없다.

### 24.3 새 게이트의 정적 한계 (미실측, 코드 경로 기준)

- **곡면 경계 과소평가 가능**: AABB를 B-Rep 정점만으로 계산한다(check.ts:382-398). 정점 사이로 부푸는 곡면(원통·구·필렛)의 실제 극값이 정점 경계 밖에 있으면, 실제로 겹치는 쌍이 사전 필터에서 탈락해 거짓 음성이 될 수 있다. 실측은 미확인(실행 필요).
- **하위 어셈블리 내부 간섭은 보지 않는다**: 중첩 인스턴스의 `partId`가 최상위 인스턴스 ID로 뭉개져(check.ts:420), 같은 하위 어셈블리 자식끼리의 겹침은 동일 partId로 건너뛴다(check.ts:439). 보고 단위도 최상위 인스턴스까지만이다.
- **쌍 단위 실패는 여전히 조용하다**: 불리언 교집합 예외는 부피 0으로 삼켜진다(check.ts:449-457). 외곽 프로브 오류 보고(§24.2)와 달리, 특정 쌍의 계산 실패는 `NOT_RUN`도 경고도 없이 "간섭 없음"으로 읽힌다.
- **이중 경로 잔존**: 루트 평가 바디끼리의 기존 `interference()` 검사(check.ts:346-353, `cad-model:analysis/analysis.ts:125`)가 새 배치 검사와 병행 실행된다. 베이스에 솔리드가 2개 이상이면 베이스-베이스 겹침이 두 경로에서 서로 다른 ID(바디 키 vs `base`)로 중복 보고될 수 있는 구조다(정적 추정, 미실측).
- 어셈블리 컷·구성 억제 상태는 이 검사의 입력에 반영되지 않는다 — 솔브된 문서의 원본 솔리드를 그대로 쓴다(check.ts:399-423에 컷/구성 처리 없음). 컷으로 제거될 겹침도 게이트를 닫을 수 있다(정적 추정).

### 24.4 판정

- 두 델타 모두 기존 ASM 범위(로봇 조인트 인정 규칙, 에이전트 표면 검사 게이트)의 실제 진전이다. F 갭 분석은 (a) grounded cylindrical/universal을 엔진 충족으로 올리되 Studio 롤·화면 미확인을 병기하고, (b) CLI 간섭 게이트를 부분 충족으로 세되 허용 정책 미노출·하위 내부 미검사·곡면 경계 거짓 음성 가능성을 명시하는 것이 맞다.
- 신규 공백이 아니라 기존 항목 보강 근거다. 특히 `allowInterference` 미노출은 "거부 시 코드 있는 오류"는 충족하나 "의도적 간섭의 선언 경로"가 없다는 형태로 기준선에 닿는다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), grounded cylindrical의 라이브 화면 인정 여부(Studio cad 롤 후, E), `connector:` 메이트 실패의 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요), 맥락 고스트 모서리 스냅·참조 투영 실동작(E), 수락 후 메이트 위반의 화면 표시 시점(E), 곡면 AABB 거짓 음성과 베이스 이중 보고 실측(실행 필요).

## 25. STEP 어셈블리 내보내기/가져오기 충실도 심화 + main 델타 (2026-12-17 05:46 KST 회차, cad `aac884b` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `bef4835`→`aac884b`(2026-12-17 05:38 KST, v0.5.37 준비). 델타 3커밋(DXF·시트·와이어하네스·버전)에 어셈블리 경로가 없어 §1–24 결론 유지. cad-studio `c08cca6` 정지. 코드 실행 없음, 정적 분석만.

### 25.1 내보내기 — 계층·공유 정의는 보존, 메이트·색상·PMI는 어셈블리 경로에서 빠진다

- 진입점은 `exportStudioStep`(`cad:packages/barocss-cad-model/src/engine/evaluate.ts:1304`) 하나다. 보이는 최상위 occurrence가 있으면 평탄화하지 않고 정의 DAG+occurrence 배치로 `exportStepAssembly`를 부르고(evaluate.ts:1520-1543), 없으면 단일 파트 `exportStep`로 떨어진다. 즉 베이스 파트만 있는 문서와 어셈블리 문서의 STEP 구조가 다르다.
- 공유 정의 보존이 정교하다: 캐시 키가 `part.id+rev+문서 해시`라(evaluate.ts:1403-1406) 같은 정의는 STEP 정의 하나로 합쳐지고, 같은 `part.id`라도 내용이 다르면 별도 정의가 된다. 어셈블리 컷 occurrence는 `<id>_cut` 별도 정의로 분리돼 컷 형상이 occurrence별로 보존된다(evaluate.ts:1385-1401, §20.1 연결). 구성·링크 해소는 `effectiveInstanceDoc`(evaluate.ts:1403, `engine/placedDoc.ts:26-31`)를 거치므로 선택된 구성 형상이 나간다.
- **메이트는 나가지 않는다**: occurrence 기록은 id·이름·정의·배치 행렬뿐이다(evaluate.ts:1418-1429,1463-1473). 메이트·조인트·자유도·한계는 STEP에 없고, `omitted` 손실 목록(evaluate.ts:1563, `stepProfileLosses` evaluate.ts:1259-1293)에도 메이트 소실이 명시되지 않는다 — 히스토리·파라미터·외형·PMI·데이텀 소실은 알리면서 어셈블리 구속 소실은 알리지 않는 비대칭이다.
- **색상·PMI·데이텀은 단일 파트 경로 전용이다**: `surfaceColour`·flatness PMI·나사 PMI·명명 좌표계는 `exportStep` 분기에만 전달되고(evaluate.ts:1544-1556), 어셈블리 분기에는 없다. 루트 데이텀 내보내기는 occurrence가 있으면 명시 거부된다(evaluate.ts:1489-1491). 따라서 같은 문서라도 인스턴스를 하나 배치하면 루트 바디 색상·나사 PMI가 조용히 빠지는 구조다(손실 목록의 appearance 항목이 일부 알림).
- **숨김 occurrence는 조용히 제외된다**: 최상위·하위 모두 `hidden`이면 건너뛰고(evaluate.ts:1415,1459), `scope` 카운트에도 `omitted`에도 숨김 제외 사실이 남지 않는다. 루트 바디는 `rootScope` 옵션과 `excludedHiddenRootBodies`로 명시되는 것(evaluate.ts:1183-1185,1479)과 대조적이다. §21.2의 BOM 숨김 비대칭과 같은 패턴이 STEP에도 있다 — 숨긴 부품은 BOM에는 남고 STEP에서는 사라지며, 어느 쪽도 사용자에게 알리지 않는다.
- 자기 검증은 옵션이다: `verify:true`일 때만 재가져오기 왕복 검증(`verifyStepRoundTrip`, evaluate.ts:1558-1562)이 돌고 기본값은 꺼짐이다. Studio 호출처(`studio:apps/cad-studio/server/cadCli.ts:49`, `remoteMcpGateway.ts:416`, `src/files/releaseEvidenceBundle.ts:380`)는 verify를 켜지 않는다(grep 확인).

### 25.2 가져오기 — 계층·공유·배치는 복원, 메이트는 없고 파트는 STEP 임베드로 굳는다

- `importStudioStepAssembly`(`cad:packages/barocss-cad-model/src/engine/stepAssembly.ts:95-104`)는 어셈블리 구조가 없으면 null을 반환해 단일 파트 경로로 넘기고, 있으면 정의 DAG를 재귀해 하위 어셈블리 계층·공유 정의(`part.id/rev/source`, stepAssembly.ts:182-186)·occurrence 이름·정확한 강체 배치를 복원한다. 회전은 오일러로 정확 변환되고(stepAssembly.ts:52-63), 단위 스케일은 위치와 형상 양쪽에 적용된다(stepAssembly.ts:152-160,178-180).
- 단, 각 파트 정의는 파라메트릭 문서가 아니라 **STEP 텍스트를 임베드한 import 노드**로 굳는다(stepAssembly.ts:145-160). 즉 외부 STEP 어셈블리를 열면 구조는 편집 가능하지만 파트 형상은 피처 편집이 불가능한 가져오기 솔리드다. 인컨텍스트 편집(§23.2)에 들어가도 import 노드뿐이다.
- 메이트 복원은 없다: 생성되는 인스턴스에 메이트가 붙지 않으므로(stepAssembly.ts:170-188에 mates 없음) 가져온 어셈블리는 전 부품이 자유 배치 상태이고, 위치 고정 여부도 설정되지 않는다. STEP AP242의 구속 정보가 있어도 읽는 경로는 확인되지 않았다(미확인 — 커널 `importStepAssembly`가 구속을 파싱하는지는 이번 회차 범위 밖).
- 이름 위생 처리가 있다: XCAF 내부 라벨(`=>[0:1]` 식)은 걸러 참조 지시자·제품명으로 대체하고(stepAssembly.ts:65-78), occurrence ID의 `/`는 중첩 경로 구분자와 충돌해 `_`로 치환·중복 시 번호를 붙인다(stepAssembly.ts:80-88). 원본 ID가 바뀌는 경우 사용자에게 알리는 경로는 확인되지 않았다.

### 25.3 판정

- STEP 왕복은 "계층·공유 정의·배치·컷 형상"까지는 상용 수준에 가깝고, 갭은 의미 층이다: 메이트 소실 무고지, 어셈블리 경로에서 색상·PMI·데이텀 탈락, 숨김 occurrence 무고지 제외, 가져오기 후 전 부품 자유 배치. F 갭 분석은 STEP 어셈블리 교환을 부분 충족으로 세되 이 네 가지를 명시하는 것이 맞다.
- 신규 공백이 아니라 기존 ASM 범위(검사·제조 교환, 문서 무결성) 보강 근거다. 특히 메이트 소실 무고지는 `omitted` 목록에 한 줄이 없는 문제라 규격에서 "손실 고지 완결성"으로 다룰 지점이다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), grounded cylindrical의 라이브 화면 인정 여부(Studio cad 롤 후, E), `connector:` 메이트 실패의 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요), STEP 내보내기 손실 고지의 화면 표시 여부(E), 커널 STEP 가져오기의 구속 파싱 여부, 곡면 AABB 거짓 음성과 베이스 이중 보고 실측(실행 필요).

## 26. main 델타 — 6-DOF 템플릿 관절 연결 + 로봇 9종 간섭 0 게이트 (2026-12-17 06:16 KST 회차, cad `646ef1d` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `aac884b`→`646ef1d`(2026-12-17 06:03 KST, 엔진 QA 배치 #46). 어셈블리 관련은 ASM-02(#4409) 로봇 샘플 게이트다. cad-studio `c08cca6` 정지. 코드 실행 없음, 정적 분석만(테스트 인용은 레포 테스트 코드의 주장이며 이 회차에서 실행하지 않았다).

### 26.1 §6-1·§14.5(d) 정정 — 6-DOF 템플릿이 실제 메이트 어셈블리가 됐다 (엔진 기준)

- `buildRoboticsArmStudioDoc`(`cad:packages/barocss-cad-model/src/app/roboticsUrdfIkStress.ts:454`)가 정적 바디 7개 대신 인스턴스 6개+베이스 구조로 바뀌었다: 링크별 `PartInstance`를 만들고(:471-487), 관절마다 concentric+coincident 메이트 쌍(`turning`, :488-491)을 6축에 걸며(:501-558), `robot.joints`에 축별 한계·정격을 채워(:559-580) `instances`/`mates`를 문서에 싣는다(:600-601). 즉 §6-1의 "정적 바디 7개, 관절 미연결, 메이트를 직접 걸어야 함"은 엔진 기준 해소됐다.
- Studio 진입점은 그대로다: 템플릿이 같은 함수를 호출한다(`studio:apps/cad-studio/src/app/templates.ts:43`, origin/main `c08cca6`). 단 cad-studio의 cad 롤이 아직 이 커밋 이전 버전이라(§24 기준 v0.5.31 롤, cad는 v0.5.37 준비 이후) **라이브 화면에서 관절 연결 템플릿이 보이는지는 미확인**(E, 롤 후 재확인 필요). §24.1 grounded cylindrical과 같은 "엔진 해소·화면 미확인" 상태다.

### 26.2 로봇 9종 게이트 — 솔브 무결·초기 간섭 0·URDF/MJCF 왕복을 테스트로 고정

- 신규 테스트(`cad:packages/barocss-cad-model/test/robot-samples-asm02-4409.test.ts:68`)가 공식 샘플 8종(`samples/robots/index.json`)과 6-DOF 픽스처를 합쳐 9종 전부에 대해: 메이트 솔브 pending 없음·problems 빈 배열(:44-47), 솔브 후 배치 바디 간섭 쌍 0·총 부피 0(:58-66), 조인트 트리 problems 없음, MJCF 내보내기+재읽기 이슈 없음, URDF 동일(four-bar 제외)을 단언한다. 6-DOF는 추가로 revolute 6축 키·FK 7링크·데모 모션 유효성까지 본다(:102-156).
- 초기 간섭 제거는 형상 수정이 아니라 위상 조정이다: gear-joint는 종동 기어 g2를 반치(180/30=6°) 회전시켜 이가 맞물리게 했고(`scripts/robot-samples.ts:121-126`, 샘플 파일도 재생성), gripper는 우측 핑거를 9° 회전시켰다(robot-samples.ts:111). 즉 기존 샘플의 초기 겹침은 기어 위상 문제였고, 메이트 솔브가 회전을 되돌리지 않으므로(솔브는 메이트 충족만 본다) 이 초기값이 유지되는 구조다.
- four-bar는 URDF 단언에서 제외된다(테스트 :91) — 닫힌 루프는 URDF 트리 모델로 표현 불가라 MJCF만 검증한다. 이는 §14.3 내보내기 거부 체계와 정합적이나, "9종 전부 URDF 유효"로 읽으면 안 된다.

### 26.3 게이트의 정적 한계

- 간섭 검사는 커널 SDK 층 `checkAssemblyInterference`(`@barocss/cad/assembly`)를 쓰며, 경계 상자를 B-Rep 정점만으로 계산한다(테스트 :27-41 `boundsOfBrep`). §24.3에서 지적한 곡면 경계 과소평가(정점 사이로 부푸는 곡면의 거짓 음성) 가능성이 이 게이트에도 그대로 적용된다 — "간섭 0"은 정점 경계 기준이다.
- 검사는 초기 포즈 한 점만 본다. 관절을 움직인 포즈에서의 자기 간섭(스윕)은 이 게이트 범위 밖이며, §14.2의 스윕 검사가 별도로 있다. 샘플 모션 재생 중 간섭은 미확인(E).
- 게이트가 솔브를 직접 호출해 검증하므로, Studio 화면의 "Solve: 거짓 충돌"류 표시 문제(기존 QA 기록)는 이 테스트로 해소가 증명되지 않는다. 화면 표시는 E 영역 재확인이 필요하다.

### 26.4 판정

- ASM-02 범위의 실제 진전이다: F 갭 분석은 공식 로봇 템플릿 항목을 엔진 기준 충족으로 올리되, Studio 롤·라이브 화면 미확인과 four-bar URDF 제외, 정점 경계 기준 간섭 0이라는 조건을 병기하는 것이 맞다. 신규 공백이 아니라 기존 항목 보강 근거다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), grounded cylindrical·6-DOF 관절 템플릿의 라이브 화면 인정 여부(Studio cad 롤 후, E), `connector:` 메이트 실패의 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요), STEP 내보내기 손실 고지의 화면 표시 여부(E), 커널 STEP 가져오기의 구속 파싱 여부, 곡면 AABB 거짓 음성과 베이스 이중 보고 실측(실행 필요), 로봇 샘플 모션 재생 중 자기 간섭(E).

## 27. main 델타 — 커플러 한계 클램핑(#4405)은 커널 전용, STEP 구속 파싱 없음 확정 (2026-12-17 06:46 KST 회차, cad `7b9c840` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `646ef1d`→`7b9c840`(2026-12-17 06:45 KST, v0.5.38 준비, 배치 #47–#48). 어셈블리 관련은 커플러 한계 클램핑(#4405), 접촉 정지 입력 가드(#4270), URDF FK 입력 가드다. cad-studio `c08cca6` 정지. 코드 실행 없음, 정적 분석만(테스트 인용은 레포 테스트 코드의 주장이며 이 회차에서 실행하지 않았다).

### 27.1 커플러 연동 한계 클램핑 — 기어비 보존 클램핑이 커널 SDK에 들어갔다

- 이전에는 `clampLimits`가 관절별 독립 클램핑이라 기어·랙피니언 연동 시 전달비를 조용히 깨뜨릴 수 있었다. 이제 `propagateKinematicCouplers`(`cad:packages/barocss-cad/src/assembly/mechanical-couplers.ts:512`)가 `clampLimits` 옵션을 받아(mechanical-couplers.ts:710-713), 아핀 커플러(gear/rack-pinion/screw/belt-pulley) 연결 요소마다 전 관절 한계를 루트 관절 구간으로 역전파·교집합해(mechanical-couplers.ts:803-830) 전달비를 정확히 보존한 채 가장 빡빡한 한계에서 멈춘다. 한계 원천은 revolute `limitsDeg`/slider `limitsMm`/slot 길이/screw 양쪽 한계의 교집합이다(`kmc_jointLimitOf`, mechanical-couplers.ts:266).
- 양립 불가한 한계(공통 가능 구간 없음)나 충돌 구동에서는 독립 클램핑으로 떨어지되 커플러 잔차와 `conflictingMates`로 보고돼 조용한 ok가 되지 않는다(mechanical-couplers.ts:832-842). 캠 팔로워(비아핀)는 클램핑 후 재평가된다(mechanical-couplers.ts:843-856). 클램핑 전 위반은 `limitViolations`에 남는다.
- 테스트(`cad:packages/barocss-cad/test/assembly-coupler-clamp-limits-4405.test.mjs:13,69,102`)가 기어+랙 체인 전달비 보존, 역방향 기어, 양립 불가 시 `ok:false`/`over-constrained`를 단언한다(미실행 인용).

### 27.2 그러나 Studio·cad-model 표면에서는 도달 불가 — §11.3 손실 브리지의 연장

- `clampLimits`를 켜는 호출처는 커널 내부뿐이다: `solveAssembly` 옵션을 그대로 전달하는 지점(`cad:packages/barocss-cad/src/assembly/solver.ts:857-859`) 외에 cad 전체 소스에서 설정하는 곳이 없고(grep 확인), cad-studio 소스에는 `clampLimits` 자체가 없다.
- Studio 브리지는 커플러 메이트를 아예 변환하지 않는다: `sdkAssemblyBridge.ts`의 변환 분기는 coincident/concentric/cylindrical/distance/ball/universal뿐이고 gear/rack-pinion/screw 분기가 없으며(bridge 전체 grep), 솔브 호출도 옵션 없이 `solveAssembly(asm)`이다(`studio:apps/cad-studio/src/assembly/sdkAssemblyBridge.ts:413`, origin/main `c08cca6`). cad-model 주 솔버(`assembly/mates.ts:331`)는 별도 솔버라 이 경로와 무관하다.
- 판정: #4405는 커널 SDK 기준 해소, 제품 표면 기준 미도달이다. F 갭 분석은 "연동 메커니즘 한계" 항목을 커널 충족·표면 미충족으로 나눠 세는 것이 맞고, §26의 6-DOF 템플릿과 같은 "엔진 해소·화면 미확인/미도달" 패턴이 반복된다. 브리지에 커플러 변환+한계 필드가 생기기 전에는 사용자가 이 거동을 볼 수 없다.

### 27.3 접촉 정지·FK 입력 가드 — 조용한 보정에서 명시 거부로

- `querySweptContact`(`cad:packages/barocss-physics/src/contact-stop.ts:2210`)가 NaN/음수 `clearanceMm`를 0으로 조용히 보정하던 것을 `RangeError` 거부로 바꿨고, `startOffset`/`delta`/`direction`/`requestedDistance` 유한성도 검사한다(contact-stop.ts:2213-2227). cad-model 어댑터(`cad:packages/barocss-cad-model/src/analysis/contactStop.ts:53-59`)는 가드·try 없이 그대로 통과시키므로, 비유한 값이 들어오면 예외가 호출자까지 올라간다. Studio 드래그 경로(`studio:apps/cad-studio/src/assembly/useInstanceGizmo.ts:240-241`)에서 그런 값이 실제로 발생하는지는 미확인(E) — 발생하면 드래그 중 예외로 드러나는 구조다.
- URDF FK(`cad:packages/barocss-cad-cae/src/analysis/robotics-urdf-ik.ts:323` 부근)가 비유한 관절값·영축을 `RangeError`로 거부한다. 로봇 층 입력 위생 보강이며 §14 결론은 유지된다.

### 27.4 §25.3 미확인 해소 — 커널 STEP 가져오기는 구속을 파싱하지 않는다

- 커널 `importStepAssembly`의 반환 타입 `StepAssembly`(`cad:packages/barocss-cad/src/io/step-assembly.ts:66-73`)에는 정의 DAG·occurrence·배치만 있고 메이트/구속 필드가 없다. 그래프 해소(`step-assembly-graph-internal.ts`, 479줄)가 읽는 엔티티는 NEXT_ASSEMBLY_USAGE_OCCURRENCE/MAPPED_ITEM/표현 관계/솔리드 참조뿐이며, io 층 전체에 KINEMATIC 계열 엔티티 처리가 없다(grep 확인). 즉 AP242 파일에 운동학/구속 정보가 있어도 읽지 않고 버려지며, 버렸다는 고지도 없다 — §25.2의 "가져온 어셈블리는 전 부품 자유 배치"가 커널 층에서도 확정이다.

### 27.5 판정

- 이번 델타의 실질은 커널 솔버 품질(연동 한계)과 입력 위생이며, 제품 표면 도달성은 변하지 않았다. 신규 공백이 아니라 기존 ASM 범위(메이트 한계·드래그 솔버·STEP 교환) 보강 근거다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), grounded cylindrical·6-DOF 관절 템플릿의 라이브 화면 인정 여부(Studio cad 롤 후, E), `connector:` 메이트 실패의 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요), STEP 내보내기 손실 고지의 화면 표시 여부(E), 곡면 AABB 거짓 음성과 베이스 이중 보고 실측(실행 필요), 로봇 샘플 모션 재생 중 자기 간섭(E), 접촉 정지 비유한 입력의 Studio 드래그 발생 여부(E).

## 28. main 델타(배치 #49–51) + §24.3 CLI 간섭 게이트 한계 정적 확정 (2026-12-17 07:16 KST 회차, cad `ba4f411` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `7b9c840`→`ba4f411`(2026-12-17 07:16 KST, 엔진 QA 배치 #49–51). 변경 15파일 중 어셈블리 인접은 물리 층 캠 팔로워 MBD뿐이고 메이트·로봇·URDF 경로는 없다. cad-studio `c08cca6` 정지. 코드 실행 없음, 정적 분석만.

### 28.1 델타 — 캠 팔로워 동역학 안정성 가드 (물리 층, 제품 표면 도달성은 §14 그대로)

- `simulateCamFollowerMbd`(`cad:packages/barocss-physics/src/engineering/mbd-solver.ts:479`)가 적분 전에 헤르츠 접촉+스프링+감쇠의 선형화 스펙트럼 반경을 추정해, 명시 RK4 안정 영역을 벗어나면 서브스텝을 자동 세분(상한 `MAX_CAM_AUTO_SUBSTEPS=500_000`, mbd-solver.ts:142)하거나, 상한을 넘으면 NaN으로 발산하는 대신 `RangeError`로 거부한다(mbd-solver.ts:483-528). 적분 중 비유한 상태도 즉시 거부로 바뀐다(mbd-solver.ts:723-727). 캠 리프트 음수 입력도 거부다(mbd-solver.ts:282).
- 판정: §27.3과 같은 "조용한 발산/보정 → 명시 거부" 방향의 모션·동역학 층 보강이다. Studio 메이트 표면과의 연결 상태는 §9.4·§14 결론(미연결) 그대로이며, 이 델타로 달라지지 않는다.

### 28.2 §24.3 곡면 AABB 거짓 음성 — 메커니즘 확정, 커널에 올바른 경계 함수가 이미 있다

- CLI 게이트의 사전 필터 경계 `worldBoundsOf`(`cad:packages/barocss-cad-cli/src/check.ts:382-398`)는 B-Rep **정점만** 변환해 min/max를 잡는다. 정점 사이로 부푸는 곡면(원통 측면·구·필렛·토러스)의 극값은 정점 경계 밖에 있을 수 있고, 사전 필터(check.ts:441-447)는 그 경계로 쌍을 탈락시키므로 실제로 겹치는 쌍이 불리언 검사에 도달하지 못하는 거짓 음성 경로가 코드상 성립한다. 실측(어느 형상에서 얼마나)은 미확인(실행 필요)이나, 경로 존재는 확정이다.
- 커널에는 올바른 경계 계산이 이미 있다: `brepBounds`(`cad:packages/barocss-cad/src/brep/brep-bounds.ts:89`)는 정점에 더해 모서리 곡선의 극값(황금분할 정밀화, brep-bounds.ts:34-43)과 전체 패치 곡면의 극값(brep-bounds.ts:45-66)까지 포함하고, `@barocss/cad/plugin`으로 노출돼 부품 테스트들이 쓴다(예: `barocss-cad-parts/test/r12c-bearing.test.ts:44` 원통 반경 극값 단언). 그러나 check.ts의 import 목록(check.ts:1-11)에 없고, §26.2 로봇 게이트의 `boundsOfBrep`(테스트 로컬 구현)도 정점 전용이다. 즉 "간섭 0"을 주장하는 두 게이트 모두 커널 경계 함수를 우회한 정점 전용 경계를 쓴다.
- 같은 패턴이 간극 맵 경로(§21.3)에도 있는지는 이번 회차 범위 밖이다(미확인). 리본 경로는 메시 경계(`mesh.bounds`)를 쓰므로(§21.3) 테셀레이션 해상도만큼의 과소평가만 남는 별개 문제다.

### 28.3 §24.3 베이스 이중 보고 — 정적으로 해소 (중복 없음), 단 컷·구성 미반영은 확정

- 이중 보고 우려는 성립하지 않는다: 배치 경로는 같은 `partId` 쌍을 건너뛰므로(check.ts:439) 베이스-베이스 겹침은 배치 경로에서 제외되고, 루트 바디 경로(`interference`, check.ts:346-353)가 바디 키 쌍으로 한 번만 보고한다. 베이스-인스턴스 겹침은 배치 경로만 본다. 두 경로는 겹치는 쌍 집합이 없어 같은 겹침이 두 ID로 중복 보고되지 않는다(코드 경로 기준 확정, 실측 불요).
- 대신 §24.3의 컷·구성 미반영이 확정됐다: `collectSolids`(check.ts:399-422)는 `inst.doc`를 그대로 평가하고 `effectiveInstanceDoc`(구성·링크 해소, §25.1)나 `assemblyCuts` 처리가 check.ts 전체에 없다(grep 확인). 따라서 (a) 선택된 구성과 다른 형상으로 검사할 수 있고, (b) 어셈블리 컷으로 제거될 겹침이 게이트를 닫을 수 있으며, (c) 구성 억제로 빠진 부품의 겹침도 게이트를 닫을 수 있다. 숨김 인스턴스는 제외된다(check.ts:415) — §25.1 STEP 숨김 제외와 같은 방향이나 BOM(§21.2 최상위 hidden 잔류)과는 반대다.
- 쌍 단위 불리언 실패의 조용한 0 처리(check.ts:448-457)는 §24.3 그대로다. 외곽 프로브 오류만 보고되고(check.ts:471-473) 쌍 실패는 `NOT_RUN`도 경고도 없다.

### 28.4 판정

- CLI 간섭 게이트는 "배치 인스턴스 겹침을 본다"는 §24.2 진전이 유효하나, 판정 입력이 문서의 유효 상태(구성·컷)와 어긋나고 사전 필터 경계가 곡면을 과소평가한다. F 갭 분석은 부분 충족으로 세되 이 두 가지를 명시하는 것이 맞다. 닫는 방법은 새 기능이 아니라 기존 `brepBounds` 재사용과 `effectiveInstanceDoc` 경유이며, 이는 규격에서 "검사 입력의 유효 상태 일치"로 다룰 지점이다.
- 신규 공백이 아니라 기존 ASM 범위(검사·제조, 에이전트 표면 게이트) 보강 근거다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), grounded cylindrical·6-DOF 관절 템플릿의 라이브 화면 인정 여부(Studio cad 롤 후, E), `connector:` 메이트 실패의 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요), STEP 내보내기 손실 고지의 화면 표시 여부(E), 곡면 AABB 거짓 음성의 실측 규모(실행 필요), 로봇 샘플 모션 재생 중 자기 간섭(E), 접촉 정지 비유한 입력의 Studio 드래그 발생 여부(E), 간극 맵 경로의 경계 과소평가 여부.

## 29. main 델타(배치 #52–53) + §28.2 잔여 확정 — 간극 맵은 현(chord) 오차 보정이 없다 (2026-12-17 07:46 KST 회차, cad `6c181f9` / cad-studio `c08cca6` 정적 조사)

기준 갱신: cad `ba4f411`→`6c181f9`(2026-12-17 07:34 KST, v0.5.39 준비 + 배치 #52 시트메탈·#53 다이렉트 모델링/코테셀레이션). 변경 54파일에 어셈블리·메이트·로봇 경로가 없어 §1–28 결론 유지. cad-studio `c08cca6` 정지. 코드 실행 없음, 정적 분석만(아래 현 깊이 수치는 기하 계산이지 실측이 아니다).

### 29.1 간극 맵의 거리·가지치기는 표시 메시 기준이며 현 오차를 반영하지 않는다

- `prepare`의 경계 상자는 표시 메시 정점만으로 잡고(`cad:packages/barocss-cad-model/src/team/clearanceMap.ts:158-164`), 후보 가지치기는 그 상자를 `near`만큼만 키운다(clearanceMap.ts:174-178). 곡면이 정점 사이로 부푸는 만큼(현 깊이) 실제 표면이 상자 밖에 있을 수 있어, 실제 간극이 `near` 이내인 쌍이 후보에서 빠지는 경로가 코드상 성립한다. §28.2의 CLI 게이트 정점 경계와 같은 부류이나, 이쪽은 경계가 B-Rep 정점이 아니라 테셀레이션 정점이라 오차 상한이 테셀레이션 해상도로 정해진다.
- 후보 쌍의 `minGap`과 상태 판정도 메시 거리 그대로다: `meshClearance`는 두 삼각형 메시 사이 최소 거리의 정확값이고(`cad:packages/barocss-cad/src/mesh/mesh-clearance.ts:1-8,29`), 상태는 `gap === 0`이면 contact/designed, `gap <= near`이면 near, 아니면 clear로 갈린다(clearanceMap.ts:183-187). 해석 Boolean 교집합(`fillOverlap`, clearanceMap.ts:250-259)은 메시가 닿은 쌍에만 pending으로 걸리므로, 현 깊이보다 얕은 실제 겹침은 메시가 교차하지 않아 near/clear로 분류되고 정확한 부피 검사에 도달하지 못한다.
- 규모 감각(계산): `bodyMesh` 기본 품질은 사분원당 8분할(`cad:packages/barocss-cad-model/src/engine/mesh.ts:306`, 원주 32분할)이라 반경 r 원통의 현 깊이는 r(1−cos(π/32))≈0.0048r이다 — r=10mm에서 약 0.05mm, r=100mm에서 약 0.48mm. 두 곡면이 마주 보면 양쪽 현 깊이가 합산될 수 있다. 즉 큰 곡면 부품끼리는 0.1mm급 간극 판정이 메시 오차 안에 들어간다. 실제 평가 경로의 품질 값과 실측 오차는 미확인(실행 필요).

### 29.2 같은 코드베이스의 다른 두 경로는 현 오차를 명시적으로 다룬다 — 간극 맵만 빠져 있다

- 현 깊이 상한 함수 `chordOf`가 이미 있다(`cad:packages/barocss-cad-model/src/chat/references.ts:219`, 해석 곡면은 법선 기반 정확식, 자유형상은 `measureChords` 실측+안전계수, 미측정·무법선은 Infinity로 무한 취급 — references.ts:208-218 주석).
- 팀 어셈블리 게이트는 가지치기 상자를 현 합만큼 키우고, 메시 거리가 현 합 이내면 "메시로 판정 불가"인 `PARTS_TOUCH`로 보고한다(`cad:packages/barocss-cad-model/src/team/assembly.ts:73-82`). 킵아웃 검사는 요구 간극과의 비교를 현 오차 구간에서 `undecided`로 남긴다(references.ts:267-274,296-297).
- 반면 간극 맵은 `chordOf`를 import하지 않고(clearanceMap.ts:1-26 import 목록), `assemblyPlacedBodies`도 자유형상 현 측정을 하지 않는다(clearanceMap.ts:86-118). 간극 맵 테스트 파일들에도 chord 언급이 없다(grep 확인). 즉 "메시 거리 ≠ 표면 거리"를 아는 층이 코드베이스 안에 있는데, 사용자에게 간극 수치를 보여주는 경로(Studio 간극 패널·채팅 `output_clearance`)만 그 보정·불확정 표시 없이 쓴다.
- 완화 요소: Studio 패널은 수치를 "mesh gap"으로 표기하고 Details에 "Gaps are measured from display meshes"라고 밝힌다(`studio:apps/cad-studio/src/viewport/ClearancePanel.tsx` 쌍 목록·Details, origin/main `c08cca6`). 그러나 상태 라벨(near/clear/contact)과 후보 포함 여부는 그 고지와 무관하게 메시 기준으로 확정되며, 채팅 `output_clearance` 요약(`cad:packages/barocss-cad-model/src/chat/outputs.ts:80-82`)에는 메시 기준이라는 고지가 없다.

### 29.3 판정

- §21.3의 간극 맵 완성도 평가는 유지하되, F 갭 분석은 간섭/간극 부분 충족 사유에 "간극 맵의 near/clear/contact 판정과 후보 가지치기가 현 오차 무보정 — 얕은 겹침·근접 쌍을 놓칠 수 있고, 팀 게이트·킵아웃의 undecided 처리가 이 경로에는 없음"을 추가하는 것이 맞다. 닫는 방법은 새 기능이 아니라 기존 `chordOf` 재사용(가지치기 확장 + 현 구간 내 상태의 불확정 표시 또는 Boolean 승격)이며, §28.4의 "검사 입력의 유효 상태 일치"와 같은 일관성 축이다.
- 신규 공백이 아니라 기존 ASM 범위(검사·제조, 에이전트 표면) 보강 근거다.
- 남은 미확인: ASM-QA-801 저장 파일 바이트 무결성(§8.4, E), 솔브 후 포즈의 접촉 초과 여부(§13.2, E), grounded cylindrical·6-DOF 관절 템플릿의 라이브 화면 인정 여부(Studio cad 롤 후, E), `connector:` 메이트 실패의 화면 문구(E), §18.2·18.3 폭발 실측(실행 승인 필요), STEP 내보내기 손실 고지의 화면 표시 여부(E), 곡면 경계·현 오차 거짓 음성의 실측 규모(실행 필요), 로봇 샘플 모션 재생 중 자기 간섭(E), 접촉 정지 비유한 입력의 Studio 드래그 발생 여부(E).
