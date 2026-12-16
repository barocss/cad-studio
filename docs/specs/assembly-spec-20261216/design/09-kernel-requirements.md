# 09. 커널 및 전 층 아키텍처 요구사항 (Kernel & Full-Stack Requirements)

- **작성일**: 2026-12-16
- **코드 기준 커밋**: `barocss/cad@93152b5`, `barocss/cad-studio@15dc82e`
- **근거**: [`06-gap-analysis.md`](./06-gap-analysis.md), [`07-required-tech-features.md`](./07-required-tech-features.md), [`../qa/04-current-state-code.md`](../qa/04-current-state-code.md)
- **용어 기준**: [`../00-glossary.md`](../00-glossary.md)

---

## 1. 커널 계층 요구사항 (`@barocss/cad`)

### 1.1 면·모서리 참조 안정성 (TNP)
- **문제 현황**: 현재 면 ID는 스케치 에지 태그(`side[e3]`)에 의존하며, 어셈블리 컷 후 생성된 면은 메이트 참조 대상에서 제외(`chat/assembly.ts:L552`)된다.
- **요구사항**:
  1. **계층적 `TopoKey` v2**: `[featureId, creationOp, semanticRole(top|bottom|side|cyl|fillet), parentEdgeHash, splitIndex]`의 결정론적 식별자를 모든 B-Rep 위상 요소(Face/Edge/Vertex)에 부착한다.
  2. **3단계 자동 재매칭(Fallback Rematch)**: 정확한 `TopoKey` 불일치 시 ① 동일 `featureId + semanticRole` 매칭 → ② 법선·축 방향 + 중심점 근접도 매칭 → ③ 사용자 재매핑 후보 Top-3 반환. 치수 ±20%·필렛·구멍 변경 벤치마크에서 **유지율 ≥ 95%** 달성(`ASM-BASE-020`).
  3. **어셈블리 컷 위상 승격**: 어셈블리 컷 결과 솔리드에도 동일 `TopoKey` 계보를 전파해 후속 메이트·측정 참조를 허용한다.
  4. **명시적 메이트 커넥터 바인딩**: `PartMateConnector`가 B-Rep 면/축에 결합되어 파트 내부 위상이 변경되더라도 외부 어셈블리는 안정된 커넥터 ID(`mount_a`)만 참조한다.

### 1.2 곡면 접촉·최소 거리·간섭 부피 정확도
- **문제 현황**: `cad#4328`(비축정렬 원통 32각형 근사 오차 1.5 mm), `cad#4212`(공면 높이 겹침 ≤50% `"contact"` 거짓 음성), `cad#4320`(STEP AP242 B-spline 2.1~4.2 mm 이탈), `cad#4390`/`#4387`(불리언 공차·미세 평행이동 비다양체 실패).
- **요구사항**:
  1. **해석 곡면 우선 교차·거리**: 평면·원통·원뿔·구·토러스 쌍은 다각형 테셀레이션 근사가 아닌 **해석적 기하 거리/교차 판별**을 우선 적용하고, NURBS/자유곡면만 BVH+뉴턴 반복 정밀화를 수행한다. 원통 간섭/간극 오차 ≤ `0.01 mm`.
  2. **공면 겹침 판별 수정**: 공면(coplanar) 접촉과 양의 교차 체적(≤50% 높이 겹침 포함)을 내부 샘플링+정밀 3D 불리언 교집합으로 엄격히 분리해 `Clear` / `Contact`(체적 0) / `Intentional`(압입 `≤ threshold` 또는 선언 쌍) / `Collision`(체적 > 0) 4분류 정확도 100% 보장.
  3. **자기 간섭 차단 및 `unchecked` 계약**: 동일 인스턴스/바디 쌍은 브로드페이즈 진입 전 제외하고(`cad-studio#662`), 비수밀 메쉬·열린 쉘(open shell)·실패 바디는 묵시적 통과가 아니라 `unchecked: [{ instanceId, reason }]` 필드로 반드시 분리 보고한다(`ASM-BASE-025`).
  4. **STEP AP242 정밀도**: 어셈블리 구조(`NEXT_ASSEMBLY_USAGE_OCCURRENCE`)·단위·재질·PMI 보존 + B-spline 왕복 엣지 편차 ≤ `0.01 mm`(`cad#4320`).

