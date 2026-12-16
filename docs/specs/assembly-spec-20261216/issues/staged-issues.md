# Staged GitHub Issues 초안 (`[ASM]` 시리즈 — 등록 금지, 승인 대기 초안)

- **작성일**: 2026-12-16
- **중요 고지**: 본 문서는 **GitHub 이슈 전환용 초안 전용**입니다. 사용자 승인 전까지 `barocss/cad` 및 `barocss/cad-studio`에 어떠한 이슈·댓글·PR도 생성하지 않습니다.
- **중복 확인 기준**: `2026-12-16` 시점 읽기 전용 `gh issue list --state open --limit 200` 조회(`barocss/cad` 155건, `barocss/cad-studio` 167건) 대조 완료.
- **근거 문서**: [`06-gap-analysis.md`](../design/06-gap-analysis.md), [`07-required-tech-features.md`](../design/07-required-tech-features.md), [`08-ui-canvas-spec.md`](../design/08-ui-canvas-spec.md), [`09-kernel-requirements.md`](../design/09-kernel-requirements.md)

---

## 이슈 초안 총괄표 (총 16건: P0 10건 · P1 4건 · P2 2건)

| Draft ID | 제목 | 우선순위 | 규모 | Wave | 추정 레포 | 기존 오픈 이슈 중복/연관 확인 |
|---|---|:---:|:---:|:---:|---|---|
| `ASM-01` | `[ASM] 3분 어셈블리 솔버 단일화 및 sdkAssemblyBridge 'root'/'base' 매핑 결함 수정` | **P0** | L | W0 | `cad` + `cad-studio` | **신규** (근본 통합; `cad#4395` 연관) |
| `ASM-02` | `[ASM] 공식 로봇·기구 템플릿 9종 정상화 (6-DOF 정적 바디·간섭 4건·변환 시 바디 28폭증 수정)` | **P0** | S | W0 | `cad` + `cad-studio` | **신규** (중복 없음) |
| `ASM-03` | `[ASM] 어셈블리 리본 1급 CTA(부품 삽입·메이트) 재편 및 상호 배타 단일 우측 패널 도입` | **P0** | M | W0 | `cad-studio` | **확장/통합**: `cad-studio#620` (부품 삽입 무반응), `#84` |
| `ASM-04` | `[ASM] 단일 BOM 엔진 통합, B 변수·BOM 탭 연결 및 간섭/간극 패널 분리` | **P0** | M | W0 | `cad-studio` | **기존 이슈 통합 해결**: `cad-studio#589`, `#659`, `#662`, `#663` |
| `ASM-05` | `[ASM] 어셈블리 워크스페이스 한국어 100% 현지화·용어 통일 및 오류 토스트 수명 관리` | **P0** | S | W0 | `cad-studio` | **신규** (유사 타 워크스페이스 `#694`, `#695`와 별개 어셈블리 전수) |
| `ASM-06` | `[ASM] 폐루프 메커니즘 솔버 라이브 연결, 둔각/0°/NaN 수치 수정 및 구조화 IIS 과구속 진단` | **P0** | M | W1 | `cad` | **기존 이슈 통합**: `cad#4327`, `#4215`, `#4275`, `#4270` |
| `ASM-07` | `[ASM] 3D 호버 메이트 커넥터 UX(≤3클릭), 실시간 DOF 글리프, 원클릭 과구속 해결 및 Capture/Revert` | **P0** | L | W1 | `cad-studio` | **기존 이슈 포함**: `cad-studio#722` (2단계 3D 클릭 불가), `#260` |
| `ASM-08` | `[ASM] 멀티탭 독립 어셈블리 문서 모델, 인컨텍스트 설계 리본 자동 전환 및 조인트 한계 UI 편집기` | **P0** | M | W1 | `cad` + `cad-studio` | **신규** (`grounded` `cylindrical` `MOTION_UNSUPPORTED` 수정 포함) |
| `ASM-09` | `[ASM] 외부 MCP·CLI 어셈블리·로봇 전 생애주기 완결 및 표준 거부 코드 체계` | **P0** | M | W1 | `cad` | **확장/통합**: `cad#3718` (로봇 MCP 노출), `#2168` (슬래시 경로) |
| `ASM-10` | `[ASM] 정밀 간섭/간극 해석 곡면 판별, BVH 2단계 가속(500-부품 회귀 해소) 및 Contact Sets 실연동` | **P0** | M | W1 | `cad` + `cad-studio` | **기존 이슈 통합**: `cad#4388`, `#4328`, `#4212`, `#4396`, `cad-studio#286` |
| `ASM-11` | `[ASM] 참조 안정성(TNP) v2(≥95% 유지율), 어셈블리 컷 위상 승격 및 깨진 참조 재매핑 UI` | **P1** | L | W2 | `cad` + `cad-studio` | **신규** (`cad#3451` 선행 기반) |
| `ASM-12` | `[ASM] 미연결 모델 스키마 6종 UI 배선 (2단 하위 어셈블리·설계 테이블·Linked Design·미러·명시 커넥터·부품 대체)` | **P1** | M | W2 | `cad` + `cad-studio` | **연관**: `cad#4395` (fixed 서브어셈블리), `cad-studio#286`, `#84` |
| `ASM-13` | `[ASM] 자동 반복 배치(Replicate/Smart Fasteners), 저장형 분해 뷰/Named Positions 및 도면 BOM·풍선 복구` | **P1** | M | W2 | `cad-studio` + `cad` | **기존 이슈 포함**: `cad-studio#592`, `#656`, `#725`, `#654`, `#644` |
| `ASM-14` | `[ASM] URDF/MJCF 양방향 임포트·액추에이터 익스포트 및 STEP AP242 B-Spline 왕복 정밀도 복구` | **P1** | M | W2 | `cad` | **기존 이슈 통합**: `cad#3717`, `#3720`, `#3459`, `#4320` |
| `ASM-15` | `[ASM] 대형 어셈블리 경량 모드(LOD/GPU 인스탠싱/증분 솔버), 성능 패널 및 단일↔다중 파일 분할` | **P2** | L | W3 | `cad` + `cad-studio` | **신규** (`ASM-BASE-007`, `042` 1,000-인스턴스 예산 달성) |
| `ASM-16` | `[ASM] 선언적 Code-CAD 어셈블리 DSL(@barocss/cad-react), 인컨텍스트 투영, 조립 매뉴얼 및 고강성 동역학` | **P2** | L | W3 | `cad` + `cad-studio` | **기존 이슈 연관**: `cad#3451`, `#3754`, `#3466`, `#4277`, `#3706` |

