# A. 상용 CAD 어셈블리 기능 정리

작성 시작: 2026-12-16. 출처는 각 절에 URL+접근 날짜 명시. 용어는 `../00-glossary.md` 기준.
대상: SolidWorks, Autodesk Fusion 360, Onshape, Autodesk Inventor, Siemens NX, PTC Creo, Dassault CATIA(7제품 조사 완료, §5~§7·§15~§22 보완 포함; 2026-12-17 검수 3차에서 머리말 정정).
인용 규칙: 앞부분 두 조사 덩어리가 합쳐져 §1~§4 번호가 두 번 나온다(SolidWorks·Fusion 덩어리와 Onshape·Inventor 덩어리). 인용 시 절 번호만 쓰지 말고 제품명을 병기하라(예: 01 Onshape §1.2). §5 이후는 단일 번호다.

비교 축: 문서 모델 / 메이트·조인트 체계 / 배치 UX / 검사·제조 / 모션 / 배울 패턴과 피할 복잡도.

<!-- 제품별 상세는 _parts/ 하위 조사 결과를 합쳐 아래에 편입한다. -->

---

# A-부분: SolidWorks · Autodesk Fusion 어셈블리 기능 조사

- 접근 날짜: 2026-12-16
- 범위: SolidWorks(SOLIDWORKS), Autodesk Fusion(구 Fusion 360)만. 공식 문서·헬프를 우선 출처로 하고, 공식 출처를 못 찾은 항목은 비공식 출처임을 밝히거나 "미확인"으로 표기한다.
- 용어(00-glossary.md): 파트=부품 원본, 인스턴스=어셈블리 안에 배치된 복사본, 메이트=운동 제한 규칙, 조인트=1자유도 관절(본 문서에서는 제품이 쓰는 Joint도 조인트로 표기하되 DOF 수를 병기), DOF=자유도.
- 주의: Fusion은 2026-01 릴리스부터 Intent-Driven Design(Part/Assembly/Hybrid 설계 타입)을 도입했다고 Autodesk가 안내한다. 따라서 Fusion의 문서 모델은 "전통적 단일 문서"와 "2026년 이후 타입 분리"를 구분해 적는다. 출처: https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/Autodesk-Fusion-Understanding-Hybrid-Part-and-Assembly-designs-with-Design-Intent.html

---

## 1. SolidWorks

### 1.1 문서 모델

- **파일 분리**: 파트(.SLDPRT), 어셈블리(.SLDASM), 도면(.SLDDRW)이 별도 파일이다. 출처(비공식 정리): https://studeli.com/s/3d-cad-modeling-kn1Js72O
- **인스턴스 참조**: 어셈블리는 파트/하위 어셈블리 파일을 참조해 인스턴스로 배치한다. 하위 어셈블리도 같은 방식으로 상위 어셈블리에 삽입되며, 상위에서는 하나의 노드로 이동·메이트·억제할 수 있다. 출처: https://cadbrief.com/is-a-%ca%bcsub-assembly%ca%bc-treated-as-a-single-component-in-a-main-assembly-in-solidworks/ (비공식), https://my.solidworks.com/training/catalog?page=15 (공식 교육 카탈로그: bottom-up 삽입·top-down 수정)
- **가상 부품(virtual component)**: 어셈블리 파일 안에 임시로 저장되는 파트가 있으며 이름이 `[]`로 표시된다. 출처(비공식): https://whole-spec.com/en/cad-tips/solidworks/assembly/
- **외부 참조(external reference)**: 인컨텍스트(어셈블리 맥락) 편집으로 다른 부품 형상을 참조하면 외부 참조가 생기고 트리에 `->`로 표시된다. 참조는 잠금(lock)·해제·끊기(break)로 전파를 제어할 수 있다. 출처: https://my.solidworks.com/training/catalog?page=15 , https://help.solidworks.com/Help.aspx?P=1&F=sldworks/HIDD_OPTIONS_EXTERNAL_REFS.htm
- **인컨텍스트 편집**: 어셈블리 안에서 새 부품을 만들거나 기존 부품을 편집하며 이웃 부품 형상을 참조하는 top-down 방식이 공식 교육 과정에 포함된다(InPlace 메이트 포함). 출처: https://my.solidworks.com/training/catalog?page=15
- **하위 어셈블리 flexible/rigid**: 기본은 rigid(내부 DOF 잠금, 한 덩어리로 이동)이며, Component Properties에서 flexible로 바꾸면 내부 메이트가 상위 어셈블리에서 풀려 내부 부품이 움직인다. flexible은 성능 비용이 크다는 경고가 반복된다. 출처: https://whole-spec.com/en/cad-tips/solidworks/assembly/ , https://my.solidworks.com/training/catalog?page=15
- **구성(configuration)**: 한 파일 안에 크기·피처 억제·재료·부품 억제·메이트 값/억제·고정/부동 등을 달리한 변형을 저장한다. ConfigurationManager에서 관리한다. 출처: https://whole-spec.com/en/cad-tips/solidworks/assembly/ , https://my.solidworks.com/training/catalog?category=assemblies&page=1
- **설계 테이블(design table)**: Excel 기반 표로 구성을 대량 생성·편집한다. 빈 표, 자동 생성, 외부 Excel 파일 연결 방식이 있고, 어셈블리 설계 테이블은 부품·메이트·어셈블리 피처의 억제 상태와 치수, 부품 구성 선택을 제어한다. 출처: https://whole-spec.com/en/cad-tips/solidworks/assembly/ , https://my.solidworks.com/training/catalog?category=assemblies&page=1
- **대체 부품(replace component)**: 인스턴스를 다른 파트로 교체할 수 있고, 선택 인스턴스만 교체하거나 메이트 재부착을 시도하는 옵션이 있다. 교체 시 면/모서리 내부 ID가 달라 메이트 오류가 날 수 있다. 출처: https://my.solidworks.com/training/catalog?page=15 , https://blog.hellointern.in/solidworks-interview-questions-and-answers-2026 (비공식)
- **경량/large assembly 모드**: 단계가 여럿이다. (1) Lightweight: 그래픽·참조 형상 중심의 일부 데이터만 로드하고 필요 시 resolve하며, 트리 아이콘에 깃털 표시가 붙는다. 경량 상태에서도 메이트 추가/삭제, 측정, 질량, 분해 뷰, 간섭·충돌 검사가 가능하다고 공식 블로그가 적는다. (2) Large Assembly Mode: 부품 수 임계값을 넘으면 성능 옵션을 자동 적용한다. (3) SpeedPak: 선택한 면/바디만 남긴 경량 구성. (4) Large Design Review: 매우 큰 어셈블리를 빠르게 여는 검토 모드. 출처: https://blogs.solidworks.com/products/solidworks/assembly-delighters-with-solidworks-2021/ , https://blogs.solidworks.com/products/solidworks/top-10-tips-tricks-for-working-with-large-assemblies/
- **엔벨로프(envelope)**: 참조 전용 부품으로 BOM·간섭 검사에서 제외된다. 출처(비공식): https://whole-spec.com/en/cad-tips/solidworks/assembly/

### 1.2 메이트/조인트 체계

메이트는 3개 범주로 나뉜다. 공식 헬프(2014판, 범주 골격 확인용): https://help.solidworks.com/2014/English/SolidWorks/sldworks/r_Types_of_Mates_SWassy.htm ; 최신 목록은 비공식 정리와 개별 공식 헬프로 보완했다: https://www.goengineer.com/blog/introduction-to-solidworks-mates , https://help.solidworks.com/2025/English/SolidWorks/sldworks/t_profile_center_mate.htm

| 범주 | 종류 전체 목록 | 비고 |
|---|---|---|
| Standard | Coincident, Parallel, Perpendicular, Tangent, Concentric, Distance, Angle, Lock | Lock은 두 부품을 서로 고정(6DOF 제거). 출처: 위 GoEngineer |
| Advanced | Profile Center, Symmetric, Width, Path, Linear/Linear Coupler, Limit Distance, Limit Angle | Profile Center는 원형/직사각 프로파일 중심 정렬(2015+). 출처: https://solidworksclub.com/learn/assemblies/advanced-mates/ , https://help.solidworks.com/2025/English/SolidWorks/sldworks/t_profile_center_mate.htm |
| Mechanical | Cam, Slot, Hinge, Gear, Rack and Pinion, Screw, Universal Joint | Hinge는 동심+일치+각도 한계를 한 메이트로 묶은 형태. 출처: https://www.goengineer.com/blog/introduction-to-solidworks-mates |

- **DOF 계산·표시**: 부품은 6DOF에서 시작하고 메이트가 DOF를 제거한다. 트리 접두사로 상태를 표시한다: `(f)` 고정, `(-)` under-defined(이동 가능), `(+)` over-defined, `(?)` 위치를 풀 수 없음. 메이트 폴더에서는 오류 아이콘=미충족, 경고 아이콘=충족됐으나 과구속. 출처: https://solidworksclub.com/errors/mate-errors/ (비공식, 2022–2027 기준 표기)
- **대표 메이트의 DOF 제거량(예시)**: 평면-평면 Coincident는 이동 1+회전 2, Concentric은 이동 2+회전 2를 제거해 미끄럼+회전이 남는다. 출처(비공식 교육): https://haivijayanand.github.io/solidworks/day-16-assembly-mates.html
- **과구속 진단·해결 UX**: MateXpert가 함께 충족될 수 없는 메이트 그룹을 좁혀 보여주고, 사용자는 후보를 억제해 보며 의도에 맞는 메이트를 남긴다. View Mate Errors에서 메이트를 고르면 관련 형상이 하이라이트된다. Force Mate 같은 강제 수단은 존재하나 신중히 쓰라는 안내가 있다. 출처: https://solidworksclub.com/errors/mate-errors/ , https://blogs.solidworks.com/products/solidworks/building-stable-solidworks-assemblies/ , https://help.solidworks.com/2013/English/SolidWorks/sldworks/c_mate_error_examples.htm
- **오류 표시**: 충돌 메이트, 인컨텍스트 피처와의 충돌, dangling(참조 형상 소실) 등 오류 유형별 예시가 공식 헬프에 있다. 출처: https://help.solidworks.com/2013/English/SolidWorks/sldworks/c_mate_error_examples.htm
- **드래그 솔버 거동**: Move Component로 드래그하면 부품은 남은 DOF 안에서만 움직인다. 출처: https://static.sdcpublications.com/pdfsample/978-1-58503-564-9-3.pdf (교재 샘플), https://my.solidworks.com/training/catalog?category=assemblies&page=1
- **충돌 감지 드래그**: Move Component 옵션으로 Collision Detection을 켜면 접촉 시 멈추거나 하이라이트하고, Dynamic Clearance는 드래그 중 최소 거리를 실시간 표시하며 설정 간극에서 멈출 수 있다. 출처: https://solidworksclub.com/learn/assemblies/interference-detection/ , https://my.solidworks.com/training/catalog?category=assemblies&page=1
- **물리 드래그(Physical Dynamics)**: 이동 중 면 충돌을 감지해 부품끼리 밀어내는 현실적 상호작용을 허용한다. 출처: https://my.solidworks.com/training/catalog/list/3?category=f/db_record_subtype/Lessons&sort=rel

### 1.3 배치 UX

- **삽입 흐름**: Insert Components로 파트/하위 어셈블리를 넣고, 첫 부품은 원점에 고정 `(f)`되는 것이 일반적 흐름이다. 출처: https://haivijayanand.github.io/solidworks/day-16-assembly-mates.html , https://my.solidworks.com/training/catalog?page=15
- **스마트/자동 메이트**: SmartMates는 부품 면/모서리를 Alt-드래그해 상대 형상에 떨어뜨리면 Coincident/Concentric 등을 제안·생성하고 Tab으로 정렬 방향을 뒤집는다. Quick Mates는 Ctrl로 두 면을 선택하면 그래픽 영역 팝업 툴바에 가능한 메이트를 띄운다. Mate References를 파트에 심어 두면 삽입 시 자동 메이트된다. 출처: https://solidworksclub.com/learn/assemblies/smart-mates/ , https://haivijayanand.github.io/solidworks/day-16-assembly-mates.html , https://whole-spec.com/en/cad-tips/solidworks/assembly/
- **스냅**: SmartMate 감도(sensitivity)를 시스템 옵션에서 조절할 수 있다. 출처: https://solidworksclub.com/learn/assemblies/smart-mates/
- **복사·미러·패턴**: Copy with Mates, Mirror Components, Linear/Circular/Feature-Driven/Sketch-Driven/Curve-Driven/Chain Component Pattern이 있다. 출처: https://www.udemy.com/course/solidworks-2023-zero-to-more-than-advanced/ (비공식 강의 목차), https://my.solidworks.com/training/catalog?category=assemblies&page=1
- **패스너 자동 배치**: Toolbox(Professional/Premium) + Smart Fasteners가 Hole Wizard 구멍을 인식해 규격에 맞는 패스너를 삽입하고 메이트까지 자동 생성한다. 면/부품/전체 어셈블리 단위 Populate All, 와셔·너트 top/bottom stack을 지원한다. Hole Wizard가 아닌 구멍은 기본 패스너가 들어간다. 출처: https://hawkridgesys.com/blog/solidworks-toolbox-smart-fasteners , https://solidworksclub.com/learn/assemblies/smart-mates/

### 1.4 검사·제조

- **간섭 검사**: Evaluate > Interference Detection이 겹침 부피와 함께 목록을 내고, 멀티바디 포함, 하위 어셈블리를 단일 부품으로 취급, 숨긴 바디 제외 같은 옵션이 있다. 출처: https://solidworksclub.com/learn/assemblies/interference-detection/ , https://whole-spec.com/en/cad-tips/solidworks/assembly/
- **틈새 검사**: Clearance Verification이 정적 부품 간 최소 간극을 검사하고, Hole Alignment는 부품 간 구멍 정렬을 검사한다. 출처: https://solidworksclub.com/learn/assemblies/interference-detection/
- **질량 특성**: Mass Properties로 질량·부피·무게중심·관성을 구한다. 경량 부품에서도 가능하다. 출처: https://blogs.solidworks.com/products/solidworks/assembly-delighters-with-solidworks-2021/ , https://solidworksclub.com/learn/assemblies/interference-detection/
- **BOM 다단계·풍선**: BOM 타입은 Top-level only(1단계만, 하위 어셈블리는 한 행), Parts only(하위 해체해 파트만 합산), Indented(하위 구조를 들여쓰기로 표시) 3종이다. Auto Balloon 번호는 BOM 항목 번호와 연동되고, Stacked Balloon과 Magnetic Lines로 정렬한다. 출처: https://solidworksclub.com/learn/assemblies/bom/ , https://solidworksclub.com/learn/drawings/bom-balloons/
- **분해 뷰**: Exploded View로 단계별 이동/회전을 정의하고 Explode Line Sketch(3D 스케치)로 분해 경로를 표시한다. 도면 뷰에서 "Show in exploded state"로 분해 상태를 표시할 수 있다. 출처: https://whole-spec.com/en/cad-tips/solidworks/assembly/ , https://my.solidworks.com/training/catalog?category=assemblies&page=1
- **조립 애니메이션**: 분해/조립 애니메이션을 Motion Study 타임라인에 기록해 AVI/MP4로 내보낼 수 있다. 출처: https://whole-spec.com/en/cad-tips/solidworks/assembly/ , https://solidworksclub.com/learn/modules/motion-study/
- **도면 연동**: 어셈블리에서 도면을 만들고 BOM·풍선·분해 뷰가 모델과 연동된다. 출처: https://solidworksclub.com/learn/drawings/bom-balloons/

### 1.5 모션

- **모션 스터디 3단계**: Animation(키프레임, 질량 무시, 전 패키지), Basic Motion(모터·스프링·중력·접촉 근사, 전 패키지), Motion Analysis(질량·관성·마찰·힘까지 푸는 솔버, Premium/Simulation 애드인). 모두 MotionManager 타임라인에서 작업한다. 출처: https://solidworksclub.com/learn/modules/motion-study/ (비공식, 2026 기준 표기)
- **관절 한계**: Limit Distance/Angle 메이트와 Hinge 메이트의 각도 한계로 이동 범위를 제한한다. 출처: https://solidworksclub.com/learn/assemblies/advanced-mates/
- **접촉**: Motion Study에서 Solid Bodies contact를 정의해 부품 관통을 막고 마찰을 조정한다. 출처: https://solidworksclub.com/learn/modules/motion-study/
- **힘·토크**: Motion Analysis에서 모터 토크/힘/동력, 반력, 접촉력 등을 플롯으로 뽑아 모터 사이징에 쓴다. 출처: https://solidworksclub.com/learn/modules/motion-study/

### 1.6 배울 UX 패턴 / 따라 하면 안 되는 복잡도

- **배울 패턴**: (1) 트리 접두사 `(f)/(-)/(+)/(?)`로 DOF 상태를 상시 노출. (2) Quick Mates 팝업 — 선택한 형상 쌍에 가능한 메이트만 그래픽 영역에 제시. (3) SmartMates Alt-드래그 스냅. (4) MateXpert식 "함께 못 푸는 그룹" 좁히기 + 억제해 보기. (5) 경량 단계 사다리(Lightweight→SpeedPak→Large Design Review). (6) BOM 3타입과 풍선 자동 연동. 각 출처는 위 절 참조.
- **따라 하면 안 되는 복잡도**: (1) 메이트 20종 이상을 평면 나열하는 구조 — 범주(Standard/Advanced/Mechanical)가 있어도 초보자는 어떤 조합이 1DOF 조인트가 되는지 알기 어렵다. (2) flexible 하위 어셈블리의 성능·예측 불가 문제. (3) 외부 참조가 파일 경로/이름 변경에 취약하고 잠금/끊기 관리를 사용자가 떠안는 구조. (4) 구성+표시 상태+설계 테이블+SpeedPak 구성이 겹치는 변형 관리 층위. (5) Toolbox/Smart Fasteners가 상위 패키지에 묶인 라이선스 분리. 근거 출처: https://whole-spec.com/en/cad-tips/solidworks/assembly/ , https://hawkridgesys.com/blog/solidworks-toolbox-smart-fasteners

---

## 2. Autodesk Fusion (구 Fusion 360)

### 2.1 문서 모델

- **전통 모델(Hybrid)**: 하나의 설계 문서 안에 내부 컴포넌트(파트/하위 어셈블리)를 모두 담을 수 있고, 외부 설계 문서를 외부 컴포넌트(xref)로 참조할 수도 있다. 내부/외부 혼합과 top-down/bottom-up 혼합이 가능하다. 출처: https://help.autodesk.com/view/fusion360/ENU?guid=ASM-ASSEMBLIES
- **2026 타입 분리**: Part Design(단일 컴포넌트), Assembly Design(외부 컴포넌트만으로 조립), Hybrid Design(전통 방식) 3타입으로 나뉘며, 타입별로 관련 없는 명령을 숨긴다. Assembly/Hybrid에서 모델링을 켜 내부 컴포넌트를 허용하는 전환도 있다. 출처: https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/Autodesk-Fusion-Understanding-Hybrid-Part-and-Assembly-designs-with-Design-Intent.html , https://help.autodesk.com/view/fusion360/ENU?guid=ASM-ASSEMBLIES
- **외부 참조**: Insert into Current Design으로 다른 설계를 외부 컴포넌트로 참조한다. 원본을 고치면 참조하는 모든 어셈블리에 반영되고, 구버전이면 Get Latest로 갱신한다. Break Link로 내부화할 수 있다(Hybrid). 출처: https://help.autodesk.com/view/fusion360/ENU?guid=GUID-9EDE876B-6A97-47E9-AB87-F27ADFFDCEE9 , https://fusion-guide.vercel.app/docs/05-components-assemblies/external-references/ (비공식 보완)
- **인컨텍스트 편집(Edit In Place)**: 부모 설계를 떠나지 않고 외부 컴포넌트를 제자리에서 편집한다. 다른 컴포넌트는 비활성(반투명)으로 남고, Associative 모드에서는 이웃 형상을 참조해 Assembly Reference/Assembly Context가 생긴다. Non-Associative는 로컬 편집만 허용한다. 출처: https://help.autodesk.com/view/fusion360/ENU?guid=ASM-EDIT-IN-PLACE , https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/ASM-EDIT-COMP-PARENT.htm
- **하위 어셈블리 flexible/rigid**: SolidWorks식 flexible 토글에 해당하는 공식 기능은 확인하지 못했다(미확인). 대신 Ground(고정), Ground to Parent(부모와 강체 연결, 앵커 아이콘), Rigid Group(여러 컴포넌트를 강체로 묶기), Rigid 조인트로 강성을 표현한다. 출처: https://www.autodesk.com/products/fusion-360/blog/autodesk-fusion-whats-new-6-month-rewind/ , https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/Jointed-component-doesn-t-move-with-component-drag-in-Autodesk-Fusion.html
- **구성(configuration)**: Configured Design 문서의 Configuration Table(행=구성, 열=구성 가능 측면)으로 변형을 만든다. 구성 가능 측면: 사용자/피처 파라미터, 억제, 가시성, 외관, 물리 재료, 판금/플라스틱 규칙, 파트 번호·설명, 그리고 삽입된 구성 컴포넌트의 소스 구성 선택(Configurable Assembly). 조인트의 스냅·Flip도 구성 가능하다. 출처: https://help.autodesk.com/cloudhelp/ENU/Fusion-Configurations/files/CFG-OVERVIEW.htm , https://help.autodesk.com/view/fusion360/ENU?guid=CFG-CONFIGURABLE-ASPECTS
- **설계 테이블**: Excel 연동 설계 테이블에 해당하는 공식 기능은 확인하지 못했다(미확인). 구성표 자체가 표 UI이며 테마 테이블로 측면 묶음을 만든다. 출처: https://www.autodesk.com/products/fusion-360/blog/how-to-use-configurations-autodesk-fusion-faq/
- **대체 부품**: Replace Component로 배치된 컴포넌트를 다른 설계로 교체할 수 있으나, 조인트 스냅 위치가 어긋나면 Edit Joint로 다시 지정해야 하는 경우가 많다고 Autodesk 커뮤니티 팁이 적는다. Save As and Replace도 있다. 출처: https://forums.autodesk.com/t5/community-blog-d-m-english/autodesk-fusion-tips-for-assemblies/ba-p/13835348
- **경량/large assembly 모드**: SolidWorks식 경량 로딩 모드 스위치는 확인하지 못했다(미확인). Autodesk는 외부 컴포넌트 구조가 타임라인을 단순화해 대형 어셈블리 연산 시간을 줄인다고 설명하고, 성능 FAQ에서 잘 구조화된 어셈블리 약 5,000개 컴포넌트 규모를 계획 기준으로 제시한다. 출처: https://help.autodesk.com/view/fusion360/ENU?guid=ASM-ASSEMBLIES , https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/Autodesk-Fusion-performance-FAQ.html

### 2.2 메이트/조인트 체계

Fusion의 기본 단위는 메이트가 아니라 **조인트(Joint)**다. 두 컴포넌트의 조인트 원점(joint origin) 좌표계를 맞추고 허용 운동을 고르는 방식이며, 이미 제자리에 있는 부품에는 As-Built Joint를 쓴다. 출처: https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/GUID-448D0BF0-6CD8-4E2F-AF94-58BAB7F716EC.htm , https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/ASM-CREATE-AS-BUILT-JOINT.htm

| 조인트 종류 | 허용 DOF | 비고 |
|---|---|---|
| Rigid | 0 | 용접·볼트 고정 |
| Revolute | 회전 1 | 힌지 |
| Slider | 이동 1 | 직선 레일 |
| Cylindrical | 이동 1 + 회전 1 (같은 축) | 축-구멍 |
| Pin-Slot | 이동 1 + 회전 1 (다른 축) | 슬롯 핀 |
| Planar | 이동 2 + 회전 1 | 평면 위 운동 |
| Ball | 회전 3 (짐벌) | 볼-소켓 |