### 1.3 경량 테셀레이션 LOD & 대형 어셈블리 공간 인덱스
- **요구사항**:
  1. **인스턴스 공유 3단계 LOD**: 동일 파트 정의(`partId`)의 테셀레이션 버퍼를 인스턴스 간 100% 공유(GPU Instanced Buffer)하며 `LOD0`(정밀 편차 0.05 mm, 근거리/선택) / `LOD1`(0.3 mm, 중거리) / `LOD2`(바운딩/저폴리, 원거리·드래그 중)을 자동 전환한다.
  2. **지연 B-Rep 평가(Lazy B-Rep)**: 경량 모드에서는 로드 시 저장된 테셀레이션+메이트 커넥터+질량 캐시만 메모리에 올리고, B-Rep 커널 형상은 인컨텍스트 편집·정밀 간섭·어셈블리 컷 요청 시 해당 파트만 온디맨드 로드한다.
  3. **2단계 BVH 공간 인덱스**: 어셈블리 인스턴스 AABB용 Top-Level BVH(TLAS)와 파트별 면/삼각형용 Bottom-Level BVH(BLAS)를 분리해 인스턴스 이동 시 TLAS만 `O(log N)` 갱신한다. 500-부품 간섭 검사 회귀(`cad#4388`, 1.96s)를 `≤ 500 ms` 이하로 단축한다.
  4. **하드 리미트 제거**: `CadAssemblyV0`의 32-인스턴스·4-파트·깊이 16 하드 리미트(`cad-assembly.ts:L58`)를 폐지하고 동적 상한(기본 20,000 오커런스 가드, 설정 가능)으로 전환한다.

---

## 2. 문서 모델 계층 요구사항 (`@barocss/cad-model`)

### 2.1 아키텍처 결정 (ADR): 단일 파일(`.bcad`) vs 다중 파일 전략
- **결정**: **하이브리드 모델(기본 단일 `.bcad` 컨테이너 + 선택적 외부 링크 `.bcad` + 양방향 분할/패키징)**을 공식 아키텍처로 채택한다(Onshape 문서 탭 + SolidCraft `.sc`/`.scprt`/`.scasm` 혼합 전략).
- **근거**:
  - 웹 브라우저·AI 에이전트·Git 협업에서는 **단일 `.bcad` 파일** 안에 다중 탭(`parts[]`, `assemblies[]`, `drawings[]`)이 공존해야 파일 경로 깨짐 없이 즉각 공유·실행·버전 관리가 가능하다.
  - 반면 표준 라이브러리·팀 공용 서브어셈블리·대형 프로젝트에서는 외부 `.bcad`를 **`doc.linkedDesigns`**로 참조하고 리비전 해시로 고정(pin)할 수 있어야 한다.
  - 필요 시 `extractPartToFile` / `packageToSingleBcad` 명령으로 단일↔다중 파일 무손실 전환을 지원한다(`ASM-BASE-007`).

### 2.2 멀티탭 독립 어셈블리 및 통합 스키마 정리
1. **독립 어셈블리 컨테이너**: `StudioDoc`을 단일 `instances`/`mates` 평탄 구조에서 `tabs: { parts: PartDoc[], assemblies: AssemblyDoc[], drawings: DrawingDoc[] }`로 확장(하위 호환 마이그레이션 포함)하여 `+ → A 어셈블리` 추가 시 독립된 빈 어셈블리가 생성되고 동일 문서의 `P 파트` 탭을 즉시 인스턴스화할 수 있게 한다(`ASM-BASE-001`).
2. **이중 레거시 필드 통합(Dead-wire 제거)**:
   - `pendingParts` → `linkedDesigns`로 통합(리비전 해시, 갱신 상태, `breakLink`, `relink`).
   - `configurations`(레거시 딕셔너리) → `designTable`로 통합(인스턴스 억제, 구성 선택, 메이트 치수/각도 컬럼 지원).
   - 휘발성 `explodeStore` → `doc.explodedViews[]`로 통합; 런타임 포즈 → `doc.assemblyPositions[]`(Named Positions)로 통합.
   - `doc.instanceMirrors`, `doc.mateConnectors`, `doc.publishedElements`, `doc.contactSets`를 Studio와 CLI 양쪽에서 단일 소스로 소비.
