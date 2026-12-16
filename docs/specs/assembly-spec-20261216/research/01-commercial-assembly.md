# 01. 상용 CAD 5종 어셈블리 기능 및 UX 체계 비교 조사

- **작성일**: 2026-12-16 (모든 공식 문서 URL 접근일: `2026-12-16`)
- **조사 대상 (5종)**: **SolidWorks**, **Autodesk Fusion 360**, **Onshape**, **Autodesk Inventor**, **PTC Creo Parametric**
- **용어 기준**: [`00-glossary.md`](../00-glossary.md) (`파트`, `인스턴스`, `베이스 파트`, `메이트`, `조인트`, `자유도(DOF)`, `하위 어셈블리`, `유연 하위 어셈블리`, `메이트 커넥터`, `구성`, `인컨텍스트 편집`, `경량 모드`, `과구속`, `참조 안정성(TNP)`, `간섭 검사`, `틈새 검사`, `분해 뷰`, `BOM`, `어셈블리 컷`, `접촉 세트`)
- **원칙**: 모든 기능 기술은 각 벤더 공식 헬프/문서 URL(`2026-12-16` 접근)을 근거로 하며, 공식 문서에서 직접 확인하지 못한 세부 항목은 `미확인`으로 명시함.

---

## 1. 5개 상용 CAD 횡단 비교 요약

| 비교 축 | SolidWorks | Fusion 360 | Onshape | Autodesk Inventor | PTC Creo Parametric |
|---|---|---|---|---|---|
| **문서·파일 모델** | 분리 파일(`.SLDPRT`/`.SLDASM`/`.SLDDRW`) + Virtual Component 내장 옵션 | 통합 설계 문서(내부 Component) + 외부 링크(Xref / Break Link) 혼합 | 단일 클라우드 Document 내 다중 탭(`Part Studio` / `Assembly` / `Drawing`), 버전·브랜치 | 분리 파일(`.ipt`/`.iam`/`.idw`/`.ipn`) + Project/Vault | 분리 파일(`.prt`/`.asm`/`.drw`) + Windchill PDM |
| **구속 패러다임** | **면·축·점 기반 다중 메이트 누적** (Standard + Advanced + Mechanical) | **1-스텝 조인트 중심**(7종 Joint + As-Built Joint + Rigid Group + Joint Origin) | **메이트 커넥터 기반 1-스텝 메이트**(9종 Mate + 5종 Relation) | **혼합형**: 레거시 Constraint(Mate/Angle/Tangent/Insert/Symmetry) + 6종 Joint | **Constraint Set + 사전정의 메커니즘 연결**(Pin/Slider/Cylinder/Planar/Ball/Weld/Slot 등) |
| **자유도(DOF) 표현** | 트리 접두어 `(-)` 부족 / `(f)` 고정 / `(+)` 과구속 | 타임라인·브라우저 및 드래그 반응(조인트 아이콘으로 운동 유형 표시) | 드래그 직관 + Named Positions / Animate | `Degrees of Freedom Analysis` 표시(화살표 글리프) | `Mechanism Design` DOF 분석 + 배치 대시보드 `Fully Constrained` / `Allow Assumptions` |
| **과구속 진단 UX** | **MateXpert** (충돌 부분집합 자동 격리 + 원클릭 억제/진단) | 타임라인 경고 아이콘 + 충돌 조인트 하이라이트 | 빨간색 메이트 아이콘 + 호버 시 원인 툴팁, 자동 솔버 롤백 방지 | **Design Doctor** (빨간 십자 아이콘 → 충돌 구속 일괄 목록·억제/삭제) | Placement Dashboard 경고 + `Diagnostics` 충돌 구속 목록 |
| **부품 배치·패스너** | Insert Component + SmartMates(Alt+드래그) + Hole Wizard 연동 **Smart Fasteners** | Insert into Current Design + **Insert Fastener**(구멍 인식 자동 배치) + Copy/Paste New | Insert + **Snap Mode** + **Replicate**(동일 홀 패턴 자동 복제) + **Standard Content** | Place + **Bolted Connection Generator**(Design Accelerator) + Associative Mirror | Assemble + **Component Interfaces**(자동 스냅) + Intelligent Fastener(IFX) |
| **하위 어셈블리** | Rigid 기본, **Flexible** 속성 전환 (성능 주의) | 컴포넌트 자체가 하위 어셈블리, **기본 유연(자유도 유지)** + Rigid Group으로 고정 | **기본 유연(Always Flexible)** — 모든 하위 어셈블리 자유도가 상위로 자동 전파 | Rigid 기본, **Flexible** 토글 (오커런스별 전환) | Rigid 기본, **Flexible Components** (치수·파라미터 변형 포함) |
| **대형 어셈블리·경량** | Lightweight Mode + Large Design Review(LDR) + SpeedPak | 그래픽 디테일 저하/링크 분리 권장 (전용 Lightweight 파일 모드 없음) | 클라우드 서버 스트리밍 LOD + **Performance Panel** | **Express Mode** + **Model States** (구 LOD 대체) + Shrinkwrap | **Simplified Representations** (Graphics/Geometry/Master/Light Graphics) + Shrinkwrap |
| **모션·접촉** | Collision Detection / Physical Dynamics 드래그 + Motion Study(Animation / Basic Motion / Motion Analysis) | **Contact Sets** (All / Selected Pairs) + Motion Link + Motion Study | **Animate Mate** + **Simulation**(비동기 FEA; 실시간 물리 접촉 드래그는 제한적) | **Contact Solver** + **Drive Constraint** + **Dynamic Simulation** | **Mechanism Design(MDX)** / **Mechanism Dynamics(MDO)** (힘·토크·캠·접촉) |