---

## 상세 이슈 초안

### [ASM-01] `[ASM] 3분 어셈블리 솔버 단일화 및 sdkAssemblyBridge 'root'/'base' 매핑 결함 수정`
- **우선순위 / 규모 / 레포**: **P0** / **L** / `barocss/cad` + `barocss/cad-studio`
- **의존 관계**: 없음 (Wave 0 최우선 루트)
- **중복 확인**: `barocss/cad`, `barocss/cad-studio` 오픈 이슈 내 직접 중복 없음 (`cad#4395` 유연/고정 서브어셈블리 결함과 밀접 연관).
- **배경**: 현재 어셈블리 솔버가 `@barocss/cad`(13종 SE(3) LM), `@barocss/cad-model/mates.ts`(16종 DAG), `mechanismSolver.ts`(미연결) 3곳으로 분열되어 있고, `cad-studio/src/assembly/sdkAssemblyBridge.ts:L203-L275`가 `'root'`만 체크해 `'base'` 메이트를 탈락시키며 16종 중 8종만 번역한다. 그 결과 공식 로봇 템플릿 8종 전부에서 `JOINTS`는 정상인데 `어셈블리 솔버 · BOM`이 `Solve: conflicting · 11 DOF` 등 거짓 경보를 표시한다(`05-full-qa-report.md` DEFECT-01).
- **요구사항** (`ASM-BASE-003`, `010`, `TECH-01`):
  - `UnifiedAssemblyGraph` 단일 IR을 정의해 `BASE = 'base'`와 16종 `MateKind` 전부를 무손실 변환.
  - `sdkAssemblyBridge.ts`의 이중 평가·축약 매핑 제거 및 단일 `SolvedAssemblyState`를 뷰포트·`JOINTS`·`BOM`·간섭이 공유.
- **수용 기준**:
  - [ ] 8종 로봇 템플릿(`2R`, `SCARA`, `6R`, `Cartesian`, `Pan-tilt`, `Gripper`, `Four-bar`, `Gear-joint`) 전부 `Solve` 상태와 `JOINTS` DOF가 100% 일치.
  - [ ] 16종 메이트 생성·편집 시 누락/축약 번역 0건.

### [ASM-02] `[ASM] 공식 로봇·기구 템플릿 9종 정상화 (6-DOF 정적 바디·간섭 4건·변환 시 바디 28폭증 수정)`
- **우선순위 / 규모 / 레포**: **P0** / **S** / `barocss/cad` + `barocss/cad-studio`
- **의존 관계**: `ASM-01`
- **중복 확인**: 중복 없음 (신규).
- **배경**: `6-DOF Industrial Robot Arm` 템플릿(`templates.ts:L39-L44`, `roboticsUrdfIkStress.ts:L278-L315`)이 7개 정적 바디·인스턴스 0·조인트 0·초기 간섭 4건(`119131.8 MM³`)으로 배포되어 있으며, `바디 7개를 어셈블리 부품으로 변환` 클릭 시 트리 바디 수가 `7 → 28`로 4배 폭증하고 이름이 `Base feature (base_link)`로 왜곡된다(`QA-07-01`, `QA-07-02`).
- **요구사항** (`ASM-BASE-033`, `FEAT-01`):
  - `6-DOF Industrial Robot Arm` 템플릿을 실제 6축 회전 조인트·초기 간섭 0건 어셈블리로 교체.
  - 바디→인스턴스 변환 로직의 바디 중복 폭증 및 이름 래핑 수정.
