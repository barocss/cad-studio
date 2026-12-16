# BaroCSS Studio 어셈블리 QA 케이스 목록 및 판정

- **테스트 일시**: 2026-12-16
- **테스트 대상**: `https://cad.barocss.com/?renderer=cpu` (프로덕션 배포본)
- **코드 기준 커밋**:
  - `barocss/cad`: `93152b5f09b1edfbde595895d2f6cf339d1bda5c` (2026-12-16 20:59:27 +0900)
  - `barocss/cad-studio`: `15dc82e106a77f8e1cd14c06901abc5242b5d41a` (2026-12-16 19:35:12 +0900)
- **환경**: Desktop `1440×900`, 언어 `한국어` (`button[aria-label="Language"]` 토글), CPU 렌더러(`?renderer=cpu`)
- **스크린샷 경로**: `./shots/01-*.png` ~ `./shots/11-*.png` (총 11장)

---

## 판정 요약

| 축 | 영역 | 총 케이스 | PASS | PARTIAL | FAIL | BLOCKED | 미노출 | 미확인 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Axis 1 | 부품 배치·조작 | 11 | 5 | 4 | 2 | 0 | 0 | 0 |
| Axis 2 | 메이트 16종 전체 | 18 | 12 | 2 | 4 | 0 | 0 | 0 |
| Axis 3 | 조인트·모션 | 6 | 3 | 1 | 1 | 0 | 1 | 0 |
| Axis 4 | 솔버·과구속·진단 | 5 | 1 | 0 | 3 | 0 | 0 | 1 |
| Axis 5 | 인컨텍스트 편집·하위 어셈블리·구성 | 5 | 0 | 3 | 0 | 0 | 2 | 0 |
| Axis 6 | 검사·BOM·분해·단계 | 8 | 2 | 4 | 2 | 0 | 0 | 0 |
| Axis 7 | 로봇·기구 템플릿 9종 | 10 | 0 | 8 | 2 | 0 | 0 | 0 |
| Axis 8 | 문서 흐름·저장·내보내기 | 6 | 1 | 0 | 3 | 0 | 0 | 2 |
| **합계** | **8개 축** | **69** | **24** | **22** | **17** | **0** | **3** | **3** |

> **판정 기준**
> - `PASS`: 기대 동작과 일치하며 상용 수준의 오류·혼용 없이 완료
> - `PARTIAL`: 핵심 기능은 동작하나 심각한 UX 결함, 한영 혼용, 오판정, 불필요한 마찰 존재
> - `FAIL`: 기능 오작동, 데이터/상태 불일치, 명백한 결함
> - `BLOCKED`: 선행 결함으로 테스트 불가
> - `미노출`: 코드/커널에 존재하거나 상용 필수 기능이나 UI에 노출되지 않음
> - `미확인`: 이번 브라우저 세션에서 직접 실행하지 못함(추측 금지)

---

## Axis 1: 부품 배치·조작