---

## 2. 제품별 상세 분석

### 2.1 SolidWorks

- **주요 공식 출처** (접근일 `2026-12-16`):
  - External References / Virtual Components / Flexible Sub-Assemblies / Lightweight / Replace / Design Table:
    - https://help.solidworks.com/2026/english/SolidWorks/sldworks/c_External_References.htm?id=7.6.5
    - https://help.solidworks.com/2024/English/SolidWorks/sldworks/c_VC_Virtual_Components_Overview.htm
    - https://help.solidworks.com/2024/English/SolidWorks/sldworks/c_Flexible_Sub-Assemblies.htm
    - https://help.solidworks.com/2014/English/solidworks/sldworks/c_lightweight_components_swassy.htm
    - https://help.solidworks.com/2027/english/SolidWorks/sldworks/HIDD_DVE_REPLACE_COMPS.htm
    - https://help.solidworks.com/2026/english/SolidWorks/sldworks/c_Design_Table_Configurations.htm
  - Mates / MateXpert / SmartMates / Collision / Physical Dynamics / Fasteners:
    - https://help.solidworks.com/2025/english/SolidWorks/sldworks/c_Standard_Mates_SWassy.htm
    - https://help.solidworks.com/2025/english/SolidWorks/Sldworks/c_Mechanical_Mates.htm
    - https://help.solidworks.com/2024/English/SolidWorks/sldworks/c_MateXpert_Overview_SWassy.htm
    - https://help.solidworks.com/2011/english/SolidWorks/sldworks/LegacyHelp/Sldworks/Assem_1/SmartMates_Overview.htm
    - https://help.solidworks.com/2022/english/solidworks/sldworks/t_Collision_Detection_SWassy.htm
    - https://help.solidworks.com/2014/English/solidworks/sldworks/t_Physical_Dynamics_SWassy.htm
    - https://help.solidworks.com/2016/english/SolidWorks/sldworks/c_smart_fasteners_overview.htm
  - Inspection / BOM / Exploded / Motion:
    - https://help.solidworks.com/2020/english/SolidWorks/sldworks/c_Interference_Detection.htm?id=8.8.3
    - https://help.solidworks.com/2027/english/SolidWorks/sldworks/c_Clearance_Verification_SWassy.htm
    - https://help.solidworks.com/2019/English/SolidWorks/sldworks/c_Bill_of_Materials1.htm
    - https://help.solidworks.com/2023/English/SolidWorks/sldworks/t_Inserting_Auto_Balloons.htm
    - https://help.solidworks.com/2026/english/SolidWorks/sldworks/t_Creating_Exploded_Views.htm
    - https://help.solidworks.com/2019/English/SolidWorks/motionstudies/c_introduction_to_motion_studies.htm
    - https://help.solidworks.com/2020/english/solidworks/motionstudies/t_detecting_interference_motion.htm

