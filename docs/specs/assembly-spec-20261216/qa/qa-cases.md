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


## 통합 병합 부록 (자체 조사, 2026-12-16 승인 반영)

> ID 주의(D-1): 자체 조사의 ASM-BASE ID는 기준선과 의미가 달라 그대로 쓰지 않는다. 신규 항목만 ASM-BASE-046~055로 재번호했다.
# QA 케이스 목록 — Studio 어셈블리 full QA (담당 E)

- 작성: 2026-12-16, subagent (E 담당 1차) / 2차 브라우저 실측 반영: 2026-12-16 21:35~21:42 KST, cad.barocss.com/?renderer=cpu, 한국어, 뷰포트 1920×959→1384×988 변동 기록 / 3차 반영: 2026-12-16 21:52~22:01 KST / 4차 브라우저 실측 반영: 2026-12-16 22:14~22:18 KST / 6차 반영: 2026-12-16 22:47~22:53 KST (뷰포트 1920×959) / 7차 반영: 2026-12-16 23:17~23:47 KST (뷰포트 1920×959, 304·709 실행) / 8차 반영: 2026-12-16 23:49~23:58 KST (뷰포트 1920×959, 215·216·217 신규, 213·603 보완)
- 스크린샷: 브라우저 캡처에만 있고 파일로 없음 — qa/shots/ 비어 있음(2026-12-16 확인)
- 환경 기준: https://cad.barocss.com/?renderer=cpu, 한국어 UI, 데스크톱. 실제 뷰포트 크기를 회차마다 기록할 것.
- 판정: PASS / FAIL / BLOCKED / 미노출 / 미수행
- FAIL 기록 필수: 재현 절차(클릭 경로), 기대 vs 실제, 오류 문구 원문, 스크린샷(qa/shots/)
- 주의: 예약 일정 assembly-spec-qa와 병행 중. 수행 전 이 파일을 다시 읽고 미수행 케이스부터 이어서 수행할 것. 이미 판정된 케이스를 다시 쓰지 말 것.

## 축 1. 배치
| ID | 케이스 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-101 | Library → Standard parts Place로 인스턴스 추가 | PASS | 2026-12-16 실측: T-slot profile 20 20×20 Place → 트리 "인스턴스 1", 뷰포트 배치, 베이스 플레이트와 2개 표시 |
| ASM-QA-102 | 파트 삽입 전용 명령 존재 여부 (팔레트 검색) | FAIL | 2026-12-16 실측: 팔레트 "Insert part"/"파트" 검색 결과 없음. 2차 실측: Insert part 버튼은 삽입 대화상자 없이 BOM 패널만 열림. 라이브러리 Place가 사실상 유일 경로 |
| ASM-QA-103 | 인스턴스 복제 | PASS | 2026-12-16 21:34~21:52 KST 실측(뷰포트 1920×959): "복제" 1클릭 → "T-slot profile 20 20×20 copy" 추가, X20/Y20 오프셋, 반복 복제 동작(인스턴스 최대 6). 단 복제본 이름 "copy" 중복으로 동일 이름 2개 발생 |
| ASM-QA-104 | 인스턴스 미러 | 미노출 | 2026-12-16 21:34~21:52 실측: 리본·인스턴스 패널에 미러 없음. 전체 도구의 "대칭 복사 / Select one solid or mesh body to mirror"는 바디 전용 — 인스턴스 선택 상태 실행 시 "대칭 복사 — 필수: 솔리드 또는 메시 바디 / Select one solid or mesh body to mirror. 뷰포트에서 대상을 선택하면 자동으로 시작됩니다."만 표시 |
| ASM-QA-105 | 인스턴스 패턴 (Pattern…) | PASS | 2026-12-16 21:34~21:52 실측: Pattern… → "Linear pattern / Count 3 / Spacing 60 mm / Direction +X / Make pattern" → copy 2, copy 3 추가(인스턴스 4). 패턴 구동 복사본 고정 해제 시도는 "고정 해제 — 필수: 고정된 파트 / 패턴이 구동하는 복사본은 패턴으로 이동합니다. 시드 파트를 고정 해제하거나 패턴을 삭제하세요."로 차단(안내 적절) |
| ASM-QA-106 | 정렬 / 균등 배치 / 면 사이 중앙 정렬 | FAIL | 2026-12-16 21:34~21:52 실측 재현: 자유 파트 2·3개를 트리 다중 선택(SELECTED PARTS 2/3, "2 free"/"3 free") 후 "정렬" 실행 시 패널 미개방, "정렬 — 필수: 배치된 파트 / Select existing top-level placed parts only. 뷰포트에서 대상을 선택하면 자동으로 시작됩니다." 토스트만. 균등 배치도 3개 선택 시 동일 토스트, 2개 시 Distribute… 비활성. 면 사이 중앙 정렬도 동일 토스트(BLOCKED). 기대: 선택된 배치 파트로 정렬 패널 개방. 실제: 선택 상태와 모순되는 필수 조건 토스트 반복 |
| ASM-QA-107 | 스냅 이동 / 면에 배치 | BLOCKED | 2026-12-16 21:34~21:52 실측: 스냅 이동 클릭 시 "스냅 이동 — 필수: 모서리 / Select the source edge or vertex. 뷰포트에서 대상을 선택하면 자동으로 시작됩니다." — 모서리·정점 3회 클릭해도 선택 안 잡히고 기존 선택만 해제. 면에 배치는 "면에 배치 — 필수: 면 / Select the placed part to move…" 후 면 클릭이 다른 인스턴스 선택으로만 전환. 정밀 피킹 문제인지 기능 문제인지 확정 불가 — PASS 단정 금지 |
| ASM-QA-108 | 위치 고정/해제 (grounded) | PASS | 2026-12-16 21:34~21:52 실측: "위치 고정" 1클릭 → 버튼 "고정 해제", Freedom "fixed in place". 해제 시 "placed by its numbers (no mate moves it)" 복귀 |
| ASM-QA-109 | 숨기기 / 고스트 / 불투명도 | PASS | 2026-12-16 21:34~21:52 실측: 숨기기↔표시 토글, 고스트 켜면 반투명+버튼명 "솔리드 선택"으로 변경(용어 혼란), 불투명도 슬라이더 ←5회로 100%→95%(1% 단위, 트리 "95%" 표시) |
| ASM-QA-110 | 위치·회전 수치 입력 편집 | PASS | 2026-12-16 21:54~22:07 KST 실측(뷰포트 1920×959): 인스턴스 "위치 (mm)" X 0→100 입력+Enter 시 실제 이동, 필드값 유지, World X 90..110 갱신. "회전 (°)" Z 0→45 시 Bounds 20×20→28.28×28.28, World X 85.86..114.14로 갱신, 캔버스 회전 확인, 0 복귀 정상. 오류 없음. 단 인스펙터 하단 잘림("배치 초기화" 버튼 절반만 표시, 스크롤 필요). (6-DOF 템플릿 link1 회전 미추종은 축 3 별도) |
| ASM-QA-111 | 패스너 자동 배치 (Insert/Place) | FAIL | 4차 실측(22:14~22:18): Insert 시 홀/슬롯이 아닌 옆에 배치되고 인스턴스가 아닌 바디로 들어감. Place는 인스턴스로 들어감 — 두 경로의 결과 종류 불일치 |

