# 06. 상용 기준선 대비 갭 분석 (Gap Analysis)

- **작성일**: 2026-12-16
- **기준선**: [`../research/03-commercial-baseline.md`](../research/03-commercial-baseline.md) (`ASM-BASE-001` ~ `ASM-BASE-045`, 총 45개 항목)
- **근거 문서**:
  - 코드 기준: [`../qa/04-current-state-code.md`](../qa/04-current-state-code.md) (`barocss/cad@93152b5`, `barocss/cad-studio@15dc82e`)
  - 실사용 QA: [`../qa/05-full-qa-report.md`](../qa/05-full-qa-report.md), [`../qa/qa-cases.md`](../qa/qa-cases.md) (69건, 스크린샷 11장)
- **용어 기준**: [`../00-glossary.md`](../00-glossary.md)

---

## 1. 요약 통계 (Executive Summary)

### 1.1 전체 및 우선순위별 충족률

| 구분 | 총 항목 | 충족 | 부분 | 미충족 | 미확인 | 완전 충족률 | 충족+부분 |
|---|---:|---:|---:|---:|---:|---:|---:|
| **P0 (상용 필수)** | 25 | 1 | 8 | **13** | 3 | **4.0%** | 36.0% |
| **P1 (경쟁력)** | 14 | 0 | 10 | 4 | 0 | 0.0% | 71.4% |
| **P2 (차별화)** | 6 | 0 | 2 | 4 | 0 | 0.0% | 33.3% |
| **전체 합계** | **45** | **1** | **20** | **21** | **3** | **2.2%** | **46.7%** |

> **핵심 해석**: BaroCSS CAD/Studio는 **부분 구현(20건, 44.4%)** 비율이 매우 높다. 즉, 백엔드·모델·개별 위젯의 원재료는 상당 부분 존재하지만 **① 이중/삼중 솔버·BOM 분열**, **② 스키마 선행 / Studio UI 미연결(9개 필드 참조 0건)**, **③ 리본·패널·i18n UX 붕괴**, **④ 외부 MCP/CLI 표면 단절** 때문에 상용 필수(P0) 완전 충족률이 **4.0% (1/25)**에 머물러 있다.

### 1.2 P0 미충족 13건 목록 (즉시 해결 대상)

| ID | 요약 | 주요 원인 층위 | 핵심 근거 |
|---|---|---|---|
| `ASM-BASE-001` | 멀티탭 독립 어셈블리 부재 (`A 어셈블리 2`가 단일 `StudioDoc` 공유) | 문서 모델, UI | `QA-08-01`, `StudioStageOverlays.tsx:L558-L585` |
| `ASM-BASE-003` | 단일 진실 원천 붕괴 (`Solve: conflicting` 거짓 경보 vs `JOINTS` 정상) | 문서 모델, 솔버, UI | `DEFECT-01`, `sdkAssemblyBridge.ts:L203-L275` |
| `ASM-BASE-008` | 어셈블리 리본에 부품 삽입·메이트 1급 CTA 누락 | UI | `QA-01-01`, `QA-02-01`, `cad-studio#620` |
| `ASM-BASE-009` | 3D 호버 메이트 커넥터 부재 (180개 원시 토폴로지 ID 드롭다운 노출) | UI, 커널 | `QA-02-01`, `shots/05`, `cad-studio#722` |
| `ASM-BASE-013` | 라이브 솔버 폐루프 거부(`It closes a loop`) 및 둔각/NaN 수치 결함 | 솔버 | `mates.ts:L257`, `mechanismSolver.ts` 미연결, `cad#4327`/`#4215` |
| `ASM-BASE-026` | 이중 BOM 엔진 충돌(2단 중복 패널) 및 `B 변수·BOM` 탭 미노출 | 문서 모델, UI | `QA-06-02`, `QA-08-02`, `cad-studio#589`/`#659` |
| `ASM-BASE-031` | 조인트 한계 편집 UI 미노출 + `grounded` 끝단 `cylindrical` `MOTION_UNSUPPORTED` | 솔버, UI | `QA-03-05`, `robot/joints.ts:L264-L270` |
| `ASM-BASE-032` | `doc.contactSets`와 뷰포트 Contact Stop·정밀 접촉 솔버 런타임 단절 | 솔버, UI | `useInstanceGizmo.ts:L233-L242`, `contactSolver.ts` 미연결 |
| `ASM-BASE-033` | 공식 로봇 템플릿 9종 결함 (`6-DOF` 정적 바디·간섭 4건, 8종 거짓 충돌) | 문서 모델, 솔버, UI | `QA-07-01~10`, `shots/10`, `shots/11` |
| `ASM-BASE-037` | 외부 MCP(어셈블리 9/37, 로봇 0/15) 및 CLI 어셈블리/로봇 표면 누락 | 에이전트 표면 | `04 §5.1`, `mcp.ts`, `cli.ts`, `cad#3718` |
| `ASM-BASE-042` | 10/100/1000 성능 예산 미충족 (500-부품 1.96s P0 회귀, QR 120 제한, 경량 없음) | 커널, 솔버, UI | `cad#4388`, `assembly-mate-solver.ts:L1213`, `cad-assembly.ts:L58` |
| `ASM-BASE-043` | 단일 280px 우측 패널 충돌·하이재킹(`측정`)·중복(`BOM`, `고스트`) | UI | `DEFECT-03`, `QA-06-04`, `shots/04`, `shots/08` |
| `ASM-BASE-044` | 한국어 모드 영문 범람(탑바·라이브러리·메이트·조인트·단계·배너·토스트) | UI | `DEFECT-07`, `ko.json` 키 누락 |

