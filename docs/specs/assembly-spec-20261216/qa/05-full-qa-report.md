# Studio 어셈블리 full QA 보고서 (담당 E)

- 작성 시작: 2026-12-16, subagent (E 담당 1차 — 케이스 설계 + 기존 실측 반영) / 2차 브라우저 실측 반영: 2026-12-16 21:35~21:42 KST / 3차 반영: 2026-12-16 21:52~22:01 KST / 4차 브라우저 실측 반영: 2026-12-16 22:14~22:18 KST
- 환경: https://cad.barocss.com/?renderer=cpu, 한국어 UI, 데스크톱 (CPU 렌더러)
- 케이스 목록·판정: [qa-cases.md](qa-cases.md), 스크린샷: shots/ 비어 있음 — 2차 실측 캡처는 브라우저에만 있고 파일로 저장되지 않음(2026-12-16 확인)

## 수행 범위와 한계 (중요)

1차 작성은 같은 날 부모 에이전트 브라우저 실측 두 회차(어셈블리 기본 흐름, 로봇팔 구성)를 케이스 체계에 옮긴 것이다. 2차(2026-12-16 21:35~21:42 KST, cad.barocss.com/?renderer=cpu, 한국어, 뷰포트 1920×959→1384×988 변동 기록)는 브라우저 full QA 보완 실측 결과를 반영했다: 메이트 전 종류, 조인트 직접 구성, 과구속, 인컨텍스트 편집, BOM 대조, 로봇 샘플 전수 포즈, 문서 흐름, UX 측정. 스크린샷은 브라우저 캡처에만 있고 파일로 없음(qa/shots/ 비어 있음). Ball/Universal/Cylindrical은 전환 실행만 하고 신규 생성은 미수행이며, 인컨텍스트 형상 수정 후 메이트 유지는 BLOCKED다.

## 판정 분포 (2026-12-17 16차 기준)

전체 87케이스: PASS 49 (부분·노출 포함), FAIL 27, BLOCKED 4, 미노출 6, 판정 보류 1(ASM-QA-405 성능 체감), 미수행 0. (16차 2026-12-17 06:47~06:53 KST: 204 Cam follower 가이드 지지 — 수직면 1개는 CAM_PROFILE_UNSUPPORTED로 코드 교체, 1자유도 병진에서는 CAM_NOT_SEATED 동일 사유 재등장, 연동 없음, 판정 유지) (15차 2026-12-17 06:17~06:23 KST: 204 Cam 지지 조건 분리, 판정 유지) (14차 2026-12-17 05:47~05:55 KST: 210 Rack 베이스 지지 조건 분리 — Gear와 동일 패턴 확정, 판정 유지) (13차 2026-12-17 05:17~05:27 KST: 209 Gear 과구속 원인=양쪽 베이스 지지 미연결로 분리, X 축선·삭제 확인, 판정 유지) (12차 2026-12-17 04:47~04:59 KST: Gear/Screw/Fastened 드래그 + Cylindrical MOTION_UNSUPPORTED 조건 분리 확정, 판정 유지) (11차 2026-12-17 04:17~04:25 KST: 206·207·208 잡은 지점별 드래그 — Ball/Universal 본체 드래그 회전 가능, Cylindrical 축선 전용, 판정 유지) (10차 2026-12-17 00:55~01:07 KST: 213·215·216 잡은 지점별 재시험 — 본체 드래그 병진 불가, X 축선만 성공, 판정 유지) (9차 2026-12-17 00:39~00:47 KST: 218·219 신규 FAIL, 504 형상 수정 후 메이트 유지 PASS 확인) (8차 실측 23:49~23:58 KST: Path/Slot/Auto 신규 215·216·217 추가 — Auto PASS, Path/Slot은 생성·u 편집·삭제 PASS이나 뷰포트 드래그 FAIL로 FAIL(부분); Tangent 213도 드래그 FAIL 확정으로 PASS→FAIL(부분) 재분류; 정점-정점 측정 603 PASS 확정)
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