## 축 2. 메이트 전 종류
각 종류: 생성 → 자유도 표시 → 드래그 → 값 편집 → 삭제
| ID | 종류 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-201 | Coincident + 메이트 값 편집·삭제 | PASS | 2026-12-16 실측: Add mate → 베이스 윗면 → 프로파일 면 클릭, 적용 버튼 없이 즉시 생성, Freedom "free: 2 slides · 1 turn". 6차(22:47~22:53): Distance 10mm 생성(Z 0→18)→값 25mm 편집(Z 18→33 실제 이동)→Delete mate(Mates 2→1, 위치 유지, Freedom "placed by its numbers (no mate moves it)") PASS |
| ASM-QA-202 | Distance | PASS(신규 생성) | 2026-12-16 2차 실측(21:35~21:42 KST): Distance 메이트 신규 생성 PASS |
| ASM-QA-203 | Angle | PASS(신규 생성) | 2026-12-16 2차 실측: Angle 메이트 신규 생성 PASS. 단 과구속 안내에서 이 Angle 1이 "Fastened 2"로 잘못 표기됨(ASM-QA-401) |
| ASM-QA-204 | Cam | FAIL/미노출 | 3차 실측(21:52~22:01): 생성되나 unsolved, 구동 슬라이더 없음, CAM_NOT_SEATED 경고. Connector 기준은 [CONNECTOR_KIND] 오류. 2차: 신규 생성 PASS이나 구동 컨트롤 미노출 |
| ASM-QA-205 | Fastened | PASS(신규 생성) | 2026-12-16 2차 실측: Fastened 메이트 신규 생성 PASS |
| ASM-QA-206 | Ball | PASS | 3차 실측: Ball 신규 생성 PASS, 자유도 표시 확인. 2차: 전환 실행 PASS |
| ASM-QA-207 | Universal | PASS | 3차 실측: Universal 신규 생성 PASS, 자유도 표시 확인. 2차: 전환 실행 PASS |
| ASM-QA-208 | Cylindrical | FAIL(부분) | 3차 실측: 신규 생성 PASS, 자유도 표시 확인. 단 조인트로 불인정 — MOTION_UNSUPPORTED 경고(ASM-QA-303) |
| ASM-QA-209 | Gear | PASS(부분) | 2026-12-16 2차 실측: 평면 참조는 거부 문구 정확, 원통면 참조로 신규 생성 PASS. 구동각 30°에서 A 30°/B -30° 포즈 변경 확인 |
| ASM-QA-210 | Rack and Pinion | FAIL(조건부) | 3차 실측: 고정 시 거부 문구 정확, 고정 해제 후 생성·구동 되나 자유도 'unsolved (mate conflict)'. 2차: 평면 거부 후 원통면 전환 PASS, 성공 후 거부 토스트 잔류 |
| ASM-QA-211 | Screw | PASS | 3차 실측: 신규 생성 PASS, 자유도 표시, 구동 180°에서 Δz 1.00mm. 2차: 평면 거부 후 원통면 전환 PASS, 거부 토스트 잔류 |
| ASM-QA-212 | Concentric 노출 여부 | PASS | 2026-12-16 2차 실측: Concentric+Coincident 조합으로 조인트 직접 구성 성공(ASM-QA-301), 노출·사용 확인 |
| ASM-QA-213 | Tangent 노출·생성 | FAIL(부분) | 노출: Mate type 전체 = Auto, Coincident, Concentric, Distance, Angle, Tangent, Cam, Fastened, Ball, Universal, Cylindrical, Path, Slot, Gear, Rack and Pinion, Screw. 6차(22:47~22:53, 1920×959): Screw boss M2 원통면(Round face Ø4.4)–베이스 상면 Tangent 즉시 생성, Freedom "free: 2 slides · 2 turns", 회전 X=-90°·Z=10.2(상면8+반경2.2) 접촉 자세, 수치 X 이동 시 Z 유지. 캔버스 드래그는 위치 변화 없고 메이트 편집 툴팁 우선이라 드래그 접촉 유지는 미확정. 8차(23:49~23:58): Tangent 상태에서 T-slot 숨김 후 보스 윗부분/리브/최상단 수평 드래그 4회+G키 이동 1회 모두 베이스 상면/측면 선택("Mate · Top Face · F Flip Z · Q 90°")에 가로채여 X=16,Y=0,Z=10.2mm 불변 — 드래그 자체 FAIL, 접촉 유지 여부는 이동이 없어 미확인. 평면-평면은 거부: "Can't mate these faces" / "Tangent needs a round face, and a flat or another round face; or a sphere and a flat face." |
| ASM-QA-214 | Lock | PASS | Lock은 Mate type 목록 밖 패널 하단 별도 "Lock to / Base part / Lock". 6차(22:47~22:53): Screw boss에 Lock 체결 → Mates 1→2, Freedom "fully placed by its mates", 수치 X 20→30 입력 시 20으로 복귀(오류 문구 없음), 드래그 불변. 해제는 Edit mate의 Delete mate로 실행, Freedom 복귀·위치 유지 PASS |
| ASM-QA-215 | Path 메이트 | FAIL(부분) | 8차(2026-12-16 23:49~23:58 KST, 1920×959): 안내 "Pick a curve, edge, or slot on the fixed part, then a reference on the moving part. Scrub u/s in the inspector or drag in the viewport." Base Edge 64mm→Screw boss Bottom face 즉시 생성 "Path 1 · u=0.5", Freedom "Follows curve (64 mm) with tangent orientation…", 부품 "free: 1 slide". u 0.5→0.75 편집 시 X 32→48mm 경로 추종 PASS, Delete mate PASS. 단 Free drag에서 보스 상부/리브/커넥터 점 8회 드래그 모두 베이스 면 선택에 가로채여 u·X 불변 — 안내의 "drag part in viewport" 미동작 FAIL |
| ASM-QA-216 | Slot 메이트 | FAIL(부분) | 8차: 안내 "Pick a straight or arc slot on the fixed part, then a cylindrical pin or axis on the moving part. Travel clamps at both slot ends." Base Edge 64mm→Screw boss Round face Ø4.4 생성 "Slot 1 · u=0.5", Freedom "Pin travels inside straight slot (0 – 64 mm) and clamps at both ends.", 부품 "free: 2 slides 1 turn". u 0.5→0.25 시 X 32→16mm PASS, 삭제 PASS. Free drag 보스 상부·Move X 기즈모 2회 드래그 모두 베이스 면 선택에 가로채여 불변 — 뷰포트 드래그 FAIL |
| ASM-QA-217 | Auto 메이트 추론 | PASS | 8차: 평면-평면(Base Top face→Screw boss Bottom face)은 Coincident로 추론(Freedom "free: 2 slides 1 turn", Rot X 180°, Z=8.6mm), 원통면-평면(Round face Ø4.4→Top face)은 Tangent로 추론("free: 2 slides 2 turns", Rot X -90°, Z=10.2mm). 단 생성 후 Type 변경 드롭다운에 Auto/Concentric/Tangent/Path/Slot 없음(전환 불가) |

