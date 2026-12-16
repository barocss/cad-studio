# Suite 07 — CAD 엔진 헤드리스 심화 QA (`Round E` — `barocss/cad`)

> **대상 저장소**: `barocss/cad` (`@barocss/cad` 및 워크스페이스 하위 커널 패키지: `barocss-cad-sheet`, `barocss-cad-frames`, `barocss-cad-parts`, `barocss-cad-interop`, `barocss-cad-projection`, `barocss-cad-cae`, `barocss-physics`)
> **실행 방식**: 브라우저 UI 없이 Node.js 환경에서 실행 가능한 통합 엔진 QA 하네스 **`pnpm qa:engine`** (`barocss/cad/scripts/qa-engine.mjs`, 6개 스위트 44 TCs + 6대 불변량 오라클, 상세 카탈로그 [`barocss/cad/docs/qa/INDEX.md`](https://github.com/barocss/cad/blob/main/docs/qa/INDEX.md)) 및 내장 퍼저(`fuzz:kernel`), 불변식 스위트(`check:kernel-invariants`), 스트레스 게이트(`test:stress`), 산업 코퍼스 감사(`audit:corpus`), 커스텀 적대적 기하 스트레스 스크립트를 직접 실행
> **이슈 등록 대상**: 재현된 순수 기하·B-Rep·솔버·I/O·투영·해석 결함은 중복 검색 후 `barocss/cad`에 `[QA-GEMINI-ENGINE][P0|P1|P2] 영역: 핵심 증상 요약` 형식으로 등록

---

## 1. 실행 전 환경 준비 (헤드리스 빌드)

1. `barocss/cad` 최신 `main` 브랜치를 클론하거나 pull합니다.
2. `barocss/cad` 루트에서 **`pnpm qa:engine`** (`--suite=01..06`, `--json`, `--strict` 지원)을 먼저 실행해 6대 엔진 심화 QA 스위트(44 TCs) + Kernel Invariant Oracle 실시간 스코어카드를 확보합니다.
3. 기본 내장 게이트(`fuzz-kernel.mjs`, `stress-gate.mjs`, `kernel-invariants-suite.mjs`, `audit-industrial-corpus.mjs`)와 아래 12개 정형 심화 TC + 탐색적 적대 시나리오를 실행합니다.

---

## 2. 정형 엔진 심화 테스트 케이스 (`TC-ENG-01` ~ `TC-ENG-12`)

| TC ID | 도메인 / 패키지 | 검증 시나리오 & 입력 조건 | 기대 결과 (PASS 기준) | 연관 이슈 |
| --- | --- | --- | --- | --- |
| `TC-ENG-01` | **B-Rep 위상 불변식** (`@barocss/cad`) | 프리미티브(박스/실린더/구/원뿔/토러스), 돌출/회전/스윕/로프트 생성 솔리드에 `checkBrep(brep, { strict: true })` 실행 | 오일러-푸앵카레 지표($V - E + F = 2(1 - g)$) 일치, 수밀성·다양체성 `valid: true`, NaN 정점·0면적 면·퇴화 엣지·음수 체적 0건 | — |
| `TC-ENG-02` | **불리언 대수 & 경계 접촉** (`@barocss/cad`) | 두 솔리드의 합집합/차집합/교집합을 ① 일반 중첩 ② 동일면(Coplanar) ③ 접선(Tangent) ④ 미세 회전(Tilted) ⑤ 완전 비접촉(Disjoint) 조건으로 실행, 교환성($A \cup B \approx B \cup A$, $A \cap B \approx B \cap A$) 비교 | 중첩·동일면·접선에서 `checkBrep` 통과 및 체적 오차 `< 0.5%`, 비접촉 Union/Intersect/Subtract는 구조화된 `BarocssError`로 명시적 거부(원본 바디 손상·무음 빈 결과 0건) | `barocss/cad#4171`, `#4172` |
| `TC-ENG-03` | **필렛·모따기·쉘·구멍 한계 퍼징** (`@barocss/cad`) | 둥근 사각형 돌출체 상단 모따기(`#4198`), `Revolve 360° → Shell 50 mm`(벽두께 초과), `Hole Ø100 mm`(바디 관통 초과), 반지름/두께 `0`·`-5`·`1e-9`·`NaN`·`Infinity` 입력 | 물리 한계 초과 시 `SHELL_NO_HOLLOW`·`HOLE_SIZE` 등 구조화 오류 반환, 미처리 예외(`TypeError`/`RangeError`) 0건, 정상 모따기/필렛 시 하단 핀·플랩·자기교차 메쉬 0건 | `barocss/cad#4189`, `#4190`, `#4198` |
| `TC-ENG-04` | **Unstitch → Sew 왕복 복원** (`@barocss/cad`) | ① 관통 구멍 포함 다면 솔리드 ② 3점 호 곡면 돌출 + 두께 주기 솔리드(8면 이상) ③ 대형 스케일(`1000 mm+`) 및 역방향 법선 면을 `Unstitch` 후 전체 면 `Sew` 실행 | `SEW_UNMATCHED_EDGES` 없이 수밀 솔리드 1개로 100% 복원, 원본 대비 체적 오차 `< 0.1%`, 열린 경계 엣지 0건 | `barocss/cad#4176` |
| `TC-ENG-05` | **곡면 연산 & SSI 교차** (`@barocss/cad`) | 오프셋 평면 사각/원형 로프트 → `Extend(2 mm)` → 평면 `Trim` → `Patch(G0/G1)` → `Thicken(2 mm)` 연쇄 실행 및 자유곡면 간 교차(SSI) | 모든 단계에서 `NaN` 없는 유효 토폴로지·테셀레이션 삼각형 생성, `Thicken` 후 닫힌 매니폴드 솔리드 및 양의 체적 보장 | `barocss/cad#4182` |
| `TC-ENG-06` | **2D 스케치 GCS 솔버 & 프로파일** (`@barocss/cad`) | 사각형/다각형에 수평·수직·평행·직각·같음·접선·치수 구속 조합 후 치수 변경(예: `39→45`), 과구속/충돌 구속 투입, 모깎기·오프셋·미러 재편집 | 정상 구속 시 잔차 `< 1e-6` 수렴 및 직교/대칭 유지, 과구속·충돌 시 무한 루프·NaN 없이 진단 코드 반환, 닫힌 루프 추출 누락 0건 | `#493`, `#537` |
| `TC-ENG-07` | **판금 굽힘·전개도·스탬핑** (`barocss-cad-sheet`) | ① 베이스 플레이트 + 다중 플랜지 + 헴 + 조그 ② 솔리드→판금 변환 바디에 플랜지 적용 후 전개도(`Flat Pattern`) 산출(`#4197`) ③ 비드/루버 생성 및 K-팩터(`0.33`/`0.44`/`0.5`) 변경 | `C0 interior knot` 미분 오류 없이 전개도 생성, 전개도 평면 외곽선 닫힘 및 굽힘 허용치(BA/BD)에 부합하는 전개 치수 보존 | `barocss/cad#4197` |
| `TC-ENG-08` | **프레임 · 표준 부품 · 플라스틱 피처** (`barocss-cad-frames`, `barocss-cad-parts`, `@barocss/cad`) | 3D 프레임 경로에 단면 프로파일 + 연귀(Miter)/맞대기 트림 + 거싯 적용, 스퍼 기어/베어링/패스너 파라메트릭 생성, 관통 구멍 평면에 통풍구(`Vent`, `#4196`)·보스·리브 적용 | 프레임 트림 후 음수 길이·자기교차 0건, 표준 부품 치수 변경 시 결정론적 재생성, 구멍 인접 통풍구/리브 생성 시 자기교차 루프 오류 없이 성공 또는 명확한 가드 반환 | `barocss/cad#4196` |
| `TC-ENG-09` | **메쉬 변환 · 단순화 · SubD** (`@barocss/cad`, `barocss-plugin-convergent-mesh`, `barocss-plugin-lattice-3mf`) | 솔리드 → `To Mesh` → 단순화(`50%`) → 복구 → `To B-Rep` 왕복, `To SubD` 변환 후 케이지 돌출·세분화, 할로우/래티스 생성 | 열린 경계 모서리·비다양체 엣지·퇴화 삼각형 0건, 원본 대비 바운딩박스·체적 편차 허용 범위 내 유지, 이미 SubD인 바디 재변환 시 무한 루프 차단 | `barocss/cad#4185` |
| `TC-ENG-10` | **파일 교환 I/O 왕복 & 파서 퍼징** (`@barocss/cad/io`, `barocss-cad-interop`) | 복합 솔리드(구멍+필렛+곡면)를 `STEP`, `STL`(ASCII/Binary), `IGES`, `DXF`, `3MF`, `GLB`로 내보낸 뒤 재가져오기 + 절단/변조/가비지 페이로드 파서 퍼징 | 왕복 후 면 수/체적/바운딩박스 오차 `< 1%`, 손상·절단 파일 입력 시 미처리 예외·무한 루프·메모리 폭주 0건 | — |
| `TC-ENG-11` | **2D 도면 투영 & 구조 FEA** (`barocss-cad-projection`, `barocss-cad-cae`) | 다중 홀·필렛·단차 솔리드의 정면/평면/우측/등각 은선 제거 투영 + 단면(`Section A-A`) 해칭 생성 및 고정 지지/하중 조건 선형 정적 FEA 해석 | 투영 선분 NaN/중복 폭주 0건, 단면 해칭 닫힌 영역 일치, FEA 최대 폰 미제스 응력·변위·안전계수가 유한 양수로 산출되며 하중 2배 시 변위·응력 선형 비례 | `barocss/cad#4192` |
| `TC-ENG-12` | **커널 퍼징 · 불변식 · 스트레스 게이트** (`barocss/cad` 내장 스크립트) | `fuzz-kernel.mjs --seeds 1000` (시드 오프셋 로테이션), `stress-gate.mjs`, `check-kernel-invariants.mjs`, `audit-industrial-corpus.mjs`, `check-oracle.mjs` 실행 | 미처리 크래시 0건, Silent Invalid B-Rep 0건, 시드당 타임아웃 초과 0건, 메모리 누수/GC 후 힙 증가 임계치 이내 유지 | — |

---

## 3. 탐색적 엔진 적대 테스트(Adversarial Fuzzing) 가이드

정형 12개 TC 통과 후, 매 회차 **시드 오프셋(`--seed-offset`)을 변경**하거나 아래 적대 조합을 신규 스크립트로 추가 실행해 잠재 커널 버그를 발굴합니다:
- **연쇄 피처 조합**: `스케치(둥근 사각형+내부 홀) → 돌출 → 모따기 → 필렛 → 쉘 → 미러 → 선형 패턴 → 불리언 차집합 → STEP 왕복`
- **극단 스케일 & 원점 이탈**: `0.01 mm` 마이크로 형상, `100,000 mm` 대형 구조물, 원점에서 `1e5 mm` 떨어진 좌표에서의 불리언/필렛/투영
- **부동소수점 경계각**: `0°`, `45°`, `90°`, `180°`, `359.999°`, `360°` 회전/스윕 및 거의 평행한(`1e-7 rad`) 두 면의 교차
- **다중 스텝 결정론성**: 동일 입력 2회 연속 실행 시 정점/면 수·체적·해시 완전 일치 확인