인컨텍스트 치수 수정 후 메이트 유지(라이브러리 부품 치수 편집 불가로 미확인), USD 내보내기 파일 확인(709 부분 BLOCKED), 내보낸 URDF/MJCF/SDF 파일 내용 검증, 빈 어셈블리 탭 전환(BLOCKED), STEP 가져오기(BLOCKED, 파일 선택기 미노출), 저장 파일 재열기 확인(ASM-QA-807 BLOCKED), 정점-정점 측정, 메이트 다수 솔버 부하 성능(405 정밀 측정), Tangent/Path/Slot 본체 드래그 병진 불가(213/215/216 — 10차에서 축선 드래그만 성공 확인, 본체 드래그는 오버레이/회전 아크 가로채기).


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

수행 3케이스(ASM-QA-218·219 신규, 504 보완): FAIL(부분) 1, FAIL(관찰) 1, PASS(부분) 1. 구성: Bracket-01 베이스에 T-slot profile 20 20×20, Screw boss M2 Place, 둘 다 베이스 Top face Coincident. 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음).

핵심 발견:
1. **드래그 가로채임은 잡은 지점 조건 (218)**: 프로파일 옆면(X0→47)·Screw boss 윗부분/기즈모 원점(Y0→32→2, 우측 뷰 포함)은 이동 성공. 프로파일 윗면·슬롯면, 기즈모 화살표 축, 베이스 숨김/고스트 후 기즈모 중심은 불변. 선택 필터(전체 선택/면/모서리/바디) 전환으로 풀리지 않음. 부품 크기·카메라 각도 가설은 기각, Tangent/Path/Slot 조건은 미시험이라 213/215/216 FAIL 유지.
2. **메이트 오버레이 잔존 (219)**: "Mate · Top Face · F Flip Z · Q 90°"가 메이트 완료 후·베이스 숨김/고스트에서도 사라지지 않음. 단 항상 드래그를 막지는 않음.
3. **인컨텍스트 형상 수정 후 메이트 유지 PASS (504)**: "파트 편집" 진입→Box 4×4×4 추가(139→203mm³)→"편집 완료" 후 메이트 2개·Freedom·위치 유지, Undo는 형상만 복귀. 단 라이브러리 부품 기존 피처는 "이 피처에는 편집 가능한 치수가 없습니다."라 치수 수정 경로는 미확인.

다음 회차: Tangent/Path/Slot 드래그를 잡은 지점별로 재시험(옆면/윗부분/기즈모 원점), USD 파일 확인·URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정.

## Tangent/Path/Slot 잡은 지점별 드래그 재시험 (2026-12-17 00:55~01:07 KST, 뷰포트 1920×959, 한국어 UI)

수행 3케이스(ASM-QA-213·215·216 보완): 전부 FAIL(부분) 유지. 구성: Bracket-01 베이스에 Screw boss M2 Place, 메이트를 Tangent→Path→Slot 순으로 교체하며 각 4지점(옆면/윗부분/기즈모 원점/화살표 축) 드래그. 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음).

핵심 발견:
1. **본체 드래그 병진 불가, 축선만 성공 (213/215/216 공통)**: Tangent는 옆면이 회전 아크("Rotate X", Y0→7.864·회전 X -90→90), 윗부분이 "Rotate Y"(회전 Y 0→45)로 가로채이고 원점은 무반응, X 화살표 축만 "Move X"(X0→11, Z10.2 접촉 유지). Path/Slot은 옆면·윗부분·원점 모두 무변화(오버레이 "Mate · Edge 64 mm/Side Face 1 · F Flip Z · Q 90°"), X 축선을 정확히 잡을 때만 성공(Path u 0.5→0.6563·X35.095→45.098, Slot u 0.5→0.6563·X32→42.003). 축선에서 조금만 벗어나도 무반응이라 지점 민감도가 큼. Coincident(218)에서 옆면·윗부분 드래그가 됐던 것과 대비 — 메이트 종류별 드래그 진입 조건이 다르다.
2. **Free drag 안내와 실제 불일치 (215/216)**: 구동 콤보박스 "Free drag (viewport)" 전환("Path 1 · free"/"Slot 1 · free") 후에도 본체·원점 드래그 무변화. 안내 "Scrub slider or drag part in viewport."가 약속한 본체 드래그는 동작하지 않음.
3. **Slot 경고 문구 불일치 (216)**: 생성 전 "No slot face in this document yet. Add a slot sketch to the base part, or select a slot face in the viewport." 경고가 떴으나 Edge→Round face 조합으로 정상 생성됨.
4. 부수: 두 번째 지오메트리 Pick 시 "메이트 만들기" 없이 자동 생성되고 인스펙터가 조인트 패널로 전환됨.

