# BaroCSS Studio 어셈블리 실사용 Full QA 리포트

- **작성일**: 2026-12-16
- **테스트 환경**: `https://cad.barocss.com/?renderer=cpu` (프로덕션 배포본), Desktop `1440×900`, UI 언어 `한국어` *(참고: 프롬프트 지시에 따라 배포본 CPU 모드로 전수 QA를 수행함. 향후 60fps 실시간 드래그·대형 어셈블리 프레임 벤치마크 검증 시에는 로컬 `cad-studio` GPU 모드 실행으로 대체·보완 가능)*
- **코드 기준 커밋**:
  - `barocss/cad`: `93152b5f09b1edfbde595895d2f6cf339d1bda5c` (2026-12-16 20:59:27 +0900)
  - `barocss/cad-studio`: `15dc82e106a77f8e1cd14c06901abc5242b5d41a` (2026-12-16 19:35:12 +0900)
- **상세 케이스 목록**: [`qa-cases.md`](./qa-cases.md) (총 69개 케이스, 8개 축)
- **증거 스크린샷**: `./shots/` (총 11장)

---

## 1. 실행 요약 (Executive Summary)

총 **69개 QA 케이스**를 8개 축으로 수행한 결과:
- **PASS**: 24건 (34.8%)
- **PARTIAL** (기능은 동작하나 심각한 UX 결함·한영 혼용·거짓 솔버 판정 등 존재): 22건 (31.9%)
- **FAIL** (명백한 기능/정합성/IA 결함): 17건 (24.6%)
- **미노출** (상용 핵심 기능 또는 코드 스키마 존재하나 UI 미노출): 3건 (4.3%)
- **미확인** (이번 자동화 세션 미실행): 3건 (4.3%)

### 핵심 진단 한 줄 요약
> **엔진의 개별 능력(13종 메이트 생성, 정량적 과구속 원인 진단, 간섭 접촉/충돌 체적 분류, BOM 질량 합산, 로봇 8종 조인트 추출 및 URDF/MJCF/SDF/USD 내보내기)은 이미 상당 수준 구현되어 있으나, ① 솔버 브릿지 정합성 결함(`Solve: conflicting` 거짓 경보), ② 파편화된 단일 컬럼 UI와 치명적인 진입 동선 단절(리본에 부품 삽입·메이트 버튼 부재), ③ 극심한 한영 혼용 및 원시 토폴로지 ID 노출로 인해 상용 CAD 수준의 어셈블리 워크플로우에 크게 못 미친다.**

---

## 2. 최우선 결함 Top 7 (P0/P1 실사용 증거)

### [DEFECT-01] 공식 로봇 어셈블리 템플릿 8종 전부에서 `어셈블리 솔버 · BOM` 거짓 충돌/DOF 오판정 (P0 · 치명)
- **재현**: `템플릿` → `2R planar arm` / `SCARA arm` / `6R arm` / `Cartesian gantry` / `Pan-tilt camera head` / `Gear-coupled gripper` / `Four-bar linkage` / `Gear-driven joint` 로드 → `어셈블리` 탭 우측 패널의 `Solve:` 배지 확인 vs `조인트` 패널 대조.
- **실제 결과**:
  - `JOINTS` 패널은 모든 템플릿에서 정확한 관절(2~6축), 가동 범위, 기어비, 중력 토크, URDF/MJCF/SDF/USD 내보내기를 정상 표시한다.
  - 반면 **동일 문서의 `어셈블리 솔버 · BOM` 카드는 8종 전부에서 실패/오판정**을 표시한다:
    - `2R planar arm`: `Solve: conflicting · 7 DOF` (기대: 2 DOF)
    - `SCARA arm`: `Solve: conflicting · 9 DOF` (기대: 4 DOF)
    - `6R arm`: `Solve: conflicting · 11 DOF` (기대: 6 DOF) — 근거: [`shots/10-6r-solve-conflict.png`](./shots/10-6r-solve-conflict.png)
    - `Cartesian gantry`: `Solve: over-constrained · 8 DOF` (기대: 3 DOF)
    - `Pan-tilt camera head`: `Solve: conflicting · 7 DOF` (기대: 2 DOF)
    - `Four-bar linkage`: `Solve: conflicting · 11 DOF` (기대: 1 DOF 폐루프)
    - `Gear-coupled gripper` / `Gear-driven joint`: `Solve: under-constrained · 12 DOF`
- **코드 교차 검증 (`04-current-state-code.md`)**: `sdkAssemblyBridge.ts:L203-L275`에서 베이스 파트 참조 ID(`'root'` vs `'base'`) 매핑 불일치로 베이스 메이트가 누락되고, 커널 SE(3) LM 솔버(13종)와 `@barocss/cad-model` DAG 솔버(16종)가 이원화되어 있어 발생한 구조적 결함이다. 사용자는 공식 예제를 열자마자 빨간/경고 솔버 충돌을 보게 되어 제품 신뢰도를 즉시 상실한다.

### [DEFECT-02] 어셈블리 리본의 핵심 CTA 누락 및 메이트 생성 동선 매몰 (P0 · IA 치명)
- **실제 결과**: `어셈블리` 리본([`shots/01-assemble-ribbon-ko.png`](./shots/01-assemble-ribbon-ko.png))에 나열된 13개 도구(`어셈블리 컷`, `간섭 검사`, `측정`, `정렬`, `균등 배치`, `면 사이 중앙 정렬`, `스냅 이동`, `면에 배치`, `조립 단계`, `간극`, `BOM`, `조인트`, `변형`) 중 **가장 빈번한 핵심 행동인 '부품 삽입(Insert Part)'과 '메이트 추가(Add Mate)'가 아예 존재하지 않는다.**
  - 부품을 넣으려면 상단 공용 아이콘 바의 영어 `Library` 드로어를 찾아 열어야 하며(`shots/03-library-place-ko.png`), 드로어 안의 `Insert`와 `Place` 차이에 대한 설명이 전혀 없다.
  - 메이트를 걸려면 트리의 인스턴스를 먼저 선택하고 → 우측 인스펙터를 최하단까지 스크롤해 → 숨겨진 `MATES` 섹션의 `+ Mate`를 눌러야 한다([`shots/04-instance-inspector-ko.png`](./shots/04-instance-inspector-ko.png), [`shots/05-mate-panel-ko.png`](./shots/05-mate-panel-ko.png)).

