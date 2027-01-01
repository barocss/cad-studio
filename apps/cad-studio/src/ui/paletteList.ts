// The command palette's list for a query (kept out of the component so it can be tested: D157's fix), ranked by
// ui/paletteRank.ts (O134): a command's own label before any keyword or id match, those available here first only
// within a rank.
import { commands as all, type Command, type Ctx } from '@barocss/cad-model/app';
import { studioCommandAvailability, type StudioCommandAvailability } from '../app/starterCatalogs';
import { resolveWorkspacePaletteTarget } from '../app/workspacePaletteCommands';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { localizedCommandTooltipLabel, localizedRibbonLabel } from './commandI18n';
import { paletteOrder, rankOf } from './paletteRank';
import { ELLIPSE_TOOL_ENTRY, matchesEllipseCommandQuery } from '../sketch/ellipseToolRegistration';

const AUTO_FINISH_SKETCH_LAUNCH = new Set(['extrude', 'thin-extrude', 'surface-extrude', 'revolve', 'loft', 'sweep-curve', 'pipe']);
const PALETTE_OK = { ok: true as const };
const PALETTE_NO_SKETCH_TEXT = { ok: false as const, reason: 'Add sketch text first.' };

/** Curated frequent / recommended commands shown at the top when the Command Palette opens with an empty query (#982). */
export const RECOMMENDED_PALETTE_COMMAND_IDS: readonly string[] = Object.freeze([
  'sketch',
  'extrude',
  'fillet',
  'chamfer',
  'hole',
  'shell',
  'revolve',
  'loft',
  'workspace-open-assemble',
  'workspace-open-drawing',
  'workspace-open-simulate',
  'workspace-open-manufacture',
  'measure',
  'open-parameters',
  'open-design-table',
]);
const RECOMMENDED_RANK = new Map(RECOMMENDED_PALETTE_COMMAND_IDS.map((id, idx) => [id, idx]));

function commandWorkspaceAffinity(commandId: string, activeWorkspace?: string): number {
  if (!activeWorkspace) return 1;
  const target = resolveWorkspacePaletteTarget(commandId);
  if (target) {
    return target.workspace === activeWorkspace ? 0 : 2;
  }
  if (commandId.startsWith('drawing-') || commandId.includes('sheet')) {
    if (activeWorkspace === 'Draw' && commandId.startsWith('drawing-')) return 0;
    if (activeWorkspace !== 'Draw' && commandId.startsWith('drawing-')) return 2;
  }
  if (commandId === 'bom' || commandId.startsWith('assembly-') || commandId.startsWith('mate')) {
    return activeWorkspace === 'Assemble' ? 0 : 1;
  }
  return activeWorkspace === 'Design' ? 0 : 1;
}