다음 회차: USD 파일 확인·URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정, Coincident 외 메이트 본체 드래그가 축선 전용인지 다른 종류(Ball/Universal 등) 확인.

## Ball/Universal/Cylindrical 잡은 지점별 드래그 실측 (2026-12-17 04:17~04:25 KST, 뷰포트 1920×959, 한국어 UI)

수행 3케이스(ASM-QA-206·207·208 보완, 219 재확인): 판정 유지(Ball/Universal PASS, Cylindrical FAIL(부분)). 구성: Bracket-01 베이스에 Screw boss M2 Place 1개, 메이트를 Ball→Universal→Cylindrical 순으로 교체(베이스 Top face–Bottom face #1 패널 목록 선택). 복구 다이얼로그("12/17/2026, 1:06:01 AM의 저장되지 않은 작업") 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음).

핵심 발견:
1. **Ball/Universal은 본체 드래그 회전 진입 가능 (206/207)**: Ball 옆면 "Rotate X" 회전 X 0→150°, 윗부분 0→-150°; Universal 옆면·윗부분 모두 0→180°, 원점 지점 "Rotate Z" 0→60°(원점 vs 회전 핸들 피킹 확정 불가). Undo로 원자세 정확 복귀, 삭제 정상. Tangent/Path/Slot(213/215/216 본체 병진 불가·축선 전용) 및 Coincident(218 본체 병진 가능)와 비교하면, 드래그 진입 조건은 메이트 종류마다 다르다 — 회전 자유도만 남은 메이트는 본체 드래그가 회전으로 진입한다.
2. **Cylindrical은 축선 전용 + 생성 자세가 누움 (208)**: 생성 직후 회전 Y -90° 누운 자세, 본체 옆면·윗부분(재시도)·원점 무변화, Z축선 중간부만 "Move Z" Z 6.095→-16.905. 화살표 끝점 드래그는 3종 모두 무변화. 선 자세에서의 본체 드래그는 미확인(지점 정의가 Ball/Universal과 다름).
3. **MOTION_UNSUPPORTED 조건 차이 (208/303)**: 이번엔 경고 미표시, 조인트 패널에 "직선 이동 +Z"+"연속 회전 +Z" 2개로 분해 표시되고 Freedom에 "Mate connector limits are unavailable."만 있었다. 303의 grounded endpoint(link 1) 조건과 무엇이 다른지 미확정 — 303 FAIL은 유지하고 조건 분리를 후속으로 남긴다.
4. 부수: 메이트 오버레이 잔존 재확인(219, 삭제 시 소멸), 삭제 후 Mates 패널 "Screw boss M2"와 "자유 상태 (6 DOF, 메이트 없음)" 텍스트 겹침, "위치 잠금 대상" 드롭다운 잘림("베이스 ..."), 영어 혼용(Freedom/Rotate X/Move Z/Top face 등).

다음 회차: USD 파일 확인·URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정, Cylindrical MOTION_UNSUPPORTED 발생 조건 분리(베이스 파트 vs 고정 링크), Gear/Screw/Fastened 본체 드래그 진입 조건.

## Gear/Screw/Fastened 드래그·Cylindrical 조건 분리 실측 (2026-12-17 04:47~04:59 KST, 뷰포트 1920×959, 한국어 UI)

수행 4케이스(ASM-QA-205·209·211·303 보완, 219 재확인): 판정 유지. 구성: Bracket-01 베이스에 Screw boss M2 Place(인스턴스 1~2개), 메이트 교체. 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음). Gear X 축선 드래그 중 브라우저 연결이 끊겨 탭이 사라졌고 같은 URL 재열기로 상태 재구성(복원 버튼 미조작).