- **수용 기준**:
  - [ ] 9종 로봇 템플릿 전수 로드 시 `Solve: solved`, 초기 간섭 0건, 전 관절 포즈 구동 및 URDF/MJCF 내보내기 통과.
  - [ ] 바디 7개 → 인스턴스 변환 후 바디 수 폭증 0건, 원본 이름 유지.

### [ASM-03] `[ASM] 어셈블리 리본 1급 CTA(부품 삽입·메이트) 재편 및 상호 배타 단일 우측 패널 도입`
- **우선순위 / 규모 / 레포**: **P0** / **M** / `barocss/cad-studio`
- **의존 관계**: 없음 (Wave 0)
- **중복 확인**: `cad-studio#620` (`[부품 삽입] 클릭 시 무반응`) 및 `#84`를 포괄 해결 — 등록 시 `#620` 연결/참조 권장.
- **배경**: 어셈블리 리본에 가장 빈번한 `부품 삽입`·`메이트 추가` 버튼이 없고(`shots/01`), 7개 패널이 단일 280px 컬럼에서 중첩·`측정` 하이재킹·`Close steps` 후 `표시` 탭 고립·`고스트` 중복 2회 노출을 일으킨다(`DEFECT-02`, `DEFECT-03`).
- **요구사항** (`ASM-BASE-008`, `043`, `045`, `FEAT-02`, `08-ui-canvas-spec.md §1`):
  - 리본을 4그룹 8개 CTA(`부품 삽입(I)`, `메이트(M)`, `패턴·복제(P)`, `배치 도구`, `조인트·모션(J)`, `분해·단계(E)`, `검사`, `BOM·내보내기(B)`)로 재편.
  - 우측 패널에 단일 `ActiveToolDrawer` 배타 상태 머신 도입, `Esc`로 `Library`/`측정` 포함 모든 드로어 100% 종료 및 `속성` 복귀, `고스트` 중복 제거.
- **수용 기준**:
  - [ ] 빈 어셈블리에서 부품 삽입 ≤ 3클릭 완료, 숨겨진 file input 무반응 0건.
  - [ ] `1280×720` 및 `1440×900`에서 7개 패널 순차 전환 시 겹침·하이재킹·잘림 0건.

### [ASM-04] `[ASM] 단일 BOM 엔진 통합, B 변수·BOM 탭 연결 및 간섭/간극 패널 분리`
- **우선순위 / 규모 / 레포**: **P0** / **M** / `barocss/cad-studio`
- **의존 관계**: `ASM-01`, `ASM-03`
- **중복 확인**: 기존 오픈 이슈 `cad-studio#589` (`B 변수·BOM` BOM 미표시), `#659` (BOM 수량 불일치/계산 중 고착), `#662` (자기 간섭 + Pending), `#663` (겹친 인스턴스 Pending) 4건 통합 해결.
- **배경**: `BomPanel`과 `AssemblySdkInspectorSection`이 `surface === 'bom'`에서 위아래 2단으로 중복 렌더링되고(`QA-06-02`), 8행 절단·수량 불일치가 발생하며, `B 변수·BOM` 탭은 BOM 테이블을 표시하지 않는다(`QA-08-02`). `간섭 검사`와 `간극`은 같은 `표시 → 간극` 토글을 공유한다.
- **요구사항** (`ASM-BASE-024`, `025`, `026`, `FEAT-04`):
  - 단일 BOM 엔진 결과를 하단 확장 도크(`BottomDataDrawer`)에서 `단일/다단계/파트 전용` 3모드 + CSV로 무절단 표시하고 `B 변수·BOM` 탭과 연결.
  - `간섭 검사`와 `틈새 검사` 독립 패널/오버레이 분리, 자기 간섭 제외 및 워커 `Pending` 타임아웃·복구 처리.
- **수용 기준**:
  - [ ] BOM 2단 중복 0건, 3모드 수량·질량 수계산 오차 ≤ 0.1%, `B 변수·BOM` 클릭 시 BOM 테이블 즉시 표시.
  - [ ] 자기 간섭 0건, `Pending` 영구 고착 0건, 간섭/틈새 토글 독립 동작.