## 축 3. 조인트
| ID | 케이스 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-301 | 동심+일치/거리 조합 회전 조인트 생성 (직접 구성) | PASS | 2026-12-16 2차 실측: Concentric+Coincident → JOINTS에 Continuous +Z로 인정, 포즈 45° 적용 PASS. XY-XY coincident는 충돌 거부 문구 정확 |
| ASM-QA-302 | 슬라이드 조인트 생성 | PASS | 2026-12-16 22:17~22:31 KST 실측(뷰포트 1920×959): Coincident 1개(수평면)는 Prismatic+X/Y+Continuous+Z 3자유도 분해 표시, 수직면 Coincident 추가 시 Freedom "free: 1 slide", JOINTS "Prismatic +X" 1개로 인정. Pose 10mm Apply 시 +X 이동 미리보기(저장 배치 불변 안내 원문 확인) |
| ASM-QA-303 | Cylindrical 단독 메이트의 조인트 인정 여부 | FAIL | 2026-12-16 실측: "MOTION_UNSUPPORTED — Joint Cylindrical 1 has a grounded endpoint (link 1) and its motion is not supported yet; it is excluded." + "Joint limits are not available for this joint type yet." |
| ASM-QA-304 | 관절 한계 설정 | FAIL(부분) | 7차(2026-12-16 23:17~23:47 KST, 1920×959): 6R arm 한계·토크·속도 표시 PASS, 자세 200° 입력 시 "The value must be at most 170 degree."로 거부(클램프 아닌 거부)해 한계 강제 PASS. 단 한계 값 자체의 편집 진입점 없음 — 관절 행 클릭/한계 텍스트 클릭·더블클릭/우클릭/메이트 패널 5경로 모두 자세 편집만 열리고 한계 입력 필드 미노출 |
| ASM-QA-305 | 포즈 적용 | PASS | 6R arm: 30°/45°/-60° Apply → 팔 꺾임, 중력 유지 토크 갱신 확인. 포즈는 미리보기로 저장 미포함(패널 문구) |
| ASM-QA-306 | 미연결 링크 진단 | PASS(표시) | 6-DOF 템플릿: "NOT_CONNECTED — link 2 … tcp are not connected to the base link; they are excluded." 표시 확인 |