> **P0 미확인 3건 (즉시 검증 필요)**: `ASM-BASE-002` (저장/리로드 + STEP AP242 왕복), `ASM-BASE-014` (로컬 GPU 60fps 직접 드래그 솔버), `ASM-BASE-020` (TNP 95% 정량 유지율 벤치마크).

### 1.3 원인 층위별 갭 분포 (41건 미충족+부분 기준, 복수 층위 허용)

| 원인 층위 | 관여 항목 수 | 핵심 구조 병목 |
|---|---:|---|
| **UI (`cad-studio`)** | 32 | 리본 CTA 누락, 단일 280px 패널 충돌, 9개 스키마 미연결, 한영 혼용, 원시 ID 노출 |
| **솔버 (`cad` / `cad-model`)** | 15 | 3분 솔버 분열, 폐루프/접촉 솔버 미연결, `sdkAssemblyBridge` 매핑 버그, 둔각/NaN/앨리어싱 |
| **문서 모델 (`cad-model`)** | 14 | 단일 문서 탭 공유, 이중 BOM/구성 모델, `linkedDesigns`/`explodedViews`/`designTable` 단절 |
| **에이전트 표면 (`cad-cli` / `cad-react`)** | 7 | MCP 어셈블리·로봇 누락, 슬래시 경로 부재, JSX/Code-CAD 어셈블리 DSL 전무 |
| **커널 (`cad`)** | 7 | 간섭/간극 원통 테셀레이션·공면 오탐, 500-부품 회귀, 경량 LOD/공간 인덱스 부재, TNP 검증 |

---

## 2. 기준선 전체 45개 항목 갭 매트릭스