### [ASM-05] `[ASM] 어셈블리 워크스페이스 한국어 100% 현지화·용어 통일 및 오류 토스트 수명 관리`
- **우선순위 / 규모 / 레포**: **P0** / **S** / `barocss/cad-studio`
- **의존 관계**: `ASM-03`
- **중복 확인**: 타 워크스페이스(`#694` 제조/렌더, `#695` 곡면/판금)만 오픈되어 있으며 어셈블리 전수 현지화 이슈는 **신규**.
- **배경**: 한국어 모드에서 탑바·`Library`·`MATES`·`JOINTS`·`STEPS`·`ASSEMBLY CUT`·`PATTERN`·인컨텍스트 `Finish`/`Cancel`·`정렬`/`균등 배치`/`면 사이 중앙 정렬` 토스트 전체에 영문이 혼용되며 `ko.json` 키(`assemble.panel.exportStepAp242` 등)가 누락되어 있다(`DEFECT-07`). 오류 토스트가 도구 전환 후에도 잔류한다(`QA-04-03`).
- **요구사항** (`ASM-BASE-044`, `FEAT-05`, `08-ui-canvas-spec.md §4`):
  - `00-glossary.md` 기준으로 어셈블리 전 UI 문자열 번역 및 한영 공백 누락 제거.
  - 도구/탭 전환 시 이전 오류 토스트 자동 해제, CI `i18n-parity-check` 도입.
- **수용 기준**:
  - [ ] `en.json` 대비 `ko.json` 누락 키 0건, 한국어 어셈블리 스크린샷 전수 영문 혼용 0건(표준 약어 제외).
  - [ ] 도구 전환 시 잔류 오류 토스트 0건.

### [ASM-06] `[ASM] 폐루프 메커니즘 솔버 라이브 연결, 둔각/0°/NaN 수치 수정 및 구조화 IIS 과구속 진단`
- **우선순위 / 규모 / 레포**: **P0** / **M** / `barocss/cad`
- **의존 관계**: `ASM-01`
- **중복 확인**: 기존 오픈 이슈 `cad#4327`(둔각·0° 야코비안), `#4215`(NaN 거짓 수렴), `#4275`/`#4270`(FK/스윕 NaN 가드) 포함 해결.
- **배경**: `mechanismSolver.ts`(804줄)가 구현되어 있으나 Studio에 미연결되어 라이브 `mates.ts`가 폐루프를 거부(`It closes a loop`)하며, `assembly-mate-solver.ts`의 둔각/0°/NaN/QR 120 제한 결함이 오픈되어 있다.
- **요구사항** (`ASM-BASE-012`, `013`, `038`, `TECH-02`, `09-kernel-requirements.md §3`):
  - 비순환 DAG + 폐루프 SE(3) LM 2-스테이지 하이브리드 파이프라인 연결.
  - 둔각·0°·NaN 수정, 연결 컴포넌트별 희소 QR DOF 계산, 중복(`redundantMateIds`) vs 모순 최소 부분집합(`conflictingSubsets` + `suggestedFixes`) typed 코드 반환.
- **수용 기준**:
  - [ ] 4절 링크(`four-bar.bcad`), 둔각 175°, 0° 각도, NaN 입력 단위 테스트 100% 통과.
  - [ ] 과구속 시 중복/모순 enum 분리 및 정량 오차·해결 후보 반환.

### [ASM-07] `[ASM] 3D 호버 메이트 커넥터 UX(≤3클릭), 실시간 DOF 글리프, 원클릭 과구속 해결 및 Capture/Revert`
- **우선순위 / 규모 / 레포**: **P0** / **L** / `barocss/cad-studio`
- **의존 관계**: `ASM-03`, `ASM-06`
- **중복 확인**: `cad-studio#722`(2단계 3D 뷰포트 클릭 불가) 및 `#260`(연결점 스냅) 직접 포함 해결.
- **배경**: 메이트 위자드가 180개 원시 토폴로지 ID 드롭다운을 노출하고, Step 2에 `"Reference of"` 오표기, `Gear`/`Rack & Pinion`/`Slot`에 원인 불명 범용 영문 거부 문구를 출력하며, 3D 뷰포트 2단계 면 피킹이 불가하다(`DEFECT-04`).
- **요구사항** (`ASM-BASE-009`, `010`, `011`, `012`, `014`, `FEAT-03`, `08-ui-canvas-spec.md §2-3`):
  - 암묵적 호버 메이트 커넥터(`Shift` 면 잠금) 3클릭 메이트 체결 + 사람 읽기 쉬운 면 라벨 + Step 2 문구 수정 + 16종 전제 조건 가이드.
  - 트리 `(f)/(0)/(-N)/(!)` 배지 + 3D DOF 화살표/호 글리프 + 과구속 원클릭 해결 버튼 + 드래그 후 `Capture / Revert` 배너.