## 축 4. 솔버 거동
| ID | 케이스 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-401 | 과구속 만들기 → 진단 안내 | PASS(부분) | 2026-12-16 2차 실측: Fastened 추가 시 과구속으로 거부 안내 PASS. 단 안내 문구가 기존 Angle 1을 "Fastened 2"로 잘못 표기 |
| ASM-QA-402 | 순환 참조 메이트 | PASS | 2026-12-16 22:17~22:31 실측: 인스턴스 3개 A-B, B-C Coincident 생성 후 C-A로 순환 닫기 시도 → 거부. 원문 "Can't mate these faces" / "It closes a loop: T-slot profile 20 20×20 is itself placed by mates to Angle bracket 20. Fix one of the parts or delete a mate in the loop." 메이트 수·위치 불변 |
| ASM-QA-403 | 메이트 충돌 시 안내 문구 | PASS(부분) | 2026-12-16 2차 실측: XY-XY coincident 충돌 거부, Gear/Rack/Screw 평면 참조 거부 문구 정확. 단 과구속 문구의 메이트 이름 오표기(ASM-QA-401), 성공 후 거부 토스트 잔류(ASM-QA-210/211) |
| ASM-QA-404 | 드래그 반응성 (자유도 방향 제한) | PASS | 4차 실측(22:14~22:18): 드래그 시 메이트 추종 PASS — 평면 슬라이드로 자유도 방향 제한 확인. 5차(22:17~22:31) 재확인: Prismatic+X 부품 드래그 시 X 0→29, Y/Z/회전 불변, 구속 방향 드래그 불변, "Move X" 기즈모 표시. 단 메이트 면 위를 잡으면 메이트 편집/"Select Other" 메뉴가 우선해 2회 실패 후 성공 |
| ASM-QA-407 | 접촉 정지 (드래그 충돌 정지) | FAIL | 4차 실측: 접촉 정지 FAIL — 드래그 시 상대 부품을 관통하고 경고 없음 |
| ASM-QA-405 | 부품 수 증가 시 성능 | 판정 보류(체감) | 6차(22:47~22:53, 1920×959, CPU): 복제로 인스턴스 2→6→14→22개, 복제·선택 체감 즉각 반응, 지연·오류 없음. 하단 "71 ms" 표시는 6/14/22개 모두 동일해 정밀 성능 수치로 단정 불가. 부수: 복제본 이름 "copy copy copy…" 누적. 솔버 부하(메이트 다수) 성능은 미측정 |
| ASM-QA-406 | Solve 상태 표시 | PASS(표시) | BOM 패널 "Solve: under-constrained · 6 DOF", 6-DOF 템플릿 36 DOF 표시 확인 |