- **문서 모델**:
  - 파트(`.SLDPRT`), 어셈블리(`.SLDASM`), 도면(`.SLDDRW`)이 파일 단위로 엄격히 분리되며, 어셈블리 내 임시 부품은 `Virtual Component`로 내부 저장 후 외부 파일로 추출 가능.
  - 인컨텍스트 편집 시 트리 접미사 `->`(활성 외부 참조), `->*`(잠김), `->x`(끊어짐), `->?`(문맥 이탈)로 참조 상태를 가시화(`c_FeatureManager_Design_Tree_Conventions.htm`).
  - 하위 어셈블리는 기본 `Rigid`이며 오커런스별 `Flexible` 전환 가능. Excel 기반 **설계 테이블**(`Design Table`)로 구성별 치수·부품 억제·구성을 일괄 제어.
  - **Replace Components**는 동일/유사 위상의 면을 자동 재매핑(`Re-attach Mates`)하며, 대형 어셈블리는 **Lightweight** 모드(모델 데이터 지연 로드) 및 **Large Design Review**로 수천 부품 표시.
- **메이트/조인트 체계**:
  - **3계층 메이트**:
    - Standard: `Coincident`, `Parallel`, `Perpendicular`, `Tangent`, `Concentric`, `Lock`, `Distance`, `Angle`.
    - Advanced: `Profile Center`, `Symmetric`, `Width`, `Path`, `Linear/Linear Coupler`, `Limit Distance/Angle`.
    - Mechanical: `Cam`, `Slot`, `Hinge`, `Gear`, `Rack Pinion`, `Screw`, `Universal Joint`.
  - **자유도(DOF) 및 과구속 UX**: 트리의 부품명 앞 접두어 `(-)`(자유도 남음), `(f)`(고정), `(+)`(과구속)로 즉시 인지. 오류 시 노랑(경고)/빨강(충돌) 배지 표시 후 **MateXpert**가 모순을 일으키는 최소 메이트 부분집합(Subset)을 자동 격리해 원클릭 억제/편집 유도.
  - **드래그 솔버**: 일반 드래그 외에 **Collision Detection**(충돌 시 정지 + 충돌면 하이라이트 + 경고음)과 **Physical Dynamics**(부품이 다른 부품을 물리적으로 밀며 구동) 지원.
- **부품 배치 UX**:
  - `Insert Component`로 파일 삽입(첫 부품 자동 고정), `Alt+드래그` **SmartMates**로 원통/평면 자동 메이트 추론, **Copy with Mates**, Linear/Circular/Pattern-Driven/Mirror Component 패턴.
  - **Smart Fasteners**: Hole Wizard 구멍을 자동 인식해 규격 볼트·와셔·너트 스택을 일괄 삽입 및 메이트 체결.
- **검사·제조·모션**:
  - **Interference Detection**(체적·접촉 일치 옵션·패스너 무시·하위 어셈블리 내부 무시), **Clearance Verification**(최소 간극 임계값 위반 목록), **Mass Properties**(총질량·무게중심·관성 텐서).
  - **BOM**: `Top-level only`, `Parts only`, `Indented` 3종 + 도면 **Auto Balloon** + **Exploded View** + **Assembly Features**(어셈블리 컷/구멍).
  - **Motion Study**: `Animation` → `Basic Motion`(모터·스프링·중력·접촉) → `Motion Analysis`(ADAMS 기반 힘·토크·마찰·간섭 애니메이션) 3단계.
- **우리가 배울 UX 패턴**:
  - 트리 접두어 `(-)` / `(f)` / `(+)`로 클릭 없이 전체 어셈블리 구속 상태를 한눈에 읽게 하는 정보 밀도.
  - **MateXpert**의 "충돌 최소 부분집합 격리 + 원클릭 억제" 진단 흐름.
  - **Copy with Mates** 및 **Smart Fasteners**(구멍 기반 일괄 패스너 배치).
  - 간섭 검사에서 `Coincident faces as interference` 토글과 `Create fasteners folder` 분리.
