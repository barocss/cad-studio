# Suite 07 — CAD 엔진 헤드리스 심화 QA (`Round E` — `barocss/cad`)

> **대상 저장소**: `barocss/cad` (`@barocss/cad` 및 워크스페이스 하위 커널 패키지: `barocss-cad-sheet`, `barocss-cad-frames`, `barocss-cad-parts`, `barocss-cad-interop`, `barocss-cad-projection`, `barocss-cad-cae`, `barocss-physics`)
> **실행 방식**: 브라우저 UI 없이 Node.js 환경에서 실행 가능한 통합 엔진 QA 하네스 **`pnpm qa:engine`** (`barocss/cad/scripts/qa-engine.mjs`, 6개 스위트 44 TCs + 6대 불변량 오라클, 상세 카탈로그 [`barocss/cad/docs/qa/INDEX.md`](https://github.com/barocss/cad/blob/main/docs/qa/INDEX.md)) 및 내장 퍼저(`fuzz:kernel`), 불변식 스위트(`check:kernel-invariants`), 스트레스 게이트(`test:stress`), 산업 코퍼스 감사(`audit:corpus`), 커스텀 적대적 기하 스트레스 스크립트를 직접 실행
> **이슈 등록 대상**: 재현된 순수 기하·B-Rep·솔버·I/O·투영·해석 결함은 중복 검색 후 `barocss/cad`에 `[QA-GEMINI-ENGINE][P0|P1|P2] 영역: 핵심 증상 요약` 형식으로 등록

---

## 1. 실행 전 환경 준비 (헤드리스 빌드)

1. `barocss/cad` 최신 `main` 브랜치를 클론하거나 pull합니다.
2. `barocss/cad` 루트에서 **`pnpm qa:engine`** (`--suite=01..06`, `--json`, `--strict` 지원)을 먼저 실행해 6대 엔진 심화 QA 스위트(44 TCs) + Kernel Invariant Oracle 실시간 스코어카드를 확보합니다.
3. 기본 내장 게이트(`fuzz-kernel.mjs`, `stress-gate.mjs`, `kernel-invariants-suite.mjs`, `audit-industrial-corpus.mjs`)와 아래 18개 정형 심화 TC + 탐색적 적대 시나리오를 실행합니다.

---

## 2. 정형 엔진 심화 테스트 케이스 (`TC-ENG-01` ~ `TC-ENG-18`)

| TC ID | 도메인 / 패키지 | 검증 시나리오 & 입력 조건 | 기대 결과 (PASS 기준) | 연관 이슈 |
| --- | --- | --- | --- | --- |
| `TC-ENG-01` | **B-Rep 위상 불변식** (`@barocss/cad`) | 프리미티브(박스/실린더/구/원뿔/토러스), 돌출/회전/스윕/로프트 생성 솔리드에 `checkBrep(brep, { strict: true })` 실행 | 오일러-푸앵카레 지표($V - E + F = 2(1 - g)$) 일치, 수밀성·다양체성 `valid: true`, NaN 정점·0면적 면·퇴화 엣지·음수 체적 0건 | — |
| `TC-ENG-02` | **불리언 대수 & 경계 접촉** (`@barocss/cad`) | 두 솔리드의 합집합/차집합/교집합을 ① 일반 중첩 ② 동일면(Coplanar) ③ 내접·외접(Tangent, `#4200`) ④ 미세 회전(Tilted) ⑤ 완전 비접촉(Disjoint) 조건으로 실행, 교환성($A \cup B \approx B \cup A$, $A \cap B \approx B \cap A$) 및 포함-배제 법칙 검증 | 중첩·동일면·접선에서 `checkBrep({ strict: true })` 통과 및 체적 오차 `< 0.5%`, 자체 접촉 루프 등 비유효 B-Rep 무음 반환 0건, 비접촉 연산은 구조화된 `BarocssError`로 명시적 거부 | `barocss/cad#4171`, `#4172`, `#4200` |
| `TC-ENG-03` | **필렛·모따기·쉘·구멍 한계 퍼징** (`@barocss/cad`) | 둥근 사각형 돌출체 상단 모따기(`#4198`), `Revolve 360° → Shell 50 mm`(벽두께 초과), `Hole Ø100 mm`(바디 폭 초과, `#4199`), 반지름/두께 `0`·`-5`·`1e-9`·`NaN`·`Infinity` 입력 | 물리 한계 초과 시 `SHELL_NO_HOLLOW`·`HOLE_SIZE` 등 구조화 오류 반환(무음 빈 출력·2바디 분할 금지), 미처리 예외(`TypeError`/`RangeError`) 0건, 정상 모따기/필렛 시 하단 핀·플랩·자기교차 메쉬 0건 | `barocss/cad#4189`, `#4190`, `#4198`, `#4199` |
| `TC-ENG-04` | **Unstitch → Sew 왕복 복원** (`@barocss/cad`) | ① 관통 구멍 포함 다면 솔리드 ② 3점 호 곡면 돌출 + 두께 주기 솔리드(8면 이상) ③ 대형 스케일(`1000 mm+`) 및 역방향 법선 면을 `Unstitch` 후 전체 면 `Sew` 실행 | `SEW_UNMATCHED_EDGES` 없이 수밀 솔리드 1개로 100% 복원, 원본 대비 체적 오차 `< 0.1%`, 열린 경계 엣지 0건 | `barocss/cad#4176`, `#4210` |
| `TC-ENG-05` | **곡면 연산 & SSI 교차** (`@barocss/cad`) | 오프셋 평면 사각/원형 로프트(45° 비틀림·사각→팔각·3단 스무스·타원·중공), 90° 호 스윕·급곡률 자기접힘 거부, 구면 패치 `Thicken(normal/reverse/both)` 및 곡률 초과(`[OFFSET_FOLDS]`) 거부, 자유곡면 SSI 교차 | 모든 정상 단계에서 `NaN` 없는 유효 토폴로지·테셀레이션 삼각형 생성, `Thicken` 곡률 초과 및 스윕 급곡률 시 구조화 거부, 닫힌 매니폴드 솔리드 및 STEP 왕복 통과 | `barocss/cad#4182` |
| `TC-ENG-06` | **2D 스케치 GCS 솔버 & 프로파일** (`@barocss/cad`) | 사각형/다각형에 수평·수직·평행·직각·같음·접선·치수 구속 조합 후 치수 변경(예: `39→45`), 과구속/충돌 구속·`NaN`/음수·길이 0 대칭축 투입, 모깎기·오프셋·미러 재편집 | 정상 구속 시 잔차 `< 1e-6` 수렴 및 직교/대칭 유지, 과구속·충돌·`NaN`·퇴화 입력 시 거짓 수렴(`converged=true`)·무한 루프 없이 진단 코드 반환, 닫힌 루프 추출 누락 0건 | `#493`, `#537`, `barocss/cad#4204`, `#4209` |
| `TC-ENG-07` | **판금 굽힘·전개도·스탬핑** (`barocss-cad-sheet`) | ① 베이스 플레이트 + 다중 플랜지 + 헴 + 조그 ② 솔리드→판금 변환 바디에 플랜지 적용 후 전개도(`Flat Pattern`) 산출(`#4197`) ③ `flatPattern` STEP 왕복 후 재전개, 굽힘 허용치(BA/BD/OSSB)·DIN 6935 K-팩터 단조성 및 2D 네스팅 SVG/DXF 검증 | `C0 interior knot` 미분 오류 없이 전개도 생성, 전개도 평면 외곽선 닫힘 및 굽힘 허용치(BA/BD)에 부합하는 전개 치수 보존, `thickness ≤ 0`/`NaN` 명시 거부 | `barocss/cad#4197` |
| `TC-ENG-08` | **프레임 · 표준 부품 · 플라스틱 피처** (`barocss-cad-frames`, `barocss-cad-parts`, `@barocss/cad`) | 3D 프레임 경로에 단면 프로파일 + 연귀(Miter)/맞대기 트림 + 거싯 적용, 스퍼/헬리컬/베벨/내접 기어·압축 스프링·DIN 5480 스플라인·패스너 파라메트릭 생성, 관통 구멍 평면에 통풍구(`Vent`, `#4196`)·보스·리브 적용 | 프레임 트림 후 음수 길이·자기교차 0건, 표준 부품 치수 변경 시 결정론적 재생성 및 물리 한계(언더컷·코일 밀착) 거부, 구멍 인접 통풍구/리브 생성 시 자기교차 루프 오류 없이 성공 또는 명확한 가드 반환 | `barocss/cad#4196`, `#4203` |
| `TC-ENG-09` | **메쉬 변환 · 단순화 · SubD** (`@barocss/cad`, `barocss-plugin-convergent-mesh`, `barocss-plugin-lattice-3mf`) | 솔리드 → `diagnoseMesh` → `decimateMesh(50%)` → 복구 → `To B-Rep` 왕복, `subdBrep(steps=1/2)`·크리즈 루프·오픈 5면체·비정상 케이지(`NaN`/삼각형/OOB) 입력 검증, SubD-NURBS ↔ 해석 원통 불리언 | 열린 경계 모서리·비다양체 엣지·퇴화 삼각형 0건, `subdBrep` 및 SubD 불리언 결과 엄격 B-Rep `valid: true`, 비정상 케이지 명시 거부 | `barocss/cad#4185`, `#4208` |
| `TC-ENG-10` | **파일 교환 I/O 왕복 & 파서 퍼징** (`@barocss/cad/io`, `barocss-cad-interop`) | 복합 솔리드(구멍+필렛+쉘+곡면+직교 원통)를 `STEP`, `STL`(ASCII/Binary), `IGES`, `DXF`, `3MF`, `GLB`로 내보낸 뒤 재가져오기 + 절단·순환참조(`#1↔#2`)·`NaN/Inf`·바이너리 가비지 페이로드 파서 퍼징 | 왕복 후 면 수/체적/바운딩박스 오차 `< 1%`, 손상·절단·순환참조 파일 입력 시 미처리 예외·스택 오버플로·무한 루프·메모리 폭주 0건 | — |
| `TC-ENG-11` | **2D 도면 투영 & 구조 FEA · CAE DFM** (`barocss-cad-projection`, `barocss-cad-interop`, `barocss-cad-cae`) | 다중 홀·필렛·단차 솔리드의 4뷰(`front/top/right/iso`) SVG/DXF 은선 제거 투영 + 단면(`Section A-A`) 해칭 생성, CAE DFM 6개 공정(`cnc-3axis/5axis`, `injection-mold`, `sheet-metal`, `fdm-3dp`, `sla-3dp`) 및 선형 정적 FEA/공학 해석 단조성 검증 | 투영 선분 NaN/중복 폭주 0건, DXF `SECTION`/`EOF` 구조 정상, DFM 6공정 유한 점수 반환, FEA/공학 해석 하중 2배 시 변위·응력 선형 비례 및 음수/NaN 입력 거부 | `barocss/cad#4192` |
| `TC-ENG-12` | **커널 퍼징 · 불변식 · 스트레스 & GC 누수 게이트** (`barocss/cad` 내장 스크립트) | `fuzz-kernel.mjs --seeds 1000` (매 회차 새 `--seed-offset`), `stress-gate.mjs`, `check-kernel-invariants.mjs`, `audit-industrial-corpus.mjs`, 동일 입력 STEP SHA-256 결정론성 및 `--expose-gc` 50회 반복 평가·테셀레이션·STEP 힙 증가 측정 | 미처리 크래시 0건, Silent Invalid B-Rep 0건, 시드당 타임아웃 초과 0건, SHA-256 완전 일치, 강제 GC 후 순수 힙 증가 `< 20 MB` 유지 | — |
| `TC-ENG-13` | **어셈블리 기구학 솔버 · 간섭 감지 · STEP AP242** (`@barocss/cad/assembly`) | ① 다중 부품(`revolute`·`slider`·`rigid`) `solveAssembly` 구동 + BOM(`flat`/`indented`) + 분해도 + STEP AP242 왕복 ② 공면 높이(동일 Z 범위) 겹침(`≤50%`, `400~4,000 mm³`)에 대한 `checkAssemblyInterference` / `measureMinClearance` 검증(`#4212`) ③ 자기 메이트·모순 이중 고정(`status: "conflicting"`) 거부 검증 | 모든 풀이 바디 `checkBrep({ strict: true })` 통과, 공면 겹침(`400~4,000 mm³`)을 `"contact"`로 오분류하지 않고 `hasInterference: true`·`hasCollision: true`·양의 간섭 부피 보고, 모순 메이트 명시 감지 | `barocss/cad#4212` |
| `TC-ENG-14` | **오목 3-모서리 접합부 Fillet/Chamfer & 4단계 무작위 체인** (`@barocss/cad`) | ① 12모서리 전체 3-코너 Fillet/Chamfer(`Box`, `Holed Box`, `Shelled Box`) ② 오목(Concave) L자 다각형 압출 전체 모서리 `fillet` vs `chamfer(0.2~1.5 mm)` 대조(`#4213`) ③ 200회 4단계 무작위 적대적 피처 체인(`extrude/thinExtrude/draft/offsetFace/fillet/chamfer/hole/shell/boolean/split/mirror`) 퍼징 | 오목 L자 `0.2~1.5 mm` 전체 모서리 챔퍼가 중간 모서리 `SELECTION` 오류 없이 성공, 200회 4단계 무작위 체인에서 미처리 크래시·Silent Invalid B-Rep·무음 빈 출력·NaN 메쉬 0건 | `barocss/cad#4213` |
| `TC-ENG-15` | **직교·3축 원통(Steinmetz/Tricylinder) & 경사 곡면 · 슬리버 불리언** (`@barocss/cad`) | ① 2축 직교 동일 반지름 원통 교/합/차집합($V = \frac{16}{3}R^3$) 및 3축 직교 원통 교집합($V = 8(2-\sqrt{2})R^3$) ② 45° 및 이중 경사(`30°,30°`) 원통 불리언 포함-배제 법칙 ③ 회전 원뿔(`Cone`)·원통 교차 ④ 1D 모서리/0D 꼭짓점 핀치 합집합 및 `0.001 mm` 마이크로 잔벽/스침 차집합 | 직교 2축/3축 원통 이론 부피 오차 `< 0.1%`, 경사 원통 포함-배제 오차 `< 0.5%`, 원뿔/핀치/슬리버 전 항목 엄격 B-Rep `valid: true` 및 STEP 왕복 통과 | `barocss/cad#4202`, `#4206` |
| `TC-ENG-16` | **극한 스케일 · 원거리 좌표 · 고종횡비 수치 안정성** (`@barocss/cad`) | ① 극소 `0.05 mm` 박스 & `0.2 mm`+`R0.02` 필렛 ② 초대형 `10,000 mm` 박스 − `R1000` 원통 ③ 원거리 좌표 `[9900, 9900, 9900]` 불리언·필렛 및 `±10,000 mm` 초과 가드 ④ `100×100×0.2 mm` 초박판 관통 홀, `0.2×0.2×200 mm`(1000:1) 바늘 봉, `64각형` 프리즘 차집합 + STEP 왕복 | 전 스케일(`0.05 mm`~`10 m`)·원거리·고종횡비에서 `checkBrep({ strict: true })` 통과, 부피 오차 `< 1%`, STEP 왕복 무손실, 허용 좌표 초과 시 `[PARAMETER]` 명시 거부 | — |
| `TC-ENG-17` | **표준 기계 부품 & 구조 강재 카탈로그 전수 검증** (`barocss-cad-parts`, `barocss-cad-frames`) | ① `spurGear`(평·헬리컬 15°·저치수 언더컷 거부), `bevelGear`, `internalGear`, `compressionSpring`(정상·코일 밀착 `[COILS_OVERLAP]` 거부), `involuteSplineShaft`/`Hub` ② `AISC W`/`HSS`·`EN IPE`/`HEA`/`RHS`/`SHS` 표준 강재 단면 루프 면적·둘레 및 B-Rep 검증 ③ 5단계 복합 불리언+쉘+필렛 체인 | 모든 표준 부품 엄격 B-Rep `valid: true` 및 주요 기어/스플라인 STEP 왕복 통과, 물리 불가 치수(언더컷·코일 겹침) 구조화 거부, 표준 강재 단면 루프 면적/둘레 양수 유한값 보장 | `barocss/cad#4203`, `#4210` |
| `TC-ENG-18` | **구배(Draft) · 면 오프셋 · 박판 돌출 · 패턴 · 분할 경계** (`@barocss/cad`) | ① `draft`(양/음/급각 30°·홀/필렛 접선 체인·오목 L자·70°/90°/`NaN` 거부) ② `offsetFace`(+5/-4 mm·-10/-12 mm 붕괴 거부·드래프트/홀 바디) ③ `thinExtrude`(사각/원/L자/구배·0/음수 두께 거부) ④ `linearPattern`·`circularPattern`·`rectangularFeaturePattern` ⑤ `split`(필렛/쉘/홀 중심·외곽 스침·공면·외부 평면) + STEP 왕복 | 모든 정상 연산 엄격 B-Rep 및 STEP 왕복 통과, 분할 시 양쪽 부피 합 원본 대비 `< 0.5%` 보존, 붕괴·0/음수·`NaN` 입력 시 구조화 거부(무음 빈 출력 0건) | `barocss/cad#4207` |

---

## 3. 탐색적 엔진 적대 테스트(Adversarial Fuzzing) 가이드

정형 18개 TC 통과 후, 매 회차 **시드 오프셋(`--seed-offset`)을 변경**하거나 아래 적대 조합을 신규 스크립트로 추가 실행해 잠재 커널 버그를 발굴합니다:
- **연쇄 피처 조합**: `스케치(둥근 사각형+내부 홀) → 돌출 → 모따기 → 필렛 → 쉘 → 미러 → 선형 패턴 → 불리언 차집합 → STEP 왕복`
- **극단 스케일 & 원점 이탈**: `0.05 mm` 마이크로 형상, `10,000 mm` 대형 구조물, 원점에서 `9,900 mm` 떨어진 좌표에서의 불리언/필렛/투영
- **부동소수점 경계각 & 공면 충돌**: `0°`, `30°`, `45°`, `90°`, `180°`, `359.99°`, `360°` 회전/스윕, 공면 높이 `≤50%` 어셈블리 겹침 간섭, 거의 평행한(`1e-7 rad`) 두 면의 교차
- **다중 스텝 결정론성 & GC 누수**: 동일 입력 2회 연속 실행 시 STEP SHA-256 완전 일치 및 `--expose-gc` 50회 반복 후 순수 힙 증가량 점검