## 축 5. 하위 어셈블리·구성·인컨텍스트 편집
| ID | 케이스 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-501 | 중첩 배치 (하위 어셈블리) | 미노출 | 3차 실측: 우클릭 메뉴 없음, 팔레트 검색 무결과, 설계 노트에 nested excluded 명시. 2차: 진입점 미노출 |
| ASM-QA-502 | flexible/rigid 전환 | 미노출 | 2026-12-16 22:17~22:31 실측: 인스턴스 패널에 flexible/rigid 없음, 트리 우클릭 메뉴 자체 없음, 팔레트 "flexible" 검색은 무관한 "조 커플링" 1건, "유연"은 "일치하는 도구가 없습니다. 다른 이름이나 키워드를 시도하세요." |
| ASM-QA-503 | 구성(configuration) 선택 | FAIL | 3차 실측: Row 추가/Apply 되나 오버라이드는 Name뿐, 숨김 상태가 구성 전환에 반영 안 됨 |
| ASM-QA-504 | 인컨텍스트 편집 진입/복귀, 수정 후 메이트 유지 | PASS(부분) | 2026-12-16 2차 실측: 인컨텍스트 편집 진입·복귀 PASS, 메이트 유지. 형상 수정 후 메이트 유지는 BLOCKED. Finish 버튼이 가려지는 사례 관찰 |
| ASM-QA-505 | 바디→어셈블리 파트 변환 | PASS(부분) | 6-DOF 템플릿: "Convert 7 bodies to assembly parts" → 인스턴스 7개, 첫 부품 고정 안내 확인. 이후 관절 연결은 실패(축 3) |
| ASM-QA-506 | 표시 상태(display state) 전환/복원 | FAIL(부분) | 4차 실측: 표시 상태 전환 PASS, 기본 복원 PASS. 단 저장된 상태 클릭 복원 FAIL |