### [DEFECT-03] 단일 280px 우측 패널 충돌·하이재킹·중복 BOM (P0 · 레이아웃 치명)
- **실제 결과**:
  1. `MATES`, `JOINTS`, `BOM`, `STEPS`, `ASSEMBLY CUT`, `측정`, `표시(간섭/간극)` 등 7개 이상 패널이 **단일 280px 우측 컬럼**을 상호 배타 제어 없이 다툰다.
  2. `측정` 활성화 시 `Escape`를 누르기 전까지 우측 패널을 점유(하이재킹)하며, `ASSEMBLY CUT`과 `STEPS`가 서로 뒤에 중첩된다([`shots/08-steps-panel-ko.png`](./shots/08-steps-panel-ko.png)).
  3. `BOM` 클릭 시 **2단 중복 BOM 패널**이 동시에 렌더링된다.
  4. `STEPS`를 `Close steps`로 닫으면 원래 `속성` 탭이 아닌 `표시` 탭에 고립된다.
  5. `간섭 검사`와 `간극`이 동일한 `표시 → 간극` 오버레이 토글을 공유하여 어떤 검사가 활성화된 상태인지 구분하기 어렵다.
  6. 인스턴스 인스펙터에 `고스트` 버튼이 중복 2회 노출된다([`shots/04-instance-inspector-ko.png`](./shots/04-instance-inspector-ko.png)).

### [DEFECT-04] 메이트 위자드 원시 토폴로지 ID 180개 노출 및 Step 2 오표기 (P0 · 사용성 치명)
- **실제 결과**([`shots/05-mate-panel-ko.png`](./shots/05-mate-panel-ko.png)):
  - 면/축 선택 `<select>` 드롭다운에 `lib1_b1x.side8` 형태의 **내부 원시 토폴로지 ID 180개**가 필터·그룹·시각 이름 없이 평면 나열된다.
  - Step 2(이동할 부품 선택 단계)의 라벨과 안내 문구가 여전히 `"Reference of"` / `"Pick reference"`로 잘못 표기되어 있다.
  - `Gear`, `Rack and Pinion`, `Slot` 생성 실패 시 원인을 설명하지 않고 영문 범용 메시지 `"Check mate conflict or pick compatible faces"`만 출력한다.
  - 메이트 생성 후 `Type` 변경 드롭다운은 15종에서 11종(`Concentric`, `Tangent`, `Path`, `Slot` 누락)으로 축소되나 비활성/제외 이유를 알려주지 않는다.

### [DEFECT-05] 하단 멀티탭 환상(`A 어셈블리 2`) 및 `B 변수·BOM` 탭 결함(`cad-studio#589`) (P0 · 문서 모델)
- **실제 결과**:
  - 하단 `+ → A 어셈블리`로 `A 어셈블리 2` 탭을 추가해도 독립된 빈 어셈블리가 생성되지 않고 기존 `Bracket-01` 단일 `StudioDoc`을 그대로 공유한다([`shots/02-assembly1-tab-ko.png`](./shots/02-assembly1-tab-ko.png)).
  - 하단 `B 변수·BOM` 탭을 클릭하면 상단 리본이 `설계`로 강제 전환되며 `변수`/`설계 테이블`/`CONFIGURATIONS`/`Derived Part`만 좌측에 열릴 뿐 **BOM 테이블은 전혀 렌더링되지 않는다**(`hasTable: false`).

### [DEFECT-06] `6-DOF Industrial Robot Arm` 대표 템플릿 정적 바디 방치 및 변환 시 바디 4배 폭증 (P1)
- **실제 결과**([`shots/11-6dof-static-template.png`](./shots/11-6dof-static-template.png)):
  - 대표 로봇 템플릿인 `6-DOF Industrial Robot Arm`이 정적 바디 7개(`base_link..tcp`), 인스턴스 0, 메이트 0, 조인트 0(`아직 어셈블리 조인트가 없습니다`) 상태로 배포되어 있으며, 초기 상태에서 이미 `간섭 4건` (`119131.8 MM³`)이 존재한다.
  - `조인트` 패널의 `바디 7개를 어셈블리 부품으로 변환 · 메이트 추가` 버튼을 클릭하면 인스턴스 7개(`Base feature (base_link)` …)가 생성되지만, 좌측 트리의 **바디 개수가 `바디 7`에서 `바디 28`로 4배 폭증**한다.

### [DEFECT-07] 한국어 모드 내 극심한 한영 혼용 및 오류 토스트 잔류 (P1 · 완성도)
- **실제 결과**: UI 언어를 `한국어`로 설정해도 다음 핵심 영역 전체가 영어 원문으로 노출된다:
  - 상단 공용 바(`Undo`, `Redo`, `New part`, `Library`, `Save`, `More tools`)
  - `Library` 드로어 전체(`Insert`, `Place` 포함)
  - `MATES` 위자드·타입명·충돌 진단 문구 전체
  - `JOINTS` 패널 전체(`The current pose is a preview...`, `Base link`, `holds 0 N·mm against gravity`, `Apply`, `Cancel`)
  - `STEPS`, `ASSEMBLY CUT`, `PATTERN`, 인컨텍스트 편집 상단 배너(`Finish`/`Cancel`)
  - 리본 배치 도구 토스트: `"정렬 — 필수: 대상 2개 이상Select two or more bodies/parts..."` (한글과 영어 사이 공백 누락), `면 사이 중앙 정렬`의 내부 도메인 필터 문구(`"Only ordinary made parts are supported; nested, library, fastener, frame/plate and default-purchased elements..."`) 직접 노출.
  - 메이트 오류 토스트가 다른 도구로 전환해도 자동 해제되지 않고 화면에 잔류한다.

---

## 3. 축별 상세 관찰 결과

### 3.1 Axis 1: 부품 배치·조작
- **강점**: `복제`(1→2), 선형 패턴 `Make pattern`(2→4), `Fix`/숨김/투명도(10~100%), `Undo`/`Redo`(4→2→4) 등 기본 인스턴스 조작과 `면에 배치`(`Gap/Embed`, `회전`, `법선 뒤집기`, `Clamp to face`, 단축키 `R/F/C/Alt+스크롤`) 플로팅 패널의 인터랙션 설계는 실용적이다.
- **결함**: 리본에 부품 삽입 CTA 부재, `Library`의 `Insert` vs `Place` 의미 불명확 및 `Esc` 미종료, `고스트` 중복 버튼, `면 사이 중앙 정렬`의 불친절한 영문 거부 문구.

