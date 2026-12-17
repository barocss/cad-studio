# QA 케이스 목록 — Studio 어셈블리 full QA (담당 E)

- 작성: 2026-12-16, subagent (E 담당 1차) / 2차 브라우저 실측 반영: 2026-12-16 21:35~21:42 KST, cad.barocss.com/?renderer=cpu, 한국어, 뷰포트 1920×959→1384×988 변동 기록 / 3차 반영: 2026-12-16 21:52~22:01 KST / 4차 브라우저 실측 반영: 2026-12-16 22:14~22:18 KST / 6차 반영: 2026-12-16 22:47~22:53 KST (뷰포트 1920×959) / 7차 반영: 2026-12-16 23:17~23:47 KST (뷰포트 1920×959, 304·709 실행) / 8차 반영: 2026-12-16 23:49~23:58 KST (뷰포트 1920×959, 215·216·217 신규, 213·603 보완) / 9차 반영: 2026-12-17 00:39~00:47 KST (218·219 신규, 504 보완) / 10차 반영: 2026-12-17 00:55~01:07 KST (뷰포트 1920×959, 213·215·216 잡은 지점별 드래그 재시험) / 11차 반영: 2026-12-17 04:17~04:25 KST (뷰포트 1920×959, 206·207·208 잡은 지점별 드래그) / 12차 반영: 2026-12-17 04:47~04:59 KST (뷰포트 1920×959, 205·209·211 드래그, 208/303 조건 분리) / 13차 반영: 2026-12-17 05:17~05:27 KST (뷰포트 1920×959, 209 Gear 과구속 원인 분리·X 축선·삭제) / 14차 반영: 2026-12-17 05:47~05:55 KST (뷰포트 1920×959, 210 Rack 베이스 지지 조건 분리) / 15차 반영: 2026-12-17 06:17~06:23 KST (뷰포트 1920×959, 204 Cam 지지 조건 분리) / 16차 반영: 2026-12-17 06:47~06:53 KST (뷰포트 1920×959, 204 Cam follower 가이드 지지) / 17차 반영: 2026-12-17 07:17~07:22 KST (뷰포트 1920×959, 204 Cam Cylindrical/Slot 가이드)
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
| ASM-QA-204 | Cam | FAIL(부분) | 3차 실측(21:52~22:01): 생성되나 unsolved, 구동 슬라이더 없음, CAM_NOT_SEATED 경고. Connector 기준은 [CONNECTOR_KIND] 오류. 2차: 신규 생성 PASS이나 구동 컨트롤 미노출. 15차 지지 조건 분리: 전제 안내 없음, Round–Round는 "Cam needs a face of the cam (its lobe) and the follower's flat face."로 거부·Round–Top만 생성 허용. 생성 직후 기준 쪽 "(-6)", 이동 쪽 "(!) 과구속", p1/p2 NOT_CONNECTED + "m1: p1 has no joint to drive a follower". 한쪽 베이스 Coincident 지지 시 사유 "m1: p2 does not slide (a follower slides in its guide)", 양쪽 지지 시 과구속·NOT_CONNECTED 해소(Gear/Rack 패턴)이나 CAM_NOT_SEATED가 "m1: p2 slides across its face, not toward p1"로 잔존. Cam 슬라이더/값 필드·전용 조인트 없음, p1 회전 30° 적용해도 p2 무변화(연동 없음), 본체 드래그 무변화·X축선만 p1 이동. 삭제·Undo 정상. 가이드 지지(수직면/Slider)에서의 해소는 미확인. 16차 가이드 지지 분리: 수직면 1개(Coincident 베이스 Side face 1→p2 Side face 1)에서는 양쪽 (-3)·NOT_CONNECTED 해소·CAM_NOT_SEATED 소멸이나 CAM_PROFILE_UNSUPPORTED("m1: p1.lib1_g0x.side1 is a flat face neither along the cam's axis nor across it: no lift is read from it")로 교체, p2 면을 Side face 2 #1로 바꿔도 동일 코드("m1: no face of p1 lies under the follower's face (along the cam's axis)"). 수직면 2개 1자유도 병진(p2 (-1), 직선 이동+Z)에서는 CAM_NOT_SEATED "m1: p2 slides across its face, not toward p1" 재등장 — 15차 양쪽 Top 지지와 동일 사유. Slider/Prismatic 전용 메이트 유형 없음. p1 회전 0→30→60° 적용에도 p2 위치 (0,-4.472,0) 무변화·연동 없음, Cam 슬라이더/값 필드 미생성. p2 본체 +Z 드래그는 가이드 방향 이동 가능(Z 0→6.236)이나 캠 연동 아님. 삭제·Undo 정상. 경고 없는 seated 상태 미확인 — FAIL(부분) 유지 17차 Cylindrical/Slot 가이드: Cylindrical 3축(Hole Ø8→+Z, Side face 1→-Y, Side face 2→+X) 전부 생성 허용·p2 (-2)이나 CAM_NOT_SEATED "m1: p2 slides across its face, not toward p1" 잔존. Slot(Edge 64mm→Round, u=0.5)도 MOTION_UNSUPPORTED + CAM_NOT_SEATED "does not slide" 잔존. p1 회전 0→30→60°에도 p2 무변화·슬라이더 없음 — seated·연동 미확인 확정, FAIL(부분) 유지. Undo 후 경고 개수 불일치 관찰 |
| ASM-QA-205 | Fastened | PASS(신규 생성) | 2026-12-16 2차 실측: Fastened 메이트 신규 생성 PASS. 12차: 베이스 Top face–Bottom face #5 생성, 자세 32/16/7.4, Freedom "0 DoF: the connector origins, Z and X stay aligned." 본체 옆면·윗부분·원점·Z/X 축선 모두 무변화(기대값), 오류·안내 문구 없음. 삭제 정상 |
| ASM-QA-206 | Ball | PASS | 3차 실측: Ball 신규 생성 PASS, 자유도 표시 확인. 2차: 전환 실행 PASS. 11차(2026-12-17 04:17~04:25 KST, 1920×959): 베이스 Top face–Screw boss M2 Bottom face #1 패널 선택 생성, Freedom "자유도 남음: 회전 3 / 3 free turns: only the connector origins coincide." 옆면 드래그 "Rotate X" 회전 X 0→150°, 윗부분 회전 X 0→-150°(위치 변화는 회전 수반), Undo로 원자세 정확 복귀. 기즈모 원점·Z 화살표 끝점·X축선은 무변화. 삭제 Mates 1→0 정상. 본체 드래그 회전 진입 가능 — Tangent/Path/Slot(213/215/216)과 대비 |
| ASM-QA-207 | Universal | PASS | 3차 실측: Universal 신규 생성 PASS, 자유도 표시 확인. 2차: 전환 실행 PASS. 11차: 동일 참조 생성, Freedom "자유도 남음: 회전 2 / 2 free turns: Stays Z is perpendicular to Moves X. Origins coincide." 옆면·윗부분 모두 "Rotate X" 회전 X 0→180°, 원점 지점은 "Rotate Z" 회전 Z 0→60°(원점 vs 회전 핸들 피킹 확정 불가), Z 끝점·X축선 무변화, Undo 복귀·삭제 정상 |
| ASM-QA-208 | Cylindrical | FAIL(부분) | 3차 실측: 신규 생성 PASS, 자유도 표시 확인. 단 조인트로 불인정 — MOTION_UNSUPPORTED 경고(ASM-QA-303). 11차: 동일 참조 생성 시 부품이 누운 자세(위치 33.905,19.095,6.095 / 회전 Y -90°)로 배치, Freedom "자유도 남음: 병진 1, 회전 1 / 1 free turn and 1 free slide along aligned connector Z axes. Mate connector limits are unavailable." 본체 옆면·윗부분(재시도)·원점 드래그 무변화, Z축선 중간부만 "Move Z" Z 6.095→-16.905 성공, 화살표 끝점 무변화 — 축선 전용 진입. 이번엔 MOTION_UNSUPPORTED 미표시, 조인트 패널에 "직선 이동 +Z"+"연속 회전 +Z" 2개로 분해 표시(303의 grounded endpoint 조건과 다름 — 조건 차이 미확정). 선 자세 본체 드래그는 미확인 |
| ASM-QA-209 | Gear | PASS(부분) | 2026-12-16 2차 실측: 평면 참조는 거부 문구 정확, 원통면 참조로 신규 생성 PASS. 구동각 30°에서 A 30°/B -30° 포즈 변경 확인. 12차: 베이스 Hole Ø8 참조는 "Gear needs two parallel axes, each on a part that can move. The fixed base part cannot be one side."로 거부(안내 정확). 인스턴스 2개 Round face Ø4.4로 "Gear 1 · 1:1" 생성되나 둘째 "(!)" 과구속·양쪽 NOT_CONNECTED, X=20 분리해도 "미해결 (메이트 충돌)" 유지. 옆면 하단 드래그는 Rotate Z 링을 잡아 회전 Z 0→90°·A -90°/B 90° 연동, Undo 복귀. 윗부분·원점 무변화, X 축선·삭제는 브라우저 연결 중단으로 미확인. 13차 원인 분리 확정: 과구속·NOT_CONNECTED 원인은 고정/거리/겹침이 아니라 양쪽 모두 베이스 회전 지지 미연결 — 둘 다 자유 상태에서도 "(!)"·"미해결 (메이트 충돌)"·양쪽 NOT_CONNECTED, X=20 분리·한쪽 고정(오히려 "Screw boss M2 is fixed, so this gear mate cannot drive it." 충돌 추가)으로도 미해소, 한쪽만 Coincident 연결도 미해소, 양쪽 베이스 Coincident 연결 시 "(!)"·NOT_CONNECTED 소멸·양쪽 "(-3)". 단 생성 전 "GEAR 전제 조건 … 먼저 동심/원통 메이트로 각 기어를 지지하세요 (현재 회전 지지 메이트 0개)." 안내가 있어도 지지 없는 생성이 허용되고, 기준 쪽 Freedom은 Gear 기준 쪽임에도 "자유 상태 (6 DOF, 메이트 없음)"으로 오표시. 비율 1→2·역방향(내접) 편집 정상, 양쪽 연결 후 X 축선 "Move X" X0→12 성공, Z 회전 링 "Rotate Z" A105°/B-105° 연동, 본체 옆면·윗부분·원점 드래그는 베이스 면 선택에 가로채여 무변화(12차 옆면 연동은 베이스 연결 구성에서 미재현), Z 화살표 자체 미표시. 삭제 Mates 3→2·위치/회전 유지·표시 소멸, Undo 복원 정상. Freedom "External mesh (opposite spin direction)with ratio1:1." 띄어쓰기 누락 |
| ASM-QA-210 | Rack and Pinion | FAIL(조건부) | 3차 실측: 고정 시 거부 문구 정확, 고정 해제 후 생성·구동 되나 자유도 'unsolved (mate conflict)'. 2차: 평면 거부 후 원통면 전환 PASS, 성공 후 거부 토스트 잔류  14차 원인 분리 확정(Gear 209와 동일 패턴): 지지 없이 생성 허용→둘째 "(!)"·Freedom "미해결 (메이트 충돌)"·양쪽 NOT_CONNECTED("Pinion axis is not connected to a fixed support…"/"Rack slide direction is not connected…"), 한쪽 Coincident 지지로 미해소, 양쪽 베이스 Top face Coincident 지지 시 해소·θ30° 구동 연동(피니언 회전 Z30°, 랙 X0→-10.472, Δx=10.47mm R=20). 단 과구속 상태에서도 구동 입력 동작, 랙 쪽 XY plane 지지는 "cannot slide along the rack direction required by Rack and Pinion 1."로 거부되고 Bottom face #1만 허용(비대칭), 피치 반지름 20→10 편집·삭제·Undo 정상, 고정 피니언 거부 "Screw boss M2 is fixed, so this rack-pinion mate cannot drive it." 재확인, 본체 옆면 드래그 무변화·X축선만 진입 |
| ASM-QA-211 | Screw | PASS | 3차 실측: 신규 생성 PASS, 자유도 표시, 구동 180°에서 Δz 1.00mm. 2차: 평면 거부 후 원통면 전환 PASS, 거부 토스트 잔류. 12차: 베이스 Hole Ø8–Round face Ø4.4, Pitch 2mm/rev 생성, 자세 32/16/0(베이스 내부 Z0..8 묻힘), Freedom "Helical coupling: 1 turn = +2 mm/rev (right-hand)." 본체 옆면·윗부분·원점 무변화, Z 축선만 "Move Z" Z0→1·회전 Z 0→180°·Δz 1mm 연동, X 축선은 라벨만 뜨고 무변화. Undo·삭제 정상 |
| ASM-QA-212 | Concentric 노출 여부 | PASS | 2026-12-16 2차 실측: Concentric+Coincident 조합으로 조인트 직접 구성 성공(ASM-QA-301), 노출·사용 확인 |
| ASM-QA-213 | Tangent 노출·생성 | FAIL(부분) | 노출: Mate type 전체 = Auto, Coincident, Concentric, Distance, Angle, Tangent, Cam, Fastened, Ball, Universal, Cylindrical, Path, Slot, Gear, Rack and Pinion, Screw. 6차(22:47~22:53, 1920×959): Screw boss M2 원통면(Round face Ø4.4)–베이스 상면 Tangent 즉시 생성, Freedom "free: 2 slides · 2 turns", 회전 X=-90°·Z=10.2(상면8+반경2.2) 접촉 자세, 수치 X 이동 시 Z 유지. 캔버스 드래그는 위치 변화 없고 메이트 편집 툴팁 우선이라 드래그 접촉 유지는 미확정. 8차(23:49~23:58): Tangent 상태에서 T-slot 숨김 후 보스 윗부분/리브/최상단 수평 드래그 4회+G키 이동 1회 모두 베이스 상면/측면 선택("Mate · Top Face · F Flip Z · Q 90°")에 가로채여 X=16,Y=0,Z=10.2mm 불변 — 드래그 자체 FAIL, 접촉 유지 여부는 이동이 없어 미확인. 평면-평면은 거부: "Can't mate these faces" / "Tangent needs a round face, and a flat or another round face; or a sphere and a flat face."  10차(2026-12-17 00:55~01:07, 1920×959): 옆면 드래그는 회전 아크("Rotate X", Y0→7.864, 회전 X -90→90), 윗부분은 "Rotate Y"(회전 Y 0→45), 기즈모 원점 무반응, X 화살표 축만 "Move X" 성공(X0→11, Z10.2 접촉 유지). 즉 병진 드래그는 축선만 가능 — FAIL(부분) 유지 |
| ASM-QA-214 | Lock | PASS | Lock은 Mate type 목록 밖 패널 하단 별도 "Lock to / Base part / Lock". 6차(22:47~22:53): Screw boss에 Lock 체결 → Mates 1→2, Freedom "fully placed by its mates", 수치 X 20→30 입력 시 20으로 복귀(오류 문구 없음), 드래그 불변. 해제는 Edit mate의 Delete mate로 실행, Freedom 복귀·위치 유지 PASS |
| ASM-QA-215 | Path 메이트 | FAIL(부분) | 8차(2026-12-16 23:49~23:58 KST, 1920×959): 안내 "Pick a curve, edge, or slot on the fixed part, then a reference on the moving part. Scrub u/s in the inspector or drag in the viewport." Base Edge 64mm→Screw boss Bottom face 즉시 생성 "Path 1 · u=0.5", Freedom "Follows curve (64 mm) with tangent orientation…", 부품 "free: 1 slide". u 0.5→0.75 편집 시 X 32→48mm 경로 추종 PASS, Delete mate PASS. 단 Free drag에서 보스 상부/리브/커넥터 점 8회 드래그 모두 베이스 면 선택에 가로채여 u·X 불변 — 안내의 "drag part in viewport" 미동작 FAIL  10차: 옆면/윗부분/원점(3지점) 모두 무변화(u=0.5, 오버레이 "Mate · Edge 64 mm · F Flip Z · Q 90°" 등), X 축선 정확히 잡을 때만 "Move X" 성공(u 0.5→0.6563, X35.095→45.098). Free drag 모드("Path 1 · free")에서도 본체·축 드래그 무변화 — 안내 "Scrub slider or drag part in viewport."와 불일치. FAIL(부분) 유지 |
| ASM-QA-216 | Slot 메이트 | FAIL(부분) | 8차: 안내 "Pick a straight or arc slot on the fixed part, then a cylindrical pin or axis on the moving part. Travel clamps at both slot ends." Base Edge 64mm→Screw boss Round face Ø4.4 생성 "Slot 1 · u=0.5", Freedom "Pin travels inside straight slot (0 – 64 mm) and clamps at both ends.", 부품 "free: 2 slides 1 turn". u 0.5→0.25 시 X 32→16mm PASS, 삭제 PASS. Free drag 보스 상부·Move X 기즈모 2회 드래그 모두 베이스 면 선택에 가로채여 불변 — 뷰포트 드래그 FAIL  10차: 옆면/윗부분/원점 무변화(u=0.5), X 화살표 축만 성공(u 0.5→0.6563, X32→42.003). Free drag("Slot 1 · free") 후 본체 재시도도 무변화. 생성 전 "No slot face in this document yet. Add a slot sketch to the base part, or select a slot face in the viewport." 경고가 떴으나 Edge→Round 조합으로 정상 생성 — 경고와 실제 가능 조합 불일치. FAIL(부분) 유지 |
| ASM-QA-217 | Auto 메이트 추론 | PASS | 8차: 평면-평면(Base Top face→Screw boss Bottom face)은 Coincident로 추론(Freedom "free: 2 slides 1 turn", Rot X 180°, Z=8.6mm), 원통면-평면(Round face Ø4.4→Top face)은 Tangent로 추론("free: 2 slides 2 turns", Rot X -90°, Z=10.2mm). 단 생성 후 Type 변경 드롭다운에 Auto/Concentric/Tangent/Path/Slot 없음(전환 불가) |
| ASM-QA-218 | Coincident 메이트 부품 드래그 — 잡은 지점 조건 | FAIL(부분) | 9차(2026-12-17 00:39~00:47 KST, 1920×959): T-slot profile·Screw boss M2 모두 베이스 Top face Coincident("자유도 남음: 병진 2 · 회전 1"). 프로파일 옆면 드래그 X0→47 성공, Screw boss 윗부분/기즈모 원점 Y0→32→2 성공(우측 뷰 포함). 반면 프로파일 윗면·슬롯면, 기즈모 화살표 축, 베이스 숨김/고스트 후 기즈모 중심은 불변. 선택 필터 전체 선택/면/모서리/바디 4종 모두 같은 지점 실패를 풀지 못함. 즉 가로채임은 부품 크기·카메라 각도가 아니라 잡은 지점(면 종류/기즈모 부위) 조건. Tangent/Path/Slot 조건은 이번 미시험이라 213/215/216 FAIL 유지 |
| ASM-QA-219 | 메이트 오버레이 잔존 | FAIL(관찰) | 9차: 메이트 완료 후에도 "Mate · Top Face · F Flip Z · Q 90°" 오버레이가 베이스 윗면 근처에 계속 표시되고 베이스 숨김/고스트 상태에서도 잔존. 단 오버레이 자체가 항상 드래그를 막지는 않음(218 성공 사례 존재) — 상태 표시 신뢰성 결함. 11차 재확인: Ball/Universal/Cylindrical 모두 메이트 존재 동안 "Mate · Top Face · F Flip Z · Q 90°" 잔존, 삭제 시 사라짐(Cylindrical 원점 드래그 후 "Mate · Side Face 1 · …"로 변경) |