| ID | 우선순위 | 요구 요약 | 현재 상태 | 근거 (D 코드 / E 실사용 QA) | 원인 층위 | 핵심 갭 설명 |
|---|:---:|---|:---:|---|---|---|
| `ASM-BASE-001` | P0 | 독립 멀티탭 어셈블리 & 파트 탭 삽입 | **미충족** | E: `QA-08-01` (`shots/02`); D: `StudioStageOverlays.tsx:L558-L585` | 문서 모델, UI | `+ → A 어셈블리`가 새 문서를 만들지 않고 단일 `StudioDoc`을 재사용 |
| `ASM-BASE-002` | P0 | 저장/재열기 + STEP AP242 계층 왕복 | **미확인** | E: `QA-08-05`, `QA-08-06` 미실행; D: `sdkAssemblyBridge.ts:L358`, `cad#4320` | 커널, UI | AP242 내보내기 버튼이 BOM 하단에 매몰·미번역, 실제 라운드트립 미검증 |
| `ASM-BASE-003` | P0 | 솔버·조인트·BOM 단일 진실 원천 | **미충족** | E: `DEFECT-01` (`shots/10`); D: `04 §1.1, §2.2`, `sdkAssemblyBridge.ts:L203-L275` | 문서 모델, 솔버, UI | `'root'` vs `'base'` 누락 + 3분 솔버 + 2중 BOM으로 화면 내 상태가 자기 모순 |
| `ASM-BASE-004` | P0 | 2단 하위 어셈블리 + Flexible/Rigid | **부분** | D: `flexible.ts:L9-L10` (1단계만), `cad#4395`; E: `QA-05-02` 미노출 | 문서 모델, 솔버, UI | 1단계 Flexible 모델·인스펙터 토글은 존재하나 하위 어셈블리 생성·2단 중첩 미지원 |
| `ASM-BASE-005` | P1 | 외부 참조(Linked Design) 리비전·Relink | **부분** | D: `doc.linkedDesigns` MCP 4도구만 연결, Studio 0건 (`pendingParts` 레거시) | 문서 모델, UI | 모델·MCP는 선행 구현되었으나 Studio UI와 단절 |
| `ASM-BASE-006` | P1 | 구성(Configuration) & 설계 테이블 연동 | **부분** | E: `QA-05-03`; D: `doc.designTable` Studio 0건 (`doc.configurations` 레거시만 사용) | 문서 모델, UI | 어셈블리 인스턴스 억제/구성 전환과 설계 테이블 미연동 |
| `ASM-BASE-007` | P2 | 경량 모드(LOD) + 단일↔다중 파일 분할 | **미충족** | D: `04 §1.2` 경량 로더 부재; E: `QA-05-05` 미노출 | 커널, 문서 모델, UI | 경량 표현/지연 B-Rep 평가 및 단일↔링크 분할 기능 전무 |
| `ASM-BASE-008` | P0 | 리본 부품 삽입·메이트 CTA (≤3클릭) | **미충족** | E: `QA-01-01`, `QA-01-02`, `QA-02-01` (`shots/01,03`); D: `ModelTools.tsx`, `cad-studio#620` | UI | 리본에 핵심 2버튼 누락, 숨겨진 file input 의존, `Insert`/`Place` 혼란 |
| `ASM-BASE-009` | P0 | 3D 호버 메이트 커넥터 (2~3클릭) | **미충족** | E: `QA-02-01` (`shots/05`); D: `MatePanel.tsx`, `cad-studio#722`, `doc.mateConnectors` 0건 | UI, 커널 | 180개 원시 ID 드롭다운 노출, 2단계 3D 직접 클릭 불가, Step 2 오표기 |
| `ASM-BASE-010` | P0 | 16+ 메이트 통합 + 원인별 오류 안내 | **부분** | E: `QA-02-02~18` (13 PASS, 3 FAIL); D: SDK 13종 vs Model 16종, bridge 8종 번역 | 솔버, UI | `Gear`/`Rack & Pinion`/`Slot` 전제 조건 안내 없이 범용 영문 거부; 사후 11종 축소 |
| `ASM-BASE-011` | P0 | 실시간 DOF 트리 배지 & 3D 글리프 | **부분** | E: `QA-04-02`, `shots/04,10`; D: `mates.ts:L269-L274` `Freedom` | 솔버, UI | 텍스트 DOF는 있으나 오판정; 트리 `(f)/(-)/(+)` 접두어 및 3D DOF 화살표 부재 |
| `ASM-BASE-012` | P0 | 과구속 중복/모순 구분 + 원클릭 해결 | **부분** | E: `QA-04-01` (`shots/07`); D: `mates.ts` 비구조화 `Problem` | 솔버, UI | 정량 진단 문구는 우수하나 영문 전용, 중복/모순 enum 미구분, 해결 버튼 없음 |
| `ASM-BASE-013` | P0 | 폐루프 솔버 + 둔각/0°/NaN 수치 안정 | **미충족** | D: `mates.ts:L257` 폐루프 거부, `mechanismSolver.ts` 미연결, `cad#4327`/`#4215`; E: `QA-07-09` | 솔버 | 폐루프 솔버가 이미 구현(804줄)되어 있으나 Studio에 미연결; 커널 LM 수치 결함 오픈 |
| `ASM-BASE-014` | P0 | 3D 드래그 솔버 ≥60fps + Capture/Revert | **미확인** | D: `drag.ts`, `useInstanceGizmo.ts`; E: `QA-04-04` 미실행 | 솔버, UI | CPU 자동화 세션 미측정(로컬 GPU 벤치마크 필요); Capture/Revert UX 부재 |
| `ASM-BASE-015` | P1 | 패턴·연관 미러·Copy with Mates·Snap | **부분** | E: `QA-01-03,04,11` PASS; D: `doc.instanceMirrors` Studio 0건, `cad-studio#260` | 문서 모델, UI | 선형 패턴·면에 배치는 우수하나 미러·메이트 포함 복사·스냅 모드 미연결 |
| `ASM-BASE-016` | P1 | 자동 반복 배치(`Replicate` / Smart Fasteners) | **미충족** | D: `batchFasteners.ts` 모델만 존재, Studio 미노출 | 솔버, UI | 동일 구멍 자동 인식 패스너/복제 워크플로우 부재 |
| `ASM-BASE-017` | P1 | 파트 수준 재사용 `PartMateConnector` | **미충족** | D: `doc.mateConnectors`, `partMateConnectors.ts` 존재하나 Studio 참조 0건 | UI | 데이터 모델 선행 구현, UI 생성·편집·스냅 미연결 |
| `ASM-BASE-018` | P2 | 파라미터 수식 기반 메이트/배치/한계 | **미충족** | D: `04 §1.2` 어셈블리 수식 바인딩 미연결 | 문서 모델, 솔버 | 인스턴스 오프셋·조인트 한계에 문서 수식 바인딩 미지원 |
| `ASM-BASE-019` | P0 | 인컨텍스트 편집 리본 자동 전환 + 메이트 보존 | **부분** | E: `QA-05-01` (`shots/09`) | UI | 메이트 보존은 PASS이나 `설계` 리본 자동 전환 실패 + 영문 `Finish`/`Cancel` |
| `ASM-BASE-020` | P0 | TNP 참조 안정성 ≥95% + 재매핑 UI | **미확인** | D: `MatePanel.tsx:L31-L33`, `rematch` 존재; 정량 벤치마크 미측정 | 커널, UI | 정량 유지율 미측정; 어셈블리 컷 후 원본 면만 읽는 v1 한계(`chat/assembly.ts:L552`) |
| `ASM-BASE-021` | P1 | 부품 대체(`Replace Component`) + 메이트 유지 | **미충족** | E: `QA-05-05` 미노출; D: 대체 워크플로우 없음 | 문서 모델, UI | 부품 교체 및 자동 메이트 재연결 기능 부재 |
| `ASM-BASE-022` | P1 | 비파괴 억제(Suppress) & 어셈블리 컷 정합성 | **부분** | E: `QA-06-07`; D: `assemblyCuts` 연결되나 원본 면 참조 한계, 억제-BOM 미완 | 문서 모델, 커널, UI | 어셈블리 컷은 존재하나 인스턴스 억제·메이트 재계산 연동 미흡 |
| `ASM-BASE-023` | P2 | 인컨텍스트 형상 투영(`publishedElements`) | **미충족** | D: `doc.publishedElements` Studio 0건, `cad#3451` 오픈 | 커널, 문서 모델, UI | 형제 인스턴스 참조 투영 및 스냅샷 컨텍스트 미연결 |
| `ASM-BASE-024` | P0 | 간섭 4분류 정확도 + 자기 간섭/`Pending` 제거 | **부분** | E: `QA-06-03` (`shots/11`); D: `cad#4328`, `#4212`, `cad-studio#662`, `#663` | 커널, UI | Contact/Collision 체적 분류는 우수하나 원통 32각형·공면 오탐 및 UI 자기 간섭/Pending 오픈 |
| `ASM-BASE-025` | P0 | 독립 틈새 검사 + 최근접선 + `unchecked` | **부분** | E: `QA-06-08`; D: `cad#4328` | 커널, UI | 간섭 검사와 동일 `표시 → 간극` 토글 공유; 메쉬/오픈 바디 `unchecked` 계약 부재 |
| `ASM-BASE-026` | P0 | 단일 엔진 BOM(3모드) + `B 변수·BOM` 연결 | **미충족** | E: `QA-06-01,02`, `QA-08-02`; D: `BomPanel` vs `AssemblySdkInspectorSection`, `#589`/`#659` | 문서 모델, UI | 이중 BOM 엔진 수량 불일치·2단 중복 렌더링·`B 변수·BOM` 탭 미표시·8행 절단 |
| `ASM-BASE-027` | P0 | 총질량·CoM·관성 + COTS 오버라이드 | **충족** | E: `QA-06-01` (`157.5 g` 정확 일치); D: `physicalProperties.ts` + `InstanceInspector` 연결 | — | 수계산 오차 0.0%, Steiner 평행축·COTS 오버라이드 UI/API 연결 확인 |
| `ASM-BASE-028` | P1 | 저장형 다단계 분해 뷰(`doc.explodedViews`) | **부분** | E: `QA-06-06` 휘발성 슬라이더 PASS; D: `doc.explodedViews` Studio 0건 | 문서 모델, UI | 휘발성 스칼라만 연결되어 다중 분해 상태 저장·도면 연동 불가 |
| `ASM-BASE-029` | P1 | 도면 BOM + 자동 풍선 (단면/치수 보존) | **미충족** | D: `cad-studio#592` (단면·치수 소실), `cad-studio#656` (풍선 어긋남) | UI | 도면 BOM 활성화 시 기존 뷰 파손 및 풍선 지시선 오류 |
| `ASM-BASE-030` | P2 | 조립 단계 매뉴얼(PDF/HTML) & 키프레임 내보내기 | **부분** | E: `QA-06-05` (`shots/08`) 단계 생성·재생 PASS; D: `cad#3754`, `#3466` | UI | 프레젠테이션 재생만 가능, 문서/매뉴얼 내보내기 미구현 |
| `ASM-BASE-031` | P0 | 조인트 한계 UI 편집 + grounded `cylindrical` 수정 | **미충족** | E: `QA-03-05`; D: `robot/joints.ts:L264-L270`, `StudioInspectorColumn.tsx:L880` | 솔버, UI | 한계/속도/토크 읽기 전용 + 바디 변환 시 `grounded: true`로 `MOTION_UNSUPPORTED` 함정 |
| `ASM-BASE-032` | P0 | `Contact Sets` 뷰포트 드래그·스윕 실연동 | **미충족** | D: `useInstanceGizmo.ts:L233-L242` 무시, `contactSolver.ts` Studio 0건, `cad-studio#286` | 솔버, UI | UI에서 접촉 세트를 저장해도 드래그 충돌 필터에 반영 안 됨 |
| `ASM-BASE-033` | P0 | 공식 로봇 템플릿 9종 완전 동작 | **미충족** | E: `QA-07-01~10` (`shots/10,11`); D: `roboticsUrdfIkStress.ts:L278-L315` | 문서 모델, 솔버, UI | `6-DOF` 정적 바디·간섭 4건·변환 시 바디 28폭증; 8종 전부 `Solve:` 거짓 충돌 |
| `ASM-BASE-034` | P1 | 앨리어싱 없는 다회전 스윕 + `Named Positions` | **부분** | E: `QA-03-03` PASS; D: `cad#4396` 3점 앨리어싱, `doc.assemblyPositions` Studio 0건 | 솔버, UI | 다회전·증속 기어 충돌 누락 버그 및 저장형 포즈 스냅샷 미연결 |
| `ASM-BASE-035` | P1 | URDF/MJCF/SDF/USD 액추에이터 + 임포트 | **부분** | E: `QA-03-04` 4종 익스포트 노출; D: `cad#3717` 임포터 부재, `cad#3720` passive 전용 | 문서 모델, 에이전트 표면 | 단방향 passive 익스포트만 존재(왕복 임포트·액추에이터 옵션 누락) |
| `ASM-BASE-036` | P2 | 고강성 안정 동역학 + `joint.reach` | **부분** | D: `robot/ik.ts`, 중력 토크 존재; `cad#4277` RK4 발산, `joint.reach` 미노출 | 솔버, 에이전트 표면 | RK4 수치 발산 해결 및 역기구학 목표 도달 명령 노출 필요 |
| `ASM-BASE-037` | P0 | 외부 MCP + CLI 어셈블리·로봇 전 생애주기 | **미충족** | D: `04 §5.1` (`mcp.ts` 어셈블리 9개/로봇 0개, `cli.ts` 0개), `cad#3718` | 에이전트 표면 | Studio Chat(37개) 대비 외부 MCP/CLI 심각한 기능 단절 |
| `ASM-BASE-038` | P0 | 구조화 거부 스키마 + 5상태 검증 계약 | **부분** | D: `04 §5.2` `CliRefusal` 존재 vs `mates.ts` 비구조화 문자열; E: `QA-02-15~17` | 솔버, 에이전트 표면 | 라이브 메이트 솔버 실패를 기계 판독 가능 에러 코드+힌트로 통일 필요 |
| `ASM-BASE-039` | P1 | 계층 슬래시 경로 주소 지정 + 원자 `batch` | **부분** | B: `02 §2.1`, `cad#2168` Cycle #14 P1 갭 (`batch`는 존재) | 문서 모델, 에이전트 표면 | 중첩 하위 어셈블리 경로 주소(`"Arm:1/Pin:1"`) 부재 |
| `ASM-BASE-040` | P1 | 저토큰 요약·필터 + 선언-실측 분리 검증 게이트 | **부분** | B: `02 §3.2`, `cad#3706` | 에이전트 표면 | `summary`/`dof_free_only`/`unchecked` 및 조립경로·Fits 통합 검증 미완 |
| `ASM-BASE-041` | P2 | 선언적 Code-CAD 어셈블리 DSL (JSX/Language) | **미충족** | D: `@barocss/cad-react` 0개; B: `packages/barocss-cad/src/language/` 어셈블리 구문 0개 | 에이전트 표면 | 코드-퍼스트 에이전트용 선언적 어셈블리 DSL 전무 |
| `ASM-BASE-042` | P0 | 10 / 100 / 1,000 부품 성능 예산 | **미충족** | D: `cad#4388` (500-부품 1.96s P0 회귀), `cad-assembly.ts:L58` (32개 제한), `MAX_EXACT_QR=120` | 커널, 솔버, UI | 대형 어셈블리 공간 인덱스·증분 솔버·경량 LOD 부재 |
| `ASM-BASE-043` | P0 | 상호 배타 단일 우측 패널·0 겹침·0 잘림 | **미충족** | E: `DEFECT-03`, `QA-06-02,04,05`, `QA-01-06` (`shots/04,08`) | UI | 7개 패널이 280px 컬럼 충돌, `측정` 하이재킹, 2단 BOM, `고스트` 2회 중복 |
| `ASM-BASE-044` | P0 | 한국어 UI 미번역 0건 & 용어집 100% 준수 | **미충족** | E: `DEFECT-07` (`shots/01,03,05,06,07,08,09`), `ko.json` 누락 | UI | 핵심 어셈블리 화면 대부분 영문 원문·띄어쓰기 누락 혼용 |
| `ASM-BASE-045` | P1 | 핵심 단축키(`I`/`M`/`Esc`/`Shift`) + Undo 원자성 | **부분** | E: `QA-01-02,07,11` (`Undo`/`Redo` PASS, `Esc` 드로어 미종료) | UI | 드로어 `Esc` 닫기, 메이트/삽입 단축키, `Shift` 면 잠금 표준화 필요 |