- **따라 하면 안 되는 복잡도**:
  - 1개 회전 관절을 만들기 위해 `Concentric + Coincident` 2~3개 메이트를 일일이 거는 구시대적 다중 메이트 반복.
  - 파일 경로 깨짐·외부 참조 순환(`->?`) 관리 부담과 Excel 프로세스에 종속된 설계 테이블 UX.
  - `Standard / Advanced / Mechanical` 20+ 메이트 탭과 3단계 Motion 애드인 분절.

---

### 2.2 Autodesk Fusion 360

- **주요 공식 출처** (접근일 `2026-12-16`):
  - Joints / Joint Origin / As-Built / Contact Sets / Capture Position / Edit in Place:
    - https://help.autodesk.com/view/fusion360/ENU/?contextId=ASM-JOINTS
    - https://help.autodesk.com/view/fusion360/ENU/?contextId=ASM-JOINT-ORIGIN
    - https://help.autodesk.com/view/fusion360/ENU/?contextId=ASM-CONSTRAIN-COMPONENTS
    - https://help.autodesk.com/view/fusion360/ENU/?guid=ASM-NEW-CONTACT-SET
    - https://help.autodesk.com/view/fusion360/ENU/?contextId=ASM-CAPTURE-POSITION
    - https://help.autodesk.com/view/fusion360/ENU/?contextId=ASM-EDIT-COMP-PARENT
  - Fasteners / Configurations / Interference / BOM / Drawings / Large Assemblies:
    - https://help.autodesk.com/view/fusion360/ENU/?contextId=SLD-INSERT-FASTENER
    - https://help.autodesk.com/view/fusion360/ENU/?contextId=CFG-OVERVIEW
    - https://help.autodesk.com/view/fusion360/ENU/?contextId=DESIGN-INSPECT-INTERFERENCE-CMD
    - https://help.autodesk.com/view/fusion360/ENU/?contextId=ASM-FUSION-BOM
    - https://help.autodesk.com/view/fusion360/KOR/?guid=DWG-CREATE-PARTS-LIST
    - https://help.autodesk.com/view/fusion360/ENU/?caas=caas%2Fsfdcarticles%2Fsfdcarticles%2FPerformance-issues-when-working-with-large-assemblies-in-Fusion-360-and-HSM.html

- **문서 모델**:
  - 단일 문서 내 내부 컴포넌트(하향식 설계)와 외부 링크 컴포넌트(`Insert into Current Design` → Xref, 필요 시 `Break Link`)를 자유롭게 혼용.
  - 하위 컴포넌트의 내부 조인트는 **기본적으로 유연(Flexible)**하게 동작하며, 묶고 싶을 때만 `Rigid Group` 적용.
  - 외부 링크 컴포넌트는 **Edit in Place**로 상위 어셈블리 맥락을 유지한 채 인컨텍스트 편집(연관 참조 생성 옵션 포함).
  - 클라우드 내장 **Configurations**(테이블 기반 파라미터·억제·외관·조인트 값 전환) 지원. 단, 전용 Lightweight 파일 모드는 없어 대형 어셈블리 성능 한계가 공식 문서에도 언급됨.
- **메이트/조인트 체계**:
  - **7종 조인트 중심**(`ASM-JOINTS`): `Rigid`, `Revolute`, `Slider`, `Cylindrical`, `Pin-Slot`, `Planar`, `Ball` + 현재 위치 유지 체결 **As-Built Joint** + **Rigid Group** + **Tangent Relationship** + **Motion Link**(기어·풀리·스크류 비율 연동).
  - **Joint Origin**: 면/모서리 위 호버만으로 중심·중점·모서리 9점 스냅 프레임을 즉시 프리뷰하고 1-스텝으로 조인트 생성(생성 직후 운동 애니메이션 프리뷰 재생).
  - **드래그 & 접촉**: 자유도 남은 부품은 뷰포트 직접 드래그 시 실시간 추종하며, 이동 후 `Capture Position` / `Revert Position` 배너로 위치 확정 여부를 명시적으로 선택. **Contact Sets**(`Enable All Contact` 또는 `New Contact Set` 쌍 지정) 활성화 시 물리 접촉 정지 드래그.