3. **계층 슬래시 경로 & 부품 대체**:
   - 중첩 하위 어셈블리의 모든 오커런스를 `"SubAsm:1/Arm:2/Pin:1"` 경로 문자열로 유일 식별·주소 지정한다(`ASM-BASE-039`).
   - `replaceInstance(path, newPartRef)` 연산이 커넥터 이름 → `TopoKey` 순으로 기존 메이트를 자동 재바인딩하고 실패 목록을 구조화 반환한다(`ASM-BASE-021`).
4. **비파괴 억제(Suppress) 전파 규칙**: 인스턴스 억제 시 해당 인스턴스에 걸린 메이트는 오류 없이 자동 비활성화되고, BOM 수량·총질량·간섭 계산에서 일관되게 제외된다(`ASM-BASE-022`).

---

## 3. 솔버 및 기구·동역학 계층 요구사항

### 3.1 3분 솔버 통합 아키텍처 (`UnifiedAssemblySolver`)
현재 분열된 3개 솔버(`@barocss/cad` SE(3) LM · `cad-model/mates.ts` DAG · `cad-model/mechanismSolver.ts` 폐루프 LM)와 결함 브리지(`sdkAssemblyBridge.ts`)를 아래와 같이 **단일 2-스테이지 하이브리드 파이프라인**으로 통합한다:

```mermaid
flowchart TD
    DOC["StudioDoc / AssemblyDoc (단일 진실 원천)"] --> IR["UnifiedAssemblyGraph (BASE='base' 통일, 16+ 메이트 무손실)"]
    IR --> PART["연결 컴포넌트 분할 + 변경 서브그래프 추출"]
    PART --> TREE{"폐루프(Cycle) 유무?"}
    TREE -- "비순환 트리 (DAG)" --> ANALYTIC["Stage 1: 해석적 위상 정렬 배치 (<1 ms)"]
    TREE -- "폐루프 / 복합 커플러" --> LM["Stage 2: 감쇠 SE(3) LM + SO(3) 지수사상 (mechanismSolver 통합)"]
    ANALYTIC --> DIAG["DOF 야코비안 분석 + IIS 충돌/중복 분리 + Typed Error"]
    LM --> DIAG
    DIAG --> OUT["단일 SolvedAssemblyState → 뷰포트 · JOINTS · BOM · 간섭 · MCP 공유"]
```

### 3.2 수치 안정성·DOF·진단 규격
1. **폐루프 & 특이점 방어**:
   - `mates.ts`의 `LOOP_REASON = 'It closes a loop'` 거부를 제거하고 폐루프 컴포넌트만 자동으로 Stage 2 SE(3) LM으로 라우팅한다.
   - 둔각(90°~180°) 정렬 시 쿼터니언 부호 정렬 + 2단계 회전 초기화로 플래토 고착을 방지하고, 0° 각도 메이트는 외적 기반 보조 잔차로 야코비안 소멸을 해소한다(`cad#4327`).
   - 입력 포즈·법선·거리의 `NaN`/`Infinity`/영벡터를 진입부에서 즉시 차단해 typed `INVALID_GEOMETRY_INPUT` 거부 코드를 반환한다(`cad#4215`, `#4275`, `#4270`).