### 3.2 Axis 2: 메이트 16종
- **생성 성공(13종)**: `Coincident`, `Distance` (10 mm), `Angle` (90°), `Concentric`, `Tangent`, `Cam`, `Fastened`, `Ball`, `Universal`, `Cylindrical`, `Path` (`u=0.5`), `Screw` (`P=2 mm RH`), `Lock` 버튼(`fully placed by its mates`).
- **생성 실패·가이드 부재(3종)**: `Gear`, `Rack and Pinion`, `Slot` — 모두 `"Check mate conflict or pick compatible faces"`만 출력하고 필요한 선행 메이트/원통면/경로 조건을 제시하지 않음.
- **UI 병목**: 180개 원시 토폴로지 ID 드롭다운, Step 2 오표기(`Reference of`), 생성 후 타입 변경 드롭다운 15→11종 축소.

### 3.3 Axis 3: 조인트·모션
- **강점**: `Concentric` + `Coincident` 조합에서 `Continuous +Z` 1-DOF 조인트를 자동 추출하고, 포즈 입력 → `Apply` → `Add waypoint` → `Check path` → `Save as motion` 및 `URDF`/`MJCF`/`SDF`/`USD` 4종 내보내기까지 일관된 로보틱스 파이프라인을 제공한다.
- **결함 및 갭**:
  - `Cylindrical` 단독 메이트는 비고정 부품에서 더미 링크 분해(`Prismatic +Z` + `Continuous +Z`)로 동작하지만, 코드 분석(Agent D, `robot/joints.ts:L264-L270`)상 한쪽이 `grounded: true`이면 `MOTION_UNSUPPORTED`로 실패하는 비대칭 동작을 UI가 안내하지 않는다.
  - **조인트 가동 한계(min/max), 토크, 속도 편집 UI가 미노출**되어 읽기 전용 표시만 가능하다.
  - 포즈가 설계 파일에 저장되지 않는다는 경고(`The current pose is a preview. Save does not include it in the design file.`)가 영문으로만 표시된다.

### 3.4 Axis 4: 솔버·과구속·진단
- **강점**: 과구속 `Distance = 10 mm`를 `Concentric`+`Coincident` 위에 추가하려 할 때 `"Conflicts with Concentric 1 and Coincident 2: they hold T-slot profile 20 20×20 10 mm from where this mate puts it."`처럼 **충돌 대상 메이트 이름과 정량적 오차(10 mm)를 정확히 짚어내는 진단 품질**은 상용 CAD에 견줄 만큼 우수하다([`shots/07-overconstrained-conflict-ko.png`](./shots/07-overconstrained-conflict-ko.png)).
- **치명 결함**:
  - 정작 `어셈블리 솔버 · BOM` 요약 배지는 `sdkAssemblyBridge.ts` 버그로 인해 정상 로봇 템플릿 8종 전부에서 `conflicting` / `over-constrained` / `under-constrained`를 오판정한다.
  - 충돌 진단 메시지에 원클릭 해결 액션("충돌 메이트 억제", "이전 메이트 편집", "하이라이트")이 없다.
  - 3D 뷰포트 직접 마우스 드래그 시 실시간 솔버 추종은 이번 자동화 세션에서 `미확인`.

### 3.5 Axis 5: 인컨텍스트 편집·하위 어셈블리·구성
- **인컨텍스트 편집 (`파트 편집`)**: 진입·종료 시 기존 메이트 2개가 온전히 보존된다([`shots/09-in-context-edit-ko.png`](./shots/09-in-context-edit-ko.png)). 그러나 **진입 시 리본이 `어셈블리`에 머물러 있어 `설계`로 자동 전환되지 않고**, 상단 종료 배너가 `Finish`/`Cancel` 영어다.
- **구성·설계 테이블·파생 파트**: `B 변수·BOM` 탭 좌측에 `설계 테이블`, `CONFIGURATIONS`, `Derived Part`가 존재하나 어셈블리 맥락과 단절되어 있다.
- **미노출**: 하위 어셈블리 계층 생성/Flexible·Rigid 전환, 부품 대체(Replace Component), 대형 어셈블리 경량 모드(Lightweight)는 UI 미노출.

### 3.6 Axis 6: 검사·BOM·분해·단계
- **강점**:
  - BOM 질량 합산 정확도 검증 완료(`Bracket-01` 43.15 g + 2×`T-slot` 114.39 g = `157.5 g`).
  - 간섭 검사는 단순 충돌 여부를 넘어 `미세 압입 자동 분류 (≤ 0.05 mm)`, `Contact` vs `Collision`, 침투 깊이(mm), 간섭 체적(mm³)을 정량 산출한다([`shots/11-6dof-static-template.png`](./shots/11-6dof-static-template.png)).
  - `STEPS` Step 1 생성(`Connections 2`), `Play/Repeat/Explode` 및 분해 슬라이더(`0% → 50% → 0%`) 정상 동작.
- **결함**: BOM 2단 중복 패널, `측정` 패널 하이재킹, `STEPS`/`ASSEMBLY CUT` 중첩, `Close steps` 후 `표시` 탭 고립, `간섭 검사`/`간극` 오버레이 토글 중복.

### 3.7 Axis 7: 로봇·기구 템플릿 9종
- 8종(`2R`, `SCARA`, `6R`, `Cartesian`, `Pan-tilt`, `Gripper`, `Four-bar`, `Gear-joint`)은 `JOINTS` 추출·포즈 제어·내보내기 모두 우수하나 **`어셈블리 솔버 · BOM`이 8종 전부 오판정**.
- 1종(`6-DOF Industrial Robot Arm`)은 정적 바디 7개·간섭 4건 상태로 방치되어 있고, 변환 버튼 클릭 시 `바디 7 → 바디 28` 폭증 결함 발생.

### 3.8 Axis 8: 문서 흐름·저장·내보내기
- `Undo`/`Redo` 정상 동작 확인.
- `A 어셈블리 1`/`A 어셈블리 2` 단일 문서 공유, `B 변수·BOM` BOM 미노출, `New part` → `어셈블리` 빈 상태 가이드 부재는 모두 `FAIL`.
- `Save` 후 새로고침 복원 및 `STEP AP242` 라운드트립은 이번 세션에서 `미확인`(단, `More tools` 메뉴에서 STEP 내보내기 즉시 미검출 확인).

---

## 4. 스크린샷 근거 인덱스

