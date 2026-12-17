# STATUS — Studio 어셈블리 상용 수준 규격화

시작: 2026-12-16 21:33 KST (사용자 지시로 예약 일정 실행)
프롬프트: PROMPT.md

## 단계
- [ ] 1차 병렬: A 상용 CAD 조사 (research/01) / B 조사한 CAD (research/02) / D 코드 인벤토리 (qa/04) / E Studio full QA (qa/05, qa-cases)
- [ ] 2차: C 상용 기준선 (research/03) ← A·B 후 / F 갭 분석 (design/06) ← C·D·E 후
- [ ] 3차 병렬: G 필요 기술·기능 (design/07) / H UI·캔버스 규격 (design/08) / I 커널 요구사항 (design/09) ← F 후
- [ ] 4차: J 이슈 초안 (issues/staged-issues.md) ← G·H·I 후. 등록 금지.
- [ ] 최종 요약 보고 후 사용자 승인 대기 (GitHub 전환은 별도)

## 일정
- assembly-spec-research (30분): A·B·C 담당
- assembly-spec-current (30분): D 담당 + F 보조
- assembly-spec-qa (30분): E 담당 (브라우저 full QA)
- assembly-spec-design (30분): F·G·H·I·J 담당 (선행 단계 완료 확인 후 진행)