export function paletteList(
  q: string,
  ctx: Ctx,
  commands: readonly Command[] = all,
  autoFinishSketch?: { hasGeometry: boolean; hasText?: boolean },
  locale: StudioLocale = loadStudioLocale(),
  activeWorkspace?: string,
): { c: Command; a: StudioCommandAvailability }[] {
  const tr = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT(locale, key, vars)) as Parameters<typeof localizedCommandTooltipLabel>[1];
  const trKo = locale === 'en'
    ? (((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars)) as Parameters<typeof localizedCommandTooltipLabel>[1])
    : null;
  const av = new Map(commands.map(c => {
    const base = studioCommandAvailability(c, ctx);
    if (c.id === 'explode-text' && autoFinishSketch) {
      return [c, autoFinishSketch.hasText ? PALETTE_OK : PALETTE_NO_SKETCH_TEXT] as const;
    }
    if (base.ok || !autoFinishSketch || c.action === 'sketch' || c.id === 'sketch' || c.id === 'sketch3d') {
      return [c, base] as const;
    }
    if (AUTO_FINISH_SKETCH_LAUNCH.has(c.id)) {
      return [c, PALETTE_OK] as const;
    }
    return [c, base] as const;
  }));
  const itemsWithMeta = commands.map(c => {
      const tipLabel = localizedCommandTooltipLabel(c, tr);
      const shortLabel = localizedRibbonLabel(c, tr);
      const koTipLabel = trKo ? localizedCommandTooltipLabel(c, trKo) : '';
      const extraLabels: string[] = [];
      if (tipLabel && tipLabel !== c.label) extraLabels.push(tipLabel);
      if (shortLabel && shortLabel !== c.label && shortLabel !== tipLabel) extraLabels.push(shortLabel);
      if (koTipLabel && koTipLabel !== c.label && !extraLabels.includes(koTipLabel)) extraLabels.push(koTipLabel);
      if (c.id === 'union' || c.id === 'difference' || c.id === 'intersect' || c.id === 'subtract-keep-tool') {
        for (const kw of [tr('ribbon.combine'), trKo ? trKo('ribbon.combine') : '', 'boolean', 'combine', '불리언', '부울', '불린', '결합']) {
          if (kw && !extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'union') {
        for (const kw of ['합집합', '합치기', '더하기', 'union', 'join']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'difference' || c.id === 'subtract-keep-tool') {
        for (const kw of ['차집합', '빼기', '잘라내기', 'subtract', 'cut']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'intersect') {
        for (const kw of ['교집합', '교차', '겹침', 'intersect', 'overlap']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'scale') {
        for (const kw of ['scale', '스케일', '축척', '배율', '크기 조절', '비율']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'lattice') {
        for (const kw of ['TPMS', 'tpms', '격자', '래티스', '격자 채우기', 'gyroid']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'toggle-doc-units') {
        for (const kw of ['단위', '단위 전환', '문서 단위', 'mm', 'in', 'inch', 'units', 'switch units']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'end-cap') {
        for (const kw of ['엔드캡', 'endcap', 'cap', 'plug']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'sketch3d') {
        for (const kw of ['폴리라인', '3D 폴리라인', 'polyline', '3d polyline', '3D 펜']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'text' || c.id === 'text-relief' || c.id === 'emboss') {
        for (const kw of ['각인', '음각', '양각', 'engrave', 'emboss', 'deboss', '텍스트 각인']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'shell') {
        for (const kw of ['셸', '쉘', '속비우기', '속 비우기', 'shell', 'hollow']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'linear-pattern') {
        for (const kw of ['직사각형 패턴', '사각형 패턴', '선형 패턴', '배열', 'rectangular pattern', 'linear pattern']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'spur-gear' || c.id === 'helical-gear' || c.id === 'open-verification-labs') {
        for (const kw of ['유성', '유성기어', 'planetary', 'planetary gear', '선 기어', '링 기어', 'sun gear', 'ring gear']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'fastener' || c.id === 'eye-bolt' || c.id === 'wing-nut' || c.id === 't-slot-nut' || c.id === 'face-thread') {
        for (const kw of ['패스너', '파스너', '체결', '볼트', '너트', '나사', 'fastener', 'bolt', 'nut']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'analysis-zebra' || c.id === 'zebra-analysis' || c.id === 'surface-analysis') {
        for (const kw of ['제브라', '얼룩말', 'zebra', 'surface continuity']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'analysis-curvature' || c.id === 'curvature-analysis' || c.id === 'surface-analysis') {
        for (const kw of ['곡률', '곡률 분석', 'curvature']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'tolerance' || c.id === 'tolerance-stack' || c.id === 'open-libraries' || c.id === 'fit-tables') {
        for (const kw of ['공차', 'tolerance', 'fit']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      const compactTip = tipLabel.replace(/\s+/g, '');
      if (compactTip && compactTip !== tipLabel && !extraLabels.includes(compactTip)) {
        extraLabels.push(compactTip);
      }
      if (c.id.startsWith('subd-') || c.id === 'edit-cage' || c.id === 'brep-to-subd') {
        for (const kw of [tr('ribbon.subd'), trKo ? trKo('ribbon.subd') : '', 'subd', 'subdivision', '서브디비전', '섭디', '유기적', '세분화', '스컬프트', '자유곡면']) {
          if (kw && !extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (
        c.id.startsWith('surface-')
        || c.id.endsWith('-surface')
        || c.id === 'thicken'
        || c.id === 'sew'
        || c.id === 'patch'
        || c.id === 'unstitch'
        || c.id === 'boundary-fill'
        || c.id === 'split-face'
        || c.id === 'replace-face'
        || c.id === 'surface-analysis'
        || c.id === 'analysis-zebra'
        || c.id === 'analysis-curvature'
        || c.id === 'analysis-draft'
        || c.id === 'curvature-analysis'
        || c.id === 'zebra-analysis'
        || c.id === 'draft-analysis'
        || c.id === 'reverse-surface'
        || c.id === 'cap-surface'
      ) {
        for (const kw of [tr('ribbon.surface'), trKo ? trKo('ribbon.surface') : '', 'surface', '곡면', '서피스']) {
          if (kw && !extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'sew') {
        for (const kw of ['스티치', 'stitch', '곡면 봉합', '서피스 봉합']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'offset-surface') {
        for (const kw of ['오프셋 곡면', '곡면 오프셋', '서피스 오프셋', 'surface offset']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'boundary-fill' || c.id === 'surface-patch') {
        for (const kw of ['경계 곡면', '경계 채우기', 'boundary surface']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'extend-surface') {
        for (const kw of ['곡면 연장', '서피스 연장', 'surface extend']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id.startsWith('sheet-') || c.id === 'flange' || c.id === 'flat-pattern') {
        for (const kw of [tr('ribbon.sheet'), trKo ? trKo('ribbon.sheet') : '', 'sheet metal', '판금']) {
          if (kw && !extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      const isMeshCommand =
        c.id.includes('mesh')
        || c.id === 'decimate'
        || c.id === 'fit-mesh-section'
        || c.id === 'hollow'
        || c.id === 'lattice'
        || c.id === 'split-bed'
        || c.id === 'convert-mesh-to-cad'
        || /\bmesh\b/i.test(`${c.id} ${c.label} ${c.keywords ?? ''}`);
      if (isMeshCommand) {
        for (const kw of ['메시', '메쉬', 'mesh', 'stl', 'obj', 'scan']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'workspace-open-simulate') {
        for (const kw of ['FEA', 'fea', '해석', '구조 해석', '응력 해석', '시뮬레이션', 'DFM', 'dfm', '제조성']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'workspace-open-manufacture') {
        for (const kw of ['DFM', 'dfm', '제조성', '제조성 검사', '벽 두께', '벽 두께 분석', '두께 검사', '언더컷', 'undercut', 'wall thickness']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'draft' || c.id === 'split-line') {
        for (const kw of ['구배', '기울기 해석', '언더컷', 'draft analysis', 'undercut', 'DFM', 'dfm', '제조성']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'split-line' || c.id === 'split-face') {
        for (const kw of ['파팅', '파팅 라인', '금형', '금형 분할', 'parting', 'parting line', 'mold']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'draft') {
        for (const kw of ['구배', '빼기 구배', '발구배', '드래프트', '경사', 'taper']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'face-fillet') {
        for (const kw of ['필렛 면', '면 필렛', '페이스 필렛', 'face fillet', '필렛', 'fillet']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'full-round') {
        for (const kw of ['완전 라운드', '완전 라운드 필렛', '풀 라운드', '불노즈', 'full round', '필렛', 'fillet']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'draft' || c.id === 'split' || c.id === 'subtract-keep-tool' || c.id === 'workspace-open-manufacture') {
        for (const kw of ['금형', '금형 분할', '파팅', '파팅 라인', 'mold', 'mould']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'offset-face') {
        for (const kw of ['면 이동', 'move face', 'push pull']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'replace-face') {
        for (const kw of ['면 대체', '면 교체', 'replace face', '곡면', '서피스', 'surface']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (
        c.id === 'offset-plane'
        || c.id === 'midplane'
        || c.id === 'plane-at-angle'
        || c.id === 'three-point-plane'
        || c.id === 'tangent-plane'
        || c.id === 'plane-along-path'
      ) {
        for (const kw of ['기준 평면', '기준평면', '참조 평면', 'datum plane', 'reference plane']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'fill-feature-pattern') {
        for (const kw of ['채우기 패턴', '채우기패턴', 'fill pattern']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'curve-body-pattern' || c.id === 'path-feature-pattern') {
        for (const kw of ['경로 패턴', '경로패턴', '곡선 패턴', '곡선패턴', 'path pattern', 'curve pattern']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'rib' || c.id === 'web') {
        for (const kw of ['보강', '보강 리브', '보강재', '리브', '웹 보강', 'stiffener', 'gusset']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'coil' || c.id === 'smooth-screw' || c.id === 'face-thread') {
        for (const kw of ['나선', '헬릭스', '나선형', 'helix', 'spiral']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'plastic-rest') {
        for (const kw of ['레스트', 'rest', '받침대', '플라스틱 레스트', 'pcb seat']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (
        c.id === 'panel-cutout'
        || c.id === 'plastic-rest'
        || c.id === 'lip-groove'
        || c.id === 'mounting-boss'
        || c.id === 'vent'
        || c.id === 'snap-fit'
      ) {
        for (const kw of ['플라스틱', 'plastic']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (
        c.id === 'panel-cutout'
        || c.id === 'plastic-rest'
        || c.id === 'connector'
        || c.id === 'mounting-boss'
        || c.id === 'sheet-card-guide'
        || c.id === 'vent'
        || c.id === 'snap-fit'
      ) {
        for (const kw of ['인클로저', 'enclosure', '기판', 'pcb', 'ecad', '스탠드오프', 'standoff', '킵아웃', 'keepout']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === 'file-import') {
        for (const kw of ['ECAD', 'IDF', 'KiCad', 'PCB', '기판', '.kicad_pcb', '.emn', '.idf']) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
      }
      if (c.id === ELLIPSE_TOOL_ENTRY.id || c.id === 'sketch-ellipse') {
        for (const kw of ELLIPSE_TOOL_ENTRY.searchKeywords) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
        if (matchesEllipseCommandQuery(q) && q.trim() && !extraLabels.includes(q.trim())) {
          extraLabels.push(q.trim());
        }
      }
      return { c, ok: av.get(c)!.ok, ...(extraLabels.length > 0 ? { extraLabels } : {}) };
    });
  // Allow searching bracketed category badges (`[서피스]`, `[SubD]`, `[플라스틱]`) directly (#1737 TC-07-10).
  const normalizedQuery = q.trim().replace(/^\[([^\]]+)\]$/, '$1');
  const qNorm = normalizedQuery.toLowerCase();
  const exactMatchSet = new Set<string>();
  if (qNorm) {
    for (const item of itemsWithMeta) {
      const r = rankOf(item.c, qNorm, item.extraLabels);
      if (r !== null && r < 1) exactMatchSet.add(item.c.id);
    }
  }
  const ordered = paletteOrder(itemsWithMeta, normalizedQuery).map(({ c }) => ({ c, a: av.get(c)! }));
  if (!normalizedQuery) {
    return [...ordered].sort((x, y) => {
      const rx = RECOMMENDED_RANK.get(x.c.id);
      const ry = RECOMMENDED_RANK.get(y.c.id);
      if (rx !== undefined && ry !== undefined) return rx - ry;
      if (rx !== undefined) return -1;
      if (ry !== undefined) return 1;
      return ordered.indexOf(x) - ordered.indexOf(y);
    });
  }
  // Ensure searching `FEA` / `해석` always ranks Simulate (FEA) strictly ahead of `defeature` (#1734).
  if (qNorm === 'fea' || qNorm === '해석') {
    const pinSimulateFirst = (list: typeof ordered) => {
      const simIdx = list.findIndex(item => item.c.id === 'workspace-open-simulate');
      if (simIdx > 0) {
        const [simItem] = list.splice(simIdx, 1);
        list.unshift(simItem!);
      }
      return list;
    };
    if (!activeWorkspace) return pinSimulateFirst(ordered);
    const sorted = [...ordered].sort((x, y) => {
      const xExact = Number(exactMatchSet.has(x.c.id));
      const yExact = Number(exactMatchSet.has(y.c.id));
      if (xExact !== yExact) return yExact - xExact;
      const ax = commandWorkspaceAffinity(x.c.id, activeWorkspace);
      const ay = commandWorkspaceAffinity(y.c.id, activeWorkspace);
      if (ax !== ay) return ax - ay;
      const xOk = Number(x.a.ok);
      const yOk = Number(y.a.ok);
      if (xOk !== yOk) return yOk - xOk;
      const idxDiff = ordered.indexOf(x) - ordered.indexOf(y);
      return idxDiff !== 0 ? idxDiff : x.c.id.localeCompare(y.c.id);
    });
    return pinSimulateFirst(sorted);
  }
  if (!activeWorkspace) return ordered;
  // Deterministic workspace-first ordering (#1143) with exact label match priority (#1572):
  // Exact title matches (e.g. "면 회전" === "면 회전") always outrank substring matches ("곡면 회전")
  // regardless of immediate selection availability, then workspace affinity & availability apply.
  return [...ordered].sort((x, y) => {
    const xExact = Number(exactMatchSet.has(x.c.id));
    const yExact = Number(exactMatchSet.has(y.c.id));
    if (xExact !== yExact) return yExact - xExact;
    const ax = commandWorkspaceAffinity(x.c.id, activeWorkspace);
    const ay = commandWorkspaceAffinity(y.c.id, activeWorkspace);
    if (ax !== ay) return ax - ay;
    const xOk = Number(x.a.ok);
    const yOk = Number(y.a.ok);
    if (xOk !== yOk) return yOk - xOk;
    const idxDiff = ordered.indexOf(x) - ordered.indexOf(y);
    return idxDiff !== 0 ? idxDiff : x.c.id.localeCompare(y.c.id);
  });
}