## 축 6. 검사
| ID | 케이스 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-601 | 간섭 검사 | PASS | 3차 실측: 쌍별 겹침 부피 858.90mm³·침투 2.649mm 표시. 겹침 전용 하이라이트는 미확인. 1차: 간섭 0건·접촉 1·최소 간극 0.0mm |
| ASM-QA-602 | 간극(clearance) | PASS | 2026-12-16 21:54~22:07 KST 실측(뷰포트 1920×959): 리본 "간극" → 자동 쌍 스캔 방식(선택 절차 없음), Near 기본 1mm에서 "No candidate pairs within the current Near band". Near 100 입력 시 "1 candidate pair / Extrude 8 / T-slot profile 20 20×20 · b0 / Near · mesh gap 26 mm" — 배치 거리(인스턴스 좌측면 X=90 − 베이스 우측면 64 = 26mm)와 정확히 일치. 단 기본값에서 임계값을 올려야 함을 안내하는 문구 없음, 패널 영어 혼재. Details: "Gaps are measured from display meshes…" |
| ASM-QA-603 | 측정 | PASS | 2026-12-16 21:54~22:07 KST 실측(뷰포트 1920×959): "측정" → "측정할 시작 대상(면, 모서리 또는 정점)을 클릭하세요." → 베이스 윗면(면적 1998.06mm², Planar face) → 인스턴스 앞면 → 거리 ≈27.86mm, 각도 90.0°, ΔX 26.00·ΔY −10.00·ΔZ 0.00 (간극 26mm와 정합 √(26²+10²)=27.857). 모서리 피킹 성공("Line · 길이 64.00mm"). 단 정점 클릭 시 면(Planar face 690.00mm²)으로 잡혀 정점-정점 측정 미완(1회 시도). 8차 보완: 선택 필터를 전체 선택으로 바꾸면 안내가 "측정할 시작 대상(면, 모서리 또는 정점)을 클릭하세요."로 바뀜. 꼭짓점 정확 클릭은 모서리로 잡히고(시도1), 바깥쪽 수 px offset 클릭으로 정점 피킹 성공 — 정점-정점 거리 71.55mm("Copy 거리 (71.554)", 상면 대각선 √(64²+32²)=71.554 일치) PASS. 단 정점 피킹 허용 오차가 직관과 반대(정확히 찍으면 모서리, 비껴 찍어야 정점). 측정 중 "Mate · Top Face · F Flip Z · Q 90°" 오버레이가 치수 라벨과 겹침, 리본 하이라이트가 "간극"에 잔류 |
| ASM-QA-604 | 질량/BOM 정확성 (수작업 대조) | FAIL(부분) | 2026-12-16 2차 실측: 박스 부피·질량 정확, 합산 일치. 단 카탈로그 질량 1.1g 나사 삽입 시 총량이 +0.5g만 증가해 불일치 |
| ASM-QA-605 | 분해 뷰 | PASS | 4차 실측: ×0.5/×1/×2 순환 PASS, 부품 분리 이동 확인. 단 ×2에서 슬라이더 설명 0~100%와 불일치. 1차: Explode 버튼 50%→100%→50%→0% 순환 |
| ASM-QA-606 | 조립 단계 패널/재생 | PASS | 4차 실측: 조립 단계 재생 PASS. 인스턴스만 단계 대상이고 바디는 거부됨. 1차: 단계 목록·재생 설정 확인 |
| ASM-QA-607 | 어셈블리 컷 | PASS(부분) | 2026-12-16 21:54~22:07 KST 실측(뷰포트 1920×959): 단면 평면이 아닌 감산 컷 방식. 영어 패널 "Assembly cut / Profile(Circle·Rectangle) / Radius(mm) / Centre X·Y·Z / Direction(±X/±Y/±Z) / Extent(Through, Length) / Parts to cut", 대상 미지정 시 "None: select a part in the Browser or view, then Add selected." + Cut 비활성. 인스턴스 Add selected → Centre X=100, Z=50, Direction=−Y, Radius 5, Through → Cut → 트리 "어셈블리 컷 1 / cut1 · Ø10 through · −Y · 1 part(s)", 인스턴스에 Ø10 관통 구멍 실제 표시. Edit cut 재진입·Cancel, Delete cut은 확인 없이 즉시 삭제·원상 복귀. 4차 실측: 어셈블리 컷 PASS — 체적 21,183→16,594mm³ 감소, 삭제 시 복원 확인. 단: 측정 활성 중 "어셈블리 컷" 클릭 시 전환 안 되고 "끝 · T-slot profile 20 20×20 (p1/b0) 대상을 찾을 수 없습니다. 새 끝 대상을 선택하세요." 오류만 표시(측정 수동 종료 필요), 적용 전 미리보기 없음, 리본 하이라이트 "간극" 잔류 |
| ASM-QA-608 | BOM 풍선 / 다단계 BOM | PASS(부분) | 3차 실측: BOM 풍선 PASS, 다단계 BOM은 미확인 |