## 축 3. 조인트
| ID | 케이스 | 판정 | 근거/비고 |
|---|---|---|---|
| ASM-QA-301 | 동심+일치/거리 조합 회전 조인트 생성 (직접 구성) | PASS | 2026-12-16 2차 실측: Concentric+Coincident → JOINTS에 Continuous +Z로 인정, 포즈 45° 적용 PASS. XY-XY coincident는 충돌 거부 문구 정확 |
| ASM-QA-302 | 슬라이드 조인트 생성 | PASS | 2026-12-16 22:17~22:31 KST 실측(뷰포트 1920×959): Coincident 1개(수평면)는 Prismatic+X/Y+Continuous+Z 3자유도 분해 표시, 수직면 Coincident 추가 시 Freedom "free: 1 slide", JOINTS "Prismatic +X" 1개로 인정. Pose 10mm Apply 시 +X 이동 미리보기(저장 배치 불변 안내 원문 확인) |
| ASM-QA-303 | Cylindrical 단독 메이트의 조인트 인정 여부 | FAIL | 2026-12-16 실측: "MOTION_UNSUPPORTED — Joint Cylindrical 1 has a grounded endpoint (link 1) and its motion is not supported yet; it is excluded." + "Joint limits are not available for this joint type yet." 12차 조건 분리 확정: 베이스 파트 Top face 참조 시 경고 없이 "직선 이동 +Z"+"연속 회전 +Z" 분해 표시. 위치 고정된 인스턴스가 한쪽 끝점이면 경고 재현 — 원문 "MOTION_UNSUPPORTED / Screw boss M2 moves on Screw boss M2 in an explicit cylindrical with a grounded endpoint; the grounding constraint is not a free slide and turn chain: no joint of the tree makes that." 조인트 목록 비어 있음("이동 조인트 없음"). Cylindrical 있는 부품 위치 고정은 "이 파트를 고정할 수 없습니다 / 1 mate moves this part…"로 거부 |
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
| ASM-QA-504 | 인컨텍스트 편집 진입/복귀, 수정 후 메이트 유지 | PASS(부분) | 2026-12-16 2차 실측: 인컨텍스트 편집 진입·복귀 PASS, 메이트 유지. Finish 버튼이 가려지는 사례 관찰. 9차(2026-12-17 00:39~00:47 KST, 1920×959): Screw boss "파트 편집" 진입(배너 "파트 제자리 편집 중"/"Screw boss M2 편집 중")→Box 4×4×4 추가(부피 139→203mm³, 바디 1→2)→"편집 완료" 토스트 "Screw boss M2 updated" / "Undo restores the assembly as it was.", 메이트 2개·Freedom "자유도 남음: 병진 2 · 회전 1"·위치 유지, 경고 없음. Undo 1회로 형상만 복귀(203→139mm³), 메이트 유지. 단 라이브러리 부품 기존 피처는 "이 피처에는 편집 가능한 치수가 없습니다."라 스케치/압출 치수 수정 경로는 미확인으로 부분 유지 |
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