| 파일명 | 촬영 대상 및 입증 결함 |
|---|---|
| [`shots/01-assemble-ribbon-ko.png`](./shots/01-assemble-ribbon-ko.png) | 한국어 모드 `어셈블리` 리본 — 부품 삽입·메이트 버튼 부재, 상단 바 영문 혼용 |
| [`shots/02-assembly1-tab-ko.png`](./shots/02-assembly1-tab-ko.png) | 하단 `A 어셈블리 1` 탭 — 단일 `StudioDoc` 공유 구조 |
| [`shots/03-library-place-ko.png`](./shots/03-library-place-ko.png) | `Library` 드로어 — 100% 영문 UI, `Insert` vs `Place` 설명 부재 |
| [`shots/04-instance-inspector-ko.png`](./shots/04-instance-inspector-ko.png) | 인스턴스 인스펙터 — `고스트` 중복 버튼 2개, 최하단 매몰된 `MATES` |
| [`shots/05-mate-panel-ko.png`](./shots/05-mate-panel-ko.png) | `MATES` 위자드 — 180개 원시 토폴로지 ID 드롭다운, Step 2 `"Reference of"` 오표기 |
| [`shots/06-cylindrical-joints-ko.png`](./shots/06-cylindrical-joints-ko.png) | `Cylindrical` 메이트 후 `JOINTS` 더미 링크 분해 및 패널 전체 영문 노출 |
| [`shots/07-overconstrained-conflict-ko.png`](./shots/07-overconstrained-conflict-ko.png) | 과구속 `Distance=10` 거부 및 정량 진단 문구(영문 전용, 해결 액션 부재) |
| [`shots/08-steps-panel-ko.png`](./shots/08-steps-panel-ko.png) | `STEPS` 패널 — 우측 단일 280px 컬럼 충돌 및 영문 혼용 |
| [`shots/09-in-context-edit-ko.png`](./shots/09-in-context-edit-ko.png) | 인컨텍스트 편집(`파트 편집`) — `어셈블리` 리본 고정(설계 자동 전환 실패), `Finish`/`Cancel` 영문 |
| [`shots/10-6r-solve-conflict.png`](./shots/10-6r-solve-conflict.png) | 공식 `6R arm` 템플릿 — `JOINTS 6` 정상이나 우측 `Solve: conflicting · 11 DOF` 거짓 오판정 |
| [`shots/11-6dof-static-template.png`](./shots/11-6dof-static-template.png) | `6-DOF Industrial Robot Arm` — 바디 7개 정적 상태, `간섭 4건 (119131.8 MM³)`, `36 DOF` |


## 통합 병합 부록 (자체 조사, 2026-12-16 승인 반영)

> ID 주의(D-1): 자체 조사의 ASM-BASE ID는 기준선과 의미가 달라 그대로 쓰지 않는다. 신규 항목만 ASM-BASE-046~055로 재번호했다.
# Studio 어셈블리 full QA 보고서 (담당 E)

- 작성 시작: 2026-12-16, subagent (E 담당 1차 — 케이스 설계 + 기존 실측 반영) / 2차 브라우저 실측 반영: 2026-12-16 21:35~21:42 KST / 3차 반영: 2026-12-16 21:52~22:01 KST / 4차 브라우저 실측 반영: 2026-12-16 22:14~22:18 KST
- 환경: https://cad.barocss.com/?renderer=cpu, 한국어 UI, 데스크톱 (CPU 렌더러)
- 케이스 목록·판정: [qa-cases.md](qa-cases.md), 스크린샷: shots/ 비어 있음 — 2차 실측 캡처는 브라우저에만 있고 파일로 저장되지 않음(2026-12-16 확인)

## 수행 범위와 한계 (중요)

1차 작성은 같은 날 부모 에이전트 브라우저 실측 두 회차(어셈블리 기본 흐름, 로봇팔 구성)를 케이스 체계에 옮긴 것이다. 2차(2026-12-16 21:35~21:42 KST, cad.barocss.com/?renderer=cpu, 한국어, 뷰포트 1920×959→1384×988 변동 기록)는 브라우저 full QA 보완 실측 결과를 반영했다: 메이트 전 종류, 조인트 직접 구성, 과구속, 인컨텍스트 편집, BOM 대조, 로봇 샘플 전수 포즈, 문서 흐름, UX 측정. 스크린샷은 브라우저 캡처에만 있고 파일로 없음(qa/shots/ 비어 있음). Ball/Universal/Cylindrical은 전환 실행만 하고 신규 생성은 미수행이며, 인컨텍스트 형상 수정 후 메이트 유지는 BLOCKED다.

## 판정 분포 (2026-12-16 8차 기준)

전체 85케이스: PASS 49 (부분·노출 포함), FAIL 25, BLOCKED 4, 미노출 6, 판정 보류 1(ASM-QA-405 성능 체감), 미수행 0. (8차 실측 23:49~23:58 KST: Path/Slot/Auto 신규 215·216·217 추가 — Auto PASS, Path/Slot은 생성·u 편집·삭제 PASS이나 뷰포트 드래그 FAIL로 FAIL(부분); Tangent 213도 드래그 FAIL 확정으로 PASS→FAIL(부분) 재분류; 정점-정점 측정 603 PASS 확정)
(1차 보고서의 "56케이스"는 오산이었다. 실제 케이스 수는 1차 시점 69개, 2차에 로봇 샘플 4개 추가로 73개, 3차에 4개 추가로 77개, 4차에 5개 추가로 82개.)

## 핵심 FAIL