| ID | 항목 | 재현 절차 (클릭 경로) | 기대 결과 | 실제 결과 및 원문 오류/UI 문구 | 판정 | 근거 |
|---|---|---|---|---|---|---|
| QA-01-01 | 어셈블리 리본 진입 및 기본 레이아웃 | 상단 탭 `어셈블리` 클릭 | 어셈블리 전용 리본(부품 삽입, 메이트, 패턴, 검사 등)과 명확한 빈/초기 상태 표시 | 리본에 `어셈블리 컷`, `간섭 검사`, `측정`, `정렬`, `균등 배치`, `면 사이 중앙 정렬`, `스냅 이동`, `면에 배치`, `조립 단계`, `간극`, `BOM`, `조인트`, `변형` 노출. **'부품 삽입' 및 '메이트 추가' 버튼이 리본에 없음** | FAIL | `shots/01-assemble-ribbon-ko.png` |
| QA-01-02 | 라이브러리에서 부품 배치 (`Place`) | 상단 아이콘 `Library` 클릭 → `T-slot profile 20 20×20`의 `Place` 클릭 | 한국어 UI에서 부품을 어셈블리 인스턴스로 배치, `Insert`와 차이 명확, `Esc`로 닫힘 | 인스턴스 1개 배치 성공(기능 PASS). 단, Library 드로어 전체가 100% 영어이며 `Insert` vs `Place` 차이 설명 없음, `Escape` 키로 드로어 닫히지 않음 | PARTIAL | `shots/03-library-place-ko.png` |
| QA-01-03 | 인스턴스 복제 (`복제`) | 좌측 트리 `인스턴스` 선택 → 우측 인스펙터 `복제` 클릭 | 인스턴스 수 1→2 증가, 원본 파트 공유 | 인스턴스 1→2 정상 증가 | PASS | `shots/04-instance-inspector-ko.png` |
| QA-01-04 | 선형 패턴 (`Make pattern`) | 인스턴스 선택 → 인스펙터 `Make pattern` → Linear 설정 적용 | 인스턴스 수 2→4 증가 및 균등 간격 배치 | 인스턴스 2→4 정상 생성. 단, 패널 제목/라벨(`PATTERN`, `Make pattern`) 영어 혼용 | PASS | live eval (`inst 2→4`) |
| QA-01-05 | 인스턴스 고정/해제 (`Fix`/`고정`) | 인스턴스 인스펙터에서 고정 토글 클릭 | 해당 인스턴스가 지면 고정(grounded) 처리되고 배지 표시 | 고정/해제 정상 동작 | PASS | `shots/04-instance-inspector-ko.png` |
| QA-01-06 | 고스트/숨김/투명도 제어 | 인스턴스 인스펙터에서 숨김·고스트·투명도 슬라이더(10~100%) 조작 | 단일 토글로 시각 상태 제어 | 투명도 10~100% 및 숨김 동작. 단, **인스펙터 내 `고스트` 버튼이 중복 2회 노출**됨 | PARTIAL | `shots/04-instance-inspector-ko.png` |
| QA-01-07 | 실행 취소 / 다시 실행 (Undo/Redo) | 패턴 생성(2→4) 후 상단 `Undo` 클릭 → `Redo` 클릭 | 인스턴스 4→2→4 정확히 복원 | 4→2→4 정확히 복원 | PASS | live eval |
| QA-01-08 | 정렬 (`정렬`) 미선택 상태 안내 | 대상 미선택 상태에서 리본 `정렬` 클릭 | 한국어 가이드 및 선택 대기 상태 진입 | 한영 혼용 + 띄어쓰기 누락 토스트 원문: `"정렬 — 필수: 대상 2개 이상Select two or more bodies/parts to align, pick a planar, cylindrical, or conical face to mate, or select one body to drop on the floor. 뷰포트에서 대상을 선택하면 자동으로 시작됩니다."` | PARTIAL | live eval (6-DOF) |
| QA-01-09 | 균등 배치 (`균등 배치`) 미선택 상태 안내 | 대상 미선택 상태에서 리본 `균등 배치` 클릭 | 한국어 가이드 및 선택 대기 상태 진입 | 한영 혼용 + 띄어쓰기 누락 토스트 원문: `"균등 배치 — 필수: 바디 3개 이상Select three or more bodies or placed parts to distribute. 뷰포트에서 대상을 선택하면 자동으로 시작됩니다."` | PARTIAL | live eval (6-DOF) |
| QA-01-10 | 면 사이 중앙 정렬 (`면 사이 중앙 정렬`) | 6-DOF 변환 인스턴스 상태에서 리본 `면 사이 중앙 정렬` 클릭 | 일반 어셈블리 인스턴스 대상 중앙 정렬 실행 또는 명확한 한국어 안내 | 영문 전용 내부 규칙 문구 토스트 노출: `"Only ordinary made parts are supported; nested, library, fastener, frame/plate and default-purchased elements (including made overrides), and couplings are excluded."` | FAIL | live eval (6-DOF) |
| QA-01-11 | 면에 배치 (`면에 배치`) 패널 및 스냅 이동 | 리본 `면에 배치` / `스냅 이동` 클릭 | 직관적 대상 선택 패널 표시, 한국어 일관성 | `면에 배치` 플로팅 패널 정상 오픈(`Gap / Embed mm`, `회전 °`, `법선 Outward/Flipped`, `Clamp to face`, 단축키 `R/F/C/Alt+스크롤`, `취소`/`적용`). 단 `SourceInstance Base feature (link1) (bottom face)` 등 영문 혼용. `스냅 이동`은 `"스냅 이동 — 필수: 모서리Pick a source vertex or edge..."` 한영 혼용 토스트 | PASS | live eval (6-DOF) |

---

## Axis 2: 메이트 16종 전체

> 기준 대상: `Bracket-01` (베이스 파트) + 배치된 `T-slot profile 20 20×20` 인스턴스(`p1`, `p2`). 진입 경로: 트리에서 인스턴스 선택 → 우측 인스펙터 최하단 `MATES` 섹션 → `+ Mate` 클릭.