## 통합 병합 부록 (자체 조사, 2026-12-16 승인 반영)

> ID 주의(D-1): 자체 조사의 ASM-BASE ID는 기준선과 의미가 달라 그대로 쓰지 않는다. 신규 항목만 ASM-BASE-046~055로 재번호했다.

신규 ASM-BASE-046~055 판정: 046 부분(고스트 필드 존재, 표시 상태 복원 FAIL), 047 미충족, 048 미충족, 049 미충족, 050 미충족, 051 미충족, 052 미충족, 053 미충족, 054 미충족, 055 미충족.
충족률 재계산 필요: 자체 조사 70항목 충족률 38.8%와 분모·판정 기준이 달라 직접 비교 불가(D-2). 병합 후 55항목 기준으로 재계산할 것.
D-3 저장 소실 서술 정정, D-4 템플릿 9종→실측 8개 목록 대조, D-5 풍선 결함 범위 축소(풍선 PASS), D-8 성능 예산 의존 깊이 명시(체인형 500개 736ms), D-9 cad#4388 해결 표기.
## 요약 통계

- 기준선 항목 총수: 70
- 충족: 0 / 부분: 55 / 미충족: 4 / 미확인: 11
- **충족률: (0 + 55×0.5) / 70 = 39.3%**
- 해석 주의: 충족 0은 "기능이 없다"는 뜻이 아니다. 기준선 요구 문장이 검증 방법까지 포함하는데, E 케이스 1/82가 미수행이고 D는 정적 분석이라, 코드·진입점 존재만으로 충족을 주지 않았다. 부분 55건 대부분은 "구현 흔적은 있으나 요구의 후반부(전파·진단·수치 대조·왕복·UI 노출)가 미검증"인 경우다. 이번 동기화의 충족률 상승(38.8→39.3%)은 기능 개선이 아니라 기준선 항목 추가(068·070 부분, 069 미확인)와 020 판정 확정(미확인→부분)에 따른 분모·분자 변화다.
- P0 항목 22건 중 충족 0, 부분 19, 미충족 3, 미확인 0(D §10으로 024가 부분으로 이동해 P0 미확인은 해소). 즉 **P0 갭은 22건 전부**이며, 확정 미충족은 ASM-BASE-010(삽입 명령 부재), ASM-BASE-012(호버 프리뷰 부재), ASM-BASE-027(저장 후 복귀 경로 부재+표시 결함)이다. 027은 직렬화 결함이 아닌 것으로 재분류됐으나(D §8) 사용자 흐름 기준 미충족이며, 체감 우선순위는 여전히 가장 높다.