출처: https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/GUID-8818AE31-958A-4A59-989B-9875A174C67A.htm

- **메이트형 제약(Constrain Components)**: 최근에는 면/모서리/정점을 골라 Align(공면·일치·동심), Angle, Center, Tangent 제약을 거는 Constraint Relationship도 있다. 오프셋과 오프셋 한계(Offset Limits)를 지정할 수 있고, Tangent는 All Faces 옵션으로 상대 바디의 모든 면을 넘나들며 접촉을 유지한다(구 Tangent Relationship). 출처: https://help.autodesk.com/view/fusion360/ENU?guid=ASM-CONSTRAIN-COMPONENTS , https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/CONSTRAIN-COMPONENTS.htm
- **DOF 계산·표시**: 조인트 생성 다이얼로그에 Degrees of Freedom 표가 있어 이동/회전 축별로 허용 여부를 고르고, 종류를 바꾸면 표가 바뀐다(예: Rigid는 DOF 0, Revolute는 DOF 1로 표시). 출처: https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/GUID-8818AE31-958A-4A59-989B-9875A174C67A.htm
- **과구속 진단·해결 UX**: 새 조인트가 충돌을 만들면 경고한다는 것이 Autodesk 개발자 답변에 적혀 있으나, MateXpert 같은 전용 진단 도구나 충돌 그룹 표시는 확인하지 못했다(미확인). 대신 조인트가 타임라인 피처로 기록돼, 충돌이 시작된 지점 이전으로 타임라인을 되돌려 원인을 찾는 방식이 권장된다. 충돌한 시스템은 얼어붙어 그 시스템의 조인트가 움직이지 않는다. 출처: https://forums.autodesk.com/t5/fusion-design-validate-document/joints-seem-to-be-a-challenge-for-fusion-360-ultimate/m-p/5436252
- **오류 표시**: "Some positions cannot be resolved due to joint conflicts", "Compute Failed. Position calculation failed due to initialization error" 같은 오류 문구가 공식 지원 문서에 있다. 원인 후보로 Ground to Parent 과구속, 깨진 링크, 타임라인 경고 미해결 등이 제시된다. 출처: https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/Error-Compute-Failed-Position-calculation-failed-due-to-initialization-when-trying-to-create-joint-in-Fusion-360.html
- **드래그 솔버 거동**: 컴포넌트를 드래그하면 조인트 DOF를 따라 움직이고, Drive Joints로 조인트 값을 직접 구동할 수 있다. 조인트 한계 min=max, 강체 과구속, 접지된 하위 어셈블리 등이 드래그 불능 원인이 된다. 출처: https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/Jointed-component-doesn-t-move-with-component-drag-in-Autodesk-Fusion.html , https://www.autodesk.com/learn/ondemand/tutorial/create-realistic-motion-in-assemblies
- **충돌 감지/물리 드래그**: Contact Sets를 켜면 지정한 바디/컴포넌트 쌍이 접촉하는 지점에서 드래그가 멈춘다. Enable All Contact은 전체 쌍을 검사해 연산 비용이 크다. 접촉으로 멈춘 위치를 읽어 조인트 한계값을 정하는 워크플로가 소개된다. 출처: https://www.cadedllc.com/post/how-to-use-contact-sets-in-fusion (비공식), https://www.autodesk.com/learn/ondemand/tutorial/create-realistic-motion-in-assemblies

### 2.3 배치 UX

- **삽입 흐름**: Data Panel에서 Insert into Current Design, 또는 Insert Component 명령으로 외부 컴포넌트를 넣고 Move/Copy 매니퓰레이터로 위치를 잡은 뒤 조인트를 건다. 출처: https://help.autodesk.com/view/fusion360/ENU?guid=GUID-9EDE876B-6A97-47E9-AB87-F27ADFFDCEE9 , https://www.autodesk.com/products/fusion-360/blog/autodesk-fusion-whats-new-6-month-rewind/
- **스마트/자동 메이트**: SolidWorks SmartMates에 해당하는 드래그 자동 메이트는 확인하지 못했다(미확인). 대신 조인트 생성 시 면/모서리 중심 등 스냅 지점에 조인트 원점이 붙고, 두 번째 컴포넌트를 고르면 애니메이션으로 제자리에 붙는 미리보기가 있다. 출처: https://vdci.edu/learn/cad/inserting-fastener-assemblies-in-fusion-360-step-by-step-guide (비공식 교육)
- **스냅**: 조인트 원점 스냅(원형 모서리 중심, 면 중심 등)이 핵심 스냅이다. 구성표에서 조인트 스냅 선택 자체를 구성할 수 있다. 출처: https://help.autodesk.com/view/fusion360/ENU?guid=CFG-CONFIGURABLE-ASPECTS
- **복사·미러·패턴**: Paste(연결 유지 복사), Paste New(독립 복사), Duplicate with Joints(조인트까지 복사), Mirror, Rectangular/Circular/Pattern on Path 패턴(컴포넌트 대상 가능)이 있다. 출처: https://help.autodesk.com/view/fusion360/ENU?guid=GUID-9EDE876B-6A97-47E9-AB87-F27ADFFDCEE9 , https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-PATTERNS.htm , https://forums.autodesk.com/t5/community-blog-d-m-english/autodesk-fusion-tips-for-assemblies/ba-p/13835348
- **패스너 자동 배치**: Insert Fastener가 표준 패스너 라이브러리(ANSI/DIN/ISO 등)에서 골라 원형 모서리·원통/원추면·스케치 점에 배치하고 조인트까지 만든다. Select Similar가 기본 켜져 있어 같은 면의 동일 구멍에 한 번에 넣는다. McMaster-Carr/제조사 부품 삽입도 있다. 출처: https://help.autodesk.com/view/fusion360/ENU?guid=SLD-INSERT-FASTENER , https://fusion-guide.vercel.app/docs/05-components-assemblies/mcmaster-carr-and-standard-content/ (비공식 보완)

### 2.4 검사·제조

- **간섭 검사**: Inspect > Interference가 선택한 솔리드 바디/컴포넌트 간 간섭을 보고하고, 간섭 부피로 새 컴포넌트를 만들 수 있으며, 결과 표를 정렬할 수 있다. 출처: https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-INSPECT-TOOLS.htm
- **틈새 검사**: 전용 Clearance Verification 도구는 확인하지 못했다(미확인). Measure가 두 선택 간 최소 거리를 보고하므로 틈새 확인의 대체 수단이다. 출처: https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-INSPECT-TOOLS.htm
- **질량**: 컴포넌트 Properties에서 질량·부피·무게중심 위치를 보고, Inspect > Center of Mass로 무게중심 글리프를 찍어 측정 기준으로 쓸 수 있다. 출처: https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/How-to-find-the-center-position-of-a-body-or-component-in-Fusion-360.html , https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-INSPECT-TOOLS.htm
- **BOM 다단계·풍선**: Design 작업공간의 Bill of Materials는 Structured(계층)/Parts Only(계층 없이 합산) 레이아웃을 지원한다(개인용 라이선스·단일 사용자 스토리지에서는 미제공). 도면 Parts List는 First Level/All Levels 구조를 고르고, 표를 놓으면 풍선이 자동 추가된다. 출처: https://fusion-guide.vercel.app/docs/05-components-assemblies/bom-and-parts-lists/ (비공식 정리), https://help.autodesk.com/cloudhelp/ENU/Fusion-Drawing/files/DWG-CREATE-PARTS-LIST.htm , https://help.autodesk.com/view/fusion360/ENU?guid=GUID-50A3BA0E-8BA4-4F3C-A06C-01E8D7E0B7FF
- **분해 뷰·조립 애니메이션**: Animation 작업공간에서 스토리보드 타임라인에 Auto Explode(One Level/All Levels) 또는 수동 Transform으로 분해 동작을 기록하고, Trail Lines로 이동 경로를 표시한다. 출처: https://cadconverter.org/blog/how-to-make-an-exploded-view (비공식), https://fusion-guide.vercel.app/docs/10-drawings-documentation/sheets-and-exploded-drawings/ (비공식)
- **도면 연동**: New Drawing > From Animation으로 스토리보드 상태를 도면 뷰로 만들고 부품표·풍선을 붙인다. 분해 뷰는 스냅샷 성격이라 애니메이션을 바꾸면 도면 갱신이 필요하다. 출처: https://fusion-guide.vercel.app/docs/10-drawings-documentation/sheets-and-exploded-drawings/

### 2.5 모션

- **모션 스터디**: Assemble > Motion Study에서 참여 조인트를 고르고 시간 스텝별 조인트 값을 키프레임으로 찍어 재생한다. 운동학(kinematic) 분석이라 힘·토크·응력은 계산하지 않는다. 출처: https://www.autodesk.com/learn/ondemand/tutorial/create-realistic-motion-in-assemblies , https://fusion-guide.vercel.app/docs/05-components-assemblies/motion-study/ (비공식 보완)
- **관절 한계**: 조인트마다 Motion Limits(최소/최대, Rest 위치)를 설정하며, 한계는 해당 조인트에만 적용되고 관련 컴포넌트 접촉은 고려하지 않는다. 출처: https://www.autodesk.com/learn/ondemand/tutorial/create-realistic-motion-in-assemblies
- **모션 링크**: 두 조인트의 DOF를 비율로 연결한다(예: 핸들 360° 회전 ↔ 슬라이더 이동). 기어비 흉내에 쓰이며 드래그 중에도 유지된다. 출처: https://www.autodesk.com/learn/ondemand/tutorial/create-realistic-motion-in-assemblies
- **접촉**: Contact Sets로 접촉 시 정지를 구현한다(2.2 참조).
- **힘·토크**: Motion Study 범위에서는 제공되지 않는다. 힘 계산은 Simulation 작업공간 몫이며 라이선스/확장에 따라 다르다. 출처: https://fusion-guide.vercel.app/docs/05-components-assemblies/motion-study/

### 2.6 배울 UX 패턴 / 따라 하면 안 되는 복잡도

- **배울 패턴**: (1) 조인트 7종으로 DOF를 직접 선언하는 모델 — 메이트 조합으로 1DOF를 "발견"하게 하지 않는다. (2) 조인트 다이얼로그 안 DOF 표. (3) As-Built Joint — 이미 배치된 부품에 운동만 부여. (4) Edit In Place의 반투명 맥락 + Associative/Non-Associative 명시 선택. (5) Insert Fastener의 Select Similar 일괄 배치. (6) 구성표 행=구성, 열=측면의 표 모델과 Configurable Assembly. (7) 2026 타입 분리처럼 의도별로 명령을 숨기는 정보 구조. 각 출처는 위 절 참조.
- **따라 하면 안 되는 복잡도**: (1) 내부/외부 컴포넌트, Paste/Paste New, Ground/Ground to Parent/Rigid Group/Rigid 조인트가 겹치는 고정 수단 다중화 — 과구속 원인 추적이 어렵다. (2) 전용 과구속 진단 도구 부재로 타임라인 되감기에 의존. (3) 조인트와 Constrain Components(메이트형)가 공존해 관계 모델이 둘로 갈라짐. (4) 분해 뷰가 Animation 작업공간에 있어 설계 맥락과 분리되고 도면이 스냅샷이 됨. (5) BOM이 라이선스/스토리지 조건에 묶임. 근거 출처: https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/Error-Compute-Failed-Position-calculation-failed-due-to-initialization-when-trying-to-create-joint-in-Fusion-360.html , https://fusion-guide.vercel.app/docs/05-components-assemblies/bom-and-parts-lists/

---

## 3. 두 제품 대조 요약

| 축 | SolidWorks | Fusion |
|---|---|---|
| 문서 | 파트/어셈블리/도면 파일 분리, 가상 부품 예외 | 단일 문서 Hybrid 전통 → 2026 Part/Assembly/Hybrid 타입 분리 |
| 관계 모델 | 메이트 20종 이상 조합으로 DOF 제거 | 조인트 7종으로 DOF 선언 + 메이트형 Constrain 병행 |
| DOF 표시 | 트리 접두사 `(f)/(-)/(+)/(?)` 상시 | 조인트 다이얼로그 DOF 표 |
| 과구속 진단 | MateXpert 그룹 좁히기 | 전용 도구 미확인, 타임라인 되감기 |
| 자동 배치 | SmartMates Alt-드래그, Smart Fasteners | 조인트 원점 스냅, Insert Fastener Select Similar |
| 하위 어셈블리 | rigid 기본, flexible 전환 | flexible 토글 미확인, Ground to Parent/Rigid Group |
| 경량 모드 | Lightweight/SpeedPak/LDR/Large Assembly Mode | 전용 모드 미확인, 외부 컴포넌트 구조로 대응 |
| 변형 | 구성 + Excel 설계 테이블 + 표시 상태 | 구성표 + 테마 테이블, Excel 연동 미확인 |
| BOM | Top-level/Parts only/Indented + Auto Balloon | Structured/Parts Only, 도면 First/All Levels + 풍선 자동 |
| 모션 | Animation/Basic/Motion Analysis(힘·토크, 유료) | Motion Study 운동학만, 힘·토크 없음 |

표의 각 셀 근거는 1·2절의 출처를 따른다.

## 4. 미확인 항목

- Fusion: 하위 어셈블리 flexible 토글 유무, 경량 로딩 모드 유무, Excel 연동 설계 테이블 유무, 전용 과구속 진단 도구 유무, 전용 틈새 검사 도구 유무, 드래그 자동 메이트(SmartMates 상당) 유무. 공식 문서 검색에서 확인하지 못했다.
- SolidWorks: 최신 버전(2026/2027) 공식 헬프의 메이트 전체 목록 페이지에 직접 접근하지 못해, 범주는 2014 공식 헬프, 최신 추가분(Profile Center, Slot)은 2025 공식 헬프와 비공식 정리로 보완했다. 메뉴 이름·패키지 구성은 버전마다 다를 수 있다.
- 두 제품 모두 실제 실행 검증은 하지 않았다. 본 문서는 문서 조사 결과이며 UI 거동의 실측이 아니다.

---

# 상용 CAD 어셈블리 조사 A — Onshape / Autodesk Inventor

- 접근 날짜: 2026-12-16. 출처는 공식 도움말·공식 블로그·공식 학습 자료를 우선했다. 각 주장 뒤에 URL을 붙였다.
- 용어: 파트=부품 원본, 인스턴스=배치 복사본, 메이트=운동 제한 규칙, 조인트=1자유도 관절(단, 제품 고유 명칭은 원문 그대로 병기), DOF=자유도.
- 주의: 두 제품 모두 버전이 계속 바뀌므로, 아래는 접근일 기준 공식 문서가 설명하는 동작이다. 공식 문서로 확인 못 한 항목은 "미확인"으로 명시했다.

---

## 1. Onshape

### 1.1 문서 모델

- **파일이 아니라 문서(Document)+탭 구조**: 하나의 문서가 버전 관리되는 컨테이너이며 파트·어셈블리·도면·업로드 파일을 함께 담는다. 파트는 Part Studio 탭에서 만들고(한 Part Studio에 파트 1개 또는 여러 개), 어셈블리는 Assembly 탭에서 만들며 BOM이 어셈블리 안에 동시에 존재한다. 새 문서에는 빈 Part Studio와 Assembly 탭이 기본으로 있다. https://cad.onshape.com/help/Content/Plans/getting_started_as_a_light_user.htm?Highlight=light https://cad.onshape.com/help/Content/Assembly/insert_parts_and_assemblies.htm
- **인스턴스 삽입**: Insert로 현재 문서 / 다른 문서 / Standard content(표준 부품)에서 파트·하위 어셈블리·스케치·서피스를 삽입한다. 다이얼로그 안에서 클릭하면 Part Studio에서의 원점 기준 위치·자세 그대로 들어오고, 다이얼로그 밖 그래픽 영역을 클릭하면 클릭 위치에 놓인다. 배치 직후에는 위치가 고정되지 않는다(자유 상태). https://cad.onshape.com/help/Content/Assembly/insert_parts_and_assemblies.htm
- **외부 참조(Linked Documents)**: 다른 문서에서 삽입할 때는 작업 공간(Workspace)이 아니라 **버전(Version)** 을 참조한다. 버전은 불변이므로 참조가 안정적이고, 새 버전이 나오면 아이콘 표시로 알리고 사용자가 명시적으로 업데이트할 때만 반영된다. 같은 문서 안에서는 파트 변경이 어셈블리에 즉시 전파된다. 즉 "즉시 전파(같은 문서) vs 버전 고정+수동 업데이트(다른 문서)"의 이원 모델이다. https://cad.onshape.com/help/Content/Document/linking_documents.htm
- **인컨텍스트 편집(Managed In-Context Design)**: 어셈블리에서 파트를 우클릭 → "Edit in context" 하면 고스트(반투명) 어셈블리를 배경으로 Part Studio로 전환되고, 고스트 지오메트리를 클릭해 참조를 만든다. 참조는 Context 객체로 관리되며, 어셈블리 위치가 바뀌어도 자동으로 따라가지 않고 사용자가 "Update Context"를 눌러야 갱신된다(명시적 업데이트). 다른 문서의 파트도 같은 방식으로 편집할 수 있으며, 이때 "Create version and go to Assembly"로 버전 생성+어셈블리 참조 업데이트가 한 번에 일어난다. 새 파트를 어셈블리 맥락에서 만드는 "Create Part Studio in context"도 있다. https://www.onshape.com/en/resource-center/tech-tips/tech-tip-using-managed-in-context-design https://cad.onshape.com/help/Content/Assembly/create_part_studio_in_context.htm
- **하위 어셈블리 flexible/rigid**: 기본값은 **flexible**이다. 하위 어셈블리의 메이트가 상위 어셈블리에서도 그대로 존중되어 내부 DOF가 상위에서 움직인다. 반대로 완전히 구속된(rigid) 하위 어셈블리는 상위에서 메이트 솔브를 건너뛰어 성능이 좋아진다. 별도로 "Lock/follow position"으로 하위 어셈블리를 현재 위치 또는 Named position에 잠가 솔브를 동결할 수도 있다(인스턴스 목록의 자물쇠 아이콘). Part Studio를 통째로 삽입할 때는 "rigid로 삽입" 옵션이 있어 내부 파트들이 서로 움직이지 않는다. https://cad.onshape.com/help/Content/Assembly/assembly.htm https://learn.onshape.com/learn/video/mates https://cad.onshape.com/help/Content/Assembly/insert_parts_and_assemblies.htm
- **구성(Configuration)**: 파트·Part Studio·어셈블리 변형을 만든다. 설계 테이블에 해당하지만 하나의 거대한 표가 아니라 입력(List/Checkbox/Configuration variable)마다 작은 표를 따로 관리하는 방식이다. 어셈블리에서는 메이트(메이트 커넥터는 불가)·인스턴스·패턴을 구성할 수 있다. 삽입 다이얼로그에서 구성 옵션을 먼저 고르고 삽입한다. https://cad.onshape.com/help/Content/PartStudio/configurations.htm?Highlight=configuration https://cad.onshape.com/help/Content/PartStudio/part_studio_and_assembly_configurations.htm
- **대체 부품**: Replace instance로 인스턴스를 다른 파트·서피스·스케치·하위 어셈블리로 교체할 수 있다. https://early.dev.onshape.com/help/Content/Home/icon_glossary.htm
- **경량/large assembly 모드**: 별도의 "경량 모드" 토글보다는 조합으로 대응한다. (1) 버전 참조 사용(불변이라 재생성 부담 감소), (2) rigid/잠긴 하위 어셈블리로 메이트 솔브 생략, (3) 구성으로 무거운 피처(나사산·내부 지오메트리 등)를 억제한 경량 구성 사용, (4) 작은 컴포넌트의 그래픽 컬링(5,000 바디 미만 2픽셀, 이상 10픽셀 임계값; BOM에는 영향 없음), (5) 테셀레이션 품질 조절. Performance panel에서 메이트 솔브 시간·인스턴스 수·메이트 한계 수를 수치로 보여준다. https://cad.onshape.com/help/Content/Home/performance_considerations.htm https://cad.onshape.com/help/Content/Home/performance_panel.htm
- **설계 테이블**: 위 Configuration이 그 역할이며, 표를 스프레드시트로 복사/붙여넣기 할 수 있다. https://cad.onshape.com/help/Content/PartStudio/managing_configurations.htm

### 1.2 메이트/조인트 체계 — Mate Connector 방식이 핵심

- **개념**: 면-면 구속을 쌓는 방식이 아니다. 메이트 커넥터(Mate Connector)는 원점+X/Y/Z축을 가진 로컬 좌표계이며, 메이트는 두 커넥터 사이의 허용 운동을 정의한다. 면 위에 호버하면 암시적(implicit) 커넥터 후보 점들이 나타나고, 원통면 축·선택 지오메트리 중심 등 핵심 위치에도 나타난다. Part Studio에서 명시적(explicit) 커넥터를 미리 만들어 파트와 함께 이동시키는 것도 가능하다. 커넥터는 오프셋·회전으로 미세 조정할 수 있다. https://cad.onshape.com/help/Content/PartStudio/mate_connector.htm https://www.onshape.com/en/blog/build-assemblies-faster-mate-connectors
- **메이트 종류 전체 목록** (괄호 안은 남는 DOF):
  - Fastened (0): 6DOF 전부 제거. X/Y/Z 오프셋과 축 회전을 메이트 안에서 지정 가능.
  - Revolute (Rz, 1): 커넥터 Z축 회전만 허용.
  - Slider (Tz, 1): Z축 이동만 허용.
  - Cylindrical (Tz+Rz, 2): Z축 이동+회전.
  - Pin Slot (Tx+Rz, 2): Z축 회전+X축 이동(슬롯 방향).
  - Planar (Tx+Ty+Rz, 3): 평면 내 이동+수직축 회전.
  - Ball (Rx+Ry+Rz, 3): 점은 고정, 3축 회전 허용.
  - Parallel (Tx+Ty+Tz+Rz, 4): Z축 평행 유지+3축 이동+Z 회전.
  - Tangent (가변): 유일하게 메이트 커넥터를 쓰지 않고 면/곡선 접촉으로 정의. 비선형 슬롯·3D 곡선 따라가기 등에 쓴다.
  출처: https://www.onshape.com/en/blog/build-assemblies-faster-mate-connectors https://early.dev.onshape.com/help/Content/Home/icon_glossary.htm https://www.onshape.com/en/resource-center/tech-tips/advanced-mating-pin-slot-tangent-mate