1. **저장 후 새로고침 시 어셈블리 소실 (ASM-QA-801, 중대·재분류)**: 3차에서 재현 — 새 문서 부품2+메이트, Save 토스트 'Untitled.bcad 저장됨 / 2 KB · 솔리드 0개', 새로고침 후 Bracket-01 복귀, 인스턴스/메이트 소실, 복구 대화상자 없음. 단 코드 분석(04-current-state-code.md §8)상 파일 직렬화 결함이 아니라 저장 후 복귀 경로 부재 + 토스트 솔리드 수 표시 결함으로 재분류한다. 4차에서 저장 다운로드 PASS로 75KB .bcad 실제 파일을 확보했으나(ASM-QA-806), 재열기는 Open/Ctrl+O 파일 선택기 미노출로 BLOCKED(ASM-QA-807)라 파일 무결성 확정은 여전히 후속 검증 필요. 토스트 '솔리드 1개'는 인스턴스+메이트가 있어도 베이스만 세는 표시 결함으로 확정.
2. **로봇 템플릿이 조립 상태가 아님 (ASM-QA-703)**: 어셈블리 분류 "6-DOF Industrial Robot Arm"은 정적 바디 7개, 인스턴스 0, 관절 미연결, 간섭 4건, 36 DOF.
3. **Four-bar 루프 추종 실패 (ASM-QA-707)**: 포즈 적용 시 링크가 분리된다. 로봇 샘플 8개 중 6R 외 7개 포즈 검증에서 유일한 FAIL. Spherical wrist/Differential/Loop 이름은 목록에 미노출(ASM-QA-706/707).
4. **Cylindrical 메이트 단독으로 조인트 불인정 (ASM-QA-303/208)**: 생성·전환은 되나 "MOTION_UNSUPPORTED … it is excluded." 경고와 함께 모션에서 제외. 단 Concentric+Coincident 직접 구성은 Continuous +Z 조인트로 인정되고 포즈 45° 적용까지 PASS(ASM-QA-301).
5. **파트 삽입 전용 명령 부재 (ASM-QA-102)**: 팔레트 검색 결과 없음에 더해, Insert part 버튼은 삽입 대화상자 없이 BOM 패널만 연다. 라이브러리 Place(2클릭)가 사실상 유일 경로.
6. **BOM 질량 불일치 (ASM-QA-604)**: 박스 부피·질량과 합산은 정확하나, 카탈로그 질량 1.1g 나사 삽입 시 총량이 +0.5g만 증가한다.
7. **안내 문구 신뢰성 (ASM-QA-401/403/907)**: 과구속 안내는 기존 Angle 1을 "Fastened 2"로 잘못 표기하고, Rack/Screw는 성공 후에도 거부 토스트가 잔류한다. 거부 문구 자체(Gear 평면 참조, XY-XY 충돌)는 정확하다.
8. **용어·선택 모델·언어 혼용 (ASM-QA-902/903/904)**: 파트/인스턴스/베이스 혼재, 클릭 대상이 모드 따라 부품↔면 전환, 영어 잔존.
9. **패널 잘림·겹침 (ASM-QA-906)**: 인스펙터 가로 잘림, MATES 패널 하단 밀림, 트리 말줄임, 인컨텍스트 Finish 버튼 가림.
10. **포즈 Undo 후 Redo 비활성 (ASM-QA-803)**, **하위 어셈블리 진입점 미노출 (ASM-QA-501)** — 3차: 우클릭 메뉴 없음, 팔레트 검색 무결과, 설계 노트에 nested excluded 명시.
11. **Cam 구동 불가 (ASM-QA-204)**: 생성되나 unsolved, 구동 슬라이더 없음, CAM_NOT_SEATED 경고. Connector 기준은 [CONNECTOR_KIND] 오류.
12. **Rack and Pinion 조건부 FAIL (ASM-QA-210)**: 고정 시 거부 문구 정확, 고정 해제 후 생성·구동 되나 자유도 'unsolved (mate conflict)'.
13. **구성 전환 FAIL (ASM-QA-503)**: Row 추가/Apply 되나 오버라이드는 Name뿐, 숨김 상태가 구성 전환에 반영 안 됨.
14. **호버 프리뷰 FAIL/미노출 (ASM-QA-908)**. 메이트 오류 표시는 배너+사유+코드 경고로 PASS이나 영어 문구 혼합(ASM-QA-909).
15. **패스너 자동 배치 FAIL (ASM-QA-111, 4차)**: Insert 시 홀/슬롯이 아닌 옆에 배치되고 인스턴스가 아닌 바디로 들어간다. Place는 인스턴스로 들어가 두 경로의 결과 종류가 불일치한다.
16. **접촉 정지 FAIL (ASM-QA-407, 4차)**: 드래그 메이트 추종(평면 슬라이드)은 PASS(ASM-QA-404)이나, 접촉 정지가 없어 상대 부품을 관통하고 경고도 없다.
17. **표시 상태 복원 FAIL(부분) (ASM-QA-506, 4차)**: 표시 상태 전환과 기본 복원은 PASS이나 저장된 상태 클릭 복원은 FAIL.
18. **관절 한계 편집 진입점 부재 (ASM-QA-304, 7차)**: 한계 표시와 자세 입력 강제(초과 시 "The value must be at most 170 degree." 거부)는 PASS이나, 한계 값 자체를 바꾸는 입력 필드가 관절 행/텍스트 클릭·더블클릭/우클릭/메이트 패널 어디에도 없다. 샘플 템플릿 한계가 사실상 고정값.

## 확인된 강점 (PASS 근거)

- 메이트: Coincident/Distance/Angle/Fastened/Gear 신규 생성 PASS, 3차에서 Ball/Universal/Cylindrical/Screw 신규 생성 PASS(자유도 표시, Screw 구동 180° Δz 1.00mm). Gear 구동각 30°에서 A 30°/B -30° 연동. 메이트 생성은 약 7~8회 선택(ASM-QA-905).
- 검사/교환(3차): 간섭 쌍별 겹침 부피 858.90mm³·침투 2.649mm 표시(겹침 전용 하이라이트 미확인), BOM 풍선 PASS(다단계 미확인), STEP 내보내기 PASS(19KB, 3 solids, 왕복 검증 완료; 인스턴스 2개인데 솔리드 3개 출력). STEP 가져오기는 파일 선택기 미노출로 BLOCKED(ASM-QA-805).
- 조인트 직접 구성: Concentric+Coincident → Continuous +Z 인정, 포즈 45° 적용. 과구속·충돌 거부 안내 자체는 동작(문구 오표기는 별도 FAIL).
- 인컨텍스트 편집 진입·복귀 PASS, 메이트 유지(형상 수정 후 유지는 BLOCKED).
- 로봇 샘플 실제 목록 8개(2R, SCARA, 6R, Cartesian, Pan-tilt, Gear gripper, Four-bar, Gear-driven) 중 Four-bar 외 전부 포즈 적용 PASS.
- 간섭 검사·분해 뷰·조립 단계 패널 동작, BOM 박스 수치 정확.
- JOINTS 패널 Motion/Workspace/경로 충돌/URDF·MJCF·SDF 내보내기 실행 PASS(7차, ASM-QA-709). USD는 토스트상 생성되나 다운로드 파일 미확인.
- 4차: 저장 다운로드 PASS(75KB .bcad 확보, ASM-QA-806), 분해 ×0.5/×1/×2 순환 PASS(×2에서 슬라이더 설명 0~100%와 불일치, ASM-QA-605), 조립 단계 재생 PASS(인스턴스만 단계 대상, 바디 거부, ASM-QA-606), 어셈블리 컷 체적 21,183→16,594mm³·삭제 시 복원(ASM-QA-607), 드래그 메이트 추종 평면 슬라이드 PASS(ASM-QA-404).