### P0 갭 목록 (ID 순)

| ID | 판정 | 갭 한 줄 |
|---|---|---|
| ASM-BASE-001 | 부분 | 임베드+링크 메타데이터는 있으나 원본 수정 전파/고정 선택·표시 미확인 |
| ASM-BASE-002 | 부분 | rigid/flexible 필드·모듈은 있으나 하위 어셈블리 진입점(ASM-QA-501)과 flexible/rigid 전환(ASM-QA-502, 패널·우클릭·팔레트 모두 없음) 미노출 확정 — 중첩 구조 축 전체가 비어 있음 |
| ASM-BASE-003 | 부분 | 구성 Row 추가/Apply는 되나 오버라이드는 Name뿐, 숨김 상태가 구성 전환에 반영 안 됨(E ASM-QA-503 FAIL) |
| ASM-BASE-010 | **미충족** | 파트 삽입 전용 명령 부재(팔레트 검색 FAIL), 라이브러리 Place가 사실상 유일 경로 |
| ASM-BASE-011 | 부분 | 코드 16종, Concentric·Tangent·Lock 노출 PASS(체결 미수행), Cylindrical 조인트 불인정·Cam 구동 컨트롤 미노출 |
| ASM-BASE-012 | **미충족** | 호버 프리뷰 FAIL/미노출(E ASM-QA-908), 확정 전 자세 예측 없음 |
| ASM-BASE-014 | 부분 | Freedom·Solve DOF 표시는 있으나 트리 상태 구분(고정/부분/과구속) 미확인. 인스펙터 DOF는 SDK 브리지가 베이스 파트 메이트를 전량 버려 사실상 메이트 없는 기준 계산(D §11.3) — 표시 수치 신뢰 범위 자체가 결함 |
| ASM-BASE-015 | 부분 | 과구속 거부 안내는 동작하나 메이트 이름 오표기("Fastened 2"). 순환 참조 거부는 원인 지목+해결 행동 제시로 양호(ASM-QA-402 PASS). 최소 원인 집합·그 자리 해결 미확인, 잉여/충돌 구분 진단은 커널 SDK에만 있고 브리지 손실로 보고에도 못 닿음(D §11.2~11.3) |
| ASM-BASE-016 | 부분 | 거부 토스트·안내는 있으나 이름 오표기·성공 후 토스트 잔류, 트리·캔버스 표시와 클릭 하이라이트 미확인 |
| ASM-BASE-017 | 부분 | 드래그 DOF 제한 PASS 재확인(ASM-QA-404: Prismatic+X에서 X만 이동, 구속 방향 불변). 단 메이트 면을 잡으면 드래그 대신 메이트 편집 메뉴가 우선해 선택 모델 혼란 재확인, 실패 시 거동 미확인 |
| ASM-BASE-019 | 부분 | 복제·패턴 PASS, 인스턴스 미러 미노출(E ASM-QA-104), 원본 수정 전파 미확인 |
| ASM-BASE-022 | 부분 | 위치·회전 수치 편집 PASS(E ASM-QA-110), 메이트 값·식 구동 연동 미확인 |
| ASM-BASE-023 | 부분 | 진입·복귀 PASS, 형상 수정 후 메이트 유지 BLOCKED, 이웃 참조·연동/비연동 선택 미확인, Finish 버튼 가림 사례 |
| ASM-BASE-024 | 부분 | 노드 이름 기반 참조+건별 지목, 단순 수정 3종 유지율 19/19·19/19·22/22(D §10.3). 피처 삭제·면 분할 등 표준 시나리오 유지율 미측정, 기하 재매칭은 링크 갱신 경로에만 존재 |
| ASM-BASE-025 | 부분 | 인스턴스·메이트 억제 없음, 구성 행 억제는 엔진에만 있고 UI 없음·메이트 미필터(D §9.1) |
| ASM-BASE-026 | 부분 | 포즈 Undo 후 Redo 비활성 FAIL, 메이트 생성/삭제 Undo 경계 미수행 |
| ASM-BASE-027 | **미충족** | 직렬화 결함 아님(D §8): 저장 후 복구본 삭제로 새로고침 복귀 경로 부재 + 토스트가 인스턴스를 세지 않는 표시 결함(ASM-QA-801). 저장 다운로드 75KB 파일 확보 PASS(ASM-QA-806)이나 재열기는 파일 선택기 미노출로 BLOCKED(ASM-QA-807) — 파일 무결성 확정은 여전히 후속 |
| ASM-BASE-028 | 부분 | 쌍별 겹침 부피 858.90mm³·침투 2.649mm 표시 PASS, 클릭 하이라이트 미확인 |
| ASM-BASE-030 | 부분 | 박스 부피·질량·합산 정확하나 카탈로그 질량 1.1g 나사 삽입 시 총량 +0.5g만 증가. 원인 후보 확정: SDK 브리지가 밀도 2700kg/m³ 고정·`physicalOverride` 미반영(D §11.3). 무게중심·관성 대조 미수행 |
| ASM-BASE-031 | 부분 | BOM 표·풍선 PASS, 다단계 펼침/접기 미확인. 도면 BOM은 SDK 브리지 경유라 질량이 밀도 고정 근사 기준(D §11.3) |
| ASM-BASE-035 | 부분 | STEP 내보내기·왕복 검증 PASS이나 인스턴스 2개가 솔리드 3개로 출력(E 3차), 구조 보존 상세 미확인 |
| ASM-BASE-036 | 부분 | 샘플 관절 한계 표시는 있으나 드래그 정지·초과 입력 처리 미확인, Cylindrical 한계 불가 경고 실측 |