- **Relation(메이트 간 연동)**: 메이트 자체와 별도로 메이트들의 DOF를 서로 묶는 Relation이 4종 있다. Gear(회전-회전), Rack and Pinion(회전-직선), Screw(원통 메이트의 회전-이동 연동), Linear(직선-직선 비율). https://cad.onshape.com/help/Content/Assembly/relations.htm
- **Group / Fix**: Group은 메이트 없이 선택 인스턴스들의 상대 위치를 원점 기준으로 고정해 한 몸처럼 움직이게 한다(구매 부품, 같은 Part Studio에서 만든 파트에 권장). Fix는 인스턴스 하나를 공간에 고정해 6DOF를 제거한다. https://cad.onshape.com/help/Content/Assembly/group.htm https://cad.onshape.com/help/Content/PartStudio/mate_connector.htm
- **자유도 계산·표시**: 메이트 종류 자체가 남는 DOF를 정의하므로 "메이트 1개 = 의도한 운동"이 된다. 공식 학습 자료는 메이트 솔브 시간을 1초 이내로 유지하라고 권고하고, DOF가 적은 메이트(Fastened 1개)가 DOF 많은 메이트 여러 개(Planar 3개)보다 빠르게 솔브된다고 설명한다. 다만 인스턴스별 남은 DOF 수치를 상시 표시하는 UI가 있는지는 공식 문서에서 **미확인**이다. https://learn.onshape.com/learn/video/mates
- **메이트 한계(Limits)·애니메이션**: Revolute/Slider/Cylindrical/Pin Slot 등에 최소/최대 한계를 걸 수 있고, 다이얼로그의 Animate(Play)로 허용 범위 내 운동을 미리 볼 수 있다. 한계가 걸린 메이트는 목록에 한계 아이콘이 표시되고 `:matelimits` 필터로 찾을 수 있다. 한계는 솔브 시간을 늘리므로 남용을 피하라고 공식 문서가 경고한다. https://cad.onshape.com/help/Content/Assembly/revolute_mate.htm https://cad.onshape.com/help/Content/Assembly/pin_slot_mate.htm https://cad.onshape.com/help/Content/Assembly/instances_list.htm https://cad.onshape.com/help/Content/Home/performance_considerations.htm
- **과구속 진단·해결 UX / 오류 표시**: 공식 도움말에서 과구속 전용 진단 UI(원인 메이트 지목 등)를 확인하지 못했다(**미확인**). 확인된 것은: 메이트를 추가했는데 기존 메이트가 솔브되지 않은 상태가 되면 Solve 버튼을 눌러 솔브한다는 절차, 그리고 메이트 억제(suppress) 시 연결된 메이트가 비활성화된다는 동작이다. https://cad.onshape.com/help/Content/PartStudio/mate_connector.htm https://cad.onshape.com/help/Content/Assembly/instances_list.htm
- **드래그 솔버 거동**: 인스턴스를 드래그하면 메이트가 허용하는 DOF 방향으로 움직이고, Named position 편집 시에도 드래그로 위치를 잡는다. 드래그 중 충돌로 멈추는 물리 드래그/접촉 솔버가 있는지는 공식 문서에서 **미확인**이다(간섭 검사는 별도 분석 도구, 1.4 참조). https://cad.onshape.com/help/Content/Assembly/named_positions.htm
- **Named Positions**: 메이트 DOF 값(및 메이트 없는 인스턴스의 절대 변환)에 이름을 붙여 저장하고 한 번에 전환한다. 도면 뷰에도 적용할 수 있다. https://cad.onshape.com/help/Content/Assembly/named_positions.htm

### 1.3 배치 UX

- **삽입 흐름**: Insert 다이얼로그에서 현재 문서/다른 문서/Standard content 탭으로 고르고, 구성 옵션을 정한 뒤 클릭해 배치한다. 검색·필터(Part Studio/Assembly 탭, 스케치·서피스·파트 아이콘)가 다이얼로그 안에 있다. https://cad.onshape.com/help/Content/Assembly/insert_parts_and_assemblies.htm
- **자동 메이트(Snap mode, Shift+S)**: 명시적 메이트 커넥터가 있는 엔티티는 삽입 시 자동으로 메이트가 생성되거나, 커넥터를 잡고 다른 커넥터 위로 드래그해 스냅하면 메이트 다이얼로그가 열린 상태로 생성되어 종류·정렬을 바로 조정할 수 있다. 드래그 중 A/Q 키로 정렬을 바꾸고, 대상 엔티티의 커넥터 점이 활성화되어 보인다. https://cad.onshape.com/help/Content/Assembly/snap_mode.htm
- **복사·미러·패턴**: Assembly linear pattern(최대 3방향), Assembly circular pattern(축·각도·개수), Assembly mirror가 있다. 미러는 대칭 파트는 Transform(같은 파트 재사용), 비대칭 파트는 Derived(반대손 파트 생성)로 전략 표에서 인스턴스별로 정한다. 미러된 하위 어셈블리의 운동은 원본을 따라가며 독립적으로 움직이지 않는다(메이트를 재생성하지 않음). https://early.dev.onshape.com/help/Content/Home/icon_glossary.htm https://cad.onshape.com/help/Content/Assembly/assembly_mirror.htm
- **패스너 자동 배치(Replicate)**: 시드 인스턴스(예: 구멍 하나에 메이트된 볼트)를 입력하면, 시드가 메이트된 지오메트리와 동일한 지오메트리를 찾아 같은 메이트로 복제한다. 볼트 원 등 동일 구멍 패턴을 한 번에 채우는 용도이며, Standard content의 표준 패스너와 조합해 쓴다. 시드는 외부 메이트가 1개여야 한다는 제약이 있다(포럼에 인용된 공식 설명 기준). https://early.dev.onshape.com/help/Content/Home/icon_glossary.htm https://forum.onshape.com/discussion/comment/23947/

### 1.4 검사·제조

- **간섭 검사**: Interference detection에서 파트 2개 이상을 선택하면 간섭 부위가 빨갛게 표시되고, 관련 파트 목록·호버 시 교차 하이라이트·간섭 경계 상자 치수가 나온다. Standard content 포함 여부, 하위 어셈블리 내부 간섭 숨기기 옵션이 있다. https://cad.onshape.com/help/Content/View/interference_detection.htm
- **틈새(클리어런스) 검사**: 전용 틈새 검사 도구는 공식 문서에서 **미확인**이다. Measure 도구로 거리 측정은 가능하다. https://cad.onshape.com/help/Content/View/mass_properties_tool.htm
- **질량 특성**: Mass properties 도구로 인스턴스별/합계/전체 어셈블리의 질량·부피·표면적·무게중심·질량 관성 모멘트를 계산한다. 재질 밀도 기반이며, 재질 없는 파트는 경고와 함께 표시된다. 값은 근사치임을 문서가 명시한다. https://cad.onshape.com/help/Content/View/mass_properties_tool.htm https://cad.onshape.com/help/Content/Assembly/instances_list.htm
- **BOM**: 어셈블리 안에서 바로 BOM 표를 본다(도면이 없어도 됨). Flattened(계층 없음)/Structured-Top level/Structured-Multi-level(다단계, 1.1·1.2식 번호) 3종. 비기하 항목(접착제·테이프 등) 삽입, 부품 번호 자동 생성, CSV 내보내기, 하위 어셈블리 표시 방식(어셈블리+구성품/어셈블리만/구성품만) 선택이 가능하다. https://cad.onshape.com/help/Content/Assembly/working_with_the_bom_table.htm https://cad.onshape.com/help/Content/Drawing/bom_table.htm
- **분해 뷰·풍선·도면 연동**: 어셈블리에서 Exploded view를 만들고 도면 뷰의 Explode/Position 선택으로 가져온다. 도면에서는 BOM 표와 Balloon 도구로 항목 번호를 자동 연결한다. Named position도 도면 뷰에 적용할 수 있다. https://cad.onshape.com/help/Content/Drawing/bom_table.htm https://cad.onshape.com/help/Content/Assembly/named_positions.htm https://cad.onshape.com/help/Content/Assembly/instances_list.htm
- **조립 애니메이션**: 메이트 Animate와 Named position 전환이 확인된 범위다. 단계별 조립 순서 애니메이션 전용 기능은 **미확인**이다. https://cad.onshape.com/help/Content/Assembly/revolute_mate.htm

### 1.5 모션

- **기구 운동**: 메이트+Relation+한계+Animate 조합으로 운동을 정의·확인한다. 별도의 "모션 스터디" 타임라인 제품은 확인되지 않았다(**미확인**). https://cad.onshape.com/help/Content/Assembly/relations.htm
- **힘·토크**: 어셈블리 Simulation(구조 해석)에서 Force·Moment·Bearing·Pressure·Acceleration·Angular velocity 하중을 걸고 응력·변위를 본다. 인스턴스 간 상호작용은 메이트에서 추론된다(Fastened=접합, Revolute=축 회전만 허용 등). 이는 동역학 모션 스터디가 아니라 정적 구조 해석이다. 접촉 기반 동역학(충돌·반발)은 **미확인**이다. https://cad.onshape.com/help/Content/Assembly/simulation.htm

### 1.6 배울 UX 패턴 / 따라 하면 안 되는 복잡도

- 배울 것: (1) "메이트 1개 = 의도한 운동 1개" — 면 구속을 쌓지 않고 커넥터 쌍+운동 종류로 끝내는 모델. (2) 호버 시 커넥터 후보 점+트라이어드 미리보기, 클릭 즉시 스냅. (3) Snap mode 드래그-투-메이트. (4) Replicate로 패스너 패턴 자동 채우기. (5) 같은 문서 즉시 전파 vs 다른 문서 버전 고정+업데이트 알림의 명확한 이원화. (6) BOM이 어셈블리 안에 상주. (7) Performance panel의 솔브 시간 수치 공개. 근거는 위 각 절 URL 참조.
- 따라 하면 안 되는 것: (1) 암시적 커넥터 의존 — 지오메트리 변경 시 참조가 사라질 수 있어 명시적 커넥터 관리 부담이 생긴다(공식 문서도 명시적 커넥터 사전 정의를 안내). https://cad.onshape.com/help/Content/PartStudio/mate_connector.htm (2) flexible 기본값 — 대형 어셈블리에서 솔브 비용이 커져 rigid/잠금 관리가 별도 일이 된다. https://learn.onshape.com/learn/video/mates (3) 구성 입력 표가 여러 개로 쪼개지는 모델은 강력하지만 학습 비용이 있다. https://cad.onshape.com/help/Content/PartStudio/configurations.htm?Highlight=configuration

---

## 2. Autodesk Inventor

### 2.1 문서 모델

- **파일 분리 모델**: 파트(.ipt), 어셈블리(.iam), 프레젠테이션(.ipn, 분해·애니메이션), 도면(.idw/.dwg)이 별도 파일이며 링크로 연결된다. 도면은 컴포넌트와 링크를 유지해 설계 중 언제든 만들 수 있다. https://help.autodesk.com/cloudhelp/2026/ENU/Inventor-Help/files/GUID-94B779C0-6B2B-499A-A4F9-2E4BAB49712F.htm
- **외부 참조**: 어셈블리는 컴포넌트 파일을 참조하는 구조이며, 대형 어셈블리에서는 참조 파일을 다 읽지 않는 Express mode(캐시된 그래픽만 로딩)가 있다. Express에서도 배치·구속·조인트 추가·인플레이스 편집 등 상당수 명령이 가능하고, 필요하면 Load Full로 전환한다. https://help.autodesk.com/cloudhelp/2020/ENU/Inventor-Help/files/GUID-34C9AE4C-EDA7-4E46-AD51-3383A67FF1B9.htm
- **인컨텍스트(인플레이스) 편집**: 어셈블리 안에서 컴포넌트를 활성화해 편집하고, 다른 파트 지오메트리를 연관 투영(associative projection)해 스케치 참조로 쓸 수 있다. Adaptive 피처는 참조 평면이 바뀌면 크기·위치가 따라 변한다. https://help.autodesk.com/cloudhelp/2014/ENU/Inventor/files/GUID-203C3173-BF8F-4AF5-801E-F8A810191458.htm
- **하위 어셈블리 flexible/rigid**: 기본은 rigid(한 몸)로 취급되고, Flexible로 설정해야 내부 구속/조인트가 상위에서 움직인다. 동역학 시뮬레이션에서도 non-flexible 하위 어셈블리는 단일 강체로 취급된다. https://help.autodesk.com/cloudhelp/2025/ENU/Inventor-Help/files/GUID-566567EE-D657-4BC5-B330-05B423B43049.htm http://help.autodesk.com/cloudhelp/2019/ENU/Inventor-Help/files/GUID-91C22CA7-853E-440D-A752-B532A8E4CF37.htm
- **구성(configuration) — 세 층이 공존**:
  - Model States: 한 파일 안에 제조 단계·단순화·크기 변형을 표로 관리. 억제(Suppress)로 멤버를 제외하고, BOM·도면 부품 목록에 반영된다.
  - iPart/iAssembly: 표 구동 제품군. 멤버마다 별도 파일이 생성되어 개별 관리·릴리스 가능. 제외(Exclude) 방식.
  - 표현(Representations): View(가시성·색·카메라), Positional(구속 값·접지·위치 오프셋을 바꿔 기구 자세 저장).
  공식 문서는 "어느 것을 언제 쓰는가" 비교표를 따로 제공할 만큼 층이 겹친다. https://help.autodesk.com/view/INVNTOR/2024/ENU?guid=GUID-B4BF053A-265D-45A3-9563-DEBCF1D6631B https://help.autodesk.com/cloudhelp/2026/ENU/Inventor-Help/files/GUID-9E3A7158-E7CD-4828-BD67-8E6B7205B823.htm
- **대체 부품(Substitute)**: Simplify로 어셈블리에서 단순화 파트를 만들어 Substitute Model State로 넣으면, 상위 어셈블리가 전체 하위 어셈블리 대신 단순화 파트 1개를 로딩한다. 컴포넌트 교체(Replace/Replace All, Content Center에서 교체)도 있다. https://help.autodesk.com/cloudhelp/2026/ENU/Inventor-Help/files/GUID-BE8EA563-BED0-432E-9B76-46FCD8E92006.htm http://help.autodesk.com/cloudhelp/2014/ENU/Inventor/files/GUID-10C77F6B-8D08-4A1D-8DB9-1E7B1BEA7FC8.htm
- **경량/large assembly 모드**: Express mode(그래픽 캐시만 로딩), Model State 억제/Substitute, View 표현으로 가시 컴포넌트 축소, Simplify/Shrinkwrap 단순화가 조합된다. 구버전의 Level of Detail(LOD) 표현은 Model States로 대체되는 흐름이다. 공식 문서는 대형 어셈블리를 "성능에 악영향을 주는 모든 어셈블리"로 정의하고 100,000 인스턴스 규모까지 언급한다. https://help.autodesk.com/cloudhelp/2020/ENU/Inventor-Help/files/GUID-34C9AE4C-EDA7-4E46-AD51-3383A67FF1B9.htm https://help.autodesk.com/cloudhelp/2022/ENU/Inventor-Help/files/GUID-F09444D4-4C81-4289-BDEF-157A8232110A.htm https://help.autodesk.com/cloudhelp/2019/ENU/Inventor-Help/files/GUID-456388EE-9B7F-442E-B917-B76BDE016FD2.htm
- **설계 테이블**: iPart/iAssembly 표와 Model States 표가 그 역할이다. https://help.autodesk.com/view/INVNTOR/2024/ENU?guid=GUID-B4BF053A-265D-45A3-9563-DEBCF1D6631B

### 2.2 메이트/조인트 체계 — Constraint와 Joint의 이중 체계

Inventor는 기하 구속(Constraint)과 운동 정의(Joint)를 **둘 다** 제공한다.

- **Constraint(구속) 종류**:
  - Mate/Flush: 면-면 맞춤. 평면끼리는 선형 1DOF+각도 2DOF 제거. 오프셋 지정 가능. 축-축 정렬(2 Axes Opposed/Aligned)도 Mate 계열.
  - Angle: 면/모서리 사이 각도. Directed/Undirected/Explicit Reference Vector 해법.
  - Tangent: 평면·원통·구·원뿔·룰드 스플라인 접촉. Inside/Outside 해법.
  - Insert: 원통 축 정렬+평면 맞춤 동시(볼트를 구멍에). 회전 1DOF가 남는다.
  - Motion 계열: Rotation(회전-회전 비율, 기어), Rotation-Translation(회전-직선 비율, 랙앤피니언). 위치 구속이 아니라 운동 비율만 규정.
  - Transitional: 원통면과 연속 면 집합 사이 접촉 유지(캠-슬롯).
  - Symmetry: 평면 기준 대칭 배치 — 현재 버전 공식 문서에서는 **미확인**(구버전 자료에서만 확인).
  - Layout: Make Components 시 레이아웃과 파생 파트 사이에 자동 생성되는 Flush 3개+각도 0 구속 묶음.
  출처: https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=GUID-EBD2C784-0E71-452A-B5F2-22738D22D45A https://help.autodesk.com/view/INVNTOR/2011/ENU/caas.html?url=caas%2Fvhelp%2Fhelp-dev-autodesk-com%2Fv%2FInventor%2Fenu%2F2011%2FHelp%2FUser-s-Guide%2F104Assemblies%2F1374Buildassemblies%2F1407Constraints%2F1409Assemblyconstraints.html
- **Joint(조인트) 종류** (괄호 안은 남는 DOF): Rigid(0), Rotational(회전 1), Slider(이동 1), Cylindrical(이동+회전 2), Planar(이동 2+회전 1), Ball(회전 3). 원점 선택 형태에 따라 Automatic이 종류를 추론한다(원형 원점→Rotational, 원통 위 점→Cylindrical, 구 위 점→Ball, 그 외→Rigid. Slider는 자동 추론 불가). Rigid 외 전부 각도/선형 한계(Limits)를 지원하고, 한계가 있는 관계는 브라우저에 +/- 표시가 붙는다. https://help.autodesk.com/cloudhelp/2026/ENU/Inventor-Help/files/GUID-21DC3336-5C51-42C1-90FB-4299CD66E0C6.htm https://help.autodesk.com/cloudhelp/2022/ENU/Inventor-Help/files/GUID-6AA68E8F-7C97-4806-8483-3941DE915E70.htm
- **구속 한계**: Constraint에도 사용자 정의 한계(최소/최대 이동·회전 범위)를 걸 수 있다. https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=GUID-EBD2C784-0E71-452A-B5F2-22738D22D45A
- **자유도 계산·표시**: 컴포넌트는 6DOF에서 시작하고 구속이 DOF를 제거한다는 모델을 공식 문서가 명시한다. DOF 트라이어드 표시·DOF 분석 다이얼로그(컴포넌트별 이동/회전 DOF 수, Animate Freedom)는 서적 자료에서 확인되며, 현행 공식 도움말에서의 존재는 **미확인**이다. https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=GUID-EBD2C784-0E71-452A-B5F2-22738D22D45A https://apprize.best/software/autodesk_1/9.html
- **과구속 진단·해결 UX**: 충돌하거나 솔브 불가능한 구속을 감지하면 오류 다이얼로그가 뜨고, 선택지는 (1) 구속 편집, (2) 오류 상태로 수용, (3) 진단 도구 사용이다. Constraint Conflict Analysis는 충돌에 기여하는 최소 컴포넌트/구속 집합만 추려 보여주고, 그 자리에서 구속을 임시로 끊거나 접지 상태를 바꿔 해법을 시험할 수 있다. Design Doctor는 아픈(sick) 구속의 원인과 치료 절차를 안내한다. Assemble/Grip Snap 경로에서는 Constraint Management 다이얼로그로 충돌 구속을 억제/삭제한다. 중복(redundant) 관계 분석과 관련 실패 분석은 애플리케이션 옵션 토글로 켜며, 성능 비용 때문에 상시 켜지 않는 것이 전제다. https://s3-us-west-1.amazonaws.com/help-dev.autodesk.com/v/Inventor/enu/2011/Help/User's_Guide/104Assemblies/1374Buildassemblies/1407Constraints/1411Assemblyconstrainte https://help.autodesk.com/cloudhelp/2014/ENU/Inventor/files/GUID-203C3173-BF8F-4AF5-801E-F8A810191458.htm
- **오류 표시**: 브라우저의 구속 항목에 오류/회복 가능 심볼이 붙고, Show Sick 명령으로 아픈 구속만 표시할 수 있다. https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/Sub-assembly-can-t-move-in-an-Inventor-assembly-after-model-changes.html
- **드래그 솔버 거동·충돌·물리 드래그**: 컴포넌트를 드래그하면 남은 DOF대로 움직인다. Contact Solver를 켜고 컴포넌트를 Contact Set에 넣으면 드래그/구속 구동 중 접촉에서 움직임이 멈추는 물리 드래그가 된다(Contact Set Only / All Components 선택, 표면 복잡도 설정). 구속 구동(Drive Constraint) 시 Collision Detection을 켜면 충돌 지점에서 멈추고 메시지와 하이라이트로 알린다. https://help.autodesk.com/cloudhelp/2023/ENU/Inventor-Help/files/GUID-FA1A8282-3A7E-45BE-8DB3-F637FB1C3292.htm?guid=GUID-CCB31B06-3153-4B0F-BB20-2152D6F2B1FC https://help.autodesk.com/view/INVNTOR/2012/ENU/caas.html?url=caas%2Fvhelp%2Fhelp-dev-autodesk-com%2Fv%2FInventor%2Fenu%2F2012%2FHelp%2F0073-Autodesk73%2F0460-Assembli460%2F0461-Build-as461%2F0494-Constrai494%2F0499-Componen499.html

### 2.3 배치 UX

- **삽입 흐름**: Assemble → Place에서 파일을 고르면 커서에 붙어 나오고, 클릭할 때마다 인스턴스가 하나씩 놓이며 우클릭 OK로 끝낸다. 배치 전 우클릭으로 90도 단위 자세 조정, Place Grounded at Origin 선택이 가능하다. 첫 컴포넌트를 원점에 접지하는 옵션이 있고, 접지는 6DOF를 전부 제거한다. 복사/붙여넣기로 같은 자세 인스턴스를 추가할 수 있다. https://help.autodesk.com/view/INVNTOR/2024/ENU?guid=GUID-2C55B507-C204-4AD7-8804-BA9461306616
- **자동 메이트**: (1) ALT+드래그: 컴포넌트를 끌고 가면 추론된 위치에 Mate/Flush/Tangent 구속이 자동 생성된다(면= Mate/Flush, 원통면=Tangent 등 선택 지오메트리가 종류를 결정). (2) Assemble 명령: 선택한 지오메트리에 유효한 구속 종류만 자동으로 추려 보여준다. (3) iMate: 파트에 미리 정의한 메이트 정의를 배치 시 자동으로 맞춘다(Interactively place with iMates / Automatically generate iMates on place). https://help.autodesk.com/view/INVNTOR/2011/ENU/caas.html?url=caas%2Fvhelp%2Fhelp-dev-autodesk-com%2Fv%2FInventor%2Fenu%2F2011%2FHelp%2FUser-s-Guide%2F104Assemblies%2F1374Buildassemblies%2F1407Constraints%2F1409Assemblyconstraints.html https://help.autodesk.com/view/INVNTOR/2024/ENU?guid=GUID-2C55B507-C204-4AD7-8804-BA9461306616
- **복사·미러·패턴**: 컴포넌트 패턴(직사각/원형), 미러가 있다. 미러는 컴포넌트별로 Mirror(반대손 새 파일)/Reuse(같은 파트 재사용)/Exclude를 정하고, 관계(구속·조인트) 복제와 새 컴포넌트 접지 옵션이 있다. 2026부터는 연관성 유지 미러 패턴(원본 변경이 대상에 반영)도 추가됐다. https://help.autodesk.com/view/INVNTOR/2018/ENU?guid=GUID-C5B3D3DF-27B3-4B4C-9058-A949138D8B8A https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=INV2026-ASSOCIATIVE-MIRROR
- **패스너 자동 배치**: (1) Content Center: 750,000개 이상 표준 부품 라이브러리에서 배치, 크기 변경/교체 지원. (2) Bolted Connection Generator: 구멍 파라미터와 체결 스택(볼트·와셔·너트)을 지정하면 패스너를 Content Center에서 골라 삽입하고 구멍까지 만들며, 패턴 구멍에도 한 번에 넣는다. 체결 계산(예압·피로)까지 포함하는 설계 도구 성격이다. AutoDrop(구멍에 스냅해 자동 크기·패턴 따라가기)은 공식 포럼 글에서 확인되며 현행 도움말 기준으로는 **미확인**이다. https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=GUID-6E1D4624-B605-4AB1-9DBA-E981495B4933 http://help.autodesk.com/cloudhelp/2014/ENU/Inventor/files/GUID-10C77F6B-8D08-4A1D-8DB9-1E7B1BEA7FC8.htm https://forums.autodesk.com/t5/community-blog-d-m-english/the-hidden-features-of-the-autodesk-inventor-content-center/ba-p/13913856