- **부품 배치·검사·제조·모션**:
  - **Insert Fastener**로 구멍 형상에 맞는 표준 패스너 자동 스냅 배치, `Copy / Paste`(인스턴스 공유) vs `Paste New`(독립 복사), Rectangular/Circular Pattern.
  - **Interference** 검사(체적 및 교차 바디 표시, `Include Coincident Faces` 옵션), **Measure**, **Physical Properties**, **BOM**(`Fusion BOM` + 도면 `Parts List` 및 풍선 자동 배치), **Animation** 워크스페이스(분해 뷰·스토리보드·도면 연동).
  - **Motion Study**: 키프레임 타임라인으로 여러 조인트를 동시 구동하며 조인트 한계(Minimum/Maximum/Rest) 설정 지원. (고급 힘/토크 동역학 시뮬레이션은 별도 Simulation 영역 — 세부 연동은 `미확인`).
- **우리가 배울 UX 패턴**:
  - **단일 조인트 + Joint Origin 호버 스냅 + 생성 직후 운동 프리뷰**: 초보자도 2~3클릭으로 관절을 만들고 즉시 움직임을 확인하는 최상의 현대적 UX.
  - **As-Built Joint**: 이미 모델링 위치에 놓인 부품들을 위치 이동 없이 1클릭으로 관절화.
  - **Capture / Revert Position** 명시적 배너: 드래그 실험 후 의도치 않은 좌표 오염 방지.
  - **Contact Sets**의 전체/쌍별 선택 모델.
- **따라 하면 안 되는 복잡도**:
  - 타임라인(히스토리)과 컴포넌트 활성화(`Activate Component`) 상태가 얽혀 피처가 엉뚱한 컴포넌트에 들어가는 혼란.
  - 드래그할 때마다 `Capture Position` 아이콘이 타임라인을 오염시키는 문제.
  - Lightweight 모드 부재로 대형 어셈블리에서 급격한 성능 저하.

---

### 2.3 Onshape

- **주요 공식 출처** (접근일 `2026-12-16`):
  - Assembly / Mate Connector / Mates / Relations / Snap Mode / Replicate / In-Context:
    - https://cad.onshape.com/help/Content/Assembly/assembly.htm
    - https://cad.onshape.com/help/Content/PartStudio/mate_connector.htm
    - https://cad.onshape.com/help/Content/Assembly/mates.htm
    - https://cad.onshape.com/help/Content/Assembly/relations.htm
    - https://cad.onshape.com/help/Content/Assembly/snap_mode.htm
    - https://cad.onshape.com/help/Content/Assembly/replicate.htm
    - https://cad.onshape.com/help/Content/Assembly/modeling_in_context.htm
  - Configurations / Replace / Standard Content / Interference / BOM / Exploded / Performance:
    - https://cad.onshape.com/help/Content/PartStudio/configurations.htm
    - https://cad.onshape.com/help/Content/Assembly/replace_instance.htm
    - https://cad.onshape.com/help/Content/Assembly/standard_content.htm
    - https://cad.onshape.com/help/Content/View/interference_detection.htm
    - https://cad.onshape.com/help/Content/Assembly/bill_of_material.htm
    - https://cad.onshape.com/help/Content/Assembly/exploded_views.htm
    - https://cad.onshape.com/help/Content/Assembly/named_positions.htm
    - https://cad.onshape.com/help/Content/Home/performance_panel.htm

- **문서 모델**:
  - 브라우저 네이티브 클라우드 문서(`Document`) 안에 `Part Studio`(다중 파트 하향식 설계), `Assembly`(조립·구속), `Drawing` 탭이 공존하며 Git과 유사한 **Version / Branch / Merge** 체계 내장.
  - **모든 하위 어셈블리는 항상 유연(Always Flexible)**하며, 강체 묶음이 필요하면 `Group` 메이트 사용.
  - **In-Context Modeling**은 어셈블리의 특정 포즈 스냅샷(`Context`)을 Part Studio에 투영해 순환 참조와 성능 저하를 구조적으로 차단(명시적 `Update context` 모델).
  - **Configurations**로 파트·어셈블리 변형을 테이블/체크박스/입력으로 구성, **Replace Instances**로 메이트 커넥터 유지하며 부품 대체.
  - **대형 어셈블리**: 서버 측 스트리밍 테셀레이션/LOD + **Performance Panel**로 병목 파트·재생성 시간 진단.