## 미수행 축 (후속 회차 필수)

인컨텍스트 형상 수정 후 메이트 유지(BLOCKED), USD 내보내기 파일 확인(709 부분 BLOCKED), 내보낸 URDF/MJCF/SDF 파일 내용 검증, 빈 어셈블리 탭 전환(BLOCKED), STEP 가져오기(BLOCKED, 파일 선택기 미노출), 저장 파일 재열기 확인(ASM-QA-807 BLOCKED), 정점-정점 측정, 메이트 다수 솔버 부하 성능(405 정밀 측정), Tangent/Path/Slot 뷰포트 드래그 가로채임 원인(213/215/216 — 베이스 면 선택 우선).


## 배치 축 실측 (2026-12-16 21:34~21:52 KST, 뷰포트 1920×959, 한국어 UI)

수행 9케이스(ASM-QA-103~109, 213, 214): PASS 6(복제·패턴·고정/해제·숨기기/고스트/불투명도·Tangent 노출·Lock 노출), FAIL 1(정렬/균등/중앙), BLOCKED 1(스냅/면에 배치), 미노출 1(인스턴스 미러). 스크린샷은 브라우저 캡처로만 확인, 파일 저장 없음(qa/shots/ 비어 있음).

핵심 발견:
1. **정렬·균등 배치·면 사이 중앙 정렬 FAIL (ASM-QA-106)**: 자유 파트 2·3개를 트리 다중 선택(SELECTED PARTS, "2 free"/"3 free")해도 "정렬 — 필수: 배치된 파트 / Select existing top-level placed parts only…" 토스트만 반복, 패널 미개방. 안내와 실제 선택 상태가 모순.
2. **인스턴스 미러 미노출 (ASM-QA-104)**: "대칭 복사"는 바디 전용이라 인스턴스 선택 시 필수 조건 토스트만. 패턴은 PASS이나 인스턴스 미러 경로 없음.
3. **스냅 이동·면에 배치 BLOCKED (ASM-QA-107)**: 모서리/면 피킹이 잡히지 않아 진행 불가. 피킹 정밀도 문제인지 기능 문제인지 이 환경에서 확정 불가.
4. 복제·패턴·고정·숨기기·고스트·불투명도는 1클릭 토글로 PASS. 단 복제본 이름 "copy" 중복, 고스트 버튼명이 켜지면 "솔리드 선택"으로 바뀌는 용어 혼란, 배치 직후 원점 겹침으로 간섭 즉시 발생+카메라 과접근.
5. Mate type 전체 노출 확인: Auto/Coincident/Concentric/Distance/Angle/Tangent/Cam/Fastened/Ball/Universal/Cylindrical/Path/Slot/Gear/Rack and Pinion/Screw. Lock은 목록 밖 별도 "Lock to/Base part/Lock".
6. 겹침: 복구 다이얼로그("저장되지 않은 작업 복구…6-DOF Industrial Robot Arm")가 닫기 버튼 없이 뷰포트 좌상단을 전 과정 가림. 우측 패널 문장 가로 잘림("click a fac…"), 트리 이름 말줄임.

다음 회차: 미수행 10건 중 슬라이드 조인트(302), 순환 참조(402), 드래그 반응성(404), flexible/rigid·구성(502/503), 간극·측정·어셈블리 컷(602/603/607), STEP 내보내기(802), 수치 편집(110) 우선.

## 검사 축 실측 (2026-12-16 21:54~22:07 KST, 뷰포트 1920×959, 한국어 UI)

수행 4케이스(ASM-QA-110, 602, 603, 607): PASS 4(부분 2 포함). 사전 구성: 기존 문서 Bracket-01(베이스 플레이트 64×32×8)에 T-slot profile 20 20×20 Place 후 수치 입력 X=100으로 분리(간극 26mm 상태). 스크린샷 파일 저장 없음(qa/shots/ 비어 있음). 저장/새로고침 미수행(801 소실 이슈 회피 지시).

핵심 발견:
1. **수치 편집·간극·측정·컷 모두 수치 정합 PASS**: 위치 X 0→100·회전 Z 45° 입력이 실제 이동/회전과 World/Bounds 갱신으로 반영(110). 간극은 자동 쌍 스캔 방식, Near 100에서 "mesh gap 26 mm"로 배치 거리와 정확히 일치(602). 측정은 면-면 거리 ≈27.86mm·각도 90.0°·ΔX 26.00으로 간극과 기하 정합, 모서리 길이 64.00mm 피킹 성공(603). 어셈블리 컷은 단면이 아닌 감산 컷으로, 인스턴스에 Ø10 관통 구멍 실제 적용·Edit/Delete 복귀 확인(607).
2. **모드 전환 결함 (607)**: 측정 활성 중 "어셈블리 컷" 클릭 시 전환되지 않고 "끝 · T-slot profile 20 20×20 (p1/b0) 대상을 찾을 수 없습니다. 새 끝 대상을 선택하세요." 오류만 표시 — 측정을 수동 종료해야 진입 가능.
3. **현재 모드 표시 신뢰성 (603/607)**: 측정·컷 수행 중에도 리본 하이라이트가 "간극"에 잔류. 측정 중 "Mate · Top Face · F Flip Z · Q 90°" 오버레이가 치수 라벨(≈27.86mm)과 겹침.
4. 경미: 간극 기본 Near 1mm에서 임계값 상향 안내 없음, 간극/컷 패널 영어 혼재, 컷 적용 전 미리보기 없음, Delete cut 확인 다이얼로그 없음, 인스펙터 하단 잘림. 정점 클릭 시 면으로 잡혀 정점-정점 측정은 미완(1회 시도, 미확인).

다음 회차: 미수행 5건 중 슬라이드 조인트(302), 순환 참조(402), flexible/rigid(502), 6-axis/Parallel gripper(708), 성능(405) 우선.

## 조인트·솔버 축 실측 (2026-12-16 22:17~22:31 KST, 뷰포트 1920×959, 한국어 UI)