핵심 발견:
1. **Cylindrical MOTION_UNSUPPORTED 조건 분리 확정 (303/208)**: 베이스 파트 Top face 참조 시 경고 없이 "직선 이동 +Z"+"연속 회전 +Z" 분해 표시. 위치 고정(grounded)된 인스턴스가 한쪽 끝점이면 경고 재현 — "MOTION_UNSUPPORTED / Screw boss M2 moves on Screw boss M2 in an explicit cylindrical with a grounded endpoint; the grounding constraint is not a free slide and turn chain: no joint of the tree makes that." 조인트 목록은 "이동 조인트 없음"으로 빔. 즉 조건은 고정 베이스 참조가 아니라 grounded 인스턴스 끝점이다. Cylindrical 보유 부품의 위치 고정은 "이 파트를 고정할 수 없습니다 / 1 mate moves this part. Delete it first, or fix the other part instead."로 거부.
2. **Screw는 축선 전용, Fastened는 전 지점 무변화 (211/205)**: Screw(Pitch 2mm/rev, 베이스 Hole Ø8 참조)는 본체 옆면·윗부분·원점 무변화, Z 축선만 "Move Z" Z0→1·회전 Z 0→180°·Δz 1mm 연동, X 축선은 라벨만 뜨고 무변화. 생성 자세가 베이스 내부(Z0..8)에 묻힘. Fastened는 자유도 0이라 전 지점 무변화(기대값)이나 오류·안내 문구 없음. 둘 다 Undo/삭제 정상.
3. **Gear는 생성돼도 과구속·미연결 상태 (209)**: 베이스 Hole 참조는 "Gear needs two parallel axes, each on a part that can move. The fixed base part cannot be one side."로 정확히 거부. 인스턴스 2개 Round face로 "Gear 1 · 1:1" 생성되나 둘째 "(!)" 과구속·양쪽 NOT_CONNECTED, X=20 분리해도 "미해결 (메이트 충돌)" 유지. 옆면 하단 드래그는 Rotate Z 링을 잡아 회전 Z 0→90°·A -90°/B 90° 연동, 윗부분·원점 무변화. X 축선·삭제는 연결 중단으로 미확인. Freedom "External mesh (opposite spin direction)with ratio1:1." 띄어쓰기 누락.
4. 부수: 메이트 오버레이 잔존 재확인(219, 호버 면 따라 Top Face↔Side Face 1 전환), 영어 혼용, 메이트 패널·인스펙터가 같은 우측 도크를 교체해 동시 확인 불가.

다음 회차: USD 파일 확인·URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정, Gear 과구속·NOT_CONNECTED 원인(인스턴스 고정/연결 조건) 분리, Gear X 축선·삭제 확인.

## Gear 과구속 원인 분리 실측 (2026-12-17 05:17~05:27 KST, 뷰포트 1920×959, 한국어 UI)

수행 1케이스(ASM-QA-209 보완, 219 재확인): FAIL(부분) 유지. 구성: Bracket-01 베이스에 Screw boss M2 Place 2개(둘 다 자유, "미구속 (남은 자유도 6)"), Round face Ø4.4 Gear 생성. 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음).

핵심 발견:
1. **원인은 베이스 지지 미연결 (209)**: 둘 다 자유 상태에서도 둘째 "(!)" 과구속·Freedom "미해결 (메이트 충돌)"·양쪽 NOT_CONNECTED. X 0→20 수치 분리로도 미해소(거리/겹침 아님), 기준 쪽 위치 고정 시 "Screw boss M2 is fixed, so this gear mate cannot drive it." 충돌만 추가(고정 아님), 한쪽만 베이스 Coincident 연결도 미해소, 양쪽 베이스 Coincident 연결 시 "(!)"·NOT_CONNECTED 소멸·양쪽 "(-3)"·Freedom "자유도 남음: 병진 2 · 회전 1".
2. **전제 안내와 생성 허용의 불일치**: 생성 전 "GEAR 전제 조건 / 원통 회전축이 3개 부품에서 확인됨 — 두 기어 모두 평행한 회전축을 가져야 합니다. 먼저 동심/원통 메이트로 각 기어를 지지하세요 (현재 회전 지지 메이트 0개)."가 떠도 지지 없는 생성이 그대로 허용돼 과구속 상태가 된다. 기준 쪽 Freedom은 Gear 기준 쪽임에도 "자유 상태 (6 DOF, 메이트 없음)"으로 오표시(비대칭).
3. **지지 후 구동·편집·삭제는 정상**: 비율 1→2·"역방향 (내접)" 편집 반영, X 축선 "Move X" X0→12(12차 미확인 해소), Z 회전 링 "Rotate Z" 회전 Z 0→105°·Drive A105°/B-105° 연동, 삭제 Mates 3→2·위치/회전 유지·표시 소멸, Undo 토스트 "실행 취소됨: 메이트 제거"와 복원 정상.
4. **본체 드래그는 베이스 연결 구성에서 가로채임**: 옆면 하단·윗부분·기즈모 원점 드래그 모두 베이스 Top face 선택+오버레이로 무변화 — 12차 옆면 Rotate Z 연동은 이 구성에서 미재현. 기즈모에 Z 화살표 자체가 없고 파란 사각 핸들은 XY 평면 이동(X12→-2, Y0→3). 동일 이름 "Screw boss M2" 2개가 드롭다운에서 구분되지 않음.