- **메이트/조인트 체계**:
  - **메이트 커넥터(Mate Connector)**가 유일한 1급 기준 프레임(원점 + X/Y/Z 3축). 암묵적(호버 자동 스냅, `Shift`로 면 잠금) 또는 명시적(Part Studio에 사전 정의) 커넥터 2개를 맞추면 **단일 메이트로 6자유도 중 필요한 축만 정확히 구속**:
    - 9종 메이트(`mates.htm`): `Fastened`, `Revolute`, `Slider`, `Planar`, `Cylindrical`, `Pin Slot`, `Ball`, `Parallel`, `Tangent` (+ `Group` 강체 묶음).
    - 5종 릴레이션(`relations.htm`): `Gear`, `Rack and Pinion`, `Screw`, `Linear`, `Tangent` (기존 메이트 2개를 연결).
  - **과구속 진단**: 충돌 메이트는 리스트에서 빨간색 아이콘으로 즉시 표시되고 호버 시 충돌 이유 표시. `Limits`(최소/최대 범위)를 각 메이트 대화상자 안에서 직접 설정.
  - **드래그**: 자유도가 있는 부품은 즉시 실시간 드래그 및 **Animate**(메이트 구동 애니메이션) 가능. (실시간 물리 충돌/접촉 드래그 정지는 기본 어셈블리 드래그에서 미지원 — `미확인` 또는 제한적).
- **부품 배치·검사·제조**:
  - **Insert**(현재 문서 Part Studio/Assembly 또는 타 문서 버전 링크) + **Snap Mode**(배치와 동시에 메이트 커넥터 스냅 체결) + **Replicate**(볼트 1개만 메이트하면 동일 형상 구멍 전체에 자동 복제·메이트!) + **Standard Content**(ISO/ANSI 볼트·너트·와셔 자동 사이징).
  - **Interference Detection**(빨간 교차 볼륨 하이라이트), **Mass Properties**, **BOM**(Flattened / Structured, 커스텀 컬럼, 도면 Callout/Balloon 자동 동기화), **Exploded Views**(다단계 분해 + 라인 추적), **Named Positions**(저장 가능한 포즈 스냅샷).
- **우리가 배울 UX 패턴 (웹 네이티브 BaroCSS Studio의 최우선 벤치마크)**:
  - **암묵적/명시적 Mate Connector + Shift 면 잠금**: 180개 원시 ID 드롭다운을 완전히 없애고 3D 뷰포트 호버만으로 2클릭 메이트 체결을 완성하는 가장 깔끔한 웹 CAD 패턴.
  - **Replicate**: 패스너·반복 부품 배치를 10× 단축하는 마법 같은 UX.
  - **Named Positions** & **Exploded Views**의 비파괴 우측 플라이아웃 구조.
  - **Context 스냅샷 기반 인컨텍스트 편집**: 순환 참조를 원천 차단.
  - **Performance Panel**: 대형 어셈블리 병목 투명화.
- **따라 하면 안 되는 복잡도**:
  - 실시간 물리 접촉 드래그(Contact Set) 부재로 기구 간섭을 드래그 중 즉시 못 잡는 한계.
  - `Part Studio`와 `Assembly` 탭 간 왕복이 잦아 단순 어셈블리에서도 탭 전환 피로가 누적되는 점.

---

### 2.4 Autodesk Inventor