수행 5케이스(ASM-QA-302, 402, 404 재확인, 502, 708): PASS 3(302/402 신규, 404 재확인), 미노출 2. 구성: Bracket-01 베이스에 T-slot profile 20 20×20, Slot nut M5 (20 series), Angle bracket 20 Place. 복구 다이얼로그는 누르지 않고 무시, 전 과정 좌상단 잔존. 스크린샷 파일 저장 없음(qa/shots/ 비어 있음). 저장/새로고침 미수행. 종료 시 문서는 gripper 템플릿으로 교체된 상태(저장 안 함).

핵심 발견:
1. **슬라이드 조인트 PASS (302)**: 수평면 Coincident 1개는 Prismatic+X/Y+Continuous+Z 3자유도로 분해 표시되고, 수직면 Coincident를 더하면 Freedom "free: 1 slide", JOINTS "Prismatic +X" 1개로 인정. Pose 10mm Apply는 미리보기(저장 배치 불변 안내 원문 확인). 회전(301)과 슬라이드 모두 메이트 조합으로 구성 가능, Cylindrical 단독 불인정(303)과 대비.
2. **순환 참조 거부 PASS (402)**: A-B, B-C 생성 후 C-A 시도 시 "Can't mate these faces" / "It closes a loop: T-slot profile 20 20×20 is itself placed by mates to Angle bracket 20. Fix one of the parts or delete a mate in the loop." 로 거부, 메이트 수·위치 불변. 원인 지목+해결 행동 제시로 안내 품질 양호(영어 문구).
3. **드래그 자유도 제한 재확인 (404)**: Prismatic+X 부품 드래그 시 X 0→29만 이동, 구속 방향 드래그는 불변, "Move X" 기즈모 표시. 단 메이트 면 위를 잡으면 드래그 대신 메이트 편집/"Select Other" 메뉴가 우선해 2회 실패 — 잡기 위치에 따른 선택 모델 혼란(903) 재확인.
4. **flexible/rigid 미노출 (502)**: 인스턴스 패널·우클릭(메뉴 자체 없음)·팔레트 검색 모두 없음. 하위 어셈블리 미노출(501)과 함께 중첩 구조 축 전체가 비어 있음.
5. **708 명칭 정정**: "6-axis Robot Arm"/"Parallel gripper" 템플릿은 검색 무결과로 존재하지 않음(이전 기록 정정). Gear-coupled gripper는 인스턴스 2개·JOINTS 2개 기어 결합 회전 구조로 정상 연결 상태.

다음 회차: 미수행 1건 성능(405, 부품 수 증가 시 솔버/드래그 체감) + 부분 케이스 보완(Tangent 생성 213, Lock 체결 214, 조립 단계 재생 606, Motion/Workspace/내보내기 실행 709, 관절 한계 직접 편집 304, 메이트 Undo 경계 803).

## 메이트 생명주기 보완 실측 (2026-12-16 22:47~22:53 KST, 뷰포트 1920×959, 한국어 UI)

수행 5케이스(ASM-QA-213, 214, 201, 803, 405): PASS 4(213은 드래그 접촉 미확정 포함), 판정 보류 1(405 체감). 구성: Bracket-01에 T-slot profile 20 20×20, Screw boss M2 Place. 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음). 종료 시 인스턴스 22개·메이트 1개(Tangent만 잔존), 미저장 상태.

핵심 발견:
1. **Tangent 생성 PASS (213)**: Screw boss M2 원통면–베이스 상면 즉시 생성, Freedom "free: 2 slides · 2 turns", Z=10.2(상면 8+반경 2.2) 접촉 자세, 수치 이동 시 접촉 유지. 평면-평면은 "Tangent needs a round face…"로 정확히 거부. 단 캔버스 드래그는 메이트 편집 툴팁이 우선해 위치 변화가 없어 드래그 접촉 유지는 미확정 — 선택 모델 혼란(903) 재확인.
2. **Lock 체결·해제 PASS (214)**: 체결 시 Freedom "fully placed by its mates", 수치 입력이 조용히 되돌아가고(오류 문구 없음) 드래그 불변. 해제는 Edit mate의 Delete mate뿐이라 "Lock 해제"라는 이름의 경로가 없음(용어/발견성 약점).
3. **메이트 값 편집·삭제 PASS (201)**: Distance 10→25mm 편집이 Z 18→33 실제 이동으로 반영, 삭제 시 위치 유지·Freedom 복귀.
4. **메이트 Undo/Redo PASS (803 부분)**: 생성 Undo→Redo, 삭제 Undo→Redo 모두 메이트 수·위치·Redo 활성 상태 일치, 토스트 원문 확인. 포즈 Undo 후 Redo 비활성 FAIL은 잔존해 803은 FAIL(부분) 유지.
5. **성능 판정 보류 (405)**: 인스턴스 22개까지 복제·선택 체감 즉각, 오류 없음. 하단 "71 ms"는 개수와 무관하게 동일해 성능 수치로 쓸 수 없음. 복제본 이름 "copy copy copy…" 누적은 트리 가독성 결함.

다음 회차: Motion/Workspace/내보내기 실행(709), 관절 한계 직접 편집(304), 인컨텍스트 형상 수정 후 메이트 유지, 정점-정점 측정, 메이트 다수 솔버 부하 성능 정밀 측정.

## 로봇 모션·내보내기 실행 실측 (2026-12-16 23:17~23:47 KST, 뷰포트 1920×959, 한국어 UI)

수행 2케이스(ASM-QA-304, 709): PASS(부분) 1, FAIL(부분) 1. 구성: 템플릿 "6R arm — Six revolute joints with limits, torque and speed"(문서 arm-6r, 회전 조인트 6개). 복구 다이얼로그(Bracket-01)는 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음). 종료 시 홈 자세·웨이포인트 삭제로 초기 상태 복귀, 미저장.

