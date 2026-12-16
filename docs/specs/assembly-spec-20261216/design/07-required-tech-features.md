# 07. 필요 기술 과제 및 제품 기능 명세 (Required Tech & Features)

- **작성일**: 2026-12-16
- **근거**: [`06-gap-analysis.md`](./06-gap-analysis.md) (`ASM-BASE-001` ~ `045`, P0 미충족 13건 · 부분 8건 · 미확인 3건)
- **용어 기준**: [`../00-glossary.md`](../00-glossary.md)
- **분류 원칙**: **기술 과제(`TECH-*`)**—알고리즘·수치 안정성·참조 안정성(TNP)·공간 가속·경량 표현 등 엔진 기반 난제—와 **제품 기능(`FEAT-*`)**—사용자 워크플로우·UI·템플릿·에이전트 표면—을 명확히 분리하고 의존 순서와 규모(`S`: 1~3일, `M`: 1~2주, `L`: 3주+)를 정의한다.

---

## 1. 전체 의존 관계 로드맵 (Wave 0 ~ Wave 3)

```mermaid
flowchart LR
    T1["TECH-01 단일 솔버·브리지 통합 (P0/L)"] --> T2["TECH-02 수치 안정성·폐루프 수렴 (P0/M)"]
    T1 --> F1["FEAT-01 로봇 템플릿 9종 복구 (P0/S)"]
    T1 --> F4["FEAT-04 단일 BOM·변수탭 통합 (P0/M)"]
    T3["TECH-03 정밀 간섭/간극·BVH 가속 (P0/M)"] --> T4["TECH-04 접촉 세트 실연동·스윕 (P0/M)"]
    T5["TECH-05 참조 안정성(TNP) 95% (P0/L)"] --> F6["FEAT-06 부품 대체·인컨텍스트 투영 (P1/M)"]
    F2["FEAT-02 리본 재편·단일 우측 패널 (P0/M)"] --> F3["FEAT-03 3D 호버 메이트 커넥터 (P0/L)"]
    F2 --> F5["FEAT-05 한국어 100%·토스트 정화 (P0/S)"]
    T1 --> F7["FEAT-07 외부 MCP·CLI 완결 (P0/M)"]
    T6["TECH-06 경량 LOD·1000부품 인덱스 (P1/L)"] --> F10["FEAT-10 대형 어셈블리 경량 모드 (P2/M)"]
    F7 --> F11["FEAT-11 선언적 Assembly DSL (P2/L)"]
```

- **Wave 0 (신뢰도 긴급 복구, P0, 2~3주)**: `TECH-01` (`sdkAssemblyBridge` 수정·단일 솔버 경로), `FEAT-01` (로봇 템플릿 9종·6-DOF 복구), `FEAT-02` (리본 CTA·단일 우측 패널), `FEAT-04` (단일 BOM + `B 변수·BOM`), `FEAT-05` (한국어 100%·토스트).
- **Wave 1 (상용 핵심 UX·솔버 완성, P0, 4~6주)**: `TECH-02` (폐루프 연결·둔각/NaN 수정), `TECH-03` (간섭/간극 정확도·500-부품 회귀), `TECH-04` (Contact Sets 런타임·다회전 스윕), `FEAT-03` (3D 호버 메이트 커넥터·DOF 글리프·원클릭 과구속 해결), `FEAT-07` (외부 MCP/CLI 100% 완결), `FEAT-08` (멀티탭 독립 어셈블리·조인트 한계 UI·인컨텍스트 리본 전환).
- **Wave 2 (경쟁력 확장, P1, 4~6주)**: `TECH-05` (TNP 95% 벤치마크·재매핑), `TECH-06` (경량 LOD·증분 서브그래프 솔버), `FEAT-06` (하위 어셈블리 2단·구성/설계 테이블·부품 대체·Linked Design UI), `FEAT-09` (Replicate/Smart Fasteners·저장형 분해 뷰·도면 BOM/풍선 복구·URDF/MJCF 임포트).
- **Wave 3 (차별화, P2, 4주+)**: `FEAT-10` (경량 모드 UI·단일↔다중 파일 분할), `FEAT-11` (선언적 React JSX / Language Assembly DSL), `FEAT-12` (조립 매뉴얼 내보내기·수식 바인딩·고강성 동역학).

---

## 2. Part A — 기술 과제 (`TECH-01` ~ `TECH-07`)

