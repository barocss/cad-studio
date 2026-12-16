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


## 통합 병합 부록 (자체 조사, 2026-12-16 승인 반영)

> ID 주의(D-1): 자체 조사의 ASM-BASE ID는 기준선과 의미가 달라 그대로 쓰지 않는다. 신규 항목만 ASM-BASE-046~055로 재번호했다.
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