| ID | 메이트 종류 | 재현 절차 | 기대 결과 | 실제 결과 및 원문 문구 | 판정 | 근거 |
|---|---|---|---|---|---|---|
| QA-02-01 | 메이트 생성 위자드 진입 및 UI 구조 | 인스턴스 선택 → 우측 인스펙터 하단 `+ Mate` 클릭 | 리본/단축키에서 즉시 실행, 3D 하이라이트와 읽기 쉬운 면 라벨, 한국어 위자드 | 리본에 메이트 버튼 없음(인스턴스 인스펙터 최하단에 매몰). 위자드 전체 영어, **Step 2(이동 부품 선택)에도 `"Reference of"` / `"Pick reference"` 오표기**, 드롭다운에 **180개 원시 토폴로지 ID**(`lib1_b1x.side8`) 무필터 나열 | FAIL | `shots/05-mate-panel-ko.png` |
| QA-02-02 | `Coincident` (일치) | `+ Mate` → Type `Coincident` → 베이스 면 + 인스턴스 면 선택 → 적용 | 일치 메이트 생성 및 자유도 갱신 | 정상 생성 (`MATES` 목록 반영) | PASS | `shots/05-mate-panel-ko.png` |
| QA-02-03 | `Distance` (거리) | `+ Mate` → Type `Distance` (`10 mm`) → 면 2개 선택 → 적용 | 10 mm 오프셋 메이트 생성 | 정상 생성 (`10 mm`) | PASS | live eval |
| QA-02-04 | `Angle` (각도) | `+ Mate` → Type `Angle` (`90°`) → 면 2개 선택 → 적용 | 90° 각도 메이트 생성 | 정상 생성 (`90°`) | PASS | live eval |
| QA-02-05 | `Concentric` (동심) | `+ Mate` → Type `Concentric` → 원통/기준 선택 → 적용 | 동심 메이트 생성 | 정상 생성 | PASS | live eval |
| QA-02-06 | `Tangent` (접선) | `+ Mate` → Type `Tangent` → 면 선택 → 적용 | 접선 메이트 생성 | 정상 생성 | PASS | live eval |
| QA-02-07 | `Cam` (캠) | `+ Mate` → Type `Cam` → 면 선택 → 적용 | 캠 메이트 생성 | 정상 생성 | PASS | live eval |
| QA-02-08 | `Fastened` (고정 체결) | `+ Mate` → Type `Fastened` → 기준 2개 선택 → 적용 | 0 DOF 체결 메이트 생성 | 정상 생성 | PASS | live eval |
| QA-02-09 | `Ball` (볼 조인트) | `+ Mate` → Type `Ball` → 기준 선택 → 적용 | 3 회전 DOF 볼 메이트 생성 | 정상 생성 | PASS | live eval |
| QA-02-10 | `Universal` (유니버설) | `+ Mate` → Type `Universal` → 기준 선택 → 적용 | 2 회전 DOF 유니버설 메이트 생성 | 정상 생성 | PASS | live eval |
| QA-02-11 | `Cylindrical` (원통) | `+ Mate` → Type `Cylindrical` → 기준 선택 → 적용 | 2 DOF(1 병진+1 회전) 원통 메이트 생성 | 정상 생성 (`JOINTS`에서 더미 링크 분해 연동 확인) | PASS | `shots/06-cylindrical-joints-ko.png` |
| QA-02-12 | `Path` (경로) | `+ Mate` → Type `Path` (`u=0.5`) → 기준 선택 → 적용 | 경로 파라미터 `u=0.5` 메이트 생성 | 정상 생성 (`u=0.5`) | PASS | live eval |
| QA-02-13 | `Screw` (나사) | `+ Mate` → Type `Screw` (`P=2 mm RH`) → 기준 선택 → 적용 | 피치 2 mm 오른나사 메이트 생성 | 정상 생성 (`P=2 mm RH`) | PASS | live eval |
| QA-02-14 | `Lock` (잠금 버튼) | 인스턴스 인스펙터 `Lock` 버튼 클릭 | 현재 상대 위치 잠금 메이트 생성 | 정상 생성 (`fully placed by its mates` 표시) | PASS | live eval |
| QA-02-15 | `Gear` (기어) | `+ Mate` → Type `Gear` → 면 선택 → 적용 | 기어비 지정 또는 회전 조인트/원통면 요구 안내 | 생성 거부, 원인 불명 범용 영문 오류: `"Check mate conflict or pick compatible faces"` (기어 메이트 전제 조건 안내 부재) | FAIL | live eval |
| QA-02-16 | `Rack and Pinion` (래크-피니언) | `+ Mate` → Type `Rack and Pinion` → 면 선택 → 적용 | 직선+회전 조인트/기준 선택 가이드 제공 | 생성 거부, 동일 범용 영문 오류: `"Check mate conflict or pick compatible faces"` | FAIL | live eval |
| QA-02-17 | `Slot` (슬롯) | `+ Mate` → Type `Slot` → 면 선택 → 적용 | 슬롯 경계/핀 기준 선택 가이드 제공 | 생성 거부, 동일 범용 영문 오류: `"Check mate conflict or pick compatible faces"` | FAIL | live eval |
| QA-02-18 | 생성 후 메이트 타입 변경 드롭다운 | 평면 메이트 생성 후 인스펙터에서 `Type` 드롭다운 열기 | 현재 지오메트리에 호환되는 타입 또는 전체 타입 일관 표시 | 생성 시 15종에서 사후 편집 시 **11종으로 축소**(`Concentric`, `Tangent`, `Path`, `Slot` 누락)되며 비활성 이유 설명 없음 | PARTIAL | live eval |