2. **확장 가능한 DOF 분석 & IIS 진단**:
   - `MAX_EXACT_QR_UNKNOWNS = 120` 전역 제한을 **연결 컴포넌트별 희소(Sparse) QR/SVD 분해**로 대체해 1,000-부품 어셈블리에서도 정확한 컴포넌트별 DOF를 산출한다.
   - 솔버 출력은 `status: 'fully-constrained' | 'under-constrained' | 'over-constrained' | 'conflicting'`, 인스턴스별 `freedom: { slides, turns, axes }`, **중복 구속(`redundantMateIds`)**과 **모순 구속 최소 부분집합(`conflictingSubsets: [{ mateIds, residualMm, residualDeg, suggestedFixes }]`)**을 분리 반환한다.
3. **유연 하위 어셈블리 & 로봇 조인트 정합**:
   - `flattenAssembly`가 `fixed: true` 상위 마운트 시 내부 `fixed: false` 부품을 강제 고정하는 버그(`cad#4395`)를 수정하고, 2단계 이상 중첩 유연 하위 어셈블리를 지원한다.
   - `robot/joints.ts`에서 끝단 인스턴스가 `grounded: true`일 때 단독 `cylindrical`/`universal` 메이트를 `MOTION_UNSUPPORTED`로 거부하는 조건(`joints.ts:L264-L270`)을 수정해, `grounded` 인스턴스도 `BASE`와 동일하게 2축/유니버설 분해를 허용한다.
4. **접촉·충돌·동역학**:
   - 드래그 `Contact Stop`과 모션 스윕이 모두 `doc.contactSets`(`all` / `selected-pairs`)를 읽도록 통합하고, `sweepJointContactLimits`는 3점 고정 샘플링을 **적응형 시간/각도 서브디비전 + 보수적 스윕 경계**로 교체한다(`cad#4396`).
   - 캠-팔로워 등 고강성 MBD는 RK4 발산(`cad#4277`)을 막는 **암묵적 적분기(BDF2/Implicit Euler)** + 음수 리프트 가드로 교체한다.

---

## 4. 에이전트 표면 요구사항 (`@barocss/cad-cli`, MCP, `@barocss/cad-react`)

### 4.1 단일 커맨드 레지스트리 기반 MCP/CLI 완결성
- **원칙**: Studio AI Chat(37개), 외부 MCP(`mcp.ts`), CLI(`cli.ts`), Studio 라이브 브리지(`useMcpLiveBridge.ts`)가 **모두 동일한 `CadCommandRegistry`**를 호출하도록 통합한다.
- **필수 노출 어셈블리·로봇 커맨드군 (P0)**:
  - 구조/배치: `assembly.get` (`summary`, `dof_free_only` 필터), `assembly.add_part`, `assembly.place_instance`, `assembly.move_instance`, `assembly.delete_instance`, `assembly.set_grounded`, `assembly.set_rigidity`, `assembly.pattern`, `assembly.mirror`, `assembly.replace_instance`
  - 메이트/커넥터: `mate.add` (전 16종 + 커넥터/슬래시 경로), `mate.edit`, `mate.delete`, `mate.list`, `mate.lock`, `mate_connector.create`
  - 조인트/모션/로봇: `robot.get_joints`, `robot.set_joint_limits`, `robot.set_frames`, `robot.fk`, `robot.ik` (`joint.reach`), `robot.set_pose`, `robot.check_path`, `robot.workspace`, `robot.export` (`urdf|mjcf|sdf|usd`), `robot.import` (`urdf|mjcf`)
  - 검사/제조: `inspect.interference`, `inspect.clearance` (`unchecked` 명시), `assembly.bom` (`top|indented|parts`), `assembly.explode`, `assembly.cut`, `assembly.step_add`, `export.step_ap242`
  - 트랜잭션: 원자적 `batch`(중간 실패 시 전체 롤백 + 실패 인덱스·코드 반환)