## 보완 판정 (2026-12-16 23:46, ASM-BASE-056~066 + main 델타)

근거: 자체 조사 F 갭 분석(기준선 80항목 재번호 전 판정)과 코드 인벤토리 D §12(cad-studio `1118edb`, #760: 베이스 메이트 브리지 소실 해소·Insert/Mate 리본 CTA·BOM 단일화·KO i18n, 라이브 재검증 전). 기존 판정 행은 변경하지 않는다.

| ID | 판정 | 근거 한 줄 |
|---|---|---|
| ASM-BASE-056 | 부분 | 순환 거부 지목은 정확하나 과구속 안내 이름 오표기("Fastened 2") 실측, 생성 시점 경고 근거 없음 |
| ASM-BASE-057 | 부분 | rigidity·lock 메이트는 있으나 일괄 선언·잠금 집합 편집·기본 상태 표시 없음(flexible/rigid 전환 미노출 확정) |
| ASM-BASE-058 | 미충족 | 메이트 코드 16종·UI 목록 전수에 대칭 없음, 인스턴스 미러도 미노출 |
| ASM-BASE-059 | 부분 | 선택 인스턴스 Freedom·합계 Solve DOF만 있고 전수 표·행 애니메이션 없음, DOF 3중 표시 잔존 |
| ASM-BASE-060 | 부분 | 쌍별 겹침 부피·침투 표시는 있으나 유형 필터·무시·클릭 탐색·무게중심 없음 |
| ASM-BASE-061 | 부분 | 정책 문구 없음, 주 솔버 잉여/충돌 구분 없음, redundantMateIds는 커널 SDK에만 있고 브리지 손실로 보고 도달 불가 |
| ASM-BASE-062 | 부분 | 패스너 Insert 오배치(홀 옆 배치+바디 결과) FAIL, 호버 프리뷰 부재로 추론 경로 자체가 없음 |
| ASM-BASE-063 | 부분 | 식 구동은 값 층에만 있고 구성 선택 층 근거 없음, 구성 오버라이드는 Name뿐 실측 |
| ASM-BASE-064 | 미확인 | 대체 기능 자체의 근거 없음 |
| ASM-BASE-065 | 부분 | DOF 전제 표기 없음. 브리지 7종 메이트 소실이 전제 미표시의 실례(베이스 소실은 #760 해소, 루트 바디 없을 때 조건부 잔존) |
| ASM-BASE-066 | 부분 | 신선도·계산 기준 표시 없음. BOM 질량은 밀도 2700 고정·physicalOverride 미반영 근사인데 기준이 화면에 표시되지 않음 |

main 델타 정정: 삽입 명령 부재·베이스 메이트 소실·BOM 중복 표시는 #760으로 코드 해소가 확인됐으나 라이브 재검증 전이라 기존 판정은 유지하고 재검증 후 이동한다.