---

## Axis 3: 조인트·모션

| ID | 항목 | 재현 절차 | 기대 결과 | 실제 결과 및 원문 문구 | 판정 | 근거 |
|---|---|---|---|---|---|---|
| QA-03-01 | `Concentric` + `Coincident` → 1-DOF 회전 조인트 자동 추출 | `Concentric` + `Coincident` 추가 후 리본 `조인트` 클릭 | `Continuous +Z` 1-DOF 조인트 자동 추출 및 포즈 제어 가능 | `Continuous +Z` 1-DOF 조인트 추출 성공, 각도 입력 후 `Apply` 적용 시 3D 포즈 반영 | PASS | live eval |
| QA-03-02 | `Cylindrical` 단독 메이트 → 더미 링크 분해 | 비고정 `p1`에 `Cylindrical` 적용 후 `조인트` 확인 | 원통 관절의 병진/회전 DOF 표현 | `Prismatic +Z` + `Continuous +Z`로 더미 링크 분해(총 3개 조인트 표시). 단, 코드 분석(Agent D, `robot/joints.ts:L264-L270`)상 한쪽이 `grounded: true`일 때 `MOTION_UNSUPPORTED` 발생 — UI는 이 차이를 사전 고지하지 않음 | PARTIAL | `shots/06-cylindrical-joints-ko.png`, `04-current-state-code.md` |
| QA-03-03 | 모션 웨이포인트 및 경로 검사 | `JOINTS`에서 포즈 적용 후 `Add waypoint` → `Check path` → `Save as motion` | 키프레임 기반 경로 검증 및 모션 저장 | `Draft: home → waypoints → this pose`, `Add waypoint`, `Check path`, `Save as motion` 정상 노출 및 실행 | PASS | live eval |
| QA-03-04 | 로보틱스 내보내기 버튼 노출 (`URDF`/`MJCF`/`SDF`/`USD`) | 조인트 추출 상태에서 `JOINTS` 패널 하단 확인 | URDF/MJCF/SDF/USD 내보내기 가능 | 4종 내보내기 버튼 정상 노출 (파일 유효성 외부 시뮬레이터 검증은 미확인) | PASS | live eval |
| QA-03-05 | 조인트 한계(Limit) 편집 UI | `JOINTS` 패널에서 `Continuous +Z` 또는 `Revolute +Z` 조인트의 최소/최대 각도·속도·토크 수정 시도 | UI에서 조인트 범위(예: `-120° ~ +120°`), 토크, 속도 직접 편집 | 템플릿의 기존 한계(`-170° … 170° · 2000 N·mm · 180 °/s`)는 읽기 전용 텍스트로만 표시되며 **UI에 조인트 한계/액추에이터 편집 입력창이 미노출** | 미노출 | live eval (`6R arm`, `2R arm`) |
| QA-03-06 | 조인트 패널 전체 언어 및 포즈 저장 안내 | 한국어 모드에서 `조인트` 패널 열기 | 한국어 UI 제공 | 패널 전체 영문(`JOINTS`, `The current pose is a preview. Save does not include it in the design file.`, `Base link`, `holds 0 N·mm against gravity`, `Pose (degree)`, `Apply`, `Cancel`) | FAIL | `shots/06-cylindrical-joints-ko.png` |

---