- **주요 공식 출처** (접근일 `2026-12-16`):
  - Model States / Flexible Assemblies / iAssemblies / Replace / Associative Mirror / Express Mode:
    - https://help.autodesk.com/view/INVNTOR/2026/ENU/?guid=GUID-10C77F6B-8D08-4A1D-8DB9-1E7B1BEA7FC8
    - https://help.autodesk.com/view/INVNTOR/2011/ENU/caas.html?url=caas/vhelp/help-dev-autodesk-com/v/Inventor/enu/2011/Help/User-s-Guide/104Assemblies/1449Representations/1452Flexibleassemblies.html
    - https://help.autodesk.com/view/INVNTOR/2026/ENU/?guid=INV2026-ASSOCIATIVE-MIRROR
  - Constraints / Joints / DOF / Design Doctor / Dynamic Simulation / Interference / BOM:
    - https://help.autodesk.com/view/INVNTOR/2012/ENU/caas.html?url=caas/vhelp/help-dev-autodesk-com/v/Inventor/enu/2012/Help/0073-Autodesk73/0460-Assembli460/0461-Build-as461/0494-Constrai494/0496-Assembly496.html
    - https://www.autodesk.com/support/technical/article/caas/tsarticles/ts/UcVKpQ3ZKGYyltFXhMJBp.html
    - https://help.autodesk.com/view/INVNTOR/2012/ENU/caas.html?url=caas/vhelp/help-dev-autodesk-com/v/Inventor/enu/2012/Help/0073-Autodesk73/0074-Getting-74/0081-Create-D81/0104-Assembli104/0107-Assembly107/0108-Degrees-108.html
    - https://help.autodesk.com/view/INVNTOR/2013/ENU/caas.html?url=caas/vhelp/help-dev-autodesk-com/v/Inventor/enu/2013/Help/1310-Autodesk1310/1946-Design-O1946/1947-Find-and1947.html
    - https://help.autodesk.com/view/INVNTOR/2013/ENU/caas.html?url=caas/vhelp/help-dev-autodesk-com/v/Inventor/enu/2013/Help/1310-Autodesk1310/3232-Dynamic-3232/3262-Dynamic-3262/3271-Simulati3271.html
    - https://help.autodesk.com/view/INVNTOR/2022/ENU/?contextId=REDIRECT_IDD_BOM_DELEGATION

- **핵심 특징**:
  - **문서 모델**: 분리 파일(`.ipt`/`.iam`/`.idw`/`.ipn` 프레젠테이션 분해 파일). **Model States**가 구성·억제·경량 대체(Substitutes)를 단일 체계로 통합, **Express Mode**로 대형 어셈블리 고속 열기.
  - **구속·진단**: 전통 `Constraint`(`Mate/Flush`, `Angle`, `Tangent`, `Insert`, `Symmetry`, `Motion`, `Transitional`)와 6종 `Joint`(`Rigid`, `Rotational`, `Slider`, `Cylindrical`, `Planar`, `Ball`) 병존. **Degrees of Freedom Analysis**로 뷰포트에 직접 병진/회전 화살표 글리프 시각화! 오류 시 **Design Doctor**가 마법사 형태로 충돌 구속을 격리·억제·삭제 안내.
  - **드래그·모션**: `Contact Solver`(접촉 세트 기반 실시간 물리 충돌 드래그), `Drive`(단일 구속/조인트 구동 + 충돌 시 정지), **Dynamic Simulation**(힘·토크·마찰·중력 다물체 동역학).
  - **배치·BOM**: **Design Accelerator — Bolted Connection**(구멍 생성과 볼트/와셔/너트 배치 동시), **BOM**(`Model Data` / `Structured` / `Parts Only` + `Virtual Component` + `Reference`/`Phantom` BOM 구조).
- **우리가 배울 UX 패턴**:
  - **뷰포트 자유도(DOF) 화살표 글리프 시각화**: 부품에 남은 이동/회전 축을 3D 공간에 직관적으로 그려줌.
  - **Design Doctor**의 원인 격리 → 제안 액션 흐름.
  - **BOM 구조 분류**(`Normal / Phantom / Reference / Purchased / Inseparable`)로 제조 BOM 정확도 확보.
- **따라 하면 안 되는 복잡도**:
  - `Constraint`와 `Joint` 두 가지 구속 체계를 동시에 노출해 초보자·숙련자 모두 혼란.
  - 분해 뷰를 별도 `.ipn`(Presentation) 파일로 쪼개 관리하는 파일 파편화.

---

### 2.5 PTC Creo Parametric

- **주요 공식 출처** (접근일 `2026-12-16`):
  - Component Placement / Predefined Constraint Sets / Exploded Views / Global Clearance / DOF:
    - https://support.ptc.com/help/creo/creo_pma/r12/usascii/assembly/asm/About_the_Component_Placement_User_Interface.html
    - https://support.ptc.com/help/creo/creo_pma/r12/usascii/assembly/asm/About_Predefined_Constraint_Sets.html
    - https://support.ptc.com/help/creo/creo_pma/r12/usascii/assembly/asm/About_Exploded_Views.html
    - https://support.ptc.com/help/creo/creo_pma/r12/usascii/fundamentals/fundamentals/To_Display_Global_Clearance_Information.html
    - https://support.ptc.com/help/creo/creo_pma/r12/usascii/simulate/mech_des/degs_freedom.html
    - https://support.ptc.com/help/creo/creo_pma/r12/korean/fundamentals/fundamentals/about_model_analysis.html

