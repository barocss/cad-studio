# STATUS — BaroCSS Studio Assembly 상용 수준 규격화

- **작업 공간**: `/Users/user/workspace/assembly-spec-20261216/` (작업 미러: `/Users/user/.t3/scratch/2026-12-16-barocss-cad-barocss-cad-qa-fac3b490/assembly-spec-20261216/`)
- **시작 시각**: 2026-12-16 21:35 KST
- **완료 시각**: 2026-12-16 22:07 KST
- **제약 준수 확인**:
  - GitHub 이슈·PR·댓글 작성: **0건** (읽기 전용 `gh issue list` 조회만 수행)
  - `cad` / `cad-studio` 코드 수정: **0건**
  - `RonaldCAD` · `Mochi3D`: `02-researched-cad-assembly.md`에 `"참고 전용 — 백로그 금지"` 유지, 기준선·백로그·이슈 초안에서 완전 제외

## 기준 커밋
- `barocss/cad`: `93152b5f09b1edfbde595895d2f6cf339d1bda5c` (2026-12-16 20:59:27 +0900, `origin/main`)
- `barocss/cad-studio`: `15dc82e106a77f8e1cd14c06901abc5242b5d41a` (2026-12-16 19:35:12 +0900, `origin/main`)

## 단계별 진행 상태판 (100% 완료)

| 단계 | 작업 ID | 산출물 파일 | 상태 | 핵심 결과 |
|---|---|---|---|---|
| 공용 | Coord | `PROMPT.md`, `00-glossary.md`, `STATUS.md` | **완료** | 기준 커밋 확정, 용어 21개 통일, 최종 교차 검수 완료 |
| 1차 병렬 | **A** | `research/01-commercial-assembly.md` | **완료** | 상용 5종(SolidWorks, Fusion 360, Onshape, Inventor, Creo) 공식 URL 100+건 기반 정리 |
| 1차 병렬 | **B** | `research/02-researched-cad-assembly.md` | **완료** | 12종(SolidCraft, AgentSCAD, fab-agent, Sculta, ZeroCAD, LeoCAD, PureCutCNC, Plasticity, OCCT, FreeCAD, build123d, RonaldCAD·Mochi3D 참고전용) 정리 |
| 1차 병렬 | **D** | `qa/04-current-state-code.md` | **완료** | `StudioDoc` 21필드(9개 미연결), 3분 솔버·`sdkAssemblyBridge` 버그, 로봇층, UI, 에이전트 표면, 오픈 이슈 전수 |
| 1차 병렬 | **E** | `qa/05-full-qa-report.md`, `qa/qa-cases.md`, `qa/shots/` | **완료** | 69건 실사용 QA (PASS 24 / PARTIAL 22 / FAIL 17 / 미노출 3 / 미확인 3) + 스크린샷 11장 |
| 2차 | **C** | `research/03-commercial-baseline.md` | **완료** | 검증 가능 기준선 45항목 (`ASM-BASE-001`~`045`: P0 25 / P1 14 / P2 6) |
| 2차 | **F** | `design/06-gap-analysis.md` | **완료** | 전체 충족률 2.2% (1/45), P0 충족률 4.0% (1/25), P0 미충족 13건 · 부분 8건 · 미확인 3건 |
| 3차 병렬 | **G** | `design/07-required-tech-features.md` | **완료** | 기술 과제 `TECH-01`~`07` + 제품 기능 `FEAT-01`~`12`, Wave 0~3 의존 로드맵 및 S/M/L 규모 |
| 3차 병렬 | **H** | `design/08-ui-canvas-spec.md` | **완료** | 리본 13→8 CTA 재편, 상호 배타 단일 우측 패널 + 하단 BOM 도크, ≤3클릭 핵심 흐름, 캔버스·i18n 규격 |
| 3차 병렬 | **I** | `design/09-kernel-requirements.md` | **완료** | TNP v2, 해석 곡면 간섭, 2단계 BVH, 하이브리드 단일+링크 ADR, 통합 2-스테이지 솔버, MCP/CLI/DSL, 10/100/1000 예산 |
| 4차 | **J** | `issues/staged-issues.md` | **완료** | `[ASM-01]`~`[ASM-16]` 초안 16건 (P0 10건·P1 4건·P2 2건, 등록 금지, 오픈 이슈 322건 대조 완료) |

## 미확인 항목 요약 (추측 배제)
1. **실사용 QA 미확인 (3건)**: `QA-04-04` 3D 뷰포트 직접 드래그 60fps 솔버 추종(로컬 GPU 모드 벤치마크 필요), `QA-08-05` `Save` 저장→리로드 복원, `QA-08-06` `STEP AP242` 실제 파일 라운드트립.
2. **기준선 갭 미확인 (3건)**: `ASM-BASE-002` (저장/STEP 왕복), `ASM-BASE-014` (로컬 GPU 60fps 드래그), `ASM-BASE-020` (TNP 95% 정량 벤치마크).
3. **리서치 미확인**: `~/workspace/research_notes/`(부재), NX/CATIA(범위 외), ZeroCAD(미출시), fab-agent 다중 부품 어셈블리(계획 단계), RonaldCAD·Mochi3D(CAD 엔진 검색 결과 없음, 참고 전용 — 백로그 금지).

## GitHub 등록 완료 현황 (2026-12-16)
- **문서·스크린샷 PR**: https://github.com/barocss/cad-studio/pull/739 (`docs/specs/assembly-spec-20261216/`, 25개 파일)
- **트래킹 에픽**: [barocss/cad-studio#740](https://github.com/barocss/cad-studio/issues/740)
- **등록 이슈 수**: 총 26건 (트래킹 에픽 1 + 메인 `[ASM-01]`~`[ASM-16]` 16 + 크로스레포 연동 Follow-up 9)
  - `barocss/cad`: `#4408` ~ `#4419` (12건)
  - `barocss/cad-studio`: `#740`(에픽), `#741` ~ `#753` (14건)
- **세부 매핑표**: [`issues/staged-issues.md`](./issues/staged-issues.md) 참조