## Axis 4: 솔버·과구속·진단

| ID | 항목 | 재현 절차 | 기대 결과 | 실제 결과 및 원문 문구 | 판정 | 근거 |
|---|---|---|---|---|---|---|
| QA-04-01 | 과구속 메이트 추가 차단 및 진단 메시지 | `Concentric` + `Coincident` 존재 상태에서 동일 면쌍에 `Distance = 10 mm` 추가 시도 | 충돌 메이트 이름과 정량적 오차 표시 및 추가 거부 | 추가 거부 + 정확한 원인·정량 진단 출력: `"Conflicts with Concentric 1 and Coincident 2: they hold T-slot profile 20 20×20 10 mm from where this mate puts it."` (정확도 우수. 단 영문 전용이며, 해결 버튼/자동 억제 제안 없고 오류 토스트가 자동 소멸하지 않아 잔류함) | PASS | `shots/07-overconstrained-conflict-ko.png` |
| QA-04-02 | 솔버 상태와 조인트 패널 간 정합성 (`sdkAssemblyBridge` 불일치) | 공식 로봇 템플릿(`2R`, `SCARA`, `6R`, `Cartesian`, `Pan-tilt`, `Four-bar`) 로드 후 우측 `어셈블리 솔버 · BOM`의 `Solve:` 배지 확인 | 정상 템플릿은 `solved` 및 정확한 잔여 DOF(예: 6R arm = 6 DOF) 표시 | **8개 공식 로봇 어셈블리 템플릿 전부 오판정**: `2R`(`conflicting · 7 DOF`), `SCARA`(`conflicting · 9 DOF`), `6R`(`conflicting · 11 DOF`), `Cartesian`(`over-constrained · 8 DOF`), `Pan-tilt`(`conflicting · 7 DOF`), `Four-bar`(`conflicting · 11 DOF`), `Gripper`/`Gear-joint`(`under-constrained · 12 DOF`). 코드 원인: `sdkAssemblyBridge.ts:L203-L275`의 `'root'` vs `'base'` 매핑 오류 | FAIL | `shots/10-6r-solve-conflict.png`, `04-current-state-code.md` |
| QA-04-03 | 오류 토스트 잔류(Stale toast) | 메이트 오류 발생 후 다른 리본 도구/탭으로 전환 | 컨텍스트 변경 시 이전 오류 토스트 자동 해제 | 이전 오류 토스트가 새 작업 중에도 화면에 잔류 | FAIL | live eval (`shots/07-overconstrained-conflict-ko.png`) |
| QA-04-04 | 3D 캔버스 직접 드래그 시 실시간 솔버 추종 | 자유도 남은 부품(예: `2R` 또는 `Concentric+Coincident` 부품)을 3D 뷰포트에서 마우스 드래그 | 남은 자유도 방향으로 부드럽게 실시간 추종(상용 CAD 표준) | 이번 브라우저 자동화 세션에서 캔버스 포인터 드래그 기구 추종은 직접 검증하지 못함(코드 조사상 `sdkAssemblyBridge`는 실시간 드래그 솔버 루프 미확인) | 미확인 | — |
| QA-04-05 | 3-부품 순환 참조(Circular mate) 및 진단 | A-B-C 삼각 메이트 루프 구성 후 솔버 진단 확인 | `Four-bar linkage`(폐루프 4절 링크)에서 루프 상태 정상 표시 | `Four-bar linkage` 로드 시 `JOINTS 3` 추출되나 `어셈블리 솔버 · BOM`은 `Solve: conflicting · 11 DOF`로 오판정 (폐루프 정상 인식 실패) | FAIL | live eval (`four-bar`) |

---

## Axis 5: 인컨텍스트 편집·하위 어셈블리·구성