핵심 발견:
1. **Motion/Workspace/경로 검사 실행 PASS (709)**: 웨이포인트 추가/삭제, 재생 1.52s 실제 움직임, 동영상 WebM 다운로드(413,446B). Workspace N=20000 실행 시 점군+"Workspace of 20000 poses: 17946 voxels of 10 mm, reach 366.6 mm, best manipulability 7.989e-3". 경로 간섭 검사 "Clear: the whole move certified, 1.524 s over 2 segments (11 steps); least clearance 20.00 mm at t 1.251 s, link 1 – link 3". 링크 질량 합계 741.4g=268.6+6×78.8 정합.
2. **내보내기 부분 PASS (709)**: URDF/MJCF/SDF zip 다운로드 확인(31,161/31,337/31,231B, 내용 미검증). 재질 미지정 링크는 aluminium 가정 경고 표시. MJCF는 완료 토스트 미확인. USD는 2회 모두 "USD written" 토스트와 "UsdPhysics has no attribute for a gear coupling or a joint's effort and velocity limits: they are kept as barocss: custom attributes." 경고가 떴으나 다운로드 캡처 실패로 파일 미확인(BLOCKED).
3. **관절 한계 편집 진입점 부재 FAIL(부분) (304)**: 한계 표시(-170°…170° 등, 전부 2000 N·mm·180 °/s)와 자세 입력 강제(200° 입력 시 "The value must be at most 170 degree." 거부, 클램프 아님)는 PASS. 그러나 한계 값 편집 필드는 관절 행 클릭/한계 텍스트 클릭·더블클릭/우클릭/메이트 패널 5경로 모두 없음.
4. UX: [조인트] 버튼이 JOINTS↔BOM 패널 토글이라 처음 누르면 JOINTS가 사라져 보임. Workspace h 입력칸이 실행 전부터 invalid(빨강) 표시인데 실행은 정상. 링크 질량 목록은 패널 하단 스크롤 필요.

다음 회차: USD 파일 확인·내보낸 URDF/MJCF/SDF 내용 검증, 인컨텍스트 형상 수정 후 메이트 유지, 정점-정점 측정, 메이트 다수 솔버 부하 성능 정밀 측정, Tangent 드래그 접촉 유지.

## Path/Slot/Auto 메이트·드래그 보완 실측 (2026-12-16 23:49~23:58 KST, 뷰포트 1920×959, 한국어 UI)

수행 5케이스(ASM-QA-215, 216, 217 신규, 213·603 보완): PASS 2(217, 603 확정), FAIL(부분) 3(215, 216, 213 재분류). 구성: Bracket-01에 T-slot profile 20 20×20, Screw boss M2 Place(인스턴스 2). 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음). 종료 시 메이트 1개(Tangent 1), 미저장.

핵심 발견:
1. **Path/Slot 생성·값 편집·삭제 PASS, 뷰포트 드래그 FAIL (215/216)**: Path는 Base Edge 64mm→Screw boss Bottom face로 "Path 1 · u=0.5" 생성, u 0.5→0.75 시 X 32→48mm 경로 추종. Slot은 Edge→Round face Ø4.4로 "Slot 1 · u=0.5", u 0.5→0.25 시 X 32→16mm. 그러나 안내 문구가 약속한 "drag part in viewport"는 Free drag 상태에서 보스 상부/리브/커넥터 점·Move X 기즈모를 잡아도(Path 8회, Slot 2회) 매번 베이스 상면/측면 선택("Mate · Top Face · F Flip Z · Q 90°")에 가로채여 u·위치 불변.
2. **Tangent 드래그도 동일하게 FAIL (213 재분류)**: 접촉면이 아닌 보스 윗부분 드래그 4회+G키 이동 1회 모두 베이스 면 선택에 가로채여 X=16,Y=0,Z=10.2mm 불변. 메이트된 작은 부품은 뷰포트 드래그 진입 자체가 사실상 불가능 — 선택 모델 혼란(903)의 구체 사례. 접촉 유지 여부는 이동이 없어 미확인.
3. **Auto 추론 PASS (217)**: 평면-평면→Coincident(Rot X 180°, Z=8.6mm), 원통면-평면→Tangent(Rot X -90°, Z=10.2mm) 모두 즉시 추론 생성. 단 생성 후 Type 변경 드롭다운에 Auto/Concentric/Tangent/Path/Slot이 없어 해당 종류로는 전환 불가.
4. **정점-정점 측정 PASS (603 확정)**: 선택 필터 전체 선택 후 꼭짓점 바깥쪽 offset 클릭으로 정점 피킹, 거리 71.55mm(대각선 71.554 일치). 단 꼭짓점을 정확히 클릭하면 모서리로 잡혀 피킹 허용 오차가 직관과 반대.

다음 회차: 인컨텍스트 형상 수정 후 메이트 유지, USD 파일 확인·내보낸 URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정, 드래그 가로채임이 부품 크기/카메라 각도 조건인지 확인.

## 드래그 가로채임 조건·인컨텍스트 형상 수정 실측 (2026-12-17 00:39~00:47 KST, 뷰포트 1920×959, 한국어 UI)

수행 3케이스(ASM-QA-218·219 신규, 504 보완): FAIL(부분) 1, FAIL(관찰) 1, PASS(부분) 1. 누적 전체 87케이스 PASS 49, FAIL 27, BLOCKED 4, 미노출 6, 판정 보류 1, 미수행 0. 구성: Bracket-01 베이스에 T-slot profile 20 20×20, Screw boss M2 Place, 둘 다 베이스 Top face Coincident. 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음.

핵심 발견:
1. **드래그 가로채임은 잡은 지점 조건 (218)**: 프로파일 옆면(X0→47)·Screw boss 윗부분/기즈모 원점(Y0→32→2, 우측 뷰 포함)은 이동 성공. 프로파일 윗면·슬롯면, 기즈모 화살표 축, 베이스 숨김/고스트 후 기즈모 중심은 불변. 선택 필터(전체 선택/면/모서리/바디) 전환으로 풀리지 않음. 부품 크기·카메라 각도 가설은 기각, Tangent/Path/Slot 조건은 미시험이라 213/215/216 FAIL 유지.
2. **메이트 오버레이 잔존 (219)**: "Mate · Top Face · F Flip Z · Q 90°"가 메이트 완료 후·베이스 숨김/고스트에서도 사라지지 않음. 단 항상 드래그를 막지는 않음.
3. **인컨텍스트 형상 수정 후 메이트 유지 PASS (504)**: "파트 편집" 진입→Box 4×4×4 추가(139→203mm³)→"편집 완료" 후 메이트 2개·Freedom·위치 유지, Undo는 형상만 복귀. 단 라이브러리 부품 기존 피처는 "이 피처에는 편집 가능한 치수가 없습니다."라 치수 수정 경로는 미확인.

다음 회차: Tangent/Path/Slot 드래그를 잡은 지점별로 재시험(옆면/윗부분/기즈모 원점), USD 파일 확인·URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정.