- **수용 기준**:
  - [ ] 원시 ID 드롭다운 조작 없이 3클릭 내 회전/일치/고정 메이트 생성.
  - [ ] 로컬 GPU 모드 20-부품 드래그 ≥ 60 fps(p95 ≤ 16.7 ms) 및 `Revert` 원위치 복원 확인.

### [ASM-08] `[ASM] 멀티탭 독립 어셈블리 문서 모델, 인컨텍스트 설계 리본 자동 전환 및 조인트 한계 UI 편집기`
- **우선순위 / 규모 / 레포**: **P0** / **M** / `barocss/cad` + `barocss/cad-studio`
- **의존 관계**: `ASM-01`, `ASM-03`
- **중복 확인**: 중복 없음 (**신규**).
- **배경**: `+ → A 어셈블리`가 단일 `StudioDoc`을 공유하고(`QA-08-01`), `파트 편집` 진입 시 `설계` 리본으로 자동 전환되지 않으며(`QA-05-01`), `JOINTS` 패널에 Min/Max 한계·속도·토크 편집 UI가 미노출되고(`QA-03-05`), `grounded` 인스턴스 끝단 단독 `cylindrical`/`universal`이 `MOTION_UNSUPPORTED`를 일으킨다(`robot/joints.ts:L264-L270`).
- **요구사항** (`ASM-BASE-001`, `019`, `031`, `FEAT-06`):
  - 독립 `AssemblyDoc` 멀티탭 + 동일 문서 `P 파트` 탭 인스턴스화.
  - 인컨텍스트 진입/종료 시 `설계` ↔ `어셈블리` 리본 자동 전환.
  - `JOINTS` 한계/속도/토크 인라인 편집기 추가 및 `grounded` 끝단 `cylindrical`/`universal` 정상 분해.
- **수용 기준**:
  - [ ] 독립 어셈블리 탭 2개 생성·편집·저장·재열기 시 상호 오염 0건.
  - [ ] `grounded` 베이스 + `cylindrical` 메이트에서 조인트 2축 추출 및 UI 한계 편집 후 드라이브 정지 확인.

### [ASM-09] `[ASM] 외부 MCP·CLI 어셈블리·로봇 전 생애주기 완결 및 표준 거부 코드 체계`
- **우선순위 / 규모 / 레포**: **P0** / **M** / `barocss/cad`
- **의존 관계**: `ASM-01`, `ASM-06`
- **중복 확인**: `cad#3718`(로봇 MCP 노출) 및 `#2168`(계층 슬래시 경로 P1 갭)을 어셈블리 코어 CRUD·BOM·CLI까지 통합 확장.
- **배경**: Studio Chat은 37개 어셈블리/로봇 도구를 갖췄으나 외부 MCP(`mcp.ts`)는 어셈블리 9개·로봇 0개, CLI는 어셈블리/로봇 서브커맨드가 전무하다(`04 §5.1`).
- **요구사항** (`ASM-BASE-037`, `038`, `039`, `040`, `FEAT-07`, `09-kernel-requirements.md §4`):
  - 단일 `CadCommandRegistry`로 어셈블리·메이트 16종·조인트·FK/IK(`joint.reach`)·간섭/간극(`unchecked`)·BOM·분해·STEP AP242·URDF/MJCF/SDF/USD를 MCP와 CLI에 100% 노출.
  - 계층 슬래시 경로(`"Arm:1/Pin:1"`), `summary`/`dof_free_only` 필터, 표준 `CliRefusal` 거부 코드 전면 적용.
- **수용 기준**:
  - [ ] 헤드리스 MCP 스크립트만으로 4-부품 기구 생성→메이트→구동→간섭/BOM→STEP+URDF E2E 통과.
  - [ ] 모든 실패 응답이 `{ code, message, details, hint }` 스키마 준수.

### [ASM-10] `[ASM] 정밀 간섭/간극 해석 곡면 판별, BVH 2단계 가속(500-부품 회귀 해소) 및 Contact Sets 실연동`
- **우선순위 / 규모 / 레포**: **P0** / **M** / `barocss/cad` + `barocss/cad-studio`
- **의존 관계**: `ASM-01`
- **중복 확인**: 기존 오픈 이슈 `cad#4388`(P0 500-부품 1.96s 회귀), `#4328`(원통 32각형 오탐), `#4212`(공면 ≤50% 거짓 음성), `#4396`(3점 앨리어싱 스윕), `cad-studio#286`(Contact Sets UI) 통합 해결.
- **배경**: 간섭/간극 원통·공면 정확도 결함과 500-부품 P0 성능 회귀가 존재하고, `doc.contactSets`는 UI 저장만 되며 `useInstanceGizmo.ts:L233-L242` 런타임에서 무시된다.
- **요구사항** (`ASM-BASE-024`, `025`, `032`, `034`, `042`, `TECH-03`, `TECH-04`):
  - 해석적 원통/평면 교차 + 정밀 공면 불리언 + `unchecked` 분리 + 2단계 BVH(TLAS/BLAS) 도입.
  - `doc.contactSets`(`all`/`selected-pairs`)를 드래그 `Contact Stop` 및 `contactSolver.ts`에 연결하고 적응형 다회전 CCD 스윕 적용.