| ID | 항목 | 재현 절차 | 기대 결과 | 실제 결과 및 원문 문구 | 판정 | 근거 |
|---|---|---|---|---|---|---|
| QA-05-01 | 인컨텍스트 편집 진입·종료 (`파트 편집`) | 인스턴스 선택 → `파트 편집` 클릭 → `Finish` 클릭 | 어셈블리 맥락을 반투명 표시하고 `설계` 리본으로 자동 전환, 종료 시 메이트 유지 | 진입·종료 시 메이트 보존(`MATES 2 \| free: 1 turn`) 성공. 단, **리본이 `어셈블리`에 고정되어 `설계`로 자동 전환되지 않아 스케치/돌출 도구를 수동 전환해야 함**, 상단 배너 버튼(`Finish`/`Cancel`) 영어 혼용 | PARTIAL | `shots/09-in-context-edit-ko.png` |
| QA-05-02 | 하위 어셈블리 생성/삽입 및 Flexible/Rigid 토글 | 어셈블리 리본 및 트리 컨텍스트에서 하위 어셈블리 생성/삽입 탐색 | 하위 어셈블리 계층 생성 및 유연(Flexible)/강체(Rigid) 전환 가능 | UI 미노출 (`StudioDoc` 스키마상 `subAssemblies` 필드는 존재하나 `cad-studio` UI 미연결 — Agent D 확인) | 미노출 | `04-current-state-code.md` |
| QA-05-03 | 구성(`CONFIGURATIONS`) 및 설계 테이블 접근 | 하단 `B 변수·BOM` 탭 클릭 | 어셈블리 맥락에서 파트/어셈블리 구성 전환 가능 | `B 변수·BOM` 탭 좌측에 `설계 테이블`(`1 row \| Evaluate \| + Family \| + Row \| CSV`) 및 `CONFIGURATIONS`(`Baseline \| Apply`) 노출 확인. 단, 어셈블리 탭과 단절되어 있고 클릭 시 리본이 `설계`로 강제 전환됨 | PARTIAL | live eval (`bomTab`) |
| QA-05-04 | 파생 파트 (`Derived Part`) UI | 하단 `B 변수·BOM` 탭 좌측 확인 | 마스터-파생 참조 관계 명확 표시 | `Derived Part` (`Master \| 초안 \| 참조 바디`) 섹션 존재 확인. 어셈블리 인스턴스 치환/링크 연동은 미확인 | PARTIAL | live eval (`bomTab`) |
| QA-05-05 | 부품 대체(Replace Component) / 경량 모드(Lightweight) | 인스턴스 인스펙터 및 리본 탐색 | 메이트 참조 보존하며 부품 교체, 대형 어셈블리 경량 모드 지원 | UI 미노출 | 미노출 | `shots/04-instance-inspector-ko.png` |

---

## Axis 6: 검사·BOM·분해·단계

| ID | 항목 | 재현 절차 | 기대 결과 | 실제 결과 및 원문 문구 | 판정 | 근거 |
|---|---|---|---|---|---|---|
| QA-06-01 | BOM 질량 합산 정확도 | `Bracket-01` + `T-slot profile 20 20×20` ×2 배치 후 우측 `BOM` 확인 | 개별 질량 × 수량 = 총 질량 일치 | `Bracket-01` 43.15 g + 2×`T-slot` 114.39 g = `157.5 g` 정확 일치 | PASS | live eval |
| QA-06-02 | BOM 중복 패널 노출 | 어셈블리 리본에서 `BOM` 클릭 | 단일 BOM 패널/테이블 표시 | 우측 280px 컬럼에 **2단 중복 BOM 패널**이 동시 렌더링됨 | FAIL | live eval |
| QA-06-03 | 간섭 검사 (`간섭 검사`) — 접촉 vs 충돌 분류 | `6-DOF Industrial Robot Arm`에서 리본 `간섭 검사` 확인 | 간섭 쌍, 침투 깊이, 체적 산출 | **`간섭 4건` (`119131.8 MM³`)**, `미세 압입 자동 분류 (≤ 0.05 mm)`, `Contact` (`0.000 mm`) vs `Collision` (`body_2 ∩ body_3: 1.317 mm / 3755.87 mm³`, `body_4 ∩ body_5: 12.143 mm / 47825 mm³`) 정량 산출 성공! 단, `간섭 검사`와 `간극`이 동일한 `표시 → 간극` 오버레이 토글을 공유해 상태 혼동 | PARTIAL | `shots/11-6dof-static-template.png` |
| QA-06-04 | 측정 (`측정`) 및 우측 패널 배타 제어 | 리본 `측정` → `어셈블리 컷` → `조립 단계` 순차 클릭 | 활성 도구 전환 시 이전 패널이 자동 닫히고 깔끔히 교체 | **`측정`이 `Escape` 전까지 우측 패널을 점유(하이재킹)**, `ASSEMBLY CUT`과 `STEPS`가 서로 뒤에 쌓여 단일 280px 컬럼 충돌 발생 | FAIL | `shots/08-steps-panel-ko.png` |
| QA-06-05 | 조립 단계 (`STEPS` / `조립 단계`) 생성 및 재생 | 리본 `조립 단계` → Step 1 추가 → `Play`/`Repeat`/`Explode` 확인 | 조립 순서 정의·애니메이션·종료 시 원래 속성 패널 복귀 | Step 1 생성(`Connections 2`) 및 `Play/Repeat/Explode` 동작. 단, 패널 영문 혼용, 닫기 시 `button[aria-label="Close steps"]` 필요, **닫은 후 `속성`이 아닌 `표시` 탭에 고립됨** | PARTIAL | `shots/08-steps-panel-ko.png` |
| QA-06-06 | 분해 뷰 슬라이더 (`Explode`) | `STEPS` 또는 어셈블리 도구에서 분해 슬라이더 `0% → 50% → 0%` 조작 | 부품이 축/중심 기준으로 분해·복원 | `0% → 50% → 0%` 정상 분해 및 복원 | PASS | live eval |
| QA-06-07 | 어셈블리 컷 (`어셈블리 컷`) | 리본 `어셈블리 컷` 클릭 | 어셈블리 레벨 절단 피처 생성 UI | 패널명 `ASSEMBLY CUT` 영어 혼용, 타 패널(`STEPS`/`측정`)과 배타 전환 미흡 | PARTIAL | live eval |
| QA-06-08 | 최소 간극 (`간극`) 측정 | 리본 `간극` 클릭 및 `어셈블리 솔버 · BOM` 카드 확인 | 부품 간 최소 간극 수치 표시 및 하이라이트 | `최소 간극 0.00 mm` 수치 표시되나 `간섭 검사`와 동일 `표시 → 간극` 토글 공유로 UI 경계 불명확 | PARTIAL | `shots/11-6dof-static-template.png` |