다음 회차: USD 파일 확인·URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정, Gear 지지 전제 강제/기준 쪽 Freedom 오표시 재확인(수정 여부), Rack and Pinion(210) 베이스 지지 조건 분리(Gear와 같은 원인인지).

> 로컬 누적 원칙(사용자 지시 2026-12-17 00:59 KST): GitHub 커밋·코멘트·이슈 생성 금지. 10차의 PR #766 반영 시도는 중단 상태로 두고 재시도하지 않는다.

## Rack and Pinion 베이스 지지 조건 분리 실측 (2026-12-17 05:47~05:55 KST, 뷰포트 1920×959, 한국어 UI)

수행 1케이스(ASM-QA-210 보완): FAIL(조건부) 유지. 구성: Bracket-01 베이스에 Screw boss M2 Place 2개(둘 다 자유, "미구속 (남은 자유도 6)"), Round face Ø4.4→Side face 1 Rack 생성. 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음).

핵심 발견:
1. **Gear(209)와 동일 패턴 확정**: 전제 조건 안내("RACK AND PINION 전제 조건 …")가 떠도 지지 없는 생성이 허용돼 둘째 "(!)" 과구속·Freedom "미해결 (메이트 충돌)"·양쪽 NOT_CONNECTED("NOT_CONNECTED — Pinion axis is not connected to a fixed support; the solver cannot resolve this mate." / 랙 쪽도 동일). 한쪽만 베이스 Top face Coincident 지지로는 미해소, 양쪽 지지 시 "(!)"·NOT_CONNECTED 소멸·양쪽 "(-3)".
2. **과구속 상태에서도 구동이 막히지 않음**: 지지 전에도 Pinion angle θ=30 입력 시 "30° · Δx = 10.47 mm (R = 20 mm)"로 실제 이동. 양쪽 지지 후 구동 연동 정상(피니언 회전 Z 0→30°, 랙 X 0→-10.472 병진).
3. **랙 쪽 지지 참조 비대칭**: 첫째(피니언) 지지는 XY plane으로 됐으나 둘째(랙) XY plane Coincident는 "이 면들은 메이트할 수 없습니다 / Screw boss M2 cannot slide along the rack direction required by Rack and Pinion 1."로 거부되고 Bottom face #1만 허용됨.
4. 피치 반지름 20→10mm 편집 즉시 반영(Δx 10.47→5.24mm), 삭제·Undo(토스트 "실행 취소됨: 메이트 제거") 정상. 고정 인스턴스를 피니언으로 하면 "Screw boss M2 is fixed, so this rack-pinion mate cannot drive it."로 거부 재확인. 본체 옆면 드래그 무변화, X축선만 "Move X" 진입(X 0→12). 미확인: 한쪽 지지 단계 NOT_CONNECTED 잔존 여부, 윗부분/원점 드래그, 역방향 체크박스.

다음 회차: USD 파일 확인·URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정, Cam(204) 지지 조건 분리(Gear/Rack 패턴인지), Gear/Rack 지지 전제 강제 여부 재확인.

## Cam 지지 조건 분리 실측 (2026-12-17 06:17~06:23 KST, 뷰포트 1920×959, 한국어 UI)