## 축 7. 로봇 샘플 전수
| ID | 케이스 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-701 | 템플릿 분류 인벤토리 | PASS | 전체 47, 파트 15, 어셈블리 8, 도면 2, 샘플·로봇 8, 샘플·메커니즘 4, 샘플·인쇄 4, 샘플·CAM 1, 샘플·기타 5 |
| ASM-QA-702 | 6R arm 관절·포즈 | PASS | 베이스+인스턴스 6, Revolute 6개, 포즈 적용 확인 (ASM-QA-304/305) |
| ASM-QA-703 | 6-DOF Industrial Robot Arm 템플릿 | FAIL | 정적 바디 7개(base_link, link1~5, tcp), 인스턴스 0, 관절 미연결, 간섭 4건, 36 DOF. 로봇 템플릿인데 조립 상태가 아님 |
| ASM-QA-704 | 2R Planar Arm | PASS(포즈) | 2026-12-16 2차 실측: 로봇 샘플 실제 목록 8개 중 하나. 포즈 적용 PASS |
| ASM-QA-705 | 4-Axis SCARA | PASS(포즈) | 2026-12-16 2차 실측: 포즈 적용 PASS |
| ASM-QA-706 | Spherical wrist | 미노출 | 2026-12-16 2차 실측: Spherical wrist 이름이 샘플 목록에 미노출 (실제 목록: 2R, SCARA, 6R, Cartesian, Pan-tilt, Gear gripper, Four-bar, Gear-driven) |
| ASM-QA-707 | Four-bar / Differential (open/closed) / Loop: bar to bar | FAIL(부분) | 2026-12-16 2차 실측: Four-bar 포즈 적용 시 루프 추종 FAIL — 링크 분리. Differential/Loop 이름은 샘플 목록에 미노출 |
| ASM-QA-708 | 6-axis Robot Arm / Parallel gripper (어셈블리 분류) | 미노출 | 2026-12-16 22:17~22:31 실측: 두 명칭 모두 템플릿 검색 "일치하는 템플릿이 없습니다. 다른 검색어를 시도하세요." — 어셈블리 분류에 없음(이전 "존재 확인" 기록 정정). 가장 가까운 6-DOF Industrial Robot Arm은 바디 7개·인스턴스/조인트 없음(703과 동일), Gear-coupled gripper(샘플·로봇)는 인스턴스 2개·JOINTS 2개(Revolute+Z -30°…30°, Continuous+Z follows ×-1.0000) 기어 결합 회전 구조로 평행 그리퍼 아님 |
| ASM-QA-709 | Motion/Workspace/경로 충돌/내보내기 실행 | PASS(부분) | 7차(2026-12-16 23:17~23:47 KST, 1920×959, 6R arm): Motion 웨이포인트 추가/삭제·재생(1.52s, 실제 움직임)·동영상 다운로드 PASS(WebM 413,446B). Workspace N=20000 실행 PASS("17946 voxels of 10 mm, reach 366.6 mm, best manipulability 7.989e-3", 점군 표시). 경로 간섭 검사 PASS("Clear: the whole move certified, 1.524 s over 2 segments (11 steps); least clearance 20.00 mm at t 1.251 s, link 1 – link 3"). 링크 질량 합계 741.4g=268.6+6×78.8 정합 PASS. URDF/MJCF/SDF zip 다운로드 PASS(31,161/31,337/31,231B, 내용 미검증). USD는 2회 모두 "USD written" 토스트+경고(gear coupling·effort/velocity limits는 barocss: custom attributes로 보관)이나 다운로드 캡처 실패로 파일 미확인(BLOCKED). MJCF는 완료 토스트 미확인. 재질 미지정 시 aluminium 가정 경고 표시 |
| ASM-QA-710 | IK 진입점 | 미노출(미확인) | 전체 도구 "URDF" 검색 시 전용 명령 없음. IK 전용 진입점 화면에서 못 찾음 (샘플 설명 문구에만 FK/IK 언급) |
| ASM-QA-711 | Cartesian (로봇 샘플) | PASS(포즈) | 2026-12-16 2차 실측: 실제 샘플 목록 8개 중 하나, 포즈 적용 PASS |
| ASM-QA-712 | Pan-tilt (로봇 샘플) | PASS(포즈) | 2026-12-16 2차 실측: 포즈 적용 PASS |
| ASM-QA-713 | Gear gripper (로봇 샘플) | PASS(포즈) | 2026-12-16 2차 실측: 포즈 적용 PASS |
| ASM-QA-714 | Gear-driven (로봇 샘플) | PASS(포즈) | 2026-12-16 2차 실측: 포즈 적용 PASS |

## 축 8. 문서 흐름
| ID | 케이스 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-801 | 저장→재열기 메이트/인스턴스 유지 | FAIL(재분류) | 3차 실측 재현: 새 문서 부품2+메이트, Save 토스트 'Untitled.bcad 저장됨 / 2 KB · 솔리드 0개', 새로고침 후 Bracket-01 복귀, 인스턴스/메이트 소실, 복구 대화상자 없음. 단 코드 분석(04 §8)상 파일 직렬화 결함이 아니라 복귀 경로 부재+표시 결함으로 재분류. 4차 실측(22:14~22:18): 저장 다운로드 PASS — 75KB .bcad 실제 파일 확보(ASM-QA-806). 재열기는 Open/Ctrl+O 파일 선택기 미노출로 BLOCKED(ASM-QA-807). 토스트 '솔리드 1개'는 인스턴스+메이트가 있어도 베이스만 셈 — 표시 결함 확정. 2차: 저장 토스트 "솔리드 0개" 후 새로고침 시 인스턴스 2개·메이트 2개 소실 |
| ASM-QA-802 | STEP AP242 내보내기 | PASS | 3차 실측: STEP 내보내기 PASS(19KB, 3 solids, 왕복 검증 완료). 단 인스턴스 2개인데 솔리드 3개 출력 |
| ASM-QA-803 | Undo/Redo 경계 (메이트 생성/삭제) | FAIL(부분) | 2차: 포즈 Undo 후 Redo 비활성(FAIL 잔존). 6차(22:47~22:53): 메이트 생성 Undo(Mates 2→1, Z 18→0, 토스트 "실행 취소됨: 메이트 추가 / Ctrl+Shift+Z로 다시 실행", Redo 활성)→Redo 복원 PASS, 삭제 후 Undo(25mm Distance 복원)→Redo 재삭제 PASS. 메이트 경계는 정상, 포즈 경계만 FAIL |
| ASM-QA-804 | 빈 어셈블리 탭 전환 | BLOCKED(미확인) | 2026-12-16 실측: 탭 추가(+)→어셈블리로 "어셈블리 2" 생성됐으나 탭 클릭 시 뷰포트/트리 변화 눈에 띄지 않음. 전환 여부 확인 못 함 |
| ASM-QA-805 | STEP 가져오기 | BLOCKED | 3차 실측: 파일 선택기 미노출로 가져오기 수행 불가 |
| ASM-QA-806 | 저장 파일 다운로드 | PASS | 4차 실측: 저장 시 75KB .bcad 실제 파일 확보. 단 토스트 '솔리드 1개'는 인스턴스+메이트가 있어도 베이스만 셈(ASM-QA-801 표시 결함) |
| ASM-QA-807 | 저장 파일 재열기 (Open/Ctrl+O) | BLOCKED | 4차 실측: Open/Ctrl+O 파일 선택기 미노출로 재열기 수행 불가. ASM-QA-801 파일 무결성 확정은 이 경로가 열려야 가능 |

