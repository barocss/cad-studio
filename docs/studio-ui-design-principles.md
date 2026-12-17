# BaroCSS CAD Studio UI 설계 원칙

작업공간과 패널이 늘어남에 따라 사용자가 현재 맥락에서 다음에 해야 할 행동을 화면만 보고 파악할 수 있도록 7가지 전역 UI 설계 원칙을 정의합니다. 새 패널, 리본 명령, 다이얼로그를 추가하거나 수정할 때 이 문서와 하단 PR 체크리스트를 함께 확인합니다.

## 1. 맥락 선언 (Context First)
- **기준**: 모든 작업공간·패널·인스펙터는 현재 대상(문서/파트/어셈블리/도면 시트)과 현재 모드를 상단에 분명히 표시합니다. 현재 맥락에서 실행할 수 없는 도구는 기본 표면에서 접거나 비활성 사유와 함께 구분합니다.
- **적용 사례**:
  - 6개 작업공간 구분 (`apps/cad-studio/src/app/workspaceIa.ts`: `Design`, `Assemble`, `Draw`, `Manufacture`, `Simulate`, `Render`)
  - 단일 목적 컨텍스트 인스펙터 (`InspectorSurfaceId` in `apps/cad-studio/src/app/workspaceIa.ts`)
  - 프로덕션 시트 활성 시 ISO 128 미리보기 안내 및 `Standard Sheet` 복귀 버튼 (`apps/cad-studio/src/ui/drawing/ProductionSheetControls.tsx`)
- **현재 위반 사례**:
  - 어셈블리 작업공간에서 설계 도구가 기본 펼쳐짐 (`#836`)
  - 도면 프로덕션 시트 전환 시 기존 주석이 가려지던 문제 (`#855`, 안내 및 복귀 버튼 반영 완료)

## 2. 리본 2단 계층 (Progressive Domain Ribbon)
- **기준**: 설계 리본은 기본 작업에 필요한 `Solid` 도메인을 항상 노출하고, 특수 도메인(`Surface`, `Mesh`, `SubD`, `Sheet`, `Plastic`, `Frames`, `Parts`)은 문서에 해당 피처가 있거나 도메인 팩이 활성화되거나 명령 팔레트로 호출되었을 때 전면 탭에 승격합니다. 비활성 도메인은 접힌 "더 보기" 메뉴 뒤에 두어 발견 가능성을 유지합니다.
- **적용 사례**:
  - 도메인 팩 감지 및 해석 (`detectDocumentDomainPacks`, `resolveActiveDomainPacks` in `apps/cad-studio/src/app/workspaceIa.ts`)
  - 리본 도메인 분할 및 명령 역매핑 (`detectDocumentDesignDomains`, `partitionDesignDomains`, `domainForCommandId` in `apps/cad-studio/src/app/designRibbonDomains.ts`)
- **현재 위반 사례**:
  - `visibleDesignDomains()` 호출부가 항상 8개 도메인 탭을 모두 노출 (`#859`, 하위 호환 유지를 위해 `partitionDesignDomains()` 추가)
  - `Sheet`/`Frame`이 Design 도메인과 Manufacture 탭 양쪽에 중복 노출 (`#859`)

## 3. 다음 입력 문장 표시 (Actionable Next Input)
- **기준**: 입력이 필요한 패널이나 도구는 상단에 "지금 선택하거나 입력할 항목"을 짧은 한 문장으로 안내합니다. 확정/적용 버튼이 비활성화될 때는 비활성 이유를 바로 옆에 표시합니다.
- **적용 사례**:
  - `ProgressivePanel` 공통 컴포넌트의 `nextInput` / `disabledReason` 슬롯 (`apps/cad-studio/src/ui/ProgressivePanel.tsx`)
  - 상세 뷰 공간 부족(`room`) 시 축척 축소·시트 확대·`Auto-place` 안내 (`detailMissingMessage` in `apps/cad-studio/src/ui/drawing/DetailsList.tsx`)
- **현재 위반 사례**:
  - 해석/제조 패널에서 현재 단계와 다음 필수 입력이 한눈에 보이지 않음 (`#860`)