### 2.4 검사·제조

- **간섭 검사**: Analyze Interference로 컴포넌트 쌍/집합 간 겹침을 계산한다(API 문서에서 확인; UI 절차의 현행 공식 문서는 **미확인**). 접촉/충돌 검사는 2.2의 Contact Solver·Collision Detection이 담당한다. https://help.autodesk.com/cloudhelp/2024/ENU/Inventor-API/files/AssemblyComponentDefinition.htm
- **틈새 검사**: 전용 틈새 검사 도구는 **미확인**이다.
- **질량 특성**: iProperties Physical 탭에서 질량·부피·표면적·무게중심·관성 모멘트를 계산한다. 자동 갱신이 아니라 Update를 눌러야 하며, 오래된 값은 N/A로 표시된다(저장 시 자동 업데이트 옵션 있음). 질량·부피 수동 오버라이드, 가상 컴포넌트, BOM 수량 오버라이드 반영을 지원한다. https://help.autodesk.com/view/INVNTOR/2013/ENU/caas.html?url=caas%2Fvhelp%2Fhelp-dev-autodesk-com%2Fv%2FInventor%2Fenu%2F2013%2FHelp%2F1310-Autodesk1310%2F1655-Assembli1655%2F1656-Build-as1656%2F1721-Physical1721%2F1723-Mass-pro1723.html
- **BOM·풍선**: 어셈블리 BOM과 도면 Parts List가 연동되고, BOM View(Structured/Parts Only 등)로 다단계/평탄화를 고른다. 도면에서 풍선(Balloon)이 항목 번호를 참조한다. 억제된 컴포넌트는 BOM/Parts List에 참여하지 않는다. https://help.autodesk.com/view/INVNTOR/2024/ENU?guid=GUID-B4BF053A-265D-45A3-9563-DEBCF1D6631B https://help.autodesk.com/cloudhelp/2026/ENU/Inventor-Help/files/GUID-94B779C0-6B2B-499A-A4F9-2E4BAB49712F.htm
- **분해 뷰·조립 애니메이션·도면 연동**: 분해와 애니메이션은 어셈블리가 아니라 별도 Presentation(.ipn) 파일에서 만든다. 자동 분해는 면 메이트 구속 방향을 이용하고, 이후 개별 Tweak으로 다듬는다. 단계별 조립 순서 애니메이션(가시성·카메라 변화 포함)을 영상 파일로 저장할 수 있고, 프레젠테이션 뷰를 도면에 넣어 풍선을 단다. 프레젠테이션은 구속을 자동 분해 외 목적으로 인식하지 않는다. https://help.autodesk.com/cloudhelp/2026/ENU/Inventor-Help/files/GUID-2569BBA6-816B-4656-9AC9-ABB9E1DC43C0.htm https://help.autodesk.com/cloudhelp/2026/ENU/Inventor-Help/files/GUID-94B779C0-6B2B-499A-A4F9-2E4BAB49712F.htm

### 2.5 모션

- **기구 확인(경량)**: 구속 구동(Drive Constraint)으로 범위·단계·반복을 지정해 운동을 재생하고 충돌 지점을 찾는다. Positional Representation으로 자세를 저장해 도면 오버레이 뷰로 비교한다. https://help.autodesk.com/view/INVNTOR/2012/ENU/caas.html?url=caas%2Fvhelp%2Fhelp-dev-autodesk-com%2Fv%2FInventor%2Fenu%2F2012%2FHelp%2F0073-Autodesk73%2F0460-Assembli460%2F0461-Build-as461%2F0494-Constrai494%2F0499-Componen499.html https://help.autodesk.com/view/INVNTOR/2024/ENU?guid=GUID-B4BF053A-265D-45A3-9563-DEBCF1D6631B
- **동역학(Dynamic Simulation)**: 별도 환경에서 메이트/Insert 구속을 표준 조인트로 자동 변환하고, 중력·마찰·댐핑·강성·외부 힘/모멘트·스프링을 정의해 위치·속도·가속도·반력·토크를 시간 함수로 계산한다. 2D 접촉 조인트, 구름/미끄럼 등 고급 조인트가 있고, 결과 하중을 응력 해석으로 넘길 수 있다. 조인트 한계는 탄성 경계(강성·댐핑)로 모델링된다. https://help.autodesk.com/cloudhelp/2015/ENU/Inventor-Help/files/GUID-0540FCFE-D9C2-456A-8256-6D014C65CC54.htm http://help.autodesk.com/cloudhelp/2019/ENU/Inventor-Help/files/GUID-91C22CA7-853E-440D-A752-B532A8E4CF37.htm https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=GUID-DCAAE740-D53A-40B5-993B-A732F466B1EC

### 2.6 배울 UX 패턴 / 따라 하면 안 되는 복잡도

- 배울 것: (1) 과구속 시 "최소 충돌 집합"만 추려 보여주고 그 자리에서 끊어보며 시험하는 Conflict Analysis. (2) ALT+드래그 자동 구속과 Assemble의 유효 종류 자동 필터. (3) Joint Automatic 추론(원점 형태→종류). (4) Contact Solver 물리 드래그와 구속 구동+충돌 정지. (5) Express mode처럼 "그래픽만 먼저, 필요하면 Full" 단계 로딩. (6) Bolted Connection처럼 패스너 스택+구멍을 한 번에 만드는 생성기. 근거는 위 각 절 URL 참조.
- 따라 하면 안 되는 것: (1) Constraint와 Joint 이중 체계 공존 — 같은 일을 두 언어로 하게 되어 학습·유지 비용이 크다. (2) Model States / iPart·iAssembly / View·Positional 표현 / (구)LOD가 겹치는 구성 층 — 공식 비교표가 필요할 정도다. https://help.autodesk.com/view/INVNTOR/2024/ENU?guid=GUID-B4BF053A-265D-45A3-9563-DEBCF1D6631B (3) 분해·애니메이션을 별도 파일(.ipn)로 분리해 어셈블리와의 동기화 부담을 만드는 구조. https://help.autodesk.com/cloudhelp/2026/ENU/Inventor-Help/files/GUID-2569BBA6-816B-4656-9AC9-ABB9E1DC43C0.htm (4) 질량 특성이 자동 갱신되지 않아 N/A가 되는 수동 Update 모델. (5) 중복 분석을 옵션 토글 뒤에 숨겨 성능과 진단을 맞바꾸는 구조.

---

## 3. 두 제품 대조 요약

| 축 | Onshape | Inventor |
|---|---|---|
| 문서 모델 | 문서+탭, 같은 문서 즉시 전파 / 다른 문서 버전 고정 | 파일 분리(.ipt/.iam/.ipn/.idw), 링크 참조 |
| 메이트 모델 | 커넥터 쌍 + 운동 종류 1개 (9종) + Relation 4종 | 기하 구속(쌓기) + Joint(6종) 이중 체계 |
| 하위 어셈블리 기본 | flexible (잠금으로 rigid화) | rigid (Flexible 설정 시 움직임) |
| 구성 | 입력별 작은 표 (List/Checkbox/변수) | Model States + iPart/iAssembly + 표현 2종 |
| 경량화 | 버전 참조·rigid 잠금·억제 구성·컬링·테셀레이션 | Express·Substitute·Simplify·억제 |
| 자동 배치 | Snap mode, Replicate | ALT+드래그, iMate, Bolted Connection |
| 충돌/접촉 드래그 | 미확인 | Contact Solver, 충돌 감지 구동 |
| 과구속 진단 | 공식 문서 미확인 | 최소 충돌 집합 분석 + Design Doctor |
| 분해/애니메이션 | 어셈블리 내 Exploded view + Named position | 별도 Presentation 파일 |
| 힘·토크 | 구조 해석(Simulation) | 동역학(Dynamic Simulation) |

## 4. 미확인 항목

- Onshape: 인스턴스별 남은 DOF 수치 상시 표시 UI, 과구속 전용 진단 UI, 드래그 중 충돌/접촉 물리, 전용 틈새 검사, 단계별 조립 애니메이션 전용 기능, 동역학 모션 스터디.
- Inventor: Symmetry 구속의 현행 버전 존재, DOF 분석 다이얼로그의 현행 공식 문서, 간섭 검사 UI 절차의 현행 공식 문서, 전용 틈새 검사, AutoDrop의 현행 도움말 근거.

---

## 5. Siemens NX (2026-12-16 추가 조사)

접근 날짜: 2026-12-16. 공식 Siemens 문서(docs.sw.siemens.com) 우선, 비공식 정리는 명시.

### 5.1 문서 모델

- **참조 전용 어셈블리(Master Model)**: 어셈블리 파일(.prt)이 자식 컴포넌트 파일을 복제하지 않고 참조만으로 묶는 구조로 정리된다(비공식 정리). https://whole-spec.com/en/cad-tips/nx/assembly-wave/
- **Reference Set(표현 선택)**: 파트/하위 어셈블리 안에 이름 붙은 객체 집합(지오메트리·데이텀·좌표계·패턴·하위 컴포넌트)을 정의해 상위 어셈블리에서 어떤 표현으로 보일지 제어한다. 자동(Empty/Entire Part/Model 등)과 사용자 정의가 있고, 단순화 지오메트리로 대체 표시하는 것이 주 용도 중 하나다. 어떤 Reference Set이든 경량(lightweight) 표현으로 로딩할 수 있다. https://docs.sw.siemens.com/documentation/external/PL20241101461013487/en-US/nx_help/assemblies/akb1734552139612/reference_sets_ov.html
- **Arrangement(배치 상태)**: 한 어셈블리 안에 컴포넌트 억제/해제·위치를 담는 맥락을 여러 개 둔다. 구속을 Arrangement별로 특정(arrangement-specific)하게 만들면 억제 상태와 값을 Arrangement마다 달리할 수 있고, 현재 세션에서 쓰지 않는 Arrangement는 솔브를 미뤄 뒀다가 필요할 때 푼다(postponed solve). Isolated Arrangement는 격리된 위치 오버라이드를 지원한다. https://docs.sw.siemens.com/documentation/external/PL20250429951538534/en-US/custom_api/nxopen_net/a37798.html https://docs.sw.siemens.com/documentation/external/PL20240507114647081/en-US/custom_api/nxopen_python_ref/a65365.html
- **WAVE 링크 / Interpart Expression(외부 참조의 명시적 객체화)**: WAVE Geometry Linker는 다른 컴포넌트의 지오메트리(면·바디·스케치·데이텀 등)를 작업 파트로 연관 복사하고, 원본이 바뀌면 따라 갱신된다. 수치 파라미터는 Interpart Expression으로 따로 링크한다. 링크 관계는 Relations Browser/WaveQuery로 그래프 조회가 가능하고, Relinker로 깨진 링크를 새 원본에 다시 연결하거나 끊을 수 있다. 즉 외부 참조가 "숨은 의존"이 아니라 조회·수리 가능한 1급 객체다. https://whole-spec.com/en/cad-tips/nx/assembly-wave/ (비공식 정리) https://docs.sw.siemens.com/documentation/external/PL20241101461013487/en-US/custom_api/nxopen_net/a37640.html https://docs.sw.siemens.com/documentation/external/PL20231101866122454/en-US/custom_api/nxopen_net/a36752.html
- **Flexible Component**: 같은 컴포넌트 파일이 어셈블리마다 다른 위치·구속 값을 가질 수 있게 하는 기능으로 정리된다(예: 스프링 자유 길이 vs 압축 길이, 비공식 정리). Inventor/SolidWorks의 flexible 하위 어셈블리(내부 DOF 해제)와는 다른 개념이므로 혼동 주의. https://whole-spec.com/en/cad-tips/nx/assembly-wave/
- **구성(configuration)·설계 테이블·대체 부품**: Teamcenter 연동 구성 관리의 세부, 설계 테이블 상당 기능은 이번 조사에서 공식 문서로 **미확인**.

### 5.2 메이트/조인트 체계 — Assembly Constraint + 조인트형 구속 공존

- **구속 종류 전체 목록(공식 API 열거 기준)**: Touch, Concentric, Fix, Distance, Parallel, Perpendicular, Center(1-2/2-2), Angle, Fit, Bond, OrientAngle, AlignLock에 더해 조인트형인 Hinge, Slider, Cylindrical, Ball, Screw, Gear, RackPinion, Cable, 그리고 패턴형(Linear/Circular/Linear2d/Radiant Pattern)까지 하나의 Constraint 타입 열거에 들어 있다. 거리/각도 구속과 모든 조인트형은 식(expression)으로 값을 구동할 수 있다. https://docs.sw.siemens.com/documentation/external/PL20241101461013487/en-US/custom_api/nxopen_net/a70372.html
- **Bond**: 여러 컴포넌트를 한 강체 그룹으로 묶어 함께 움직이게 한다(Onshape Group 상당, 비공식 정리). https://whole-spec.com/en/cad-tips/nx/assembly-wave/
- **솔버 상태 분류가 API로 노출됨**: SolverStatus 열거에 Solved / OverConstrained / NotConsistentDims / NotConsistentOther / BetweenFixed / CannotSolve / Suppressed / OutOfDate / UnloadedGeometry / ConflictingWithWave / InconsistentLimits / BeyondLimits / Delayed 등이 구분돼 있다. 특히 "WAVE 링크와 충돌"과 "한계 초과"가 일반 솔브 실패와 분리된 상태라는 점이 특징이다. https://docs.sw.siemens.com/documentation/external/PL20241101461013487/en-US/custom_api/nxopen_net/a70372.html
- **구속 기억(Remember on Component)**: 구속을 참조 컴포넌트의 프로토타입 파트에 기억시켜 같은 파트의 다른 인스턴스에서 재사용할 수 있다(Inventor iMate, SolidWorks Mate References 상당). https://docs.sw.siemens.com/documentation/external/PL20231101866122454/en-US/custom_api/open_java_ref/nxopen/positioning/ComponentConstraint.html
- **자유도 표시·과구속 진단 UX·드래그/충돌/물리 드래그**: Constraint Navigator의 상태 아이콘(Fully/Under/Over/Conflicting)은 비공식 정리에서만 확인됐고, 공식 문서 기준의 DOF 수치 표시·최소 충돌 집합 진단·충돌 드래그는 **미확인**. https://whole-spec.com/en/cad-tips/nx/assembly-wave/

### 5.3 배치 UX

- **삽입 흐름**: Add Component에서 Absolute Origin(원점 자동 배치)/By Constraint(구속하며 배치)/Move(드래그 배치) 중 위치 결정 방식을 고르고, 로딩할 Reference Set을 함께 정한다(비공식 정리). https://whole-spec.com/en/cad-tips/nx/assembly-wave/
- **패턴**: Linear/Circular Array 외에 Reference Pattern — 기존 피처 패턴(예: 볼트 구멍 패턴)을 따라 컴포넌트를 자동 복제해 구멍 변경을 따라간다. 패스너 대량 배치의 핵심 패턴이다(비공식 정리). https://whole-spec.com/en/cad-tips/nx/assembly-wave/
- **자동 메이트(스마트 메이트 상당)·패스너 자동 배치 전용 생성기**: 공식 문서에서 **미확인**.

### 5.4 검사·제조

- **간섭+틈새 통합 검사(Assembly Clearance)**: 간섭을 Soft(틈새 구역 이하로 가까움, 닿지 않아도 보고)/Touching(접촉)/Hard(교차)/Containment(완전 포함) 4종으로 분류한다. 검사 정의는 Clearance Set으로 파일에 저장되고, 쌍 선택·예외(같은 하위 어셈블리 내부 제외 등)·틈새 기준을 객체/쌍/전체 단위로 정할 수 있다. 결과는 상태 워크플로(미결정/해결됨/무관/대기)를 가지며, 침투 깊이 계산과 간섭 지오메트리 생성이 가능하다. 브라우저를 열어 둔 채 모델을 고치고 재검사할 수 있다. https://docs.sw.siemens.com/documentation/external/PL20241101461013487/en-US/nx_help/assemblies/kxj1734552219532/qlx1734552219634/anly_asmclr_co.html https://docs.sw.siemens.com/documentation/external/PL20231101866122454/en-US/custom_api/nxopen_net/a36484.html
- **질량 특성·BOM/부품 목록·분해 뷰·조립 애니메이션·도면 연동**: 이번 조사에서 공식 문서로 **미확인**(Arrangement를 도면 뷰에서 선택할 수 있다는 비공식 정리만 확인). https://whole-spec.com/en/cad-tips/nx/assembly-wave/

### 5.5 모션

- **Motion Simulation 별도 층**: 어셈블리 구속과 별도로 Motion 조인트·Joint Driver·마찰·부싱·범프스톱 등을 정의하는 동역학 층이 API로 존재한다(NXOpen.Motion). 어셈블리 구속에서 모션 조인트로 자동 변환되는지는 **미확인**. https://docs.sw.siemens.com/documentation/external/PL20250429951538534/en-US/custom_api/nxopen_net/a33489.html

### 5.6 배울 UX 패턴 / 따라 하면 안 되는 복잡도

- 배울 것: (1) 외부 참조(WAVE/Interpart)를 조회·수리 가능한 1급 링크 객체로 만드는 것 — 참조 안정성 문제의 정면 해법. (2) 솔버 실패를 원인별 상태로 분류해 노출(과구속/치수 불일치/링크 충돌/한계 초과/미로딩 지오메트리). (3) 간섭 검사를 일회성 명령이 아니라 저장되는 Clearance Set + 상태 워크플로로 운영하는 것, Soft(틈새)까지 한 검사에 포함. (4) Reference Set으로 "같은 파트, 다른 표현"을 인스턴스 단위 선택으로 푸는 경량화. (5) Arrangement별 구속 값/억제로 포즈와 구성을 한 메커니즘으로 통합하고, 안 쓰는 상태는 솔브를 미루는 성능 설계. (6) Reference Pattern으로 패스너가 구멍 패턴을 따라가게 하는 것. 근거는 위 각 절 URL 참조.
- 따라 하면 안 되는 것: (1) 구속·조인트·패턴·케이블까지 한 타입 열거에 몰아넣은 거대 단일 체계의 학습 비용. (2) Reference Set·Arrangement·Flexible Component·Layer·Component Group 등 표시/상태 층이 여럿 겹치는 구조 — 강력하지만 "지금 보이는 상태가 어느 층 때문인지" 추적이 어렵다. (3) WAVE 링크 방향 관리(순환 참조 방지)를 사용자 규율에 맡기는 부분. 근거: 위 5.1·5.2 및 비공식 정리 https://whole-spec.com/en/cad-tips/nx/assembly-wave/

### 5.7 미확인 항목

- NX: 구성/설계 테이블/대체 부품의 공식 문서, DOF 수치 표시와 과구속 진단 UI의 공식 근거, 충돌·물리 드래그, 자동 메이트, 질량/BOM/분해/도면 연동, 어셈블리 구속→모션 조인트 변환. Creo·CATIA는 여전히 미조사.

---

## 6. PTC Creo (2026-12-16 추가 조사)

접근 날짜: 2026-12-16. PTC 공식 Help(support.ptc.com) 위주. 상세 원본: `_parts/creo.md`.

### 6.1 문서 모델