- **수용 기준**:
  - [ ] `cad#4388`/`#4328`/`#4212`/`#4396` 회귀 테스트 전량 통과 및 500-부품 간섭 ≤ 500 ms.
  - [ ] 선택 쌍 접촉 세트에서 지정 쌍 정지·비지정 쌍 통과 검증.

### [ASM-11] `[ASM] 참조 안정성(TNP) v2(≥95% 유지율), 어셈블리 컷 위상 승격 및 깨진 참조 재매핑 UI`
- **우선순위 / 규모 / 레포**: **P1** / **L** / `barocss/cad` + `barocss/cad-studio`
- **의존 관계**: `ASM-01`, `ASM-07`
- **중복 확인**: 중복 없음 (`cad#3451` 인컨텍스트 투영의 선행 기반).
- **배경**: 정량 TNP 유지율이 미측정 상태이며 어셈블리 컷 이후 면은 메이트가 읽지 못한다(`chat/assembly.ts:L552`).
- **요구사항** (`ASM-BASE-020`, `022`, `TECH-05`, `09-kernel-requirements.md §1.1`):
  - 결정론적 `TopoKey` v2 + 3단계 자동 재매칭 + 어셈블리 컷 후 면 위상 전파 + 깨진 참조 후보 Top-3 재매핑 UI.
- **수용 기준**:
  - [ ] 20-메이트 10-부품 치수·필렛·구멍 변형 벤치마크 메이트 유지율 ≥ 95%.

### [ASM-12] `[ASM] 미연결 모델 스키마 6종 UI 배선 (2단 하위 어셈블리·설계 테이블·Linked Design·미러·명시 커넥터·부품 대체)`
- **우선순위 / 규모 / 레포**: **P1** / **M** / `barocss/cad` + `barocss/cad-studio`
- **의존 관계**: `ASM-03`, `ASM-08`, `ASM-11`
- **중복 확인**: `cad#4395`(fixed 서브어셈블리), `cad-studio#286`(Linked Design), `#84`(Configurations Table) 연관 통합.
- **배경**: `StudioDoc`에 이미 구현된 `doc.designTable`, `doc.linkedDesigns`, `doc.instanceMirrors`, `doc.mateConnectors` 등이 `cad-studio` 참조 0건으로 방치되어 있고(`04 §1.2`), 하위 어셈블리 2단 중첩 및 `Replace Component` UI가 미노출이다.
- **요구사항** (`ASM-BASE-004`, `005`, `006`, `015`, `017`, `021`, `FEAT-08`):
  - 6개 기능을 통합 우측 드로어·하단 도크 UI에 배선하고 레거시 `pendingParts`/`configurations` 단계적 폐기.
- **수용 기준**:
  - [ ] 6개 기능 각각의 생성→저장→재열기→메이트 유지 E2E 통과, `cad#4395` 해결.

### [ASM-13] `[ASM] 자동 반복 배치(Replicate/Smart Fasteners), 저장형 분해 뷰/Named Positions 및 도면 BOM·풍선 복구`
- **우선순위 / 규모 / 레포**: **P1** / **M** / `barocss/cad-studio` + `barocss/cad`
- **의존 관계**: `ASM-04`, `ASM-07`
- **중복 확인**: 기존 오픈 이슈 `cad-studio#592`(도면 BOM 시 단면/치수 소실), `#656`(풍선 어긋남), `#725`/`#654`(표준 부품 뷰 밖 생성), `#644`(Display State 1차 클릭) 통합 포함.
- **배경**: `batchFasteners.ts`, `doc.explodedViews`, `doc.assemblyPositions`가 Studio UI와 단절되어 있고 도면 BOM/풍선 결함이 오픈되어 있다.
- **요구사항** (`ASM-BASE-016`, `028`, `029`, `034`, `FEAT-09`):
  - Onshape식 `Replicate` + 구멍 기반 패스너 일괄 배치 UI, 다중 분해 뷰·Named Positions 저장, 도면 BOM·풍선 및 표준 부품 뷰 자동 맞춤 수정.
- **수용 기준**:
  - [ ] 4-홀 Replicate 자동 메이트 1클릭 완료, 분해 뷰 2종 저장/도면 투영, 도면 BOM 활성 시 단면/치수 보존 및 풍선 정렬.