수행 1케이스(ASM-QA-204 보완): FAIL(부분) 유지(기존 FAIL/미노출에서 재분류). 구성: Bracket-01 베이스에 Screw boss M2 Place 2개(둘 다 X0 Y0 Z8.5, 회전 Y90°, "(-6) 미구속"). 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음).

핵심 발견:
1. **허용 조합은 원통면(lobe)+평면(follower)뿐**: Type=Cam 선택 시 전제 조건 안내 없음(Gear/Rack와 다름). Round face Ø4.4–Round face는 "이 면들은 메이트할 수 없습니다" / "Cam needs a face of the cam (its lobe) and the follower's flat face."로 거부, Top face로 바꾸면 생성 허용. 모서리/Connector 조합은 미시도.
2. **양쪽 지지로 과구속·NOT_CONNECTED는 해소, CAM_NOT_SEATED는 사유만 바뀌어 잔존**: 생성 직후 기준 쪽 "(-6) 미구속", 이동 쪽 "(!) 과구속", 경고 3건(p1/p2 NOT_CONNECTED + "m1: p1 has no joint to drive a follower"). 한쪽 베이스 Top face Coincident 지지 시 p1 "(-3)", p2 과구속·NOT_CONNECTED 잔존, CAM_NOT_SEATED 사유 "m1: p2 does not slide (a follower slides in its guide)"로 변경. 양쪽 지지 시 양쪽 "(-3)"·NOT_CONNECTED 소멸(Gear 209/Rack 210 패턴과 동일)이나 CAM_NOT_SEATED는 "m1: p2 slides across its face, not toward p1"로 재변경돼 잔존. 명시적 unsolved 문구는 미확인.
3. **구동 수단 없음**: Cam 상세 패널에 슬라이더/값 편집 필드 없음(타입·Connector 체크박스·방향 뒤집기·메이트 삭제만), 양쪽 지지 후에도 Cam 전용 조인트 미생성(Coincident 유래 6개뿐). p1 연속 회전+Z 자세 0→30° 적용해도 p2 위치·조인트 값 무변화 — follower 연동 없음. 본체 옆면/윗부분/원점 드래그 무변화, X축선만 p1 X0→23 이동(p2 무변화).
4. 삭제 시 Coincident 2건만 잔존, Undo 토스트 "실행 취소됨: 메이트 제거"와 Cam·경고 동일 복원 정상. 부수: 메이트 오버레이 잔존(219 재확인), 경고문 전체 영어 등 영어 혼용.

다음 회차: follower가 캠 방향으로 미끄러지는 가이드 지지(수직면 Coincident/Slider 병용)에서 CAM_NOT_SEATED 해소 여부, USD 파일 확인·URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정.

## Cam follower 가이드 지지 실측 (2026-12-17 06:47~06:53 KST, 뷰포트 1920×959, 한국어 UI)