| ID | 우선순위 | 규모 | 층위 | 무엇을 (What) | 왜 (Why / 매핑 기준선) | 선행 조건 | 검증 방법 |
|---|:---:|:---:|---|---|---|---|---|
| `TECH-01` | **P0** | **L** | 솔버, 문서 모델 | **3분 어셈블리 솔버·ID 체계 단일화**: `@barocss/cad`(13종 SE(3) LM) · `@barocss/cad-model/mates.ts`(16종 DAG) · `mechanismSolver.ts`(폐루프 LM)의 공용 IR(`UnifiedAssemblyGraph`)을 확정하고 `sdkAssemblyBridge.ts`의 `'root'` vs `'base'` 버그와 8종 축약 번역을 제거. `grounded` 인스턴스 끝단의 단독 `cylindrical`/`universal` `MOTION_UNSUPPORTED` 예외 해소 | `ASM-BASE-003`, `010`, `031`, `033` — 8종 공식 로봇 템플릿 거짓 충돌과 메이트 타입 분열의 근본 원인 | 없음 (최우선) | 16종 메이트 + 9종 로봇 템플릿에서 솔버·조인트·BOM 결과 100% 일치 단위/통합 테스트 |
| `TECH-02` | **P0** | **M** | 솔버 | **폐루프 수렴·수치 안정성·구조화 진단**: `mechanismSolver.ts`를 라이브 평가 파이프라인에 연결해 4절 링크 등 폐루프를 해석하고, 둔각(90°~180°) 정렬 플래토·0° 각도 야코비안 0(`cad#4327`)·NaN 무음 수렴(`cad#4215`)·QR 120-미지수 폴백(`assembly-mate-solver.ts:L1213`)을 해결. 중복(Redundant)과 모순(Conflicting) 최소 부분집합(IIS)을 typed 코드로 반환 | `ASM-BASE-011`, `012`, `013`, `038` — 상용 수준의 신뢰 가능한 기구 해석과 MateXpert급 진단 기반 | `TECH-01` | 4절/6절/RSSR 폐루프 + 175° 둔각 + 0° 각도 + NaN + 과구속 IIS 단위 테스트 100% 통과 |
| `TECH-03` | **P0** | **M** | 커널 | **정밀 간섭/간극 계산 및 BVH 공간 가속**: 비축정렬 원통 32각형 근사 오차(`cad#4328`)와 공면 겹침 ≤50% 거짓 음성(`cad#4212`)을 해석적 원통/평면 교차 + 정확한 B-Rep 불리언 체적으로 수정하고, BVH 2단계 브로드페이즈 + 워커 오프로딩으로 500-부품 1.96s 회귀(`cad#4388`) 해소. 메쉬/오픈 쉘 `unchecked` 분리 반환 | `ASM-BASE-024`, `025`, `042` — 간섭 오탐/미탐 제거 및 대형 어셈블리 시간 예산 달성 | 없음 | `cad#4328`/`#4212`/`#4388` 회귀 픽스처 0 오탐 + 500-부품 간섭 ≤ 500 ms 측정 |
| `TECH-04` | **P0** | **M** | 솔버, 커널 | **정밀 접촉 세트(`contactSolver.ts`) 런타임 통합 및 적응형 다회전 스윕**: `useInstanceGizmo.ts`의 `otherBodies`를 `doc.contactSets`(`all`/`selected-pairs`)로 필터링하고, `contactSolver.ts`(3,028줄)를 드래그/모션 경로에 연결. `sweepJointContactLimits`의 3점 정적 샘플링 앨리어싱(`cad#4396`)을 적응형 서브디비전 CCD로 교체 | `ASM-BASE-014`, `032`, `034` — 접촉 세트 실제 작동 및 다회전/증속 기어 충돌 누락 방지 | `TECH-01`, `TECH-03` | 선택 쌍 통과/정지 테스트 + 0°~720° 기어 스윕 충돌 100% 검출 |
| `TECH-05` | **P0** | **L** | 커널, 문서 모델 | **참조 안정성(TNP) 강화 및 어셈블리 컷 후 위상 추적**: `TopoKey` + 생성 히스토리 시맨틱 서명(면 법선/중심/부모 피처 경로)을 결합한 다단계 매칭으로 치수/필렛/구멍 변경 시 메이트 참조 ≥95% 유지. 어셈블리 컷 이후 생성된 면도 메이트 참조 대상으로 승격(`chat/assembly.ts:L552` 해소) | `ASM-BASE-020`, `021`, `022`, `023` — 파트 수정·대체 후 어셈블리가 깨지지 않는 신뢰도 확보 | 없음 | 20-메이트 10-부품 TNP 변형 벤치마크 유지율 ≥ 95% + 깨진 참조 재매핑 테스트 |
| `TECH-06` | **P1** | **L** | 커널, 솔버, UI | **경량 테셀레이션 LOD·인스턴스 GPU 배칭·서브그래프 증분 솔버**: 100~1,000+ 인스턴스에서 원본 파트별 공유 메쉬 GPU Instancing + 화면 크기 기반 3단계 LOD + 지연 B-Rep 로딩(경량 모드) 구현. 솔버는 변경된 연결 컴포넌트(Connected Component)만 증분 해석하고 `CadAssemblyV0`의 32-인스턴스 하드 리미트(`cad-assembly.ts:L58`) 제거 | `ASM-BASE-007`, `042` — 10/100/1,000 부품 성능 예산 및 60fps 드래그 반응성 달성 | `TECH-01`, `TECH-03` | 10/100/1,000 인스턴스 로드·솔버·로컬 GPU FPS 벤치마크 p95 전 항목 통과 |
| `TECH-07` | **P2** | **M** | 솔버, 커널 | **고강성 MBD 암묵적 적분기(BDF/Implicit Euler) & STEP AP242 B-Spline 정밀도**: 캠-팔로워 RK4 발산(`cad#4277`)을 암묵적/적응형 적분기로 교체하고, STEP AP242 이중선형 B-spline 곡면 이탈(`cad#4320`)을 수정하며, FK/IK/스윕 전역 NaN 가드(`cad#4275`, `#4270`) 일괄 적용 | `ASM-BASE-002`, `036` — 시뮬레이션·STEP 왕복 수치 무결성 | `TECH-02` | `cad#4277`/`#4320`/`#4275`/`#4270` 회귀 테스트 전량 통과 |