## 축 9. UX 평가
| ID | 케이스 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-901 | 워크스페이스/리본 인벤토리 | PASS(기록) | 설계/어셈블리/도면/제조/해석/렌더. 어셈블리 리본: 어셈블리 컷, 간섭 검사, 측정, 정렬, 균등 배치, 면 사이 중앙 정렬, 스냅 이동, 면에 배치, 조립 단계, 간극, BOM, 조인트 |
| ASM-QA-902 | 용어 혼란 (파트/인스턴스/베이스) | FAIL(관찰) | 사용자 본인이 2026-12-16 실측 화면에서 구분 못 함. 인스펙터 "PART INSTANCE", 트리 "인스턴스 1", 메이트 "Base part"가 한 화면에 혼재 |
| ASM-QA-903 | 선택 모델 혼란 (부품 vs 면) | FAIL(관찰) | 인스턴스 클릭=부품 전체, 메이트 모드 클릭=면. 모드 전환 신호 약함 (사용자 지적) |
| ASM-QA-904 | 한국어/영어 혼용 | FAIL(관찰) | Add mate, Step 1 of 2 안내, PART INSTANCE, Freedom, Solve, Explode 등 영어 잔존 다수 |
| ASM-QA-905 | 클릭 수 측정 (삽입/메이트/검사 흐름) | PASS(측정) | 2026-12-16 2차 실측: 부품 삽입 2클릭, 메이트 생성 약 7~8회 선택 |
| ASM-QA-906 | 패널 겹침·잘림 | FAIL(관찰) | 2026-12-16 2차 실측: 인스펙터 가로 잘림, MATES 패널 하단 밀림, 트리 말줄임, 거부 토스트 잔류, 인컨텍스트 Finish 버튼 가림 사례 |
| ASM-QA-907 | 오류 안내 이해 가능성 | FAIL(부분) | 거부 문구 자체는 일부 정확(Gear 평면, XY-XY 충돌)하나, 과구속 안내의 메이트 이름 오표기("Fastened 2"), 성공 후 거부 토스트 잔류, Insert part 버튼이 BOM 패널만 여는 등 안내 신뢰성 결함 |
| ASM-QA-908 | 호버 프리뷰 | FAIL/미노출 | 3차 실측: 호버 프리뷰 없음 |
| ASM-QA-909 | 메이트 오류 표시 | PASS(부분) | 3차 실측: 배너+사유+코드 경고 표시 PASS. 단 영어 문구 혼합 |

## 9차 추가 (2026-12-17 00:39~00:47 KST, 뷰포트 1920×959)
| ID | 케이스 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-218 | Coincident 메이트 부품 드래그 — 잡은 지점 조건 | FAIL(부분) | T-slot profile·Screw boss M2 베이스 Top face Coincident("자유도 남음: 병진 2 · 회전 1"). 프로파일 옆면 X0→47, Screw boss 윗부분/기즈모 원점 Y0→32→2 성공. 프로파일 윗면·슬롯면, 기즈모 화살표 축, 베이스 숨김/고스트 후 기즈모 중심 불변. 선택 필터 4종으로 풀리지 않음. 가로채임은 크기·각도가 아니라 잡은 지점 조건. Tangent/Path/Slot 미시험이라 213/215/216 FAIL 유지 |
| ASM-QA-219 | 메이트 오버레이 잔존 | FAIL(관찰) | "Mate · Top Face · F Flip Z · Q 90°"가 메이트 완료 후·베이스 숨김/고스트에서도 잔존. 단 항상 드래그를 막지는 않음 |
| ASM-QA-504(보완) | 인컨텍스트 형상 수정 후 메이트 유지 | PASS(부분) | "파트 편집"→Box 4×4×4 추가(139→203mm³)→"편집 완료" 토스트 "Screw boss M2 updated", 메이트 2개·Freedom·위치 유지. Undo 형상만 복귀. 라이브러리 부품 기존 피처는 "이 피처에는 편집 가능한 치수가 없습니다."라 치수 수정 미확인 |