### 4.2 표준 거부(Refusal) 코드 체계
모든 어셈블리·솔버·에이전트 API는 `CliRefusal` 형식을 준수하며 아래 표준 코드를 반환한다:
- `ASM_OVERCONSTRAINED_CONFLICT` (모순 메이트 IIS + 정량 오차 + `suggestedFixes`)
- `ASM_OVERCONSTRAINED_REDUNDANT` (중복 메이트 ID 목록)
- `ASM_INCOMPATIBLE_GEOMETRY` (기대 기하 유형 vs 실제 유형 + 해결 힌트)
- `ASM_MISSING_PREREQUISITE_JOINT` (`gear`/`rack-pinion`/`slot` 선행 조인트 안내)
- `ASM_PATH_NOT_FOUND` / `ASM_PATH_AMBIGUOUS` (슬래시 경로 오류 + 근접 후보)
- `ASM_INVALID_GEOMETRY_INPUT` (NaN/Infinity/영벡터 차단)
- `ASM_REFERENCE_BROKEN_TNP` (깨진 `TopoKey` + 후보 면 Top-3)
- `ROBOT_MOTION_UNSUPPORTED` / `ROBOT_LIMITS_BAD` / `ROBOT_INERTIA_INVALID`

### 4.3 선언적 Code-CAD 어셈블리 DSL (P2)
- `@barocss/cad-react`에 `<Assembly>`, `<Instance path grounded rigidity>`, `<MateConnector name anchor>`, `<Mate type a b offset limits>`, `<Joint name limits>` 컴포넌트를 추가하고, `.bcad`와 양방향 무손실 직렬화를 지원한다(`ASM-BASE-041`).

---

## 5. 단계별 성능 예산 및 측정 방법

| 지표 | 10 인스턴스 (소형) | 100 인스턴스 (중형) | 1,000 인스턴스 (대형·경량) | 측정 방법 (재현 하네스) |
|---|---:|---:|---:|---|
| **문서 초기 로드** (파싱→첫 프레임) | **≤ 300 ms** | **≤ 1.5 s** | **≤ 5.0 s** | 표준 픽스처(`bench-10/100/1000.bcad`) 콜드 스타트 5회 p95 (`performance.now()`) |
| **단일 메이트 추가/편집 해석** | **≤ 10 ms** | **≤ 50 ms** | **≤ 250 ms** (서브그래프 증분) | Headless Node(`@barocss/cad-model`) 20회 반복 p95 |
| **3D 드래그 솔버 + 렌더** | **≥ 60 fps** (≤ 16.7 ms) | **≥ 45 fps** (≤ 22 ms) | **≥ 30 fps** (뷰포트 회전·선택) | 로컬 `cad-studio` GPU 모드 5초 연속 포인터 드래그 `requestAnimationFrame` p95 |
| **광역 간섭/틈새 검사** | **≤ 100 ms** | **≤ 500 ms** | **≤ 2.0 s** (워커 비차단) | BVH + 해석 곡면 검사 5회 p95 (`stress-gate.mjs` CI 게이트 연동) |
| **BOM 집계 (다단계)** | **≤ 20 ms** | **≤ 100 ms** | **≤ 400 ms** | 단일 BOM 엔진 `indented` 모드 p95 |
| **브라우저 JS+GPU 메모리** | ≤ 250 MB | ≤ 600 MB | ≤ 1.5 GB (인스턴싱 공유) | Chromium `--enable-precise-memory-info` 힙 + WebGPU 버퍼 계측 |


## 통합 병합 부록 (자체 조사, 2026-12-16 승인 반영)

> ID 주의(D-1): 자체 조사의 ASM-BASE ID는 기준선과 의미가 달라 그대로 쓰지 않는다. 신규 항목만 ASM-BASE-046~055로 재번호했다.

추가 요구: 성능 예산에 의존 깊이 명시(별형 500개 28.5ms vs 체인형 500개 736ms 실측), 솔버 상태 원인별 분류, 링크 객체화·재연결, sdkAssemblyBridge 손실 변환 제거(베이스 메이트 보존, 메이트 7종 소실 해소).