---

## 3. Part B — 제품 기능 (`FEAT-01` ~ `FEAT-12`)

| ID | 우선순위 | 규모 | 층위 | 무엇을 (What) | 왜 (Why / 매핑 기준선) | 선행 조건 | 검증 방법 |
|---|:---:|:---:|---|---|---|---|---|
| `FEAT-01` | **P0** | **S** | 문서 모델, UI | **로봇·기구 템플릿 9종 전면 정상화**: `6-DOF Industrial Robot Arm`을 정적 바디 7개에서 실제 인스턴스·메이트·조인트·간섭 0건 어셈블리로 교체하고, "바디→어셈블리 변환" 시 `바디 7 → 28` 폭증 버그 수정. 나머지 8종 템플릿 `Solve:` 정상화 확인 | `ASM-BASE-033` — 사용자가 첫인상에서 공식 예제 충돌/정적 바디를 마주하는 신뢰도 붕괴 즉시 해소 | `TECH-01` | 9종 템플릿 전수 E2E: `Solve: solved`, 초기 간섭 0건, 조인트 구동 + URDF 내보내기 통과 |
| `FEAT-02` | **P0** | **M** | UI | **어셈블리 리본 재편 & 상호 배타적 단일 우측 패널**: 리본 최상위에 `부품 삽입`, `메이트 추가` 1급 CTA 배치(`cad-studio#620` 숨겨진 file input 제거, `Insert`/`Place` 명료화). 우측 280px 컬럼을 `ToolDrawerSlot`(단일 활성 도구 배타 전환)으로 재설계해 `측정` 하이재킹·`STEPS`/`ASSEMBLY CUT` 중첩·`고스트` 중복 버튼·`Close steps` 후 탭 고립 제거 | `ASM-BASE-008`, `043`, `045` — UI 복잡도 축소 및 레이아웃 충돌 0건 달성 | 없음 | 1280×720 / 1440×900 패널 전환 자동화 테스트(겹침/하이재킹/중복 0건) + 삽입 ≤ 3클릭 |
| `FEAT-03` | **P0** | **L** | UI, 솔버 | **3D 호버 메이트 커넥터 UX·실시간 DOF 글리프·원클릭 과구속 해결**: 180개 원시 ID 드롭다운을 기본 UI에서 제거하고 3D 호버 암묵적 커넥터(`Shift` 면 잠금, `cad-studio#722` 해결) + Step 2 오표기 수정 + `Gear`/`Rack & Pinion`/`Slot` 전제 조건 가이드 + 트리 `(f)/(-)/(0)/(!)` 배지 + 3D DOF 화살표 글리프 + 충돌 시 "충돌 메이트 억제/편집" 원클릭 액션 + `Capture / Revert Position` 배너 구현 | `ASM-BASE-009`, `010`, `011`, `012`, `014` — Onshape/Fusion 360급 현대적 메이트·드래그 UX 완성 | `TECH-01`, `TECH-02`, `FEAT-02` | 원시 드롭다운 없이 3클릭 내 메이트 생성, 16종 가이드 확인, 과구속 원클릭 복구 E2E |
| `FEAT-04` | **P0** | **M** | 문서 모델, UI | **단일 BOM 엔진 통합 & 간섭/간극 독립 패널**: `BomPanel`과 `AssemblySdkInspectorSection` 이중 BOM을 단일 워커+엔진으로 통합해 2단 중복 패널·8행 절단·수량 불일치(`cad-studio#659`) 제거. 하단 `B 변수·BOM` 탭에 실제 BOM 테이블 연결(`cad-studio#589`). `간섭 검사`와 `간극` 토글 분리 및 자기 간섭/`Pending` 제거(`cad-studio#662`/`#663`) | `ASM-BASE-024`, `025`, `026` — 검사·BOM 정확도와 화면 일관성 확보 | `TECH-01`, `TECH-03`, `FEAT-02` | 3모드 BOM 수계산 일치 + `B 변수·BOM` 테이블 표시 + 간섭/간극 독립 동작 E2E |
| `FEAT-05` | **P0** | **S** | UI | **한국어 100% 현지화·용어 통일·오류 토스트 수명 관리**: 탑바·라이브러리·메이트·조인트·단계·어셈블리 컷·인컨텍스트 배너·토스트(`정렬`/`균등 배치`/`면 사이 중앙 정렬` 포함)와 누락된 `ko.json` 키(`assemble.panel.exportStepAp242` 등)를 `00-glossary.md` 기준으로 전수 번역. 도구 전환 시 이전 오류 토스트 자동 해제 및 `Esc` 일관 종료 적용 | `ASM-BASE-044`, `045` — 한영 혼용 0건 및 프로다운 완성도 확보 | `FEAT-02` | `ko.json` 키 커버리지 100% CI 린트 + 한국어 화면 영문 검출 0건 |
| `FEAT-06` | **P0** | **M** | 문서 모델, UI | **멀티탭 독립 어셈블리·인컨텍스트 리본 자동 전환·조인트 한계 UI 편집기**: `A 어셈블리` 탭별 독립 문서/어셈블리 상태 부여 및 동일 문서 `P 파트` 탭 삽입 지원. `파트 편집` 진입 시 `설계` 리본 자동 전환·종료 시 `어셈블리` 복귀. `JOINTS` 패널에서 Min/Max 한계·최대 속도·토크 직접 편집 입력창 노출 | `ASM-BASE-001`, `019`, `031` — 문서 탭·편집·로봇 관절 핵심 동선 완결 | `TECH-01`, `FEAT-02` | 2개 독립 어셈블리 탭 분리 검증 + 인컨텍스트 리본 전환 + 조인트 한계 편집 후 드라이브 정지 E2E |
| `FEAT-07` | **P0** | **M** | 에이전트 표면 | **외부 MCP 서버 & CLI 어셈블리·로봇 전 생애주기 완결**: `chat/assembly.ts`(22개) + `chat/robot.ts`(15개) + `inverse_kinematics` + `workspace` + `bom` + `explode` + `clearance` + `sdf`/`usd`를 단일 `CadCommandRegistry`로 승격해 `barocss-cad mcp`와 `barocss-cad` CLI에 노출(`cad#3718`). 계층 슬래시 경로(`"Arm:1/Pin:1"`)·`summary`/`dof_free_only`/`unchecked` 필터·구조화 `CliRefusal` 코드 전면 적용 | `ASM-BASE-037`, `038`, `039`, `040` — BaroCSS의 핵심 차별점인 에이전트 표면 완결 | `TECH-01`, `TECH-03` | 헤드리스 MCP E2E(4-부품 기구 생성→메이트→구동→간섭/BOM→STEP+URDF) + 거부 코드 스키마 테스트 |
| `FEAT-08` | **P1** | **M** | 문서 모델, UI | **미연결 스키마 6종 UI 배선 (하위 어셈블리 2단·구성 테이블·Linked Design·미러·명시 커넥터·대체)**: `doc.designTable`, `doc.linkedDesigns`(버전 핀/갱신/Relink/Break Link), `doc.instanceMirrors`, `doc.mateConnectors`, `Replace Component`, 2단 하위 어셈블리 생성 및 Flexible/Rigid(`cad#4395` 수정 포함)를 Studio UI에 연결 | `ASM-BASE-004`, `005`, `006`, `015`, `017`, `021` — 이미 모델에 구현된 스키마 자산의 실가치 회수 | `TECH-01`, `TECH-05`, `FEAT-02` | 6개 기능 각각의 생성→저장→재열기→메이트 유지 E2E 테스트 |
| `FEAT-09` | **P1** | **M** | UI, 문서 모델, 에이전트 표면 | **자동 반복 배치(`Replicate`/`Smart Fasteners`)·저장형 분해 뷰·Named Positions·도면 BOM 복구·URDF/MJCF 임포트**: `batchFasteners.ts` + Onshape식 Replicate UI 노출, `doc.explodedViews`·`doc.assemblyPositions` 저장 연결, 도면 BOM 시 단면/치수 소실(`cad-studio#592`)·풍선 오류(`#656`) 수정, URDF/MJCF 임포터(`cad#3717`) 및 액추에이터 내보내기(`#3720`) 구현 | `ASM-BASE-016`, `028`, `029`, `034`, `035` — 제조·도면·로보틱스 워크플로우 경쟁력 완성 | `TECH-04`, `FEAT-04`, `FEAT-07` | 4-홀 Replicate + 분해 뷰 저장/도면 연동 + URDF 왕복 파서 검증 |
| `FEAT-10` | **P2** | **M** | UI, 문서 모델 | **경량 모드 UI·성능 진단 패널 & 단일↔다중 링크 파일 분할/패키징**: 100+ 부품 자동/수동 경량 모드 토글, Onshape식 Performance Panel(파트별 로드·메이트 해석 시간 표시), 단일 `.bcad` ↔ 분리 링크 패키지 변환 | `ASM-BASE-007`, `042` — 대형 어셈블리 사용자 경험 완성 | `TECH-06` | 500-부품 경량 전환 + 성능 패널 프로파일링 + 분할/재패키징 왕복 테스트 |
| `FEAT-11` | **P2** | **L** | 에이전트 표면 | **선언적 Code-CAD 어셈블리 DSL (`@barocss/cad-react` + Language DSL)**: `<Assembly>`, `<Instance>`, `<Mate>`, `<MateConnector>`, `<Joint>` JSX 프리미티브 및 텍스트 DSL 신설, `.bcad` 양방향 무손실 컴파일/역컴파일 | `ASM-BASE-041` — GUI ↔ MCP ↔ 코드 3중 단일 진실 원천 차별화 | `TECH-01`, `FEAT-07` | JSX/DSL 선언 → `.bcad` → Studio 편집 → 코드 재출력 동등성 테스트 |
| `FEAT-12` | **P2** | **M** | UI, 솔버, 문서 모델 | **인컨텍스트 형상 투영(`publishedElements`)·파라미터 수식 바인딩·조립 매뉴얼 내보내기·`joint.reach`**: 스냅샷 컨텍스트 기반 형제 참조 투영(`cad#3451`), 메이트/한계 수식 바인딩, PDF/HTML 조립 설명서 내보내기(`cad#3754`), 역기구학 목표 도달(`joint.reach`) UI/MCP | `ASM-BASE-018`, `023`, `030`, `036` — 상용 고급·차별화 기능 마무리 | `TECH-05`, `TECH-07`, `FEAT-07` | 투영 갱신·수식 연동·PDF 매뉴얼·`joint.reach` 오차 < 0.1 mm 검증 |


## 통합 병합 부록 (자체 조사, 2026-12-16 승인 반영)

> ID 주의(D-1): 자체 조사의 ASM-BASE ID는 기준선과 의미가 달라 그대로 쓰지 않는다. 신규 항목만 ASM-BASE-046~055로 재번호했다.

신규 과제(기존 TECH/FEAT 뒤에 추가): 관계 층·무이동 선언(ASM-18), 한계 미리보기·안정 위치(ASM-19), skeleton·참조 채널링(ASM-20), 미완성 상태·구속 세트(ASM-21), 구성 표 CSV 왕복(ASM-22), 저장 복귀 경로·표시·파일 선택기(ASM-17, P0/W0).