---

## Axis 7: 로봇·기구 템플릿 9종

> 진입 경로: 상단 `템플릿` (`New from a template`) → 각 로봇/기구 템플릿 선택 → `어셈블리` 리본 및 `조인트` 패널 대조.

| ID | 템플릿명 | 기대 결과 | 실제 `JOINTS` 결과 | 실제 `어셈블리 솔버 · BOM` (`Solve:`) | 판정 | 근거 |
|---|---|---|---|---|---|---|
| QA-07-01 | `6-DOF Industrial Robot Arm` | 6축 관절 조인트가 구성된 어셈블리 | 바디 7개(`base_link..tcp`), **인스턴스 0, 메이트 0, 조인트 0** (`아직 어셈블리 조인트가 없습니다`), **초기 상태에서 간섭 4건(`119131.8 MM³`) 존재** | `Solve: under-constrained · 36 DOF` | FAIL | `shots/11-6dof-static-template.png` |
| QA-07-02 | `6-DOF` → `바디 7개를 어셈블리 부품으로 변환` 클릭 | 바디 7개가 깔끔히 인스턴스 7개로 전환 | 인스턴스 7개(`Base feature (base_link)` … `Base feature (tcp)`) 생성되나 **트리 바디 수가 `바디 7` → `바디 28`로 4배 폭증** | 변환 직후 메이트/조인트 0 (수동 구성 필요) | FAIL | live eval (`afterConvert`) |
| QA-07-03 | `2R planar arm` | `JOINTS 2` + 솔버 정상(`solved · 2 DOF`) | `JOINTS 2` (2×Revolute +Z ±150°, URDF/MJCF/SDF/USD + motion 정상) | **`Solve: conflicting · 7 DOF`** (거짓 충돌 오판정) | PARTIAL | live eval |
| QA-07-04 | `SCARA arm` | `JOINTS 4` + 솔버 정상(`solved · 4 DOF`) | `JOINTS 4` (Rev/Rev/Pris/Rev, 한계/내보내기/모션 정상) | **`Solve: conflicting · 9 DOF`** (거짓 충돌 오판정) | PARTIAL | live eval |
| QA-07-05 | `6R arm` | `JOINTS 6` + 솔버 정상(`solved · 6 DOF`) | `JOINTS 6` (6×Revolute, 한계/토크/내보내기/모션 정상) | **`Solve: conflicting · 11 DOF`** (거짓 충돌 오판정) | PARTIAL | `shots/10-6r-solve-conflict.png` |
| QA-07-06 | `Cartesian gantry` | `JOINTS 3` + 솔버 정상(`solved · 3 DOF`) | `JOINTS 3` (3×Prismatic, 내보내기/모션 정상) | **`Solve: over-constrained · 8 DOF`** (거짓 과구속 오판정) | PARTIAL | live eval |
| QA-07-07 | `Pan-tilt camera head` | `JOINTS 2` + 솔버 정상(`solved · 2 DOF`) | `JOINTS 2` (2×Revolute + camera sensor frame, 내보내기/모션 정상) | **`Solve: conflicting · 7 DOF`** (거짓 충돌 오판정) | PARTIAL | live eval |
| QA-07-08 | `Gear-coupled gripper` | `JOINTS 2` (기어 연동) + 솔버 정상(`1 DOF`) | `JOINTS 2` (`left finger` Rev ±30°, `right finger` `follows base~left ×-1.0000`) | **`Solve: under-constrained · 12 DOF`** (기어/베이스 메이트 누락 오판정) | PARTIAL | live eval |
| QA-07-09 | `Four-bar linkage` | 폐루프 4절 링크 정상 해석(`1 DOF`) | `JOINTS 3` (`crank`/`coupler`/`rocker` Continuous +Z) | **`Solve: conflicting · 11 DOF`** (폐루프 거짓 충돌 오판정) | PARTIAL | live eval |
| QA-07-10 | `Gear-driven joint` | `JOINTS 2` (기어비 -0.6667) + 솔버 정상 | `JOINTS 2` (`g1` Continuous +Z, `g2` `follows base~g1 ×-0.6667`, `Gears` 섹션) | **`Solve: under-constrained · 12 DOF`** (오판정) | PARTIAL | live eval |