- **파일 분리**: 파트 `.prt` / 어셈블리 `.asm` / 도면 `.drw`. 어셈블리는 파트 형상을 소유하지 않고 참조·배치 지시를 담는다. 멀티바디 파트에서 바디별 파트를 파생시켜 어셈블리를 만드는 톱다운 경로도 있다. https://support.ptc.com/help/creo/creo_pma/r13/usascii/assembly/asm/deriving_an_assembly_from_a_multibody_part.html
- **Skeleton 모델이 제도화됨**: 설계·운동 의도를 초기에 고정하는 모델로, 트리 맨 앞·최우선 재생성, BOM/질량 기본 제외, 전용 아이콘. standard/motion skeleton 2종, 스켈레톤 자체 family table 가능. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Skeleton_Models.html
- **외부 참조 채널링**: Copy/Publish Geometry로 기준 형상을 연관 전파한다. 그룹별 하위 스켈레톤이 최상위 스켈레톤을 복사해 최상위 접근 없이 작업하는 운용이 공식 대표 패턴. 참조 범위를 설정으로 강제할 수 있다 — `default_ext_ref_scope`(all/none/skeleton_model/subassemblies), `default_geom_scope`(Publish Geometry만 참조 허용). Reference Viewer·순환 참조 조사가 1급 기능. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Copy_and_Publish_Geom_Feat.html https://support.ptc.com/help/creo/creo_pma/r11.0/usascii/assembly/asm/Configuration_Options_for_Assembly.html
- **인컨텍스트 편집**: 컴포넌트 Activate 시 비활성 컴포넌트가 회색·투명 처리되어 편집 범위와 맥락을 동시에 보여준다. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Activating_a_Component_in_an_Assembly.html
- **Flexible 컴포넌트**: 같은 부품 이름으로 인스턴스마다 치수·파라미터·재질·suppress 상태를 달리할 수 있다(스프링 압축 상태 등). 단 운동을 잠가 드래그 시 제외해야 한다. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Flexible_Components.html
- **구성**: Family Table(컴포넌트 자체를 항목으로, 셀 값 Y/N/*/교체 멤버), 복수 constraint set 전환을 `PTC_CONSTRAINT_SET` 파라미터·Family Table로 구동, Configurable Product/Module 별도 체계. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Assembly_Family_Tables.html
- **대체 부품(Interchange)**: Family Table 밖의 서로 다른 모델 간 교체를 참조 태그 계약으로 제도화. simplify 대체(질량 지정 가능한 자리표시자)까지 같은 환경. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Interchange_Assemblies.html
- **경량 로딩**: Simplified Representation 현행 타입 Master/Automatic/User Defined/Default Envelope/Exclude. Automatic은 최소 데이터만 검색하고 작업에 필요한 만큼 on-demand로 추가 검색한다. 레거시 Geometry/Graphics/Light Graphics/Boundary Box/Symbolic이 공존. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/Types_of_Simplified_Representations.html

### 6.2 구속/조인트 체계 — 이원화와 상호 변환

- **Placement constraint(고정 배치용) 전체 목록**: Distance, Angle Offset, Parallel, Coincident, Normal, Coplanar, Centered, Tangent, Fix, Default, Oriented, Automatic. Mate/Align은 설정 시 Coincident에 붙는 라벨, Insert는 snap 매칭 타입으로만 잔존. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Using_Placement_Constraints.html
- **Connection(운동용 predefined set) 전체 목록**: Rigid, Pin(회전1), Slider(이동1), Cylinder(이동+회전2), Planar(3), Ball(회전3), Weld, Bearing(4), General, 6DOF, Gimbal, Slot(4). 같은 배치 UI 안에서 user-defined set과 상호 변환된다. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Predefined_Constraint_Sets.html
- **DOF 표시**: 배치 상태 4종(No/Not fully/Fully/Incomplete)만 공식 확인. 숫자 DOF 상시 표시는 **미확인**.
- **과구속 진단**: 상태 문자열 수준만 공식 확인. 원인 구속 지목·최소 충돌 집합 진단 UX는 **미확인**.
- **드래그**: 허용 운동 범위 안에서 끌고, Snapshot으로 구성(잠금·비활성 connection 포함)을 저장해 도면 분해 뷰로 승격 가능. 충돌 감지는 정지/연속 표시 선택. https://support.ptc.com/help/creo/creo_pma/r9.0/usascii/assembly/asm/About_Dragging_and_taking_Snapshots.html https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Collision_Detection_Settings.html

### 6.3 배치 UX

- **Proximity snapping**: 대략 끌면 제안 배치가 하이라이트되고 놓으면 구속 성립, 범위 밖으로 끌면 거부. 참조 타입 매칭표로 예측 가능하게 정의됨. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Assembling_Comps_Proximity_Snapping.html
- **Reference pattern 연쇄**: 구멍 패턴 → 볼트 패턴 → 너트 패턴처럼 패턴이 패턴을 참조해 수량 변경이 자동 전파. https://support.ptc.com/help/creo/creo_pma/r9.0/usascii/assembly/asm/Assembling_Components_to_a_Reference_Pattern.html
- **Repeat**: 가변 참조만 바꿔 같은 컴포넌트 반복 배치. **Intelligent Fastener(IFX)**: 카탈로그·와셔·너트·카운터보어까지 정의해 구멍까지 생성(일부 유료). https://support.ptc.com/help/creo/creo_pma/r7.0/usascii/assembly/intelligent_fastener/About_the_Define_Screw_Connection_Dialog_Box.html
- **미완성 상태 공식 허용**: Packaged(부분 구속)/Unplaced 컴포넌트로 레이아웃 작업을 막지 않되 상태로 구분.
- **Component Interface**: 라이브러리 부품에 배치 인터페이스를 내장해 snap/auto-place.

### 6.4 검사·제조

- 간섭 도구: Global Interference, Volume Interference, Global Clearance, Pairs Clearance. 결과 표시 세부 UX는 **미확인**. https://support.ptc.com/help/creo/creo_pma/r11.0/usascii/assembly/asm/To_Check_Clearance.html
- BOM/질량은 Master Representation 기준 — 경량 상태에서는 부정확할 수 있어 로딩 상태를 의식해야 한다. 비기하 항목은 bulk item. 스켈레톤은 BOM/질량 제외. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Using_an_Assemb_Bill_of_Mater_BOM_.html
- 분해 뷰는 비파괴(외관 전용), 복수 상태 저장, 순서 애니메이션, 도면 뷰별 상태 분리. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Exploded_Views.html

### 6.5 모션

- Predefined connection이 곧 메커니즘 조인트. Motion axis마다 zero position, regeneration value, 한계·마찰·반발 설정. 한계값을 드래그 핸들 현재 위치에서 캡처 가능. 단 Assembly 모드에서는 한계 충돌이 안 보여 Mechanism Design으로 넘어가야 한다는 공식 경고가 있다. https://support.ptc.com/help/creo/creo_plus/usascii/assembly/asm/About_Motion_Axes_in_Predef_Const_Sets.html
- Cam-follower/gear pair/servo motor/spring/damper 존재. 동역학은 Mechanism Dynamics 옵션(유료) — 중력·마찰·반력·토크, 구조 해석 하중 전이. https://www.ptc.com/en/store/products/creo/creo-mechanism-dynamics-option-extension

### 6.6 배울 패턴 / 따라 하면 안 되는 복잡도

- 배울 것: skeleton-first 톱다운과 참조 채널링, Publish/Copy 인터페이스 계약, 구속↔조인트 상호 변환, reference pattern 연쇄, proximity snapping, 미완성 상태 허용, 배치 상태 대시보드, 비파괴 분해, 한계값 현재 위치 캡처.
- 따라 하면 안 되는 것: 설정 옵션 의존 거동(같은 조작 결과가 설치마다 다름), 구성 체계 중첩(Family Table/flexible/interchange/simplified rep/configurable product), 레거시 representation 공존, Assembly/Mechanism 이원 편집, BOM의 세션 의존성, 라이선스 경계 불투명.

### 6.7 미확인 항목

- 숫자 DOF 상시 표시, 과구속 원인 지목 진단 UX, gear pair/cam 정의 절차 세부, 간섭 결과 표시 UX, Predictive Placement 세부, embedded component 세부. 상세는 `_parts/creo.md` 8절.

---

## 7. Dassault CATIA (2026-12-16 추가 조사)

접근 날짜: 2026-12-16. 공식 임베드 문서(dshelp-embed.3ds.com 2025x) 위주, V5 세부는 공식 문서 미러/2차 자료 보완·표기. 상세 원본: `_parts/catia.md`.

### 7.1 문서 모델 — 두 세대가 다르다

- **V5**: CATPart/CATProduct 분리, 개별 constraint, DMU(디지털 목업) 분리 구조.
- **3DEXPERIENCE**: 타입을 가진 **Engineering Connection**(Revolute/Cylindrical/Prismatic/Spherical/Universal/Rigid/Fix) 객체가 상대 위치와 DOF를 소유하며 그대로 기구 joint로 재사용된다. POWER'BY 혼용 시 두 구속 체계가 서로 보이지 않고 업데이트·DOF가 따로 논다는 공식 주의가 있다.
- **참조 안정성 = publication 이름 계약**: skeleton+publication 탑다운, 부품 대체 시 구속 재연결 모두 토폴로지가 아닌 사람이 붙인 publication 이름에 의존한다.
- **경량**: CGR Visualization/Design 이원 모드, 선택 시 승격(promote). 인스턴스 단위 flexible sub-assembly.
- 구성 테이블 사양, 대형 어셈블리 정량 상한, skeleton 전용 기능 존재 여부는 **미확인**.

### 7.2 구속/조인트 체계

- **V5 constraint 7종**: coincidence, contact, offset, angle, fix, fix together, quick constraint. 접선 전용 구속은 **미확인**.
- **DMU Kinematics joint 16종**: revolute, prismatic, cylindrical, spherical, planar, rigid, point curve, roll curve, slide curve, gear, rack, screw, universal, CV 등.
- **진단 분절**: 과구속은 수동 업데이트 전까지 숨고, Analyze > Constraints는 과구속을 보여주지 않으며, DOF 분석은 패턴·contextual·flexible을 제외한다. 검증 깊이와 진단 분절이 양면.
- **드래그**: Stop Manipulation on Clash, Smart Move, Quick Constraint.

### 7.3 배치·검사·제조·모션

- Clash detection clearance/contact/clash 3등급 + 침투 깊이 정렬. DMU Fitting shuttle/track 조립경로 시뮬레이션. Sectioning, measure, BOM, exploded view.
- Fastener 자동 배치, 도면 balloon 자동 부여는 **미확인**.

### 7.4 배울 패턴 / 따라 하면 안 되는 복잡도

- 배울 것: Engineering Connection(관계 객체가 DOF 소유, 기구 joint 재사용), publication 이름 계약, Visualization/Design 이원 모드와 선택 시 승격, 인스턴스 단위 flexible, clash 3등급+침투 깊이, 조립경로(shuttle/track) 시뮬레이션, Stop Manipulation on Clash.
- 따라 하면 안 되는 것: 두 세대 구속 체계 혼용 시 상호 비가시, 진단 범위가 도구마다 쪼개진 구조, 과구속이 업데이트 전까지 숨는 거동.

### 7.5 미확인 항목

- help.3ds.com 본문 직접 확인 불가로 공식 임베드 문서 대체. skeleton 전용 기능, 외부 링크 상태 전이, 구성 테이블 사양, 대형 어셈블리 상한, 접선 구속, 솔버 사양, fastener 자동 배치, balloon 자동 부여, V5 조인트 한계/law UI, 3DEXPERIENCE flexible 대응. 상세는 `_parts/catia.md` 8절.

---

## 8. SolidWorks·Onshape 미확인 보완 (2026-12-16)

상세 원본: `_parts/sw-onshape-unknowns.md`.

- **SolidWorks 메이트 전체 목록 — 해소**: 공식 범주 페이지 3종 확보(Standard 2024, Advanced 2025, Mechanical 2025, help.solidworks.com; 직접 열면 JS 셸이라 검색 인덱스의 공식 본문으로 확인, 2027판 동일 문구). Standard 8종(Angle, Coincident, Concentric, Distance, Lock, Parallel, Perpendicular, Tangent), Advanced 6항목(Limit, Linear/Linear Coupler, Path, Profile Center, Symmetry, Width), Mechanical 7종(Cam-Follower, Gear, Hinge, Rack and Pinion, Screw, Slot, Universal Joint). 기존 1.2절과 추가/삭제 없음, 표기 차이 3건(Symmetric↔symmetry, Cam↔cam-follower, Limit 묶음 방식)만 있다.
- **Onshape DOF 표시 — 부분 해소**: 수치 표시는 공식 미확인. Instances list에 "자유도 있음" 아이콘(고정/완전강체와 구분)이 공식 확인됨 — 유무만 표시. 메이트별 DOF 값은 Named Positions 표에서 수치 편집 가능.
- **Onshape 과구속 진단 — 부분 해소**: 표시 체계는 공식 해소(빨간 오류 아이콘+펼치기+호버 메시지, `:mate :errors` 필터, Show Mates Mode H키·J키). 공식 헬프에 "overdefined" 페이지 자체가 없고, 오류 문구와 빨간 메이트 거동은 비공식·포럼 출처로만 확인. MateXpert식 원인 그룹 좁히기는 **미확인** 유지.
- **Onshape 드래그 충돌 — 미해소**: 간섭 검사는 별도 분석 도구, 범위 제한은 메이트 한계로 하는 것이 공식 확인. 충돌 감지 유무는 **미확인** 유지.

## 9. Fusion 미확인 해소 (2026-12-16 추가 조사)

§4의 Fusion 미확인 6건을 공식 헬프·지원 문서로 재확인했다(전부 접근 2026-12-16).

- **flexible 토글 — 해소(개념 자체가 반대)**: Fusion은 기본값이 flexible이다. 공식 헬프: "By default, components in assemblies are flexible in Fusion… Each instance of a component is flexible, independent of other instances." 하위 어셈블리를 한 덩어리로 만들려면 **Rigid Group**(Assemble > Rigid Group, 복수 부품 상대 위치 일괄 잠금, Include Child Components 옵션, 타임라인 피처로 편집 가능)을 인스턴스마다 따로 건다. SolidWorks/Inventor식 flexible 토글이 없는 대신 "기본 해제 + 명시적 일괄 강체화" 모델이다. 출처: https://help.autodesk.com/view/fusion360/ENU?guid=ASM-RIGID-GROUP , https://help.autodesk.com/view/fusion360/ENU?guid=ASM-CREATE-RIGID-GROUP
- **경량 로딩 모드 — 부분 해소(전용 모드 미확인)**: SolidWorks Lightweight/Onshape 경량 상당의 전용 로딩 모드는 공식 문서에서 확인 못 했다. 대신 공식 성능 가이드는 외부 컴포넌트(참조 삽입), Derive로 단순화본 링크, 숨기기, 접촉 세트 끄기, 타임라인 축소를 권고하고, 부품 약 5000개 이상을 성능 저하 원인으로 든다. 즉 경량은 "모드"가 아니라 구조 습관으로 해결하는 설계다. 출처: https://help.autodesk.com/view/fusion360/ENU?caas=caas%2Fsfdcarticles%2Fsfdcarticles%2FPerformance-issues-when-working-with-large-assemblies-in-Fusion-360-and-HSM.html
- **설계 테이블 — 해소(내부 표 있음, 외부 Excel 왕복 없음)**: Configuration Table이 구성×측면(사용자/피처 파라미터, 억제, 가시성, 재질, 외관, 규칙, 품번/설명) 표를 제공하고 조인트 스냅·Flip·억제도 구성 가능하다. 단 구성 표의 Excel/CSV 가져오기·내보내기는 공식 포럼 답변 기준 미지원(조사 중이라고만 답변, 2025년 글에서도 미지원 재확인). 파라미터 단위 CSV는 Change Parameters 가져오기/내보내기와 Parameter I/O 애드인으로 가능하다. 출처: https://help.autodesk.com/cloudhelp/ENU/Fusion-Configurations/files/CFG-CONFIGURATIONS.htm , https://help.autodesk.com/view/fusion360/ENU?guid=CFG-CONFIGURABLE-ASPECTS , https://forums.autodesk.com/t5/fusion-support-forum/configuration-table-import-export/td-p/13301625
- **과구속 진단 도구 — 해소(전용 도구 없음, 생성 시점 경고+타임라인)**: MateXpert식 전용 진단은 확인 못 했다. 대신 (i) 조인트 생성 시점에 "selected joint type will result in conflict" 경고, (ii) 충돌 시 해당 조인트 시스템 전체가 동결되고 루프를 닫은 조인트가 충돌로 표시, (iii) 타임라인을 첫 충돌 피처 직전으로 되돌려 원인을 좁히는 것이 공식/개발자 권고 흐름이다. 반례도 확인: 상류 조인트의 Rest 값이 원인인데 하류 Rigid 조인트에 오류가 귀속되는 사례가 포럼에 보고됐다(오류 귀속 정확성이 기준선 항목이 될 근거). 출처: https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/Warning-Selected-Joint-Type-Will-Result-In-Conflict-when-creating-joint-in-Fusion-360.html , https://forums.autodesk.com/t5/fusion-design-validate-document/joints-seem-to-be-a-challenge-for-fusion-360-ultimate/m-p/5436252 , https://forums.autodesk.com/t5/fusion-support-forum/bug-report-misleading-quot-cannot-resolve-component-positions/td-p/14259577
- **틈새 검사 — 해소(전용 도구 없음)**: Inspect 도구 목록에 틈새 전용 검사는 없고, Measure의 최소 거리(두 선택 간 최단 거리)로 대체한다. 간섭 검사는 Inspect > Interference로 존재하며 겹침 부피 그룹 보고, Include Coincident Faces(일치면 탐지), Direct 모드/Simplify 작업공간에서는 Target(Cut)/Tool(Keep) 지정 자동 제거까지 지원한다. 출처: https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-INSPECT-TOOLS.htm , https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-INTERFERENCE.htm , https://help.autodesk.com/view/fusion360/ENU?guid=SLD-MEASURE
- **드래그 자동 메이트(SmartMates 상당) — 부분 해소**: 드래그 중 자동 메이트 제안은 확인 못 했다. 대신 Joint 명령의 스냅 포인트(정점·원 중심·모서리 중점·면 중심) 추론으로 조인트 원점을 즉석 생성하고 두 스냅을 맞추면 부품이 이동·정렬된다. 기본 조인트는 Rigid(전 DOF 잠금)이라 "스냅 2클릭 = 완전 고정"이 기본 흐름이다. 출처: https://www.autodesk.com/products/fusion-360/blog/joints-constraints-autodesk-fusion/

배울 패턴: 기본 flexible + Rigid Group 일괄 강체화(토글 상태 혼란 제거), 생성 시점 충돌 경고, 일치면 탐지를 포함한 간섭 검사. 따라 하면 안 되는 것: 구성 표 외부 왕복 부재, 오류 귀속이 실제 원인과 어긋나는 진단, 경량을 사용자 습관에만 맡기는 성능 설계.

---

## 10. Inventor 미확인 해소 (2026-12-16 추가 조사)

§4의 Inventor 미확인 5건(Symmetry 현행 존재, DOF 분석 다이얼로그, 간섭 검사 절차, 전용 틈새 검사, AutoDrop)을 공식 헬프·지원 문서로 재확인했다(전부 접근 2026-12-16). 과구속 진단도 함께 확인했다.

- **Symmetry 구속 — 해소(현행 존재)**: Assemble > Relationships > Constrain 다이얼로그의 Type에 Symmetry가 있고, 두 형상을 평면/평면 면에 대해 대칭 위치시킨다(선택 3개: 형상1·형상2·대칭 평면, Show Preview 지원). API 객체 `AssemblySymmetryConstraint`도 존재한다(2014 도입). 제약: 두 형상은 서로 다른 컴포넌트에서 와야 해, 단일 파트의 자기 대칭은 어셈블리 작업 평면을 우회로 써야 한다는 포럼 보고가 있다. 출처: https://help.autodesk.com/cloudhelp/2014/ENU/Inventor/files/GUID-237E701E-A16B-49D5-95C2-FB6528E41217.htm , https://help.autodesk.com/cloudhelp/2022/ENU/Inventor-API/files/AssemblySymmetryConstraint.htm , https://forums.autodesk.com/t5/inventor-forum/single-part-symmetric-assembly-constraint/td-p/7571921
- **DOF 표시·분석 — 해소(심볼 + 분석 다이얼로그 이중)**: (i) View > Visibility > Degrees of Freedom으로 남은 이동/회전 DOF 심볼을 표시한다. 상대 부품이 미구속이면 심볼에 큐브가 붙고 호버로 상대 부품을 하이라이트한다. (ii) Assemble > Productivity > Degree Of Freedom Analysis 다이얼로그가 활성 레벨 컴포넌트별 이동/회전 DOF 수를 표로 보여주고, Animate Freedom을 켜면 선택 컴포넌트가 남은 자유도 방향으로 움직여 보여준다(다이얼로그 절차는 2015 교재·블로그 기준, 현행 공식 헬프에서 다이얼로그 자체는 미확인 — 심볼 표시는 2026 헬프에서 확인). 출처: https://help.autodesk.com/cloudhelp/2014/ENU/Inventor/files/GUID-3BCBF614-CF92-4980-A965-80AEAFEF768E.htm , https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=GUID-CF4462AF-CEC6-4B8B-8F86-72D9AC9A3574
- **간섭 검사 — 해소(절차·보고 형식 확인)**: Inspect > Analyze Interference, Set #1/#2 두 집합 간 또는 한 집합 내부 검사, "Treat subassemblies as components"로 하위 내부 간섭 제외 가능. 보고는 간섭 솔리드 임시 표시 + 부피·무게중심 좌표 목록, 유형 필터(General/Threads·Matching Threads/Non-threaded Content Center/AnyCAD 참조), 항목 Ignore/Un-ignore, 더블클릭 시 해당 간섭으로 줌. API `AnalyzeInterference(Set1, Set2)`도 같은 집합 모델이다. 출처: https://help.autodesk.com/cloudhelp/2021/ENU/Inventor-Help/files/GUID-33B4E343-12DF-48F0-8E00-A72DDFDBA778.htm , https://help.autodesk.com/cloudhelp/2019/ENU/Inventor-Help/files/GUID-80DED0A6-AC65-4C7C-AD85-0144EE6DAB5B.htm , https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=AssemblyComponentDefinition_AnalyzeInterference
- **틈새 검사 — 해소(전용 도구 없음, 최소 거리 측정으로 대체)**: NX Clearance Set 같은 기준 거리 이하 쌍 일괄 보고는 확인 못 했다. 대신 Measure가 두 컴포넌트 선택 시 최소 거리(모서리/면/정점 기준)를 표시한다. 즉 틈새는 쌍 단위 수동 측정이지 세트 검사가 아니다. 출처: https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=GUID-1805AB8F-F782-4B24-A332-B4F2E10A3D00
- **AutoDrop — 해소(공식 헬프 존재, 크기 추론+자동 구속)**: Content Center 표준 부품(볼트·너트·와셔·클레비스 핀·베어링·서클립)을 대상 형상에 호버하면 패밀리 특성으로 배치와 크기를 자동 검사해 미리보기를 동적으로 갱신하고, 선택하면 맞는 크기를 삽입·메이트한다. 크기 불확실 시 그립 화살표로 길이 등 선택, 맞지 않으면 미리보기·툴팁이 빨갛게 표시. 패턴 구멍에는 Follow Pattern, 같은 형상 전체에는 Insert Multiple로 일괄 배치한다(후자는 포럼/2차 정리 기준). 출처: https://help.autodesk.com/cloudhelp/2015/ENU/Inventor-Help/files/GUID-7AE26F0F-4EFB-493C-82CE-D9A18BDA612A.htm , https://help.autodesk.com/cloudhelp/2016/ENU/Inventor-Help/files/GUID-97683B08-1AEC-4371-9199-F14C9A932A6C.htm
- **과구속·충돌 진단 — 추가 확인(최소 집합 진단 + opt-in 중복 분석의 함정)**: 구속 충돌 시 Constraint Conflict Analysis 다이얼로그가 충돌에 기여하는 최소 컴포넌트/구속 집합만 나열하고, 임시로 구속을 끊거나 grounded 상태를 바꿔 해법을 시험할 수 있다. Design Doctor는 sick 구속을 진단·치료 흐름으로 안내하고, Assemble > Relationships > Show Sick으로 sick 구속만 표시할 수 있다. 단 중복(redundant) 관계 분석은 Application Options에서 켜야 하는 opt-in이며, 꺼져 있으면 완전 구속 표시(검은 점·상태 아이콘)가 실제와 어긋난다는 포럼 보고가 반복된다 — 진단 정확도가 옵션 뒤에 숨은 반례다. 출처: https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/Sub-assembly-can-t-move-in-an-Inventor-assembly-after-model-changes.html , https://forums.autodesk.com/t5/inventor-forum/constraint-status-inventor-2022/td-p/10349334 , https://forums.autodesk.com/t5/inventor-forum/fully-constrained-part-but-no-black-dot/m-p/11992492

배울 패턴: DOF 심볼+표+애니메이션의 삼중 표시, 간섭 보고의 유형 필터·Ignore·줌 탐색, AutoDrop의 대상 형상 기반 크기 추론, 충돌 최소 집합 다이얼로그에서 임시 해제 시험. 따라 하면 안 되는 것: 중복 분석 opt-in으로 완전 구속 표시가 거짓이 되는 구조, 틈새 일괄 검사 부재, Symmetry의 서로 다른 컴포넌트 강제.

---

## 11. NX 미확인 해소 (2026-12-16 추가 조사)

§5.7의 NX 미확인(구성/설계 테이블/대체 부품, DOF 수치 표시·과구속 진단 UI, 충돌·물리 드래그, 질량/BOM/분해/도면)을 공식 Siemens 문서(docs.sw.siemens.com, 공식 커뮤니티 포함)로 재확인했다(전부 접근 2026-12-16). 자동 메이트·패스너 생성기와 어셈블리 구속→모션 조인트 변환은 이번에도 공식 근거를 찾지 못해 **미확인 유지**다.

- **구성 = 세 층으로 분산, 단일 설계 테이블이 아니다 — 해소**: (i) **Part Family**(설계 테이블 상당): 템플릿 파트의 스프레드시트가 멤버(변형)를 정의한다. 어셈블리에 템플릿을 넣으면 Choose Family Member 다이얼로그가 속성 기준(Criteria)으로 멤버를 필터링하고, 기준에 맞는 멤버가 아직 없으면 NX가 새 멤버를 만들어 넣는다. 식(expression) 기반 선택 규칙을 걸면 Part Family Update로 식 변화에 따라 멤버가 자동 교체된다. 단 중첩 패밀리(멤버 안에 또 패밀리 템플릿)는 업데이트 문제를 일으킬 수 있어 공식 주의가 있다. 멤버 파일은 템플릿 스프레드시트가 구동하는 읽기 전용 산출물이라는 것이 공식 커뮤니티 답변이다 — 즉 SolidWorks처럼 한 파일 안 구성이 아니라 "템플릿+생성된 멤버 파일" 모델이다. (ii) **Arrangement**(§5.1): 억제·위치·구속 값의 상태 층. (iii) Teamcenter 구성 관리 세부는 여전히 **미확인**. 어셈블리 자체를 패밀리로 만들어 컴포넌트 교체·억제를 표로 구동하는 운용은 공식 커뮤니티에서 확인되나, 억제는 식 구동 억제(Suppression by Expression) 열로 우회하는 것이 권장된다. 출처: https://docs.sw.siemens.com/documentation/external/PL20241101461013487/en-US/nx_help/assemblies/xvz1734552151987/uqc1734552153322/comp_add_family.html , https://community.sw.siemens.com/s/question/0D54O000061xPOASA2/edit-member-of-family-of-parts , https://community.sw.siemens.com/s/question/0D54O00006N8VSPSA3/how-to-change-the-configurations-of-an-assembly
- **대체 부품 — 해소(연관 대체 3모드)**: SubstituteComponent에 NonAssociative(삭제 후 추가)/SingleComponent(연관 대체 — 가능한 한 어셈블리 구속과 파트 간 링크를 보존)/All(같은 프로토타입의 전 인스턴스 일괄) 모드가 공식 API로 구분된다. ReplaceComponentBuilder는 MaintainRelationships(기본 켜짐), ReplaceAllOccurrences, 대체 파트의 Reference Set 유지/전체를 옵션으로 가진다. 즉 "대체 시 관계 유지 여부와 적용 범위(1개/전부)"가 명시 선택이다. 출처: https://docs.sw.siemens.com/documentation/external/PL20230425446868577/en-US/custom_api/nxopen_net/a35782.html , https://docs.sw.siemens.com/documentation/external/PL20231101866122454/en-US/custom_api/open_java_ref/nxopen/assemblies/ReplaceComponentBuilder.html
- **DOF 표시 — 해소(명령+API+상태 열, 수치 상시 표시는 아님)**: 공식 도움말 목차에 "Show Degrees of Freedom — 선택 컴포넌트의 자유도 표시" 명령이 있다. API `Component.GetDegreesOfFreedom()`은 회전점·회전축·이동 방향별 상태(Static/Free/Instantaneous 등)를 구조체로 반환하고, 상대 컴포넌트 집합을 고정으로 간주한 상대 DOF 조회도 있다. 중요한 함정: 미로딩 데이터를 참조하는 구속은 DOF 계산에서 무시돼 실제보다 DOF가 많게 나올 수 있다고 공식 문서가 명시한다. 일관성 없는 구속에서는 결과 자체가 Unknown이 된다. Assembly Navigator의 Position 열(빈칸=무구속, 반쪽=부분구속, 전체=완전구속, 지면 기호=절대 고정, 주황 표식=Arrangement 오버라이드)은 공식 커뮤니티(2025)에서 확인된다. 출처: https://docs.sw.siemens.com/en-US/doc/209349590/PL20190529153444898.assemblies/id668591 , https://docs.sw.siemens.com/documentation/external/PL20250429951538534/en-US/custom_api/nxopen_python_ref/a15307.html , https://docs.sw.siemens.com/documentation/external/PL20231101866122454/en-US/custom_api/nxopen_net/a32100.html , https://community.sw.siemens.com/s/question/0D5Vb00000bWOd2KAG/automatically-update-constraints-when-creating-a-subassembly
- **과구속 진단 — 해소(전용 진단 도구 없음, 중복 구속은 허용)**: 공식 커뮤니티의 Siemens 측 답변(2017) 기준, 과구속 전용 진단 도구는 없고 문제 구속이 빨갛게 표시되며 Constraint Navigator에서 구속을 하나씩 억제해 보며 원인을 좁히는 것이 절차다(생성 날짜 열로 구속 이력을 되짚는 팁 포함). 2025년 공식 커뮤니티 답변은 "NX는 중복 구속에 문제가 없다"고 명시한다 — 즉 중복(redundant)은 오류가 아니라 허용 상태이고, 완전구속 판정도 그 전제 위에 있다. Inventor의 최소 충돌 집합 다이얼로그·MateXpert식 그룹 좁히기와 정반대 철학이다: 솔버가 중복을 흡수하는 대신 원인 지목은 사용자 몫이다. 출처: https://community.sw.siemens.com/s/question/0D54O000061x2lFSAQ/overcostraint-in-sketch-and-assembly , https://community.sw.siemens.com/s/question/0D5Vb00000bWOd2KAG/automatically-update-constraints-when-creating-a-subassembly
- **충돌 드래그 — 해소(Move Component의 Stop Before Collision, 패싯 근사)**: Move Component에 충돌 감지 옵션이 있고 "Stop Before Collision"으로 충돌 직전에 멈춘다. 공식 커뮤니티 답변 기준 이는 패싯(테셀레이션) 기반 간이 감지라 간극 0까지 붙이는 정밀 접촉은 불가능하고, Facet/Solid 모드에서는 잠재 충돌 시 솔리드로 재확인한다. 정밀 판정은 Clearance Analysis(§5.4) 몫이라는 역할 분담이 명시된다. 동적 검사는 Assembly Sequencing이 담당한다: 공식 목차 기준 Sequence Navigator, Insert Motion, 분해 순서 생성·재생, 동적 틈새 검사(dynamic clearance checking), 컴포넌트 속성 기반 기본 시간·비용까지 포함한다. 시퀀스는 메이트를 따르거나 무시하고 재생할 수 있고, 모델 수정 후 재생해 충돌을 다시 볼 수 있다는 것이 공식 커뮤니티 설명이다. 출처: https://community.sw.siemens.com/s/question/0D54O00007QgqAzSAJ/how-to-minimize-the-gap-to-zero-with-collision-detect-in-move-component , https://docs.sw.siemens.com/en-US/doc/209349590/PL20190529153444898.assemblies/id668591 , https://community.sw.siemens.com/s/question/0D54O000061wvR7SAI/dynamic-clearance-analysis
- **질량·BOM·분해·도면 — 대체로 해소**: 질량은 MassPropertiesBuilder(선택 객체 무게 계산, 저장 시 어셈블리 무게 속성 갱신 표시)와 저장 옵션 GenerateWeightData로 관리되고, Visual Reporting 속성으로 컴포넌트별 질량·무게 상태(weight status)·질량 문제(mass issue)·질량 기준 Reference Set까지 조회된다 — 즉 "질량 값이 최신인가" 자체가 상태로 추적된다. BOM/부품 목록은 BomListBuilder API(CreatePartsList, Excel 내보내기, 숨김 목록 HideList 구분)가 공식 확인되고, 부품 목록 열에 컴포넌트 속성을 붙이는 운용은 공식 커뮤니티에서 확인된다. 분해는 Explosion 객체가 공식 API로 존재하며 자동 분해가 컴포넌트 로컬 좌표계와 구속 방향을 이용해 방향을 정하고, 도움말 목차에 Tracelines(분해 궤적선)가 있다. 분해 뷰를 도면 뷰로 넣고 부품 목록·Autoballoon과 연동하는 절차는 대학 튜토리얼(비공식)에서 확인된다. 출처: https://docs.sw.siemens.com/documentation/external/PL20191127135844554/en-US/nx_api_sc/nx/1926/nx_api_sc/en_US/nxopen_net/a17828.html , https://docs.sw.siemens.com/documentation/external/PL20250429951538534/en-US/custom_api/nxopen_python_ref/a81923.html , https://docs.sw.siemens.com/documentation/external/PL20231101866122454/en-US/custom_api/nxopen_net/a72956.html , https://docs.sw.siemens.com/documentation/external/PL20250429951538534/en-US/custom_api/nxopen_net/a37946.html , https://www.iim.maschinenbau.tu-darmstadt.de/CAD-Tutorial/7_technical_product_documentation/3_exploded_view_drawing/2_adjust_exploded_view_with_parts_list_and_item_numbers/index.en.html

배울 패턴: 식 구동 멤버 선택+자동 교체(구성이 파라미터의 함수가 되는 모델), 대체의 관계 유지·범위 명시 선택, DOF를 방향별 상태 구조체로 API 노출, 질량 값의 신선도(weight status) 추적, 분해 방향을 구속에서 추론하는 자동 분해. 따라 하면 안 되는 것: 구성이 Part Family·Arrangement·Teamcenter 세 층에 흩어진 구조, 중복 구속 허용을 전제로 한 원인 지목 부재(빨간 구속을 하나씩 억제하는 수작업 진단), 미로딩 구속을 조용히 빼고 DOF를 계산하는 함정, 패싯 충돌 드래그의 정밀도 한계가 UI에서 드러나지 않는 점.

---

## 12. Onshape 미확인 해소 (2026-12-16 추가 조사)

§8에서 미해소로 남은 Onshape 드래그 충돌과 §1.4·1.5의 틈새·조립 애니메이션·동역학 미확인을 공식 헬프·공식 포럼으로 재확인했다(전부 접근 2026-12-16).

- **드래그 충돌 — 해소(없음, 한계로 대체)**: 어셈블리에서 부품을 움직일 때 충돌 감지는 없고, 범위 제한은 메이트 한계(limits)로 걸어야 한다는 것이 공식 포럼 답변이다. 간섭은 별도 분석 도구(Interference detection)로 사후 확인한다: 2개 이상 파트 선택 시 간섭 부위가 빨갛게 표시되고, 목록 호버 시 교차 하이라이트·경계 상자(길이/폭/높이 표시)·줌이 되며, 표준 콘텐츠 포함 여부와 하위 어셈블리 내부 간섭 숨기기(Show top level only) 옵션이 있다. 즉 NX Stop Before Collision·Inventor Contact Solver와 달리 Onshape는 "한계 선언 + 사후 검사" 철학이다. 출처: https://forum.onshape.com/discussion/comment/59393/ , https://cad.onshape.com/help/Content/View/interference_detection.htm
- **틈새 검사 — 해소(전용 도구 없음, 최소 거리 측정+측정 변수화)**: NX Clearance Set 같은 기준 거리 이하 쌍 일괄 보고는 확인 못 했다. 대신 Measure 도구가 두 면/선 선택 시 최소·최대 거리와 평행 거리를 보고하고, 측정값 옆 변수 아이콘으로 구동/측정 변수(driven/measured variable)를 만들어 파라미터로 승격할 수 있다 — 틈새를 일회성 확인이 아니라 설계 변수로 묶는 경로가 공식 제공된다. 출처: https://cad.onshape.com/help/Content/View/measure_tool.htm , https://cad.onshape.com/help/Content/View/mass_properties_tool.htm
- **조립 애니메이션 — 부분 해소(단일 메이트 Animate + Named Positions, 단계 시퀀스 전용 기능 없음)**: Animate는 한 번에 메이트 1개만 구동하고, 복수 부품 연동은 Relation(gear/linear 등)으로 묶어야 한다는 것이 공식 포럼 설명이며, 단계별 조립 순서 시퀀스 전용 기능은 확인 못 했다(커스텀 피처로 우회하는 사례가 포럼에 있다). Named Positions는 메이트 DOF 값과 무메이트 인스턴스 절대 변환을 이름으로 저장해 전환하는 상태 층으로, 하위 어셈블리 Named Position 합성, 표에서 DOF 수치 편집, 도면 뷰 Explode/Position 연동이 공식 확인된다. 단 Named Position은 한계 밖 DOF 값이면 실패하고, Tangent/Fastened 메이트 위치에는 영향이 없다. 분해 뷰는 복수 개를 만들 수 있고 도면·Render Studio에서 선택 전환되며, 도면 뷰는 모든 분해 단계를 반영한다(롤백 바 이동은 도면에 영향 없음). 출처: https://forum.onshape.com/discussion/23139/how-do-you-use-and-animate-mates , https://cad.onshape.com/help/Content/Assembly/named_positions.htm , https://cad.onshape.com/help/Content/Drawing/view_context_menu.htm , https://cad.onshape.com/help/Content/RenderStudio/render_studio_interface_scene_list.htm
- **동역학·접촉 — 해소(네이티브 동역학 없음, 정적 해석+외부 앱)**: 공식 Simulation은 구조 선형 정적 FEA와 모달(고유진동수) 해석만 지원하고 유체·열은 지원하지 않으며, 인스턴스 간 상호작용은 메이트에서 추론된다(Fastened=접합 등). 간헐 접촉(intermittent contact)은 네이티브로 지원하지 않는다는 공식 포럼 답변이 있고, 우회로 단계별 메이트 세트 억제 전환이 제시된다. 다물체 동역학은 App Store 파트너 앱(PRINCIPIA 등)이 메이트 커넥터 기반 운동학 모델을 이어받아 하중·접촉력을 계산하는 구조다. 출처: https://cad.onshape.com/help/Content/Assembly/simulation.htm , https://forum.onshape.com/discussion/9014/how-to-make-these-parts-interact-with-each-other-in-assembly , https://forum.onshape.com/discussion/comment/122970/

배울 패턴: 한계 선언을 충돌 방지의 1차 수단으로 삼는 단순함, 측정값의 변수 승격(틈새를 설계 파라미터로), Named Positions의 DOF 값 표 편집+하위 합성+도면 연동, 간섭 검사의 경계 상자 치수 표시와 top-level 필터. 따라 하면 안 되는 것: 드래그 충돌 감지 부재를 한계 수동 설정으로만 메우는 구조, 단일 메이트 Animate 제한(시퀀스는 커스텀 피처 우회), 간헐 접촉을 메이트 세트 억제 전환으로 흉내 내는 운용.

---

## 13. Creo 미확인 해소 (2026-12-17 추가 조사)

§6.7의 Creo 미확인(숫자 DOF 상시 표시, 과구속 원인 지목 진단, 간섭 결과 표시 UX, Predictive Placement, embedded component)을 PTC 공식 헬프·공식 블로그·공식 커뮤니티로 재확인했다(전부 접근 2026-12-17). gear pair/cam 정의 절차 세부는 이번에도 공식 원문을 확보하지 못해 **미확인 유지**다.

- **DOF 표시 — 해소(숫자 아닌 상태 4종 + 트리 글리프 + 드래거 방향 표시)**: 배치 대시보드 STATUS가 No Constraints / Partially Constrained / Fully Constrained / Constraints Invalid 4종만 보고하고, 숫자 DOF 상시 표시는 공식 문서에서 확인되지 않았다. 모델 트리 글리프는 빈 상자=부분 구속(최소 1 DOF 잔존), 점 있는 상자=자식이 미구속인 경우를 구분한다(공식 커뮤니티). 남은 자유도 방향은 배치 중 3D 드래거(축·평면·회전 핸들)가 시각적으로 지시하는 것이 공식 커뮤니티 권고 흐름이다. API도 `GetIsUnderconstrained()`/`GetIsPackaged()`/`GetIsPlaced()` 불리언 3종만 노출해, 수치 DOF는 UI·API 모두 1급 정보가 아니다. 반례: 거리 구속이 있는데도 부분 구속으로 표시되고 드래거로 그 축을 움직일 수 있는 불일치 사례가 공식 커뮤니티에 보고됐다(2025, Creo 10) — 상태 판정과 실제 거동이 어긋날 수 있다. 출처: https://support.ptc.com/help/creo/creo_pma/r9.0/usascii/data_exchange/impdatadoc/about_the_transform_tool_user_interface.html , https://support.ptc.com/help/creo_toolkit/otk_cpp_plus/r11.0/usascii/creo_toolkit/api/dita/t-pfcComponentFeat-ComponentFeat.html , https://community.ptc.com/creo-modeling-questions-5/assambly-symbols-5293 , https://community.ptc.com/t5/3D-Part-Assembly-Design/Partially-Constrained-vs-Fully-Constrained-in-Assembly/m-p/995552/highlight/true
- **과구속 진단 — 부분 해소(전용 진단 도구 미확인, 상태 문자열+수작업 재정의가 흐름)**: MateXpert/Inventor 최소 충돌 집합 같은 전용 진단 다이얼로그는 공식 문서에서 확인 못 했다. 확인된 것은 Constraints Invalid 상태 표시와, 부분 구속 미리보기에서 해당 형상이 빨갛게 하이라이트되는 표시(공식 커뮤니티 Fast Facts)뿐이다. 실무 흐름은 구속을 지우고 다시 정의하거나 Fix로 우회하는 수작업이며, 이는 NX(빨간 구속 하나씩 억제)와 같은 계열이다. 출처: https://community.ptc.com/3d-part-assembly-design-327/fast-facts-quick-tips-for-using-ptc-creo-assembly-mode-55222 , https://community.ptc.com/3d-part-assembly-design-327/assembly-fully-constrained-163784
- **간섭 결과 표시 — 부분 해소(쌍+부피 보고, 필터는 우회)**: Global Interference는 간섭 쌍과 부피를 보고하고 간섭 부피를 하이라이트하며, 보고서를 파일(glbintf.dat)로 저장해 외부에서 필터링하는 것이 공식 커뮤니티의 실무 흐름이다 — 즉 나사 체결 제외 같은 결과 내 필터는 제품 안에 없고 간이 표현(Simplified Rep)으로 대상을 줄이거나 보고서를 Excel로 거르는 우회가 쓰인다. Pairs Clearance는 쌍 단위로 최소 틈새 또는 간섭 부피를 보고한다. ModelCHECK GLOBAL_INTF는 마지막 간섭 검사 후 경과 일수를 파라미터로 추적해 검사 신선도를 관리한다. 출처: https://community.ptc.com/3d-part-assembly-design-327/exclude-threaded-zone-from-global-interference-check-9177 , https://support.ptc.com/help/creo/creo_pma/r10.0/usascii/model_analysis/modelcheck/global_intf.html , https://support.ptc.com/help/creo/creo_pma/r11.0/usascii/assembly/asm/To_Check_Clearance.html
- **Predictive Placement — 부분 해소(2027 신기능, 공식 헬프 목차 확인·세부 미확인)**: Creo Parametric 2027에 Predictive Placement가 추가돼, 부품을 의도 위치 근처로 끌면 Creo가 배치 의도를 추론한다는 것이 확인된다. 공식 헬프 목차(creo_plus assembly)에 "Using Predictive Placement to Place Components" 항목이 존재하나 본문 세부(추론 근거 표시, 후보 선택 UX, 구속 생성 방식)는 이번 조사에서 확보하지 못해 **세부 미확인**이다. 출처: https://support.ptc.com/help/creo/creo_plus/usascii/assembly.html , https://www.youtube.com/watch?v=Z9KnXIU0HpM
- **Embedded component / Inseparable assembly — 해소**: Creo 8부터 컴포넌트를 소유 어셈블리 파일 안에 복사·내장(Embed)해 단일 파일로 관리할 수 있다. 원본 모델은 영향받지 않고, 내장 복사본 이름에는 소유 어셈블리 이름이 붙으며 이름 변경이 불가능하다. Extract로 독립 모델로 추출(내장본 대체), Make Inseparable/Make Separable 전환, Create Embedded(어셈블리 안에서 새 내장 컴포넌트 생성)가 공식 워크플로다. 용도는 구매품 어셈블리를 단일 비즈니스 객체로 취급, 개념 설계 단계의 가상 구조화 후 확정 시 추출이다. BOM은 기본 1개 항목으로 세고, Repeat Region 속성 Incl Embedded를 켜야 내장 모델이 BOM에 펼쳐진다. 미러 시 내장 구조는 유지되며 미러 중 추출/내장은 불가하다. 출처: https://support.ptc.com/help/creo/creo_pma/r11.0/usascii/assembly/asm/Workflows_for_Embedded_Components.html , https://support.ptc.com/help/creo_toolkit/protoolkit_plus/usascii/creo_toolkit/user_guide/Embedded_Components_and_Inseparable_Assemblies.html , https://www.ptc.com/en/blogs/cad/how-create-inseparable-assemblies

배울 패턴: 내장/추출 양방향 전환으로 "단일 파일 구매품 ↔ 분리 부품"을 상태로 다루는 모델, 간섭 검사 신선도(경과 일수) 추적, 트리 글리프가 자기 미구속과 자식 미구속을 구분하는 표시. 따라 하면 안 되는 것: 숫자 DOF 없는 상태 4종 표시와 판정-거동 불일치, 간섭 결과 필터 부재를 보고서 파일+Excel 우회로 메우는 구조, 과구속 전용 진단 부재.

---

## 14. CATIA 미확인 해소 (2026-12-17 추가 조사)

§7.5의 CATIA 미확인(skeleton 전용 기능, 구성 테이블 사양, 접선 구속, fastener 자동 배치, balloon 자동 부여, V5 조인트 한계/law, 3DEXPERIENCE flexible, 대형 어셈블리 상한)을 Dassault 공식 커뮤니티·공식 블로그·V5 공식 문서 미러로 재확인했다(전부 접근 2026-12-17). 대형 어셈블리 정량 상한과 원클릭 자동 balloon은 이번에도 공식 근거를 찾지 못해 **미확인 유지**다.

- **Skeleton — 부분 해소(전용 객체가 아니라 방법론 + publication)**: CATIA에서 skeleton은 전용 타입이 아니라 기준 평면·축·곡선을 담은 파트(흔히 Skeleton.CATPart)를 최상위에 두고 요소를 publication으로 공개해 하위 파트가 공개 요소만 참조하는 운용이다(비공식 정리). Dassault 공식 블로그는 3DEXPERIENCE 탑다운을 Product Structure Editor·CAD 템플릿·인컨텍스트 설계로 설명하며 skeleton 전용 기능을 내세우지 않는다. 즉 Creo skeleton(전용 모델 타입)과 달리 CATIA는 "일반 파트 + publication 이름 계약"으로 같은 목적을 달성한다. 출처: https://blog.3ds.com/brands/enovia/top-down-design-fundamentals-with-3d-product-architect/ , https://whole-spec.com/en/cad-tips/catia/assembly-dmu/
- **설계 테이블 — 해소(V5, Excel/텍스트 + 행=구성 + 동기화 상태)**: Design Table은 Excel(.xls, Excel 97~2016) 또는 탭 구분 텍스트 파일로 문서 파라미터를 구동하며, 한 행의 파라미터 값 집합이 곧 configuration이다. 열과 문서 파라미터는 association으로 연결하고, 일부 열만 적용할 수 있으며, 빈 셀은 해당 파라미터를 수정하지 않는다. Configurations 탭에서 행을 골라 현재 구성을 바꾸고, Knowledge Advisor식 쿼리(예: `TangE >10 deg and yE > 10mm`)로 조건에 맞는 구성을 필터링한다. 표 데이터를 모델에 복제(Duplicate data)하면 Synchronized 상태가 되고, 파일과 어긋나면 Broken 등 상태로 구분된다. 나사 같은 부품 패밀리 정의가 공식 예시다. 출처: https://catia-v5-help.anarkia333data.center/online/cfyugkwr_C2/cfyugkwr3005.htm , https://catiahelp.azurewebsites.net/English/ComUserMap/kwa-c-Relation-DesignTable-DesignTableDialogBox.htm , https://catiahelp.azurewebsites.net/English/ComUserMap/kwa-c-DesignTableOtherOperation.htm
- **접선 구속 — 해소(어셈블리 전용 접선 구속 없음, Contact가 일부 대체)**: V5 어셈블리 구속 7종(coincidence/contact/offset/angle/fix/fix together/quick)에 접선 전용은 없다. Contact가 평면뿐 아니라 sphere/cylinder/cone/circle을 받아 곡면 접촉을 표현하므로 원통-평면 같은 접선 배치는 Contact로 흡수되지만, 피치원 접선 같은 기어 메싱은 접선 평면 등 기준 형상을 만들어 우회한다는 사례가 있다. 스케치 Tangency와 혼동하면 안 된다. 출처: https://skill-lync.com/blogs/mastering-assembly-design-in-catia-v5-building-a-screw-jack-and-caster-wheel , https://www.zhygear.com/parameterized-modeling-and-virtual-assembly-of-involute-spur-gears-in-catia/
- **Fastener 자동 배치 — 해소(범용 스마트 패스너가 아니라 전용 역할/워크벤치)**: 일반 어셈블리에서 구멍을 보고 볼트를 채우는 SolidWorks Smart Fasteners/Inventor AutoDrop 상당의 범용 기능은 확인 못 했다. 대신 (i) Body Fastener Designer 역할이 회사 표준·규칙 기반 자동 인스턴스화, fastener bundle(체결 의도 묶음), 자동 stacking 계산, 위치·두께 분석으로 설계 변경을 패스너에 전파하는 기능을 제공한다. (ii) Fastening 워크벤치는 패스너 하나를 PLM 객체로 다루고 표준 파일의 공정 코드·파라미터로 정의한다. (iii) V5에서는 구멍 전이·표준 패스너 배치를 CATScript/VBA 매크로로 자동화하는 것이 실무 경로로 소개된다. 즉 패스너는 "배치 편의"가 아니라 "표준·공정·PLM 객체" 층이다. 출처: https://3dswym.3dexperience.3ds.com/wiki/catia-user-community/catia-body-fastener-designer_yo_6pxwESoSvvWz04kiSRw , https://www.3ds.com/support/documentation/resource-library/getting-started-catia-fastener-design-and-its-caa-openness , https://rankturtle.in/catia-v5-hole-transfer-fastener-automation/
- **Balloon/BOM — 부분 해소(번호 생성 후 풍선 자동 채움, 원클릭 자동 풍선은 미확인)**: V5 흐름은 Assembly에서 Generate Numbering으로 컴포넌트 속성에 Instance Number를 먼저 생성하고, 도면에서 balloon을 찍으면 그 번호가 자동 채움되는 방식이며, Drafting 옵션에서 balloon 내용으로 Numbers/Instance/Part number를 고를 수 있다는 포럼 확인이 있다. 3DEXPERIENCE에서는 BOM 표 템플릿·스마트 주석·뷰 업데이트 규칙으로 도면 자동화를 구성하는 공식 튜토리얼이 있으나, 뷰 전체에 풍선을 한 번에 자동 배치하는 기능의 공식 근거는 이번에도 찾지 못했다(**미확인 유지**). 출처: https://www.eng-tips.com/threads/balloon-auto-fill.450851/ , https://3dswym.3dexperience.3ds.com/wiki/catia-buildings-infrastructure/drawing-with-bom-tables-and-automated-annotations_UQqJvW6KS5KoIv9YMzlQEQ
- **V5 조인트 한계/law — 해소(DMU Kinematics)**: DMU Kinematics Simulator는 조인트 16종에 더해 joint limits(travel limits/joint stops) 정의·검증, 시간 기반 kinematics law(그래프 시각화, 센서를 시간 또는 다른 센서 기준으로 플롯), Assembly Design 구속의 조인트 자동 변환을 공식 제품 설명으로 제공한다. 즉 한계는 조인트 속성이 아니라 메커니즘 층에서 검증되고, 구동은 command(직접 값)와 law(시간 함수) 두 방식이다. 출처: https://3dswym.3dexperience.3ds.com/wiki/catia-user-community/dmu-kinematics-simulator-2-kin_5TFJgAkXQbuBy3zwMAj1dg
- **Flexible — 해소(V5 인스턴스 단위, 3DEXPERIENCE 뷰어 한계 명시)**: V5 flexible sub-assembly는 인스턴스 단위로 적용돼 같은 하위 어셈블리의 인스턴스마다 내부 위치가 다를 수 있고, 구속 값·활성·driving/driven을 인스턴스별로 overload할 수 있다. 반면 3DEXPERIENCE 플랫폼 뷰어는 CGR 정적 상태로 캡처해 flexible 인스턴스의 서로 다른 자세를 표현하지 못하는 한계가 공식 커뮤니티 글(2024-09-23)에 명시됐고, 우회는 동적 부품을 최상위로 올리는 것이다. 또 flexibility(위치·자세 변화)와 deformability(호스·스프링처럼 형상 자체 변화, BOM에서는 동일 품목으로 롤업)는 별개 개념으로 구분된다. 출처: https://3dswym.3dexperience.3ds.com/post/enovia-user-community/managing-flexible-assemblies-on-the-platform_sOfC5mmqRGea7ld8ecNt6w , https://3dswym.3dexperience.3ds.com/wiki/catia-user-community/catia-assembly-design-2-asd_Lx2jW-oPR9qcb3gZNgrKhw , https://3dswym.3dexperience.3ds.com/post/catia-user-community/using-deformable-assemblies-as-engineering-templates_q2B4_R_HSTyHdvR2spjJLA
- **대형 어셈블리 — 부분 해소(정량 상한 미확인, 경량 표현의 제약 명시)**: 공식 정량 상한(부품 수)은 찾지 못했다. 확인된 것은 Visualization mode(CGR, 외형만·형상 없음)와 Design mode의 이원 구조, 캐시 시스템, 그리고 CGR 도면 뷰의 제약(단면·상세 뷰 불가, 치수 부정확 가능)이다. 즉 경량은 공짜가 아니라 "가능 연산이 줄어드는 모드"로 명시된다. 출처: https://catia-v5-help.anarkia333data.center:443/online/draug_C2/draugbt0426.htm , https://catiadesign.org/_doc/docv5r14/Product%20Structure.pdf

배울 패턴: 설계 테이블의 동기화 상태(Synchronized/Broken)와 빈 셀=무변경 규칙, 패스너를 체결 의도 bundle+stacking 분석으로 다루는 모델, flexibility와 deformability의 개념 분리, 조인트 한계 검증+시간 law+센서 플롯, 경량 모드의 연산 제약 명시. 따라 하면 안 되는 것: flexible 자세를 경량 뷰어(CGR)가 표현 못 해 구조를 평탄화해야 하는 불일치, 접선 전용 구속 부재를 기준 형상 우회로 메우는 구조, 패스너 자동화가 전용 역할/매크로 없이는 닿지 않는 접근성.

---

## 15. NX 미확인 해소 2차 — 자동 메이트·패스너·모션 변환 (2026-12-17 추가 조사)

§11에서 미확인으로 남긴 NX 자동 메이트·패스너 생성기와 어셈블리 구속→모션 조인트 변환을 Siemens 공식 문서·공식 블로그·공식 커뮤니티로 재확인했다(전부 접근 2026-12-17).

- **자동 메이트 — 해소(전용 "스마트 메이트"가 아니라 세 경로로 분산)**: (i) **Auto Align**: 가장 가까운 방향에 따라 Align 또는 Touch 구속을 자동 생성하며, 최신 NX에서는 면 선택 필터로 부품을 면에서 면으로 끌어다 놓으면 Align 구속이 자동 생성된다(원통·평면 모두). (ii) **Remember Assembly Constraints**: 컴포넌트 위치를 정하는 구속을 파트 파일에 저장해, 다른 어셈블리에 넣을 때 대상 형상만 고르면 같은 구속이 재적용된다. Fix/Bond는 기억되지 않고, 컴포넌트 형상을 참조하지 않는 구속도 기억되지 않는다(API 명시). (iii) **재사용 부품의 이름 기반 추론**: Reuse Library 표준 부품은 `REUSE_CONSTRAINT_ALIGN`/`REUSE_CONSTRAINT_TOUCH` 같은 면 이름으로 자동 구속을 걸고, KRX 파일이 있으면 드롭한 형상을 기준으로 구속한다. 즉 자동 메이트의 실체는 "드래그 추론 + 파트에 저장된 구속 템플릿 + 이름 계약"이며, 두 면을 고르면 구속 후보를 제시하는 스케처식 자동 구속 다이얼로그는 Enhancement Request 단계로 확인된다(공식 커뮤니티). 출처: https://blogs.sw.siemens.com/designcenter/designcenter-nx-tips-tricks-assembly-constraints/ , https://docs.sw.siemens.com/documentation/external/PL20241101461013487/en-US/nx_help/assemblies/pjo1734552168760/ape1734552192322/assy_constraints_remember_ov.html , https://docs.sw.siemens.com/documentation/external/PL20231101866122454/en-US/custom_api/open_java_ref/nxopen/positioning/ComponentConstraint.html , https://community.sw.siemens.com/s/question/0D54O000061xGjtSAE/inferred-constraints-on-bolt-reuse-library , https://community.sw.siemens.com/s/question/0D54O000061xK9lSAE/automatic-assembly-constraints
- **패스너 생성기 — 해소(Fastener Assembly, Reuse Library 소속)**: 공식 도움말 목차에 Fastener Assembly 절이 있고 두 방식이 구분된다 — Feature-first(구멍 먼저: 기존 구멍에 사전 정의된 패스너 구성 자동 배치, 구멍 생성 방식 무관)와 Component-first(위치 먼저: 위치를 정하면 패스너와 함께 구멍·여유를 부품에 생성). 스택은 Screw/TopStack/BottomStack 노드 구조로 관리되고, 길이 조정(AdjustFastenerLength)·패턴 컴포넌트 생성·위치 피처(positioning feature) 연동이 API로 노출된다. 즉 CATIA Body Fastener Designer(표준·PLM 층)와 달리 NX는 "구멍↔패스너 양방향 자동화"가 배치 도구 안에 있다. 단 Machinery Library 등 라이브러리 콘텐츠는 별도 다운로드·설치가 전제라는 공식 커뮤니티 안내가 있어, 기능과 콘텐츠의 경계가 존재한다. 출처: https://docs.sw.siemens.com/en-US/doc/209349590/PL20221117716122093.reuselib/xid882048 , https://docs.sw.siemens.com/documentation/external/PL20250429951538534/en-US/custom_api/nxopen_net/a76502.html , https://community.sw.siemens.com/s/question/0D54O000061xXxmSAE/new-pattern-feature-in-nx8 , https://community.sw.siemens.com/s/question/0D54O000061wrk5SAA/nxcustom-and-fastener-library
- **구속→모션 조인트 변환 — 해소(있으나 Simcenter 3D 층, NX CAD 본체 아님)**: Siemens 공식 자료 기준 Simcenter 3D는 CAD 어셈블리를 메커니즘으로 자동 변환한다 — 어셈블리 구속이 조인트/연결이 되고 컴포넌트 형상이 강체 링크가 되며, 설계자가 수 초 만에 모션 모델을 얻는 것이 공식 설명이다. NX Motion과 Simcenter 3D Motion의 기능표에서도 "Import of animation designer, assembly constraint"가 변환 항목으로 구분된다. 즉 CATIA DMU(어셈블리 구속의 조인트 자동 변환이 같은 제품군 안)와 달리 NX는 변환이 해석 제품(Simcenter) 경계를 넘는다. 변환 시 어떤 구속이 어떤 조인트로 매핑되는지의 세부 표는 이번 조사에서 공식 문서로 확보하지 못해 **미확인**이다. 출처: https://www.plm.automation.siemens.com/media/global/it/Siemens-PLM-Simcenter-3D-eb-56037-A40_tcm56-59576.pdf , https://www.plm.automation.siemens.com/media/global/en/Siemens%20SW%20Simcenter%203D%20for%20motion%20simulation%20Solution%20Guide_tcm27-71028.pdf

배울 패턴: 구속 템플릿을 파트 파일에 저장해 삽입 시 대상만 고르는 Remembered Constraints(삽입 3클릭 이내의 실체), 면 이름 계약(REUSE_CONSTRAINT_*)으로 자동 구속을 데이터로 만드는 방식, 패스너의 구멍-먼저/위치-먼저 양방향 자동화와 스택 노드 구조. 따라 하면 안 되는 것: 자동 메이트가 세 경로에 흩어져 발견성이 낮은 구조, 구속→조인트 변환이 별도 해석 제품 경계를 넘는 단절, 패스너 콘텐츠 라이브러리가 별도 설치 전제인 점.

---

## 16. Creo gear/cam 절차 해소 (2026-12-17 추가 조사)

§13에서 미확인으로 남긴 Creo gear pair/cam 정의 절차를 PTC 공식 헬프(support.ptc.com, Creo Parametric 11.0/2027)로 재확인했다(전부 접근 2026-12-17). 핵심은 둘 다 어셈블리 배치 구속이 아니라 Mechanism 층의 연결이라는 점이다.

- **Gear pair — 해소(속도 구속, 형상 접촉 불요, 5종)**: Gear Pair Definition 다이얼로그에서 Type을 Generic/Spur/Bevel/Worm/Rack and pinion 중 고르고 Gear1·Gear2 축을 선택해 탭에 값을 넣는 절차다. Generic은 회전-회전, 회전-병진, 병진-병진 어느 운동 축 조합에도 만들 수 있고, 두 강체의 상대 공간 방향이 아니라 두 운동 축의 속도만 구속한다. 형상 기반이 아니므로 기어비를 직접 지정하고 피치원 지름을 바꿀 수 있으며, 두 강체 표면이 접촉하지 않아도 동작하고 형상을 새로 만들지 않고 비율을 바꿀 수 있다. 전제 조건은 각 기어마다 운동 축 연결을 가진 강체가 필요하다는 것 — 즉 먼저 pin 등 연결로 축을 만든 뒤 그 축끼리 결합하는 2단 구조다. Dynamic 기어 타입은 압력각·헬릭스각 같은 제조 각도를 정의해 토크 전달 시 반력 방향에 반영하고 반력 성분 measure를 만들 수 있으나, 동적 속성 사용에는 Mechanism Dynamics 라이선스가 필요하다(생성 자체는 라이선스 불요). Design Animation에서 기어 쌍을 애니메이션 구간별로 비활성화할 수 있다. 출처: https://support.ptc.com/help/creo/creo_pma/r2027/usascii/simulate/mech_des/About_Generic_Gear_Pairs.html , https://support.ptc.com/help/creo/creo_pma/r2027/usascii/simulate/mech_des/ToCreateADynamicGearPair.html , https://support.ptc.com/help/creo/creo_pma/r2027/usascii/simulate/mech_des/About_Dynamic_Gear_Pairs.html
- **Cam-follower — 해소(면/곡선 쌍 + liftoff 선택, 접촉 1점)**: 두 강체의 면이나 곡선으로 정의하며 사전에 캠 형상을 따로 정의할 필요가 없다. Cam1/Cam2 탭에서 각각 면·곡선을 고르고(Autoselect는 첫 면 선택 후 인접 면 자동 선택, 후보가 여럿이면 두 번째 면을 묻는다), 면 법선 방향(마젠타 화살표, Flip 가능)이 접촉 면을 정하고, 직선 곡선/모서리를 고르면 작업 평면(working plane)을 따로 지정해야 한다. 소프트웨어는 캠을 압출 방향으로 무한히 연장된 것으로 취급하고, 캠-종동자 연결은 넘어짐(tipping)을 막지 못해 추가 조인트가 필요하다는 한계가 공식 명시된다. 캠 하나에 종동자는 하나만 붙으므로 다중 종동자·동시 접촉(L자 브래킷 모서리 등)은 연결을 복수 개 만드는 것이 공식 흐름이다. Properties 탭의 Enable Liftoff를 켜면 드래그/해석 중 분리·충돌이 허용되고 충돌 시 상호 침투하지 않으며, 반발 계수와 마찰 계수(Mechanism Dynamics 라이선스)를 정의할 수 있다. 끄면 접촉이 유지된다. 드래그에서는 어느 쪽 강체든 끌 수 있고 연결은 enable/disable만 가능하고 lock은 불가하다(강체 자체는 lock 가능). 출처: https://support.ptc.com/help/creo/creo_pma/r11.0/usascii/simulate/mech_des/about_cam_follconns.html , https://support.ptc.com/help/creo/creo_pma/r11.0/usascii/simulate/mech_des/ToCreateACam-FollowerConnection.html , https://support.ptc.com/help/creo/creo_pma/r11.0/usascii/simulate/mech_des/cams_liftoff.html , https://support.ptc.com/help/creo/creo_pma/r11.0/usascii/simulate/mech_des/ToUseCam-FollowerConnectionsInDraggingOperations.html

배울 패턴: 기어를 "형상 접촉"이 아닌 "운동 축 간 속도 구속"으로 정의해 비율 편집이 형상 재생성과 분리되는 모델(ASM-BASE-049 관계 층의 실체), 캠의 liftoff on/off로 영속 접촉과 간헐 접촉을 같은 객체의 속성으로 다루는 방식(ASM-BASE-085의 상용 해법), 한계(넘어짐 미방지, 캠당 종동자 1개, 무한 압출 취급)를 공식 문서에 명시하는 태도. 따라 하면 안 되는 것: 기어·캠이 어셈블리 배치가 아닌 Mechanism 층에 있어 배치 단계에서는 발견되지 않는 구조, 동적 속성(마찰·반발·반력)이 라이선스 경계 뒤에 있는 점, 다중 접촉을 연결 복제로 수작업 구성해야 하는 부담.

---

## 17. CATIA 미확인 재시도 — 대형 상한·원클릭 balloon (2026-12-17 추가 조사)

§14에서 미확인으로 남긴 두 건을 Dassault 공식 자료(공식 커뮤니티 위키, V5 공식 문서 미러, Dassault 백서 PDF)로 재시도했다(전부 접근 2026-12-17). 결론은 둘 다 "공식 근거 없음"이 반복 확인되는 항목이며, 그 부재 자체가 설계 신호다.

- **대형 어셈블리 정량 상한 — 미확인 유지(상한 대신 모드 사다리)**: 부품 수 상한을 명시한 공식 문서는 이번에도 찾지 못했다. 대신 확인된 것은 정밀도-메모리 사다리다. V5 도면 뷰 생성 모드는 Exact(Design mode 형상, 단면·상세·연관 치수 가능하나 대형에서 메모리 과다)/Raster(이미지, 개요용)/CGR(Visualization mode 외형만, 형상 없음, 캐시에서 .cgr 삽입, 고품질 CGR 필요, 한 면 6500 삼각형 초과 시 계산 불가)/Approximate(CGR보다 메모리 적음, 정밀도 낮음) 4종이며, 모드별 장점·제약이 공식 문서에 표로 명시된다. Dassault 백서(2014, Memory Management in CATIA V5 Generative Drafting)는 캐시 시스템 사용 시 표현만 로딩돼 메모리·로딩 시간이 줄고, Exact는 단면/브레이크아웃/상세 뷰·연관 치수·나사/필렛 생성이 필요할 때, Raster는 개요만 필요할 때, CGR은 시각화 데이터에서 정밀 2D가 필요할 때, Approximate는 그 외 메모리 문제 해결용이라는 선택 알고리즘을 제시한다. 즉 CATIA의 대형 대응은 "몇 개까지"라는 숫자 약속이 아니라 "모드를 낮추면 무엇을 잃는지"의 명시다. 출처: https://catia-v5-help.anarkia333data.center:443/online/draug_C2/draugbt0426.htm , https://www.haycad-infotech.bg/uploads/haycad/Support_docs/DS_WhitePapers_MemoryManagementInCATIAV5GenerativeDraftingWorkbench.pdf
- **원클릭 자동 balloon — 미확인 유지(번호 생성+수동 풍선이 공식 흐름, 자동화는 별도 제품)**: V5 흐름은 §14대로 Generate Numbering으로 Instance Number를 먼저 만들고 도면에서 balloon을 찍으면 번호가 자동 채움되는 방식이며, 뷰 전체 일괄 자동 배치를 설명한 공식 문서는 이번에도 찾지 못했다. Dassault 공식 커뮤니티의 Generative Drafting 2(GDR) 설명은 연관 도면 자동 생성, 3D 치수 자동 생성, BOM의 도면 형식 생성과 값 연관성까지를 말하지만 balloon 일괄 배치는 언급하지 않는다. 풍선·BOM·분해·조립 순서를 메타데이터에서 자동·연관으로 만드는 것은 CATIA Composer(별도 기술문서 제품)의 영역으로 소개된다(2차 소개 기준). 대조군으로 Inventor Publisher 공식 헬프는 부품 목록에서 보이는 컴포넌트 전체에 Auto Balloon을 한 번에 생성하고 가려진 컴포넌트는 풍선을 만들지 않는 규칙까지 명시한다 — 즉 "원클릭 자동 풍선"은 상용 기준선에 넣을 만한 기능이나 CATIA 본체에서는 확인되지 않는다. 출처: https://3dswym.3dexperience.3ds.com/wiki/catia-user-community/catia-generative-drafting-2-gdr_zMnLy9wbSG6u6Euasa7Phg , https://www.eng-tips.com/threads/balloon-auto-fill.450851/ , https://help.autodesk.com/cloudhelp/2015/ENU/InventorPublisher/files/GUID-60EF403E-0B4E-4CBD-8E46-75B7B4FDF83A.htm , https://edstechnologies.com/blog/catia-composer-transforming-engineering-data-into-interactive-technical-documentation/

배울 패턴: 경량화를 단일 토글이 아닌 정밀도-메모리 모드 사다리(Exact/Raster/CGR/Approximate)로 나누고 모드별 가능 연산을 표로 명시하는 방식, BOM 값 연관성을 도면 생성 층에서 보장하는 방식. 따라 하면 안 되는 것: 정량 상한·성능 예산을 공개하지 않아 대형 한계를 사용자가 시행착오로 알아야 하는 구조, 자동 풍선 같은 도면 자동화가 별도 제품(Composer) 경계 뒤에 있는 단절, 번호 생성 단계를 건너뛰면 풍선이 비는 선행 조건의 불투명함.

## 18. SolidWorks 2026 어셈블리 신기능 — 패턴 제안·패스너 인식·선택 로딩 (2026-12-17 추가 조사)

§8에서 메이트 전체 목록은 공식 범주 페이지로 해소됐으므로, 이번에는 §1이 다루지 않은 SolidWorks 2026(및 FD01/FD03) 어셈블리 신기능을 공식 SolidWorks 블로그로 확인했다(전부 접근 2026-12-17). 베타·예고 항목은 정식 기능과 구분한다.

- **AI 패스너 인식·자동 조립 — 메타데이터 전제 제거**: 삽입 시 너트·볼트·와셔로 보이는 컴포넌트를 자동 인식해 조립하며, Toolbox 부품뿐 아니라 non-Toolbox 부품에도 적용돼 떨어뜨리면 제자리에 스냅된다. 즉 §1.3의 Smart Fasteners(Hole Wizard 구멍 인식+Toolbox 규격)와 Mate References(파트에 심은 참조)가 전제하던 사전 메타데이터 없이 형상만으로 자동 메이트하는 층이 추가됐다. 인식 실패·오인식 시 확인/되돌리기 UX와 적용 패키지·클라우드 요건은 공식 블로그에서 **미확인**이다. 출처: https://blogs.solidworks.com/products/solidworks/whats-new-in-solidworks-2026-design/
- **Pattern Assistant(FD01) — 반복 메이트를 패턴으로 전환 제안**: 패턴 형상(피처 패턴·Hole Wizard 등)에 같은 컴포넌트의 두 번째 인스턴스를 메이트하려 하면, 개별 메이트를 더 쌓는 대신 Create Pattern(패턴 구동 컴포넌트 패턴) 사용을 제안하고 명령을 실행해 주며 컴포넌트와 구동 피처가 미리 선택된다. 공식 설명은 이득으로 솔브 성능과 자동 업데이트를 든다. 이는 자동 메이트가 아니라 "사용자의 반복 행동을 감지해 더 나은 구조로 유도"하는 제안 UX다. 출처: https://Blogs.solidworks.com/products/solidworks/find-out-whats-coming-soon-in-solidworks-cad/
- **Fastener Pattern Assistant(FD03) — 스택 단위 그룹 감지**: 함께 속한 clustered components(볼트·와셔·너트 스택)를 감지해 패턴에 자동으로 추가할 수 있게 팝업으로 제안한다. 패턴의 단위가 단일 부품이 아니라 체결 스택 전체로 넓어진 것이다. 출처: https://blogs.solidworks.com/products/solidworks/whats-new-in-solidworks-2026x-fd03-design-and-modeling/
- **선택 로딩(Selective Loading) — 필터로 부분집합만 열기**: 3DEXPERIENCE 플랫폼에서 컴포넌트 관계 시각화와 고급 필터로 설계의 특정 부분만 골라 열 수 있어, 대형 어셈블리를 전부 로딩하지 않고 작업 대상만 연다. 단 이는 데스크톱 단독 기능이 아니라 플랫폼 연동 기능이며, 미로딩 부품이 솔브·BOM·간섭 검사에서 어떻게 처리되는지는 공식 블로그에서 **미확인**이다. 출처: https://blogs.solidworks.com/products/solidworks/whats-new-in-solidworks-2026-design/
- **경량 자동 resolve 끄기 + LDR 파트 편집 — 경량 모드의 편집 경계 완화**: 시스템 옵션(FeatureManager)에서 auto-resolve를 끄면 경량 컴포넌트를 펼쳐 봐도 자동으로 전체 로딩(resolve)되지 않아 트리 탐색만으로 성능 비용이 발생하지 않는다. FD03에서는 Large Design Review 모드에서 어셈블리를 resolve하지 않고 파트를 편집할 수 있게 됐다. §1.1의 경량 사다리(Lightweight→SpeedPak→LDR)에서 "탐색·편집이 경량을 깨는" 경계가 뒤로 밀린 것이다. 출처: https://blogs.solidworks.com/products/solidworks/whats-new-in-solidworks-2026-design/ , https://blogs.solidworks.com/products/solidworks/whats-new-in-solidworks-2026x-fd03-design-and-modeling/
- **미확인·구분 유지**: 상태바 성능 안내 아이콘(Assembly Performance Design Guidance)은 공식 블로그에서 데모/예고로 소개돼 정식 출시 여부가 **미확인**이며, FD03의 AI 항목(나사산 자동 억제, 조립 지침 생성, LEO 대형 어셈블리 관리)은 베타로 명시돼 기준선 근거로 쓰지 않는다. 출처: https://Blogs.solidworks.com/products/solidworks/find-out-whats-coming-soon-in-solidworks-cad/ , https://3dswym.3dexperience.3ds.com/wiki/solidworks-news-info/solidworks-design-r2026x-fd03_Xl878wGUQ2Ct7lXCWZVKxQ

배울 패턴: 자동화의 전제를 메타데이터에서 형상 인식으로 낮추는 방향, 반복 행동 감지→구조 전환 제안(Pattern Assistant), 경량 모드에서 탐색·편집이 전체 로딩을 유발하지 않게 하는 경계 설계. 따라 하면 안 되는 것: 선택 로딩처럼 플랫폼 연동 뒤에 있는 기능을 본체 기능처럼 보이게 하는 경계 불투명함, 베타 AI 기능을 정식 기능과 같은 층에 나열하는 릴리스 커뮤니케이션.

## 19. SolidWorks 선택 로딩 미확인 재시도 — Selective Open과의 구분 (2026-12-17 추가 조사)

§18에서 미확인으로 남긴 "선택 로딩 시 미로딩 부품의 솔브·BOM·간섭 처리"를 공식 헬프·공식 블로그·Dassault 공식 커뮤니티 문서로 재확인했다(전부 접근 2026-12-17). 핵심은 이름이 비슷한 두 기능이 다른 층이라는 점이다.

- **Selective Open(기존, 데스크톱 본체) — 미로딩 부품의 메이트 효과 유지가 공식 명시**: 공식 헬프(2016)는 간소화 표현/Selective Open에서 "로드할 컴포넌트를 지정하면 나머지는 로드되지 않고 보이지 않지만, 그 메이트의 효과는 유지된다"고 명시한다. LDR(2017) 헬프도 Selective Open은 선택 컴포넌트만 완전히 로드하고 나머지는 로드되지 않은 채 숨겨지며, Selective Open in Lightweight는 경량 로드 변형이라고 구분한다. 즉 솔브 관점에서는 미로딩 부품이 위치를 고정하는 메이트 효과는 남고, 표시·편집 대상에서는 빠지는 구조다. 출처: https://help.solidworks.com/2016/english/SolidWorks/sldworks/c_opening_large_assemblies.htm?id=8a7d536b942f4e8489eba0453c05a6a7 , https://help.solidworks.com/2017/English/SolidWorks/Sldworks/c_LDR_Opening_and_Resolving_Components.htm
- **Selective Loading(2026, 플랫폼 연동) — 필터가 저장 가능한 객체**: 공식 블로그는 3DEXPERIENCE 플랫폼에서 컴포넌트 관계 시각화와 고급 필터로 특정 부분만 골라 여는 기능으로 소개한다. Dassault 공식 커뮤니티의 SolidPractices 문서(2026 SP03 기준)는 이를 탐색 층(경량 뷰어에서 제품 구조 탐색·규칙 정의)과 저작 층(필터를 SOLIDWORKS Design에서 열기)으로 나누고, 필터 규칙 4종(Selection 수동 선택, Attributes 이름·성숙도 등 PLM 속성, Configuration 구성, Volume 경계 상자·구·근접 영역)을 명시한다. 필터는 재사용 가능한 객체로 저장·공유되며, 필터로 연 부분집합을 수정·저장하면 최상위 어셈블리에 반영되고 전체 제품 구조는 손상되지 않는다고 설명한다. 2차 해설은 필터가 도면에서 참조될 수 있다고 전하나, 이는 공식 블로그에서 직접 확인하지 못해 **미확인**으로 둔다. 출처: https://blogs.solidworks.com/products/solidworks/whats-new-in-solidworks-2026-design/ , https://3dswym.3dexperience.3ds.com/wiki/solidworks-news-info/large-assembly-management-selective-loading-with-3dexperience-advanced-filters_onQc2o4lTjGPTt3NPBIy6A
- **여전히 미확인인 것**: Selective Loading(2026)에서 미로딩 부품이 BOM·간섭 검사·질량 특성에 포함되는지, 필터 밖 부품과의 메이트가 솔브에서 어떻게 처리되는지는 공식 자료에서 확인하지 못했다. Selective Open의 "메이트 효과 유지"를 2026 선택 로딩에 그대로 옮겨 읽으면 안 된다 — 전자는 데스크톱 간소화 표현, 후자는 플랫폼 필터 객체로 전제가 다르다. BOM/간섭 포함 여부는 **미확인 유지**한다.

배울 패턴: 부분 로딩에서도 메이트 효과를 유지해 부분집합 작업이 전체 위치를 깨지 않게 하는 경계(Selective Open), 부분집합 정의를 일회성 선택이 아니라 규칙 기반 필터 객체로 저장·재사용하는 모델, 탐색 층과 저작 층의 분리. 따라 하면 안 되는 것: Selective Open과 Selective Loading처럼 이름이 비슷한 기능을 다른 층에 두어 사용자가 처리 규칙을 혼동하게 하는 구조, 미로딩 부품의 BOM·검사 포함 여부를 문서화하지 않는 불투명함.

---

## 20. Onshape·Fusion 2026 어셈블리 신기능 — 동적 억제·인스턴스 속성·관계 미리보기 (2026-12-17 추가 조사)

§8·§9·§12가 다루지 않은 2026년 릴리스를 양사 공식 What's New로 확인했다(전부 접근 2026-12-17). 베타/프리뷰·확장(Extension) 전용 항목은 정식 본체 기능과 구분한다.

- **Onshape 동적 억제(Dynamic Suppression, 1.221, 2026-09-18)** — 부품·패턴·메이트가 다른 값(설계 조건)에 따라 자동으로 억제/해제된다. 공식 예시는 캐비닛 폭이 기준 이하로 줄면 디바이더가 억제되고, 기준을 넘으면 패턴과 다른 메이트 스킴이 함께 해제되는 구조다. 즉 억제가 수동 토글이나 구성표의 고정 선택이 아니라 파라미터 조건식의 결과이며, 메이트 스킴 자체가 조건에 따라 교체된다. 1.218(2026-07-17) 시점에는 "어셈블리는 동적 억제를 지원하지 않는다"는 주가 있었으므로, 2026년 하반기 신규 기능임이 확인된다. 조건식 문법·충돌 시 진단·순환 조건 처리 세부는 이번 조사에서 **미확인**이다. 출처: https://www.onshape.com/en/resource-center/what-is-new/dynamic-suppression-assemblies-compare-feature-studios-ai-generated-thumbnail-descriptive-search , https://www.onshape.com/en/resource-center/what-is-new/onshape-labs-nvidia-omniverse-publisher-assembly-level-instance-properties-image-library-infrastructure
- **Onshape 어셈블리 수준 인스턴스 속성 + 메이트 커넥터 추종(1.218, 2026-07-17)** — 인스턴스별 속성을 어셈블리 수준에서 정의해 원본 파트 속성을 건드리지 않고 인스턴스 메타데이터를 달리할 수 있다(BOM·문서화 용도). 같은 릴리스에서 메이트 커넥터가 참조 형상이 수정·이동하면 그 형상을 따라 이동하게 됐고, 2026-05 릴리스에서는 메이트 커넥터가 다른 메이트 커넥터를 직접 참조할 수 있게 됐다(Part Studio·어셈블리 모두, 깊이 중첩된 커넥터를 어셈블리 수준에서 참조). 즉 커넥터가 "형상에 붙은 좌표계"에서 "커넥터끼리 참조 사슬을 이루는 이름 붙은 기준 프레임"으로 확장되는 방향이다. 참조 사슬의 순환 방지·끊긴 참조 진단 세부는 **미확인**이다. 출처: https://www.onshape.com/en/resource-center/what-is-new/onshape-labs-nvidia-omniverse-publisher-assembly-level-instance-properties-image-library-infrastructure , https://forum.onshape.com/discussion/comment/130666
- **Fusion 관계 전체 솔브 미리보기(Solve All Relationships, 2026-11-30, v.2707.1.23)** — 조인트 생성·편집 중 미리보기가 기존 어셈블리 관계를 반영해, 확정 후 실제 결과와 더 가깝게 표시된다. 같은 업데이트에서 Rigid 조인트가 X·Y·Z축 회전을 지원해 방향 지정의 추가 설정 단계가 줄었다. 즉 "미리보기가 솔브를 생략해 확정 결과와 어긋나는" 문제가 상용에서도 최근에야 다뤄진 항목임을 보여준다. 대형 어셈블리에서 미리보기 솔브의 성능 상한·부분 솔브 폴백은 **미확인**이다. 출처: https://www.autodesk.com/products/fusion-360/blog/november-2026-product-update-whats-new/
- **Fusion 어셈블리 참조 자동 관리(2026-05-27, v.2703.1.11)** — Edit In Place 중 참조를 자동 관리해 수동 어셈블리 컨텍스트 생성이 불필요해졌고, 컨텍스트가 기본적으로 타임라인에 저장되지 않아 항상 최신 표현이 표시된다. 시점 고정(point-in-time) 거동이 필요하면 환경설정(Assembly Reference Timeline Dependency)으로 opt-in하며, 이 설정 변경은 이후 새 참조에만 적용되고 기존 참조는 바뀌지 않는다. 같은 릴리스에서 2025-07 도입된 Constraints에 한계(limits)와 안정 위치(rest position)가 추가돼, 둘을 결합하면 스프링 거동을 근사할 수 있다(전용 스프링 명령은 아님을 공식 명시). 출처: https://www.autodesk.com/products/fusion-360/blog/may-2026-product-update-whats-new/
- **Fusion 자연어 에이전트 표면의 어셈블리 진입(2026-11-30)** — Autodesk Assistant가 자연어로 허브 데이터 검색, 어셈블리 내 부품/컴포넌트 교체(Replace Component), BOM의 CAD 컴포넌트 추가·관리·as-released BOM 검사/비교·어셈블리 계층 단순화를 수행할 수 있게 됐다. 이는 §14(B 문서)의 "에이전트 표면 차별점" 전제가 상용 본체에서도 침식되고 있음을 뜻한다. 단 교체 시 메이트 유지·실패 보고·승인 흐름 세부는 공식 블로그에서 **미확인**이며, Collaborative Editing 등 전제 조건이 붙는 항목이 섞여 있어 가용 범위도 **미확인**으로 둔다. 출처: https://www.autodesk.com/products/fusion-360/blog/november-2026-product-update-whats-new/

배울 패턴: 억제를 조건식 결과로 만들어 메이트 스킴까지 교체하는 동적 억제, 인스턴스 속성을 원본 파트와 분리하는 메타데이터 층, 커넥터 참조 사슬과 형상 추종, 미리보기가 기존 관계를 솔브해 확정 결과와 일치시키는 미리보기 정합성, 인컨텍스트 참조의 자동 관리+시점 고정 opt-in. 따라 하면 안 되는 것: 동적 억제처럼 구조가 값에 따라 바뀌는 기능의 조건 충돌 진단을 문서화하지 않는 불투명함(미확인 영역), 자연어 교체의 메이트 유지·승인 흐름을 명시하지 않은 채 자동화만 내세우는 구조.

---

## 21. Inventor·NX·CATIA 최근 어셈블리 신기능 대조 (2026-12-17 추가 조사)

§10(Inventor)·§11/§15(NX)·§14/§17(CATIA)이 다루지 않은 최근 릴리스를 각 사 공식 헬프·공식 블로그로 확인했다(전부 접근 2026-12-17). 베타 항목은 정식 기능과 구분한다.

- **Inventor 2026.2 Place and Insert — 대상 형상 주도 일괄 삽입·구속**: Place 드롭다운에 신설된 명령으로, 부품을 하나씩 넣는 대신 대상 형상(원형 모서리)을 고르면 선택한 패스너가 지정한 구멍 수만큼 자동 삽입·배치·구속된다. 면 선택 필터로 면을 고르면 조건에 맞는 모서리가 일괄 선택되고(기본은 면 위 원형 모서리 전부), 크기 필터로 지정 크기 밖 대상 모서리를 제외하며, Pick Component First로 대상 선택을 특정 컴포넌트로 제한할 수 있다. 2026.2 시점 대상은 원형 모서리만 지원된다는 한계가 공식 명시된다. 이는 §10의 AutoDrop(호버 크기 추론, 카탈로그 패스너 중심)과 방향이 반대다: 카탈로그가 아니라 임의 부품을 고른 뒤 대상 형상 집합을 선언하면 삽입+구속이 한 연산으로 끝난다. 같은 릴리스에서 Model States 개선(위임된 모델 상태 상시 펼침, 편집 중 상태 파란색 표시)과 BOM 0수량 항목 구분 스타일이 추가됐다. 출처: https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=INV2026-2-ASSEMBLY
- **Inventor 2026.1 Mate 다중 선택**: Mate 구속 생성 시 첫 선택에 메이트될 복수 대상을 Multiselect 플라이아웃으로 한 번에 고를 수 있다(편집 시에는 불가). Place Constraint 참조 문서에 What's New 2026.1로 명시된다. 즉 "기준 1개 + 대상 N개" 메이트 생성이 반복 명령이 아니라 단일 연산이며, 이는 Place and Insert와 함께 Inventor가 최근 릴리스에서 일괄 구속 UX를 밀고 있음을 보여준다. 출처: https://help.autodesk.com/view/INVNTOR/2026/ENU?guid=GUID-EBD2C784-0E71-452A-B5F2-22738D22D45A
- **NX 구속 복사·붙여넣기·재구조 보존(2025-03 공식 블로그, 당시 최신 릴리스)**: 컴포넌트를 어셈블리 안에서 재구조(restructure)해도 구속이 유지되고, 복사·붙여넣기 시 연관 구속이 같은 어셈블리 안이든 다른 어셈블리든 함께 따라가며, 외부 구속은 새 위치에 맞게 자동 갱신되거나 자동 해결 경로가 제공된다. 예시 워크플로에서는 기어를 복사해 붙이면 미해결 힌지 조인트가 resolve constraints 목록에 표시되고, 해결하면 기어 조인트 커플러만 추가하면 된다. 하위 어셈블리를 다른 파일에 붙여넣어도 힌지·커플러가 자동 보존되고, 입력 기어를 최상위로 올려도 외부 구속 해결 프롬프트 없이 자동 유지된다. 즉 복사/이동/재구조가 "형상만 복사하고 메이트는 버리는" 연산이 아니라 메이트 그래프를 함께 옮기고 끊긴 참조를 미해결 목록으로 노출하는 연산이다. 정확한 도입 버전 번호는 블로그에 명시되지 않아 **미확인**이다. 출처: https://blogs.sw.siemens.com/nx-design/nx-tips-and-tricks-cut-copy-paste-constraints-within-assemblies/
- **CATIA R2026x LEO Generative Assembly — 기계 인터페이스 예측 기반 자동 어셈블리**: R2026x FD03에서 Virtual Companion LEO의 Assembly Generation이 정식 역량으로 소개된다. 부품 집합에서 기계 인터페이스(mechanical interfaces)를 예측해 수동 배치 없이 어셈블리를 자동 생성하며, 의미 정보가 거의 없는 부품에서도 동작한다는 것이 공식 주장이다. 선행 기능인 Mechanical Interfaces Prediction은 R2026x GA 시점에 베타로 공개됐고(2025-12-19 공식 커뮤니티 공지), 예측된 인터페이스는 Interface-Based Connection Assistant로 부품 간 연결을 자동 생성하거나 공차 스키마 자동화의 출발점으로 쓰인다. 즉 CATIA는 "메이트를 빨리 거는 UX"를 넘어 "인터페이스 자체를 추론해 메이트 생성을 건너뛰는" 방향이며, 이는 §18 SolidWorks AI 패스너 인식·§20 Fusion 자연어 교체와 같은 축의 가장 강한 형태다. 단 예측 정확도·실패 시 진단·생성된 구속의 편집 가능성 세부는 공식 자료에서 **미확인**이며, 인터페이스 예측은 베타 단계임을 구분해야 한다. 출처: https://www.3ds.com/products/catia/3dexperience-catia/r2026x , https://blog.3ds.com/brands/catia/industrial-ai-catia-r2026x-fd03/ , https://3dswym.3dexperience.3ds.com/post/catia-user-community/mechanical-interfaces-prediction-beta-give-us-your-feedback_aVVf_xEyRVGOGZOpL0hvQA

배울 패턴: 대상 형상 집합을 선언하면 삽입+구속이 한 연산으로 끝나는 Place and Insert(카탈로그 종속 없는 일괄 배치), 기준 1개+대상 N개 메이트 다중 선택, 복사·재구조 시 메이트 그래프 보존+미해결 목록 노출, 인터페이스 예측으로 메이트 생성을 자동화하는 방향 자체. 따라 하면 안 되는 것: Place and Insert의 원형 모서리 한정 같은 대상 형상 제한이 발견성 없이 숨어 있는 구조, 베타 AI 예측의 정확도·실패 진단을 공개하지 않은 채 자동화만 내세우는 구조(§20 Fusion 자연어 교체와 동일한 불투명함).

---

## 22. Creo 12/13 어셈블리 신기능 대조 (2026-12-17 추가 조사)

§6·§13·§16이 다루지 않은 최근 릴리스를 PTC 공식 헬프·공식 보도자료·공식 커뮤니티로 확인했다(전부 접근 2026-12-17). 베타 항목은 정식 기능과 구분한다.

- **멀티바디 → 평면 어셈블리 변환(Creo 12.4 공식 헬프)**: 멀티바디 파트에서 평면(flat) 어셈블리를 만들면 선택한 바디마다 새 파트가 자동 생성되고 건설(construction) 바디는 기본 제외된다. 데이터 공유 방식은 바디 종류로 결정된다 — 솔리드 바디는 external copy geometry, 판금 바디는 inheritance 피처로 파트를 만들며, 솔리드 바디의 공유 방식은 바꿀 수 없다는 한계가 공식 명시된다. 라이선스가 있으면 기본 업데이트 제어와 데이터 공유 속성 전파를 제어할 수 있다. 즉 톱다운 마스터 모델(한 파트 안 다중 바디)과 생산용 어셈블리(파트 분리+BOM) 사이 전환이 수작업 분리가 아니라 연관(associative) 변환 연산이며, 변환 후에도 원본 변경이 전파되는 구조다. 출처: https://support.ptc.com/help/creo/creo_pma/r12/usascii/whats_new_pma/asm_create_flat_assembly_from_multibody_part.html
- **성능 보고(Performance Report, Creo 11 도입·12 개선)**: 파트·어셈블리 재생성(regeneration) 시간을 Compute 한 번으로 측정해 보고한다. 구조 뷰(하위 어셈블리·파트 합산 펼침)와 평면 목록(피처·파트·컴포넌트별)을 함께 제공한다. 한계도 공식 명시된다 — Family Table 인스턴스 후처리 전파 미포함, 같은 컴포넌트의 복수 발생이 전부 합산돼 어셈블리 총시간이 부정확해질 수 있음, Simplified Representation 미지원, flexible 컴포넌트·어셈블리 컷 후처리 미반영. Creo 12 공식 커뮤니티 세션은 이를 대형 어셈블리 문제 해결용 개선으로 소개한다. 즉 성능이 체감이 아니라 컴포넌트 단위 귀속(attribution) 수치로 제시되되, 측정 범위 밖 항목이 함께 공개된다. 출처: https://support.ptc.com/help/creo/creo_pma/r11.0/usascii/whats_new_pma/asm_performance_reporting.html , https://community.ptc.com/creo-parametric-tips-390/what-s-new-in-creo-12-0-173168
- **Simplified Rep를 열지 않고 생성(Creo 12)**: 공식 커뮤니티 세션 목차 기준 Creo 12에서 simplified representation을 (어셈블리를) 열지 않고 만들 수 있게 됐고, 참조 파트 정보가 파라미터로 노출된다. 세부 절차·제약은 이번 조사에서 공식 헬프 원문으로 확보하지 못해 **세부 미확인**이다. 방향 자체는 §19 SolidWorks 선택 로딩·§13 Creo 간이 표현과 같은 축 — 대형 어셈블리에서 작업 부분집합 정의를 전체 로딩 비용 없이 만드는 것이다. 출처: https://community.ptc.com/creo-parametric-tips-390/what-s-new-in-creo-12-0-173168
- **Creo 13(2026-06-10) 어셈블리 관련**: 공식 보도자료 기준 (i) Windchill에서 광역망(WAN) 경유 어셈블리 로딩 최대 70% 단축 — 단 이는 PLM 경유 원격 로딩 조건의 수치이며 로컬 열기 일반 수치가 아니다. (ii) 어셈블리 맥락 안에서의 제너레이티브 설계 최적화(부품을 분리하지 않고 어셈블리 안에서 최적화). (iii) Creo AI Assistant는 채팅 기반 설계 지침·모범 사례·문제 해결 안내가 정식이고, 3D 모델을 직접 읽어 이슈를 잡는 기능은 베타 프리뷰로 구분된다. 즉 CATIA LEO(§21, 인터페이스 예측)·Fusion 자연어 교체(§20)와 달리 Creo의 정식 AI 표면은 아직 "조작"이 아니라 "안내" 층이며, 모델 읽기조차 베타다. 전역 간섭·틈새 분석 멀티스레딩 속도 수치는 공식 보도자료에서 확인하지 못해 **미확인**으로 둔다(2차 소개에만 존재). 출처: https://www.ptc.com/en/news/2026/ptc-brings-ai-powered-guidance-to-the-design-environment-with-creo-13

배울 패턴: 멀티바디 마스터↔생산 어셈블리의 연관 변환(바디 종류별 공유 방식과 한계 명시), 성능을 컴포넌트 단위 수치+측정 범위 밖 항목 공개로 제시하는 성능 보고, 부분집합 정의를 전체 로딩 없이 만드는 방향, AI 안내(정식)와 모델 읽기(베타)의 단계 구분. 따라 하면 안 되는 것: 로딩 속도 수치가 PLM·WAN 조건인데 일반 성능처럼 읽히는 커뮤니케이션, 성능 보고가 simplified rep·flexible 후처리를 못 재는 측정 사각, 변환 시 데이터 공유 방식을 바꿀 수 없는 경직성.