## 기록
- 2026-12-16: 엔진 QA 일정 4개 중지·비활성화. 이 작업으로 전환.
- 2026-12-16 21:34 회차(research): A(01)·B(02)·C(03) 초안이 병렬 회차로 이미 존재함을 확인. Onshape·Inventor·Fusion 공식 헬프로 메이트/조인트 체계를 재확인해 C에 보완 항목 ASM-BASE-049~054(관계 층·한계 미리보기·목록 필터·무이동 선언·복합 메이트·안정 위치) 추가. 다음: 01/02 미확인 절(SolidWorks 공식 원문, 과구속 진단 UX 등) 보완 또는 F 갭 분석 입력 검수.
- 2026-12-16 21:46 회차(research): A에 Siemens NX 절(01의 5절) 추가 — 공식 Siemens 문서로 구속 종류·SolverStatus 분류·Reference Set·Arrangement·WAVE 링크·Clearance Set 확인, 미확인은 명시. C에 ASM-BASE-055~059 추가(표현 선택·링크 객체화·솔버 상태 분류·검사 세트 영속화·상태별 구속 값). 다음: Creo 또는 CATIA 조사, 또는 Onshape 과구속/DOF·SolidWorks 공식 원문 미확인 보완.
- 2026-12-16 22:16 회차(research): 01 §9 Fusion 미확인 6건 해소(기본 flexible+Rigid Group, 경량 전용 모드 미확인, 구성 표 내부 편집·외부 왕복 부재, 과구속 전용 진단 없음+오류 오귀속 사례, 틈새 전용 도구 없음·일치면 탐지 간섭 검사, 스냅 추론 조인트). C에 ASM-BASE-068~070 추가. 다음: Inventor 미확인(Symmetry·DOF 다이얼로그·틈새·AutoDrop) 또는 NX 미확인 보완, 이후 A·B·C 입력 검수 후 F 대기.
- 2026-12-16 22:46 회차(research): 01 §10 Inventor 미확인 5건 해소(Symmetry 현행 존재·DOF 심볼/분석표/Animate·간섭 필터/Ignore·틈새 전용 도구 없음·AutoDrop 크기 추론, 중복 분석 opt-in 함정 추가 확인). C에 ASM-BASE-071~075 추가. 다음: NX 미확인(구성/설계테이블·DOF/과구속 공식 근거·충돌 드래그) 또는 Onshape 미확인 보완, 이후 A·B·C 입력 검수 후 F 대기.
- 2026-12-16 23:16 회차(research): 01 §11 NX 미확인 해소(Part Family 식 구동 선택·자동 교체, 대체 3모드, DOF 방향별 상태+미로딩 제외 함정, 과구속 전용 진단 없음+중복 허용, 패싯 Stop Before Collision+Sequencing 동적 검사, 질량 신선도 추적·BOM·자동 분해; 자동 메이트·모션 변환·Teamcenter 구성은 미확인 유지). C에 ASM-BASE-076~080 추가. 다음: Onshape 미확인(드래그 충돌·틈새·조립 애니메이션·동역학) 또는 Creo/CATIA 미확인 보완, 이후 A·B·C 입력 검수 후 F 대기.
- 2026-12-16 23:46 회차(research): 01 §12 Onshape 미확인 해소(드래그 충돌 없음·한계 대체, 틈새 전용 도구 없음·측정 변수 승격, 단일 메이트 Animate+Named Positions, 네이티브 동역학·간헐 접촉 없음). C에 로컬 ASM-BASE-081~085 추가. GitHub: PR #739는 머지·브랜치 삭제 상태라 새 브랜치 docs/assembly-spec-research-20261216b로 PR #765 생성(커밋 aaf3376, §11 NX분 포함, GitHub 번호 ASM-BASE-056~065로 재번호·기존 ID 무변경), 에픽 #740에 근거 코멘트. 다음: Creo/CATIA 미확인 보완 또는 A·B·C 입력 검수 후 F 대기.
- 2026-12-17 00:16 회차(research): 01 §13 Creo 미확인 해소(숫자 DOF 없음·상태 4종+글리프 자기/자식 구분·판정-거동 불일치, 과구속 전용 진단 없음, 간섭 필터 부재+검사 신선도, 2027 Predictive Placement 세부 미확인, embedded/inseparable 양방향; gear/cam 절차 미확인 유지). C 로컬 ASM-BASE-086~090 추가. GitHub: PR #766 브랜치에 커밋 bf6a385(기준선 067~071 재번호), 에픽 #740 코멘트 7776617076. 다음: CATIA 미확인 보완 또는 A·B·C 입력 검수 후 F 대기.
- 2026-12-17 00:46 회차(research): 01 §14 CATIA 미확인 해소(skeleton=파트+publication 방법론, 설계테이블 행=구성·빈셀 무변경·동기화 상태·쿼리, 접선 전용 구속 없음·Contact 대체, 패스너 전용 역할 bundle/stacking, DMU 한계 검증+시간 law, flexible-CGR 불일치; 대형 상한·원클릭 balloon 미확인 유지). C 로컬 ASM-BASE-091~096 추가. GitHub: PR #766 브랜치 커밋 fbed421(기준선 077~082 재번호, 1차 push는 병렬 커밋으로 non-FF 실패 후 재병합), 에픽 #740 코멘트 7777023640. 다음: A·B·C 입력 검수(번호 체계 통합 주의) 후 F 대기, 또는 02 미확인 보완.
- 2026-12-17 01:16 회차(research): 로컬 누적만 수행(GitHub 금지 지시 반영). 02 §17 추가 — PureCutCNC 공식 제품 에이전트 표면 없음 판정(레포 MCP는 개발 에이전트 진입점, CAM Plan 제안-승인만), Plasticity 메이트 미확인 유지·근거 보강, A·B·C 검수(기준선 정의 ID 001~096 중복·결번 없음 기계 확인, 로컬 번호 정본 유지). C 로컬 ASM-BASE-097~098 추가. 다음: Sculta 관계 구속 유지 또는 SolidCraft 과구속 진단 UX 미확인 보완, 이후 F 갭 분석 입력 대기.
- 2026-12-17 01:46 회차(research): 로컬 누적만 수행. 02 §18 추가 — SolidCraft 충돌 보고 구체화(conflicts/stopped_by_loop/floating, 중복 제거 제안은 미확인 유지), Sculta 관계 배치는 1회성 평가 연산으로 판정 유지. C 로컬 ASM-BASE-099~101 추가. 다음: ZeroCAD 동일성(브라우저판 URL 필요) 또는 A·B·C 입력 검수 후 F 갭 분석 입력 대기.
- 2026-12-17 02:16 회차(research): 로컬 누적만 수행. 02 §19 추가 — FreeCAD Python 조인트 API 완성도 해소(FeaturePython+동적 속성, 마이그레이션 누적, 커넥터 3층 분리, 과구속 진단은 패널 메시지 수준·구조화 반환 미확인, 헤드리스는 공식). C 로컬 ASM-BASE-102~104 추가, 정의 ID 001~104 연속 기계 확인. 다음: ZeroCAD 동일성(브라우저판 URL 필요) 또는 A·B·C 입력 검수 후 F 갭 분석 입력 대기.
- 2026-12-17 02:46 회차(research): 로컬 누적만 수행. 01 §15 추가 — NX 미확인 2건 해소(자동 메이트=Auto Align+Remembered Constraints+면 이름 계약 세 경로, Fastener Assembly 구멍-먼저/위치-먼저 양방향+스택 노드, 구속→모션 조인트 변환은 Simcenter 3D 층·매핑 표 미확인). C 로컬 ASM-BASE-105~108 추가, 정의 ID 001~108 연속 기계 확인. 다음: Creo gear/cam 절차 또는 CATIA 대형 상한·원클릭 balloon 재시도, 이후 A·B·C 입력 검수 후 F 갭 분석 입력 대기.
- 2026-12-17 03:16 회차(research): 로컬 누적만 수행. 01 §16 추가 — Creo gear/cam 절차 해소(gear=운동 축 간 속도 구속·형상 접촉 불요·5종, cam=면/곡선 쌍+Enable Liftoff로 영속/간헐 접촉 전환·한계 공식 명시). C 로컬 ASM-BASE-109~112 추가, 정의 ID 001~112 연속 기계 확인. 다음: CATIA 대형 상한·원클릭 balloon 재시도 또는 A·B·C 입력 검수 후 F 갭 분석 입력 대기.
- 2026-12-17 03:38 회차(progress-check): ASM 에픽 #740 + cad#4408~4419 + cad-studio#741~759·#767·#768 총 34건 전부 open, 닫힌 것 없음(검증 대상 없음). PR #739 머지(12-16 23:13 KST), #760(ASM-03/04/05)·#763(ASM-07)·#765(docs) 머지됐으나 해당 이슈는 여전히 open, #764(ASM-08/10)·#766(docs) open. cad는 v0.5.35 prepare까지 진행(어셈블리 관련: flattenAssembly/간섭·fixed 서브어셈블리·mate.kind·URDF 순환 가드), cad-studio main 최신은 #765(12-17 00:40 KST)이고 cad 롤은 v0.5.31에서 멈춤. 에픽 최근 코멘트 12-17 01:03 KST 이후 변화 없음.
- 2026-12-17 03:46 회차(research): 로컬 누적만 수행. 01 §17 추가 — CATIA 대형 정량 상한·원클릭 balloon 재시도, 둘 다 공식 근거 없음으로 미확인 확정(대신 Exact/Raster/CGR/Approximate 모드 사다리와 번호 생성+수동 풍선, Composer 별도 제품 분리 확인). C 로컬 ASM-BASE-113~115 추가, 정의 ID 001~115 연속 기계 확인. 다음: A·B·C 입력 검수 후 F 갭 분석 입력 대기, 또는 SolidWorks 최신 공식 메이트 목록 재시도.
- 2026-12-17 04:16 회차(research): 로컬 누적만 수행. 01 §18 추가 — SolidWorks 2026/FD01/FD03 신기능(메타데이터 없는 AI 패스너 인식, Pattern Assistant 반복 메이트→패턴 제안, Fastener Pattern Assistant 스택 그룹, 선택 로딩은 플랫폼 연동·미로딩 처리 미확인, 경량 auto-resolve 억제·LDR 파트 편집; 성능 안내 아이콘·FD03 AI는 예고/베타로 구분). C 로컬 ASM-BASE-116~120 추가, 정의 ID 001~120 연속 기계 확인. 다음: A·B·C 입력 검수 후 F 갭 분석 입력 대기(기준선 097~120 전파 필요), 또는 02 ZeroCAD 동일성 재시도.
- 2026-12-17 04:46 회차(research): 로컬 누적만 수행. A·B·C 입력 검수 2차(02 §20, 03 §22) — 기준선 001~120 연속·P0 22/P1 74/P2 24 기계 확인, 낡은 머리말·요약 정정(01 Creo/CATIA 미조사 문구·§1~4 중복 인용 규칙, 02 PureCut/FreeCAD 행, 03 근거·후속), 새 ID 없음(문서 위생은 기준선 오염 방지). ZeroCAD 브라우저판 재검색 3종 실패로 미확인 유지. F는 115까지 전파, 116~120 판정만 남음. 다음: F 116~120 전파 대기, 또는 현행 미확인 정본(02 §20) 중 SolidCraft 중복 진단·Plasticity 공식 근거 재시도.
- 2026-12-17 05:16 회차(research): 로컬 누적만 수행. 02 §21 추가 — SolidCraft 중복 정책은 스케치 층(if_redundant)만 확인·어셈블리 층 미확인 유지, Relations 미충족 보고·inspect unchecked/intent·joint.list 필터 확인; Plasticity Constraint는 곡면/곡선 구속·파일 미저장으로 메이트 아님 판정. C 로컬 ASM-BASE-121~125 추가, 정의 ID 001~125 연속 기계 확인(P0 22/P1 78/P2 25). 다음: F 116~125 전파 대기, 또는 FreeCAD 구조화 진단·SolidWorks 선택 로딩 미확인 재시도.
- 2026-12-17 05:46 회차(research): 로컬 누적만 수행. 02 §22 추가 — FreeCAD 솔버 진단은 내부 구조화(충돌/중복/부분중복/형식오류 4분류+DoF+상태, AssemblyObject getLast*)이나 Python 표면 미노출(Joints 속성만)로 판정 정밀화, GUI 과구속 보고는 PR #24623으로 최근 추가. 01 §19 추가 — SolidWorks Selective Open(미로딩 메이트 효과 유지 공식 명시)과 2026 Selective Loading(플랫폼 필터 객체·규칙 4종) 구분, 후자 BOM·간섭 포함은 미확인 유지. C 로컬 ASM-BASE-126~130 추가, 정의 ID 001~130 연속 기계 확인(P0 22/P1 82/P2 26). 다음: F 116~130 전파 대기, 또는 현행 미확인 중 ZeroCAD·CATIA 재시도.
- 2026-12-17 06:16 회차(research): 로컬 누적만 수행. 01 §20 추가 — Onshape 동적 억제(1.221, 부품·패턴·메이트 조건식 억제+메이트 스킴 교체)·인스턴스 수준 속성·커넥터 참조 사슬/형상 추종, Fusion Solve All Relationships 미리보기·어셈블리 참조 자동 관리·자연어 부품 교체/BOM(세부 미확인 명시). C 로컬 ASM-BASE-131~136 추가, 정의 ID 001~136 연속 기계 확인(P0 22/P1 86/P2 28). 다음: F 116~136 전파 대기, 또는 Inventor/NX/CATIA 2026 신기능 대조.
- 2026-12-17 06:46 회차(research): 로컬 누적만 수행. 01 §21 추가 — Inventor 2026.2 Place and Insert(대상 형상 주도 일괄 삽입·구속)·2026.1 Mate 다중 선택, NX 복사·재구조 시 구속 보존+미해결 목록(도입 버전 미확인), CATIA R2026x LEO Generative Assembly(인터페이스 예측은 베타, 정확도·실패 진단 미확인). C 로컬 ASM-BASE-137~141 추가, 정의 ID 001~141 연속 기계 확인(P0 22/P1 89/P2 30). 다음: F 116~141 전파 대기, 또는 Creo 2026 신기능 대조.
- 2026-12-17 07:16 회차(research): 로컬 누적만 수행. 01 §22 추가 — Creo 12/13 대조(멀티바디→평면 어셈블리 연관 변환·바디 종류별 공유 방식, 성능 보고 컴포넌트 귀속+측정 한계 공개, simplified rep 무로딩 생성 세부 미확인, Creo 13 AI 안내 정식·모델 읽기 베타·Windchill/WAN 조건부 로딩 수치). C 로컬 ASM-BASE-142~146 추가, 정의 ID 001~146 연속 기계 확인(P0 22/P1 91/P2 33). 다음: F 116~146 전파 대기, 또는 A·B·C 입력 검수 3차.
- 2026-12-17 07:46 회차(research): 로컬 누적만 수행. A·B·C 입력 검수 3차(02 §23, 03 §28) — 기준선 001~146 연속·P0 22/P1 91/P2 33·검증 칸 전 행 존재·미정의 인용 없음 기계 확인, 낡은 머리말 정정(01 §22·03 §28 범위), 현행 미확인 정본 목록 통합(Plasticity·FreeCAD 해소 반영). 새 ID 없음. F는 141까지 전파, 142~146 판정만 남음. 다음: F 142~146 전파 대기, research는 미확인 재시도 1건씩 좁혀 수행.