## 4. 고급 옵션 접기 (Default-Simple Progressive Disclosure)
- **기준**: 패널은 가장 자주 쓰는 기본 경로만 펼치고, 고급 옵션·조건식·보조 파라미터는 기본 접힘 상태로 둡니다. 접힌 상태에서도 고급 옵션의 존재가 보이고, 기본값과 다른 값이 하나 이상 설정되어 있으면 헤더에 변경 배지를 표시합니다.
- **적용 사례**:
  - `ProgressivePanel` 및 `computeProgressiveHeaderState` (`apps/cad-studio/src/ui/ProgressivePanel.tsx`)
- **현재 위반 사례**:
  - 단면 보기 패널에서 모드 4종·조건식·축 버튼이 기본 펼쳐짐 (`#835`)
  - 해석 패널에서 재질/경계조건/솔버/스터디/외부 브리지 섹션이 동시 노출 (`#860`)

## 5. 매니퓰레이터 ↔ 수치 단일 컨트롤 (Single Source Manipulator)
- **기준**: 뷰포트의 3D 기즈모/드래그 핸들과 패널의 수치 입력은 동일한 선택 대상 기준점과 동일한 상태 값을 공유합니다. 기즈모는 문서 원점이 아니라 선택된 부품/피처의 기준점에 부착합니다.
- **적용 사례**:
  - 상세 뷰 크롭/시트 드래그와 패널 입력의 동일 설정 객체 연동 (`apps/cad-studio/src/ui/drawing/detailCropEdit.ts`)
- **현재 위반 사례**:
  - 이동 기즈모가 선택 부품이 아닌 문서 원점에 표시됨 (`#840`)

## 6. 명령 검색·단축키 일관성 (Single Shortcut Registry)
- **기준**: 동일 명령의 단축키 표기는 리본 툴팁·버튼·명령 팔레트·도움말에서 단일 소스를 사용합니다. 명령 팔레트 결과에는 현재 작업공간에서의 사용 가능 여부와 명령 위치를 구분해 표시합니다.
- **적용 사례**:
  - 공용 키캡 컴포넌트 (`kbd.tsx`)
- **현재 위반 사례**:
  - 일부 명령의 팔레트/리본 단축키 표기 불일치 및 작업공간 맥락 필터 부재 (`#861`)

## 7. 빈 화면 첫 행동 · 오류는 피처에 (Contextual Empty & Error States)
- **기준**: 빈 문서나 빈 패널은 막다른 빈 상태 대신 바로 실행할 수 있는 첫 행동을 제안합니다. 생성/검증 오류는 전역 토스트에만 흘려보내지 않고 해당 피처/입력 행에 직접 붙여 원인과 복구 방법을 함께 표시합니다.
- **적용 사례**:
  - 구멍 표 태그와 데이텀 타깃 충돌 시 `HOLE TABLES` 섹션 상단에 직접 경고 표시 (`apps/cad-studio/src/ui/drawing/AnnotationLists.tsx`)
  - 피처 실패 안내 (`apps/cad-studio/src/ui/FeatureFailureNotice.tsx`)
- **현재 위반 사례**:
  - 빈 화면 첫 행동 제안 및 피처 인라인 진단 통합 부족 (`#862`)

## PR 체크리스트
새 UI/패널/명령을 추가하거나 변경하는 PR은 아래 항목을 확인합니다.

- [ ] 현재 작업공간·대상·모드가 화면에 명확히 드러난다 (원칙 1).
- [ ] 특수 도메인 명령/탭이 필요 조건 없이 기본 리본을 복잡하게 만들지 않는다 (원칙 2).
- [ ] 패널 상단에 다음 입력 안내 문장이 있고, 비활성 버튼에는 이유가 표시된다 (원칙 3).
- [ ] 고급 옵션은 기본 접힘 상태이며, 기본값 이탈 시 접힌 헤더에서 확인 가능하다 (원칙 4).
- [ ] 뷰포트 매니퓰레이터와 수치 입력이 동일한 기준점·단일 상태를 공유한다 (원칙 5).
- [ ] 단축키 표기가 리본·팔레트·도움말에서 동일하다 (원칙 6).
- [ ] 빈 상태에 첫 행동 제안이 있고, 오류는 해당 피처/항목에 직접 표시된다 (원칙 7).
- [ ] 인라인 `locale === 'ko'` 하드코딩, 다크 모드 `*-accent` 클래스, 미완성(half-wired) UI가 없다.