### [ASM-14] `[ASM] URDF/MJCF 양방향 임포트·액추에이터 익스포트 및 STEP AP242 B-Spline 왕복 정밀도 복구`
- **우선순위 / 규모 / 레포**: **P1** / **M** / `barocss/cad`
- **의존 관계**: `ASM-01`, `ASM-09`
- **중복 확인**: 기존 오픈 이슈 `cad#3717`(URDF/MJCF 임포트), `#3720`(액추에이터/댐핑 옵션), `#3459`(Sim2Real), `#4320`(STEP AP242 B-spline 이탈) 통합 추적.
- **배경**: 로봇 포맷은 passive 단방향 익스포트만 존재하고 STEP AP242 B-spline 왕복 이탈(`2.1~4.2 mm`)이 오픈되어 있다.
- **요구사항** (`ASM-BASE-002`, `035`, `FEAT-09`, `TECH-07`):
  - URDF/MJCF → `StudioDoc` 임포터 구현, 액추에이터·댐핑·아마추어 익스포트 옵션 추가, STEP AP242 왕복 편차 ≤ 0.01 mm 달성 및 E2E 라운드트립 자동화.
- **수용 기준**:
  - [ ] 6R 로봇 URDF/MJCF 내보내기→임포트 왕복 시 링크·조인트 축·한계·관성 일치.
  - [ ] 10-부품 2단 어셈블리 STEP AP242 왕복 계층 100% 일치·질량 오차 ≤ 0.1%·B-spline 편차 ≤ 0.01 mm.

### [ASM-15] `[ASM] 대형 어셈블리 경량 모드(LOD/GPU 인스탠싱/증분 솔버), 성능 패널 및 단일↔다중 파일 분할`
- **우선순위 / 규모 / 레포**: **P2** / **L** / `barocss/cad` + `barocss/cad-studio`
- **의존 관계**: `ASM-10`, `ASM-12`
- **중복 확인**: 중복 없음 (**신규**; `cad-assembly.ts:L58` 32개 하드 리미트 제거 포함).
- **배경**: 경량 LOD·지연 B-Rep·서브그래프 증분 솔버가 없어 1,000-인스턴스 예산 달성이 불가하다.
- **요구사항** (`ASM-BASE-007`, `042`, `TECH-06`, `FEAT-10`, `09-kernel-requirements.md §1.3, §5`):
  - 3단계 공유 LOD + GPU Instancing + 지연 B-Rep 로딩 + 연결 컴포넌트 증분 솔버 + Performance Panel + 단일 `.bcad` ↔ 다중 링크 분할/패키징.
- **수용 기준**:
  - [ ] 10 / 100 / 1,000 인스턴스 성능 예산표(`09 §5`) p95 전 항목 통과.

### [ASM-16] `[ASM] 선언적 Code-CAD 어셈블리 DSL(@barocss/cad-react), 인컨텍스트 투영, 조립 매뉴얼 및 고강성 동역학`
- **우선순위 / 규모 / 레포**: **P2** / **L** / `barocss/cad` + `barocss/cad-studio`
- **의존 관계**: `ASM-09`, `ASM-11`, `ASM-14`
- **중복 확인**: 기존 오픈 이슈 `cad#3451`(인컨텍스트 투영), `#3754`(조립 매뉴얼), `#3466`(키프레임 타임라인), `#4277`(캠 MBD RK4 발산), `#3706`(적대적 기능 어셈블리 벤치) 연관.
- **배경**: BaroCSS만의 차별화 축인 GUI ↔ MCP ↔ 선언적 코드 DSL 3중 단일 진실 원천 및 제조 승인급 검증·동역학을 완성한다.
- **요구사항** (`ASM-BASE-018`, `023`, `030`, `036`, `041`, `FEAT-11`, `FEAT-12`, `TECH-07`):
  - `@barocss/cad-react` `<Assembly>/<Instance>/<Mate>/<MateConnector>/<Joint>` + Language DSL 양방향 `.bcad` 동기화.
  - `publishedElements` 스냅샷 투영, 파라미터 수식 바인딩, PDF/HTML 조립 매뉴얼, 암묵적 MBD 적분기(NaN 0건).
- **수용 기준**:
  - [ ] JSX/DSL ↔ `.bcad` ↔ Studio 양방향 왕복 무손실 검증.
  - [ ] `cad#4277` 캠-팔로워 고강성 테스트 NaN 0건, PDF 조립 매뉴얼 3단계 출력 검증.

---

## GitHub 등록 완료 매핑표 (2026-12-16)