수행 1케이스(ASM-QA-204 보완): FAIL(부분) 유지. 구성: Bracket-01 베이스에 Screw boss M2 Place 2개 재구성, Cam(Round face Ø4.4→Top face #1) 생성 후 p1 베이스 Top face Coincident 지지. 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음).

핵심 발견:
1. **가이드 지지로도 seated 상태 미확인 (204)**: p2에 수직면 1개 가이드(Coincident 베이스 Side face 1→p2 Side face 1)를 걸면 양쪽 (-3)·NOT_CONNECTED 해소·CAM_NOT_SEATED 소멸이나, CAM_PROFILE_UNSUPPORTED "m1: p1.lib1_g0x.side1 is a flat face neither along the cam's axis nor across it: no lift is read from it"로 교체된다. p2 면을 Side face 2 #1로 바꿔도 동일 코드("m1: no face of p1 lies under the follower's face (along the cam's axis)").
2. **1자유도 병진 구성에서는 CAM_NOT_SEATED 재등장**: 수직면 2개 조합으로 p2 (-1) 직선 이동+Z 1자유도를 만들면 "m1: p2 slides across its face, not toward p1"가 다시 뜬다 — 15차 양쪽 Top face 지지와 동일 사유. Slider/Prismatic 전용 메이트 유형은 목록에 없다. 수직면 2개째 시도는 각도 충돌로 거부되기도 했다("Conflicts with Coincident 3: on Screw boss M2 its face is 116.565° from that mate's face, but the faces they mate to are 90° apart.").
3. **연동 여전히 없음**: 1자유도 가이드 상태에서 p1 연속 회전+Z 자세 0→30→60° 적용에도 p2 위치 (0,-4.472,0) 무변화, Cam 패널 슬라이더/값 필드 미생성. p2 본체 +Z 드래그는 가이드 방향으로 이동 가능(Z 0→6.236)하나 캠 연동이 아니다.
4. 삭제·Undo 정상(토스트 "실행 취소됨: 메이트 제거", 경고 함께 복원). 부수: 메이트 오버레이 잔존(219 재확인), 경고 영어 원문 다수. 미확인: Cylindrical/Slot 메이트로 follower 가이드를 만드는 경로, 경고가 요구하는 정확한 미끄럼 방향의 기하 특정.

다음 회차: Cylindrical/Slot 가이드 경로로 CAM 해소 여부, USD 파일 확인·URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정.

## Cam Cylindrical/Slot 가이드 경로 실측 (2026-12-17 07:17~07:22 KST, 뷰포트 1920×959, 한국어 UI)

수행 1케이스(ASM-QA-204 보완): FAIL(부분) 유지. 구성: Bracket-01 베이스에 Screw boss M2 Place 2개, Cam(Round face Ø4.4→Top face #1) 생성 후 p1 베이스 Top face Coincident 지지. 복구 다이얼로그 미조작 잔존, 저장/새로고침 미수행, 스크린샷 파일 저장 없음(qa/shots/ 비어 있음).

핵심 발견:
1. **Cylindrical 가이드 3축 모두 CAM_NOT_SEATED 미해소 (204)**: 베이스 Hole Ø8→p2 Round face(직선+Z), Side face 1→Round(직선-Y), Side face 2→Round(직선+X) 전부 생성 허용·p2 (-2)·NOT_CONNECTED 소멸이나, 경고는 셋 다 "CAM_NOT_SEATED / m1: p2 slides across its face, not toward p1"로 잔존. 과구속 거부 없음. 16차 수직면 가이드의 CAM_PROFILE_UNSUPPORTED는 이번에 미등장.
2. **Slot 가이드도 미해소 + MOTION_UNSUPPORTED 추가**: 전제조건 경고("SLOT 전제 조건 / 어셈블리에 슬롯(Slot) 면이 없습니다…")에도 베이스 Edge 64mm→p2 Round face 생성 허용(Slot 3 · u=0.5, p2 (-3), p2용 조인트 없음). 경고 2건: "MOTION_UNSUPPORTED / Screw boss M2 moves on Base part in a slot mate (scrub pathRatio/pathDistance directly along the curve or slot): no joint of the tree makes that." + "CAM_NOT_SEATED / m1: p2 does not slide (a follower slides in its guide)".
3. **연동 여전히 없음**: 최종 구성(Cam+Coincident+Slot)에서 Cam 패널 슬라이더/값 필드 없음, p1 연속 회전+Z 자세 0→30→60° 적용에도 p2 위치 X32 Y16 Z0·회전 X90 무변화. 가이드 종류(Coincident 수직면/Cylindrical/Slot)를 바꿔도 seated 상태와 follower 연동은 확인되지 않음 — Cam은 생성만 되고 구동이 없는 메이트로 확정.
4. 삭제·Undo 정상(토스트 "실행 취소됨: 메이트 제거"). 단 Undo 직후 헤더 경고 "⚠ 경고 1건"으로 삭제 전 상세 2건과 개수 불일치 관찰(상세 재확인 안 함). 부수: 메이트 오버레이 잔존(219 재확인), 경고·유형 설명 영어 혼용. 미확인: Cylindrical을 p2 다른 면으로 건 조합, 실제 슬롯 면 모델링 후 Slot.

다음 회차: USD 파일 확인·URDF/MJCF/SDF 내용 검증, 메이트 다수 솔버 부하 성능 정밀 측정, Undo 후 경고 개수 불일치 재확인.