---

## Axis 8: 문서 흐름·저장·내보내기

| ID | 항목 | 재현 절차 | 기대 결과 | 실제 결과 및 원문 문구 | 판정 | 근거 |
|---|---|---|---|---|---|---|
| QA-08-01 | 하단 탭 `A 어셈블리 1` 및 `+ → A 어셈블리` (`A 어셈블리 2`) | 하단 탭 `A 어셈블리 1` 클릭 후 `+` → `A 어셈블리` 추가 | 독립된 빈 어셈블리 문서/탭 생성 | **새 빈 어셈블리가 생성되지 않고 기존 단일 `StudioDoc`(`Bracket-01`)을 그대로 공유** (멀티탭 환상) | FAIL | `shots/02-assembly1-tab-ko.png` |
| QA-08-02 | 하단 탭 `B 변수·BOM` 클릭 (`cad-studio#589` 재현) | 하단 `B 변수·BOM` 탭 클릭 | 어셈블리 BOM 테이블 및 변수 통합 표시 | **`설계` 리본으로 강제 전환되며 `변수`/`설계 테이블`/`CONFIGURATIONS`만 표시되고 BOM 테이블은 전혀 표시되지 않음** (`hasTable: false`) | FAIL | live eval (`bomTab`) |
| QA-08-03 | `New part` → `어셈블리` 빈 문서 초기 상태 | 상단 `New part` 클릭 → `어셈블리` 탭 클릭 | 빈 어셈블리 온보딩 가이드("부품 삽입" CTA 등) 표시 | `● Untitled — BaroCSS CAD`로 전환되나 우측 `어셈블리 솔버 · BOM` 미표시, 리본에 부품 삽입 CTA 없어 첫 행동 경로 불명확 | FAIL | live eval (`emptyAsm`) |
| QA-08-04 | 실행 취소/다시 실행 (`Undo`/`Redo`) 정합성 | 인스턴스 패턴/메이트 작업 후 `Undo`/`Redo` 반복 | 문서 상태·3D 뷰·트리 일관 복원 | 정상 동작 확인 (QA-01-07과 연동) | PASS | live eval |
| QA-08-05 | `Save` 저장 후 페이지 새로고침 복원 | `Save` 버튼 클릭 → 파일 저장/OPFS 지속성 → 리로드 후 메이트·인스턴스 복원 확인 | 저장된 어셈블리 구조·메이트·포즈(또는 문서 상태) 손실 없이 복원 | `Save` 버튼 활성(`disabled: false`)은 확인했으나 실제 파일 저장·리로드 라운드트립은 이번 세션에서 미실행 | 미확인 | live eval (`saveBtn`) |
| QA-08-06 | `STEP AP242` 어셈블리 구조 내보내기 및 재불러오기 | `More tools` / 내보내기 메뉴에서 `STEP AP242` 탐색 및 실행 | 계층/인스턴스 유지된 STEP AP242 출력 및 라운드트립 | `More tools` 메뉴에서 `STEP`/`내보내기` 항목 즉시 미검출(파일 메뉴 또는 별도 위치 추정), 실제 STEP 라운드트립 미실행 | 미확인 | live eval (`exportMenu: []`) |