- **문서·스크린샷 PR**: https://github.com/barocss/cad-studio/pull/739 (`barocss/cad-studio` `docs/specs/assembly-spec-20261216/`)
- **트래킹 에픽**: [barocss/cad-studio#740](https://github.com/barocss/cad-studio/issues/740) (`[ASM] BaroCSS Studio Assembly 상용 수준 규격화 로드맵 (Wave 0~3)`)
- **참고**: `barocss/cad#4388`(500-부품 stress-gate 회귀)는 `barocss/cad v0.5.32`(#4398)에서 해결 완료되어 `ASM-10`에서 회귀 방지 기준선으로 유지.

| Draft ID | 우선/규모 | Wave | 메인 GitHub 이슈 | 크로스레포 연동 이슈 (Linked Follow-up) |
|---|:---:|:---:|---|---|
| `ASM-01` | P0 / L | Wave 0 | [barocss/cad#4408](https://github.com/barocss/cad/issues/4408) | [barocss/cad-studio#741](https://github.com/barocss/cad-studio/issues/741) |
| `ASM-02` | P0 / S | Wave 0 | [barocss/cad-studio#742](https://github.com/barocss/cad-studio/issues/742) | [barocss/cad#4409](https://github.com/barocss/cad/issues/4409) |
| `ASM-03` | P0 / M | Wave 0 | [barocss/cad-studio#743](https://github.com/barocss/cad-studio/issues/743) | — |
| `ASM-04` | P0 / M | Wave 0 | [barocss/cad-studio#744](https://github.com/barocss/cad-studio/issues/744) | — |
| `ASM-05` | P0 / S | Wave 0 | [barocss/cad-studio#745](https://github.com/barocss/cad-studio/issues/745) | — |
| `ASM-06` | P0 / M | Wave 1 | [barocss/cad#4410](https://github.com/barocss/cad/issues/4410) | — |
| `ASM-07` | P0 / L | Wave 1 | [barocss/cad-studio#746](https://github.com/barocss/cad-studio/issues/746) | — |
| `ASM-08` | P0 / M | Wave 1 | [barocss/cad-studio#747](https://github.com/barocss/cad-studio/issues/747) | [barocss/cad#4411](https://github.com/barocss/cad/issues/4411) |
| `ASM-09` | P0 / M | Wave 1 | [barocss/cad#4412](https://github.com/barocss/cad/issues/4412) | — |
| `ASM-10` | P0 / M | Wave 1 | [barocss/cad#4413](https://github.com/barocss/cad/issues/4413) | [barocss/cad-studio#748](https://github.com/barocss/cad-studio/issues/748) |
| `ASM-11` | P1 / L | Wave 2 | [barocss/cad#4414](https://github.com/barocss/cad/issues/4414) | [barocss/cad-studio#749](https://github.com/barocss/cad-studio/issues/749) |
| `ASM-12` | P1 / M | Wave 2 | [barocss/cad-studio#750](https://github.com/barocss/cad-studio/issues/750) | [barocss/cad#4415](https://github.com/barocss/cad/issues/4415) |
| `ASM-13` | P1 / M | Wave 2 | [barocss/cad-studio#751](https://github.com/barocss/cad-studio/issues/751) | [barocss/cad#4416](https://github.com/barocss/cad/issues/4416) |
| `ASM-14` | P1 / M | Wave 2 | [barocss/cad#4417](https://github.com/barocss/cad/issues/4417) | — |
| `ASM-15` | P2 / L | Wave 3 | [barocss/cad#4418](https://github.com/barocss/cad/issues/4418) | [barocss/cad-studio#752](https://github.com/barocss/cad-studio/issues/752) |
| `ASM-16` | P2 / L | Wave 3 | [barocss/cad#4419](https://github.com/barocss/cad/issues/4419) | [barocss/cad-studio#753](https://github.com/barocss/cad-studio/issues/753) |


## 통합 병합 부록 (자체 조사, 2026-12-16 승인 반영)

> ID 주의(D-1): 자체 조사의 ASM-BASE ID는 기준선과 의미가 달라 그대로 쓰지 않는다. 신규 항목만 ASM-BASE-046~055로 재번호했다.

| Draft ID | 우선/규모 | Wave | 메인 GitHub 이슈 | 크로스레포 연동 이슈 (Linked Follow-up) |
|---|:---:|:---:|---|---|
| `ASM-17` | P0 / M | Wave 0 | [barocss/cad-studio#754](https://github.com/barocss/cad-studio/issues/754) | — |
| `ASM-18` | P1 / M | Wave 2 | [barocss/cad-studio#755](https://github.com/barocss/cad-studio/issues/755) | — |
| `ASM-19` | P2 / S | Wave 3 | [barocss/cad-studio#756](https://github.com/barocss/cad-studio/issues/756) | — |
| `ASM-20` | P1 / M | Wave 2 | [barocss/cad-studio#757](https://github.com/barocss/cad-studio/issues/757) | — |
| `ASM-21` | P1 / M | Wave 2 | [barocss/cad-studio#758](https://github.com/barocss/cad-studio/issues/758) | — |
| `ASM-22` | P2 / S | Wave 3 | [barocss/cad-studio#759](https://github.com/barocss/cad-studio/issues/759) | — |