- **핵심 특징**:
  - **문서 모델**: 분리 파일(`.prt`/`.asm`), **Simplified Representations**(`Master / Geometry / Graphics / Light Graphics / Exclude`) 및 **Shrinkwrap**으로 수만 부품 대형 어셈블리 제어. `Flexible Components`는 어셈블리별 스프링 길이·치수 변형까지 지원.
  - **구속·메커니즘**: 배치 대시보드 하나로 정적 구속(`Coincident`, `Distance`, `Angle`, `Parallel`, `Normal`, `Tangent`, `Centered`, `Default`)과 **Predefined Constraint Sets**(기구 조인트: `Pin`, `Slider`, `Cylinder`, `Planar`, `Ball`, `Weld`, `Bearing`, `General`, `6DOF`, `Slot`, `Gimbal`)를 통합. **Allow Assumptions** 옵션으로 불완전 구속 자동 추정 가능.
  - **검사·모션**: **Global Interference / Global Clearance** 분석, **Explode States** 다중 분해 상태 저장, **Mechanism Design(MDX)** / **Mechanism Dynamics(MDO)**로 자유도 분석·서보 모터·힘/토크·캠/기어/슬롯/접촉 동역학 수행.
- **우리가 배울 UX 패턴**:
  - 배치 대시보드에서 정적 구속과 기구 조인트(`Pin`/`Slider`/`Cylinder` 등)를 하나의 일관된 UI로 통합한 점.
  - 다중 **Explode States** 저장 및 **Global Clearance** 일괄 검사.
- **따라 하면 안 되는 복잡도**:
  - `Allow Assumptions` 암묵적 추정과 깊은 대시보드 탭 계층으로 인한 가파른 학습 곡선.
  - `Simplified Rep` 수동 관리 오버헤드.

---

## 3. BaroCSS Studio에 적용할 상용 UX 수렴 원칙 (Top 5)

1. **Onshape + Fusion 360의 1-스텝 메이트/조인트 모델 채택**: 3D 호버 스냅 **메이트 커넥터** 2클릭으로 관절/체결을 완료하고(원시 ID 드롭다운 폐기), 생성 즉시 운동 프리뷰와 `Limits` 편집을 동일 패널에 제공.
2. **SolidWorks + Inventor의 실시간 상태·진단 가시화**: 트리에서 `(f)` 고정 / `(-)` 자유도 남음 / `(0)` 완전 구속 / `(!)` 충돌을 즉시 읽고, 3D 뷰포트에 남은 DOF 화살표를 표시하며, 충돌 시 **MateXpert/Design Doctor 식 원인 격리 + 원클릭 억제/편집** 제공.
3. **Fusion 360의 Contact Sets + Capture/Revert Position**: 드래그 시 실시간 솔버 추종 + 접촉 정지, 실험적 포즈 이동 후 명시적 확정/복원.
4. **Onshape의 Replicate + Named Positions + Context 스냅샷**: 반복 부품/패스너 자동 복제, 비파괴 포즈/분해 상태 저장, 순환 참조 없는 인컨텍스트 편집.
5. **피해야 할 안티패턴**: SolidWorks/Inventor의 이중 구속 체계(Constraint vs Joint 분절), 별도 파일 파편화(`.ipn` 등), Excel 의존 설계 테이블, 불필요한 리본/패널 과밀.

---

## 4. 미확인 항목
- **NX / CATIA**: 본 조사는 요구 최소 4종을 초과하는 5종(SolidWorks, Fusion 360, Onshape, Inventor, Creo)을 공식 문서 기반으로 완료했으며 NX/CATIA는 범위 외(`미확인`).
- **Fusion 360 고급 힘·토크 동역학 시뮬레이션(Simulation 확장)**: Motion Study 외 동역학 연동 세부 규격은 `미확인`.
- **Onshape 실시간 물리 접촉 드래그**: 공식 어셈블리 드래그에서 물리 접촉 정지 지원 여부는 `미확인`(Animation/Limits 위주 확인).
