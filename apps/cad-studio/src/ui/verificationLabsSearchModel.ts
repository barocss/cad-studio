import { getLabPackId, toggleOptionalLabPack, type LabsPluginPackId } from '../plugins/labsPluginManifest';

export type VerificationLabCategoryId = 'domain' | 'simulation' | 'ai-agents' | 'kernel';

export type VerificationLabCategoryFilter = 'all' | VerificationLabCategoryId;

export type VerificationLabScope = 'live-model' | 'solver' | 'fixture';

export type VerificationLabScopeFilter = 'all' | VerificationLabScope;

export type LabsWorkbenchMode = 'drawer' | 'workbench';

export const LABS_WORKBENCH_MODE_STORAGE_KEY = 'studio.labs.workbenchMode.v1';

export interface VerificationLabCategory {
  readonly id: VerificationLabCategoryId;
  readonly label: string;
}

export const VERIFICATION_LAB_CATEGORIES: readonly VerificationLabCategory[] = Object.freeze([
  { id: 'domain', label: 'Domain' },
  { id: 'simulation', label: 'CAE & LOD' },
  { id: 'ai-agents', label: 'AI & Agents' },
  { id: 'kernel', label: 'Kernel' },
]);

export const VERIFICATION_LAB_CATEGORY_LABELS: Readonly<Record<VerificationLabCategoryId, string>> = Object.freeze({
  domain: 'Domain',
  simulation: 'CAE & LOD',
  'ai-agents': 'AI & Agents',
  kernel: 'Kernel',
});

export type VerificationLabScopeLabelKey =
  | 'labsWorkbench.scope.liveModel'
  | 'labsWorkbench.scope.solver'
  | 'labsWorkbench.scope.fixture';

export type VerificationLabScopeHintKey =
  | 'labsWorkbench.scopeHint.liveModel'
  | 'labsWorkbench.scopeHint.solver'
  | 'labsWorkbench.scopeHint.fixture';

export interface VerificationLabScopeMeta {
  readonly id: VerificationLabScope;
  readonly labelKey: VerificationLabScopeLabelKey;
  readonly hintKey: VerificationLabScopeHintKey;
}

export const VERIFICATION_LAB_SCOPES: readonly VerificationLabScopeMeta[] = Object.freeze([
  {
    id: 'live-model',
    labelKey: 'labsWorkbench.scope.liveModel',
    hintKey: 'labsWorkbench.scopeHint.liveModel',
  },
  {
    id: 'solver',
    labelKey: 'labsWorkbench.scope.solver',
    hintKey: 'labsWorkbench.scopeHint.solver',
  },
  {
    id: 'fixture',
    labelKey: 'labsWorkbench.scope.fixture',
    hintKey: 'labsWorkbench.scopeHint.fixture',
  },
]);

export const VERIFICATION_LAB_SCOPE_META_MAP: Readonly<Record<VerificationLabScope, VerificationLabScopeMeta>> = Object.freeze({
  'live-model': VERIFICATION_LAB_SCOPES[0],
  solver: VERIFICATION_LAB_SCOPES[1],
  fixture: VERIFICATION_LAB_SCOPES[2],
});

export type VerificationLabId =
  | 'assembly-kinematics'
  | 'associative-drawing'
  | 'direct-modeling'
  | 'sheet-metal-nesting'
  | 'additive-tpms-simp'
  | 'ecad-mcad-harness'
  | 'robotics-urdf-ik'
  | 'reverse-engineering'
  | 'mold-design'
  | 'tolerance-stackup'
  | 'piping-hvac'
  | 'open-cad-scripting'
  | 'composite-ply-draping'
  | 'bim-ergo-twin'
  | 'structural-fea'
  | 'fem-solid-validation'
  | 'assembly-preview-scaling'
  | 'gpu-physics-xr'
  | 'behavioral-modeling'
  | 'engineering-calculators'
  | 'space-frame-dsm'
  | 'shrink-fit-vessel'
  | 'battery-hx-thermal'
  | 'rotor-vibration'
  | 'aero-acoustics'
  | 'contact-springs'
  | 'optics-photonics'
  | 'precision-drives'
  | 'power-vacuum'
  | 'thermal-ultrasonic'
  | 'fluid-hvac'
  | 'brakes-clutches'
  | 'magnetic-piezo'
  | 'linkages-hoists'
  | 'steel-viv'
  | 'mounts-seals'
  | 'girders-cfs'
  | 'ai-copilot'
  | 'multiplayer-collab'
  | 'local-visual-review'
  | 'webmcp-policy'
  | 'multi-agent-delivery'
  | 'agent-benchmark'
  | 'native-point-tangent'
  | 'boolean-contact'
  | 'nurbs-surface-join'
  | 'direct-manipulation'
  | 'exact-thicken'
  | 'certified-predicates'
  | 'non-manifold-boolean'
  | 'kernel-throughput'
  | 'profile-similarity'
  | 'smooth-screw'
  | 'step-named-ucs'
  | 'step-healing'
  | 'rigid-block'
  | 'fit-coupon'
  | 'hinge-cable'
  | 'batch-fastener';

export type VerificationLabSummaryKey = `labsWorkbench.summary.${VerificationLabId}`;

export interface VerificationLabEntry {
  readonly id: VerificationLabId;
  readonly label: string;
  readonly category: VerificationLabCategoryId;
  readonly scope: VerificationLabScope;
  readonly summaryKey: VerificationLabSummaryKey;
  readonly keywords?: readonly string[];
}

function labEntry(
  id: VerificationLabId,
  label: string,
  category: VerificationLabCategoryId,
  scope: VerificationLabScope,
  keywords?: readonly string[],
): VerificationLabEntry {
  return Object.freeze({
    id,
    label,
    category,
    scope,
    summaryKey: `labsWorkbench.summary.${id}`,
    keywords,
  });
}

export const VERIFICATION_LAB_ENTRIES: readonly VerificationLabEntry[] = Object.freeze([
  // Domain & Plant (14)
  labEntry('assembly-kinematics', '3D Kinematics & Sweep', 'domain', 'solver', ['shaft', 'screw', 'gear', 'crank', 'piston', 'collision']),
  labEntry('associative-drawing', 'Associative 2D Drawing', 'domain', 'live-model', ['dxf', 'svg', 'projection', 'section', 'title block', 'bom', '연관', '도면', '연관 2D 도면', '단면', '표제란', '투상']),
  labEntry('direct-modeling', 'Direct Modeling & Heal', 'domain', 'live-model', ['defeature', 'push pull', 'offset', 'brep', 'repair', '직접 모델링', '복구', '오프셋']),
  labEntry('sheet-metal-nesting', 'Sheet Relief & Nesting', 'domain', 'solver', ['bend', 'k-factor', 'press brake', 'springback', 'deep draw', 'flat pattern', '판금', '네스팅', '절곡']),
  labEntry('additive-tpms-simp', 'TPMS, SIMP & 3MF', 'domain', 'live-model', ['3d print', 'lpbf', 'overhang', 'support', 'voxel', 'sdf', 'should cost', 'dfm']),
  labEntry('ecad-mcad-harness', 'ECAD & Wire Harness', 'domain', 'solver', ['pcb', 'kicad', 'fdtd', 'emi', 'antenna', 'rf', 'busbar', 'nailboard', 'idx', 'sync', '와이어', '하네스', '부스바']),
  labEntry('robotics-urdf-ik', 'Robotics URDF & IK', 'domain', 'live-model', ['robot', 'arm', 'dh', 'jacobian', 'trajectory', 'actuator', '로보틱스', '로봇', '역기구학', '관절', '조인트']),
  labEntry('reverse-engineering', 'Reverse Eng. Scan', 'domain', 'live-model', ['mesh', 'point cloud', 'octree', 'ransac', 'cmm', 'datum', 'probe']),
  labEntry('mold-design', 'Mold & Die Split', 'domain', 'live-model', ['core', 'cavity', 'pull', 'draft', 'undercut', 'wall thickness', 'ray dfm', 'cam', 'chatter', 'edm', 'snap', 'casting', 'rheology', '금형', '사출', '언더컷']),
  labEntry('tolerance-stackup', 'Tolerance & Cpk', 'domain', 'live-model', ['gdt', 'mmc', 'true position', 'pin', 'rss', 'monte carlo', 'iso fit', '공차', '스택업', '끼워맞춤']),
  labEntry('piping-hvac', 'Piping & HVAC ISO', 'domain', 'solver', ['flange', 'elbow', 'isometric', 'duct', 'pressure drop']),
  labEntry('open-cad-scripting', 'Node Scripting & SDK', 'domain', 'live-model', ['typescript', 'api', 'cli', 'automation', 'parametric']),
  labEntry('composite-ply-draping', 'CFRP Ply & Draping', 'domain', 'solver', ['carbon', 'clt', 'laminate', 'dxf', 'sandwich', 'copv', 'shear', 'dart', 'CFRP', '복합재', '적층', '드레이핑', '카본', '라미네이트']),
  labEntry('bim-ergo-twin', 'BIM, Ergo & Twin', 'domain', 'solver', ['ifc', 'clash', 'manikin', 'rula', 'reba', 'arm ik', 'tool swing', 'vision', 'webxr', 'iot']),

  // Simulation & CAE (23)
  labEntry('structural-fea', 'Structural FEA', 'simulation', 'live-model', ['stress', 'von mises', 'buckling', 'fatigue', 'rainflow', 'miner', 'modal', '구조 해석', '응력', '피로']),
  labEntry('fem-solid-validation', 'FEM Solid Validation', 'simulation', 'fixture', ['cantilever', 'hex8', 'qm6', 'tet4', 'patch test', 'locking', 'FEM', '솔리드', '검증', '외팔보', '패치', '잠김']),
  labEntry('assembly-preview-scaling', 'Preview & LOD Scaling', 'simulation', 'live-model', ['lod', 'instancing', 'mesh', 'performance', 'benchmark']),
  labEntry('gpu-physics-xr', 'WebGPU Physics & XR', 'simulation', 'live-model', ['wgsl', 'bvh', 'frustum', 'material dsl', 'cloth', 'uv', 'stage', 'colormap', 'pbr', 'lbm']),
  labEntry('behavioral-modeling', 'Goal-Seek & BMX', 'simulation', 'live-model', ['optimizer', 'sensitivity', 'design study', 'pareto']),
  labEntry('engineering-calculators', 'Bolt & Heatsink Calc', 'simulation', 'solver', ['vdi 2230', 'preload', 'fin', 'thermal resistance', 'fastener', '볼트', '방열판', '체결', '계산기']),
  labEntry('space-frame-dsm', '3D Space Frame', 'simulation', 'solver', ['truss', 'beam', 'weld', 'column', 'hss', 'catalog', 'bracket', 'gusset']),
  labEntry('shrink-fit-vessel', 'Shrink-Fit & Vessel', 'simulation', 'solver', ['asme', 'pressure vessel', 'interference', 'lame', 'flange', '열박음', '압력용기', '간섭']),
  labEntry('battery-hx-thermal', 'Battery & HX Thermal', 'simulation', 'solver', ['heat exchanger', 'peltier', 'tec', 'radiation', 'pipe', 'cell', '배터리', '열교환기', '열해석']),
  labEntry('rotor-vibration', 'Rotor & Vibration', 'simulation', 'solver', ['critical speed', 'balancing', 'isolator', 'mount', 'campbell']),
  labEntry('aero-acoustics', 'Aero & Acoustics', 'simulation', 'solver', ['naca', 'airfoil', 'wing', 'muffler', 'helmholtz', 'shock', 'lbm', 'streamlines', 'shell']),
  labEntry('contact-springs', 'Contact & Springs', 'simulation', 'solver', ['hertz', 'helical', 'belleville', 'leaf', 'torsion', '접촉', '응력', '헤르츠', '스프링', '접시 스프링', '비틀림']),
  labEntry('optics-photonics', 'Optics & Photonics', 'simulation', 'solver', ['lens', 'abcd', 'thin film', 'dispersion', 'sellmeier', 'snell', 'ray']),
  labEntry('precision-drives', 'Precision Drives', 'simulation', 'solver', ['cycloid', 'harmonic', 'rack', 'pinion', 'cam', 'worm', 'bolt group', 'spline', 'belt', 'chain']),
  labEntry('power-vacuum', 'Power & Vacuum', 'simulation', 'solver', ['conductance', 'pump', 'molecular', 'hydraulic', 'pneumatic']),
  labEntry('thermal-ultrasonic', 'Thermal & Ultrasonic', 'simulation', 'solver', ['sonotrode', 'horn', 'induction', 'jominy', 'wire drawing', 'wlf']),
  labEntry('fluid-hvac', 'Fluid & HVAC', 'simulation', 'solver', ['orifice', 'iso 5167', 'darcy', 'reynolds', 'valve', 'cv', 'pump']),
  labEntry('brakes-clutches', 'Brakes & Clutches', 'simulation', 'solver', ['disc', 'drum', 'centrifugal', 'friction', 'thermal']),
  labEntry('magnetic-piezo', 'Magnetic & Piezo', 'simulation', 'solver', ['solenoid', 'halbach', 'magnet', 'piezoelectric', 'actuator']),
  labEntry('linkages-hoists', 'Linkages & Hoists', 'simulation', 'solver', ['four bar', 'cardan', 'geneva', 'slider crank', 'planetary', 'wire rope', 'bellcrank', 'clevis', 'eyebolt', 'rigging']),
  labEntry('steel-viv', 'Steel & VIV', 'simulation', 'solver', ['aisc', 'ltb', 'block shear', 'vortex', 'connection']),
  labEntry('mounts-seals', 'Mounts & Seals', 'simulation', 'solver', ['o-ring', 'gasket', 'elastomer', 'bushing', 'snap fit', 'shore']),
  labEntry('girders-cfs', 'Girders & CFS', 'simulation', 'solver', ['aisi', 'cold formed', 'shear center', 'bredt', 'torsion', 'thin wall']),

  // AI & Agents (6)
  labEntry('ai-copilot', 'AI Parametric Copilot', 'ai-agents', 'live-model', ['llm', 'prompt', 'chat', 'generate']),
  labEntry('multiplayer-collab', 'CRDT Collab & Diff', 'ai-agents', 'live-model', ['sync', 'multiplayer', 'merge', 'branch']),
  labEntry('local-visual-review', 'Local Visual Review', 'ai-agents', 'live-model', ['screenshot', 'qa', 'critique', 'diff']),
  labEntry('webmcp-policy', 'WebMCP L2 Policy', 'ai-agents', 'live-model', ['mcp', 'tools', 'guardrail', 'sandbox']),
  labEntry('multi-agent-delivery', 'Multi-Agent Delivery', 'ai-agents', 'live-model', ['swarm', 'workflow', 'pipeline']),
  labEntry('agent-benchmark', 'Agent Benchmark', 'ai-agents', 'fixture', ['eval', 'score', 'latency', 'accuracy']),

  // Kernel & Geometry Qualification (16)
  labEntry('native-point-tangent', 'Native Point & D1', 'kernel', 'fixture', ['curve', 'derivative', 'tangent', 'nurbs']),
  labEntry('boolean-contact', 'Boolean Contact', 'kernel', 'fixture', ['csg', 'union', 'subtract', 'intersect', 'coplanar']),
  labEntry('nurbs-surface-join', 'NURBS Surface Join', 'kernel', 'fixture', ['stitch', 'sew', 'g1', 'g2', 'shell']),
  labEntry('direct-manipulation', 'Direct Manipulation', 'kernel', 'fixture', ['gizmo', 'drag', 'face move', 'tweak']),
  labEntry('exact-thicken', 'Exact Thicken', 'kernel', 'fixture', ['offset', 'shell', 'solid', 'surface']),
  labEntry('certified-predicates', 'Certified Predicates', 'kernel', 'fixture', ['orient3d', 'insphere', 'exact', 'robust']),
  labEntry('non-manifold-boolean', 'Non-Manifold Boolean', 'kernel', 'fixture', ['topology', 'edge', 'manifold', 'repair']),
  labEntry('kernel-throughput', 'Kernel Throughput', 'kernel', 'fixture', ['perf', 'speed', 'tessellation', 'ms']),
  labEntry('profile-similarity', 'Profile Similarity', 'kernel', 'fixture', ['2d', 'sketch', 'contour', 'match']),
  labEntry('smooth-screw', 'Smooth Screw', 'kernel', 'fixture', ['thread', 'helix', 'bolt', 'iso']),
  labEntry('step-named-ucs', 'STEP Named UCS', 'kernel', 'fixture', ['ap214', 'ap242', 'import', 'export', 'coordinate']),
  labEntry('step-healing', 'STEP Heal & Stress', 'kernel', 'fixture', ['import', 'watertight', 'stitch', 'repair']),
  labEntry('rigid-block', 'Rigid Block', 'kernel', 'fixture', ['fixture', 'solid', 'mass']),
  labEntry('fit-coupon', 'Fit Coupon', 'kernel', 'fixture', ['clearance', 'tolerance', '3d print', 'test']),
  labEntry('hinge-cable', 'Hinge Cable', 'kernel', 'fixture', ['print in place', 'articulated', 'clearance']),
  labEntry('batch-fastener', 'Batch Fastener', 'kernel', 'fixture', ['bolts', 'nuts', 'array', 'hardware']),
]);

export interface FilteredVerificationLabs {
  readonly entries: readonly VerificationLabEntry[];
  readonly isGlobalSearch: boolean;
}

function entriesForEnabledPacks(
  enabledPackIds?: readonly LabsPluginPackId[],
): readonly VerificationLabEntry[] {
  if (!enabledPackIds) return VERIFICATION_LAB_ENTRIES;
  const packSet = new Set<LabsPluginPackId>(enabledPackIds);
  return VERIFICATION_LAB_ENTRIES.filter((entry) => packSet.has(getLabPackId(entry.id)));
}

export function getVerificationLabsForPacks(
  enabledPackIds?: readonly LabsPluginPackId[],
): readonly VerificationLabEntry[] {
  return entriesForEnabledPacks(enabledPackIds);
}

export interface VerificationLabCategorySelectionResult {
  readonly nextPacks: readonly LabsPluginPackId[];
  readonly packsChanged: boolean;
  readonly nextScopeFilter: VerificationLabScopeFilter;
  readonly preferredLab: VerificationLabEntry | undefined;
}

/**
 * Resolves the state transition when a user selects a Lab category in either
 * Drawer or Workbench mode:
 * - Auto-enables `barocss.studio.labs.kernel-qa` when clicking `kernel` while disabled.
 * - If no labs in the target category match the active `scopeFilter` (e.g. clicking
 *   `Kernel (+16)` while `live-model` or `solver` is active), automatically resets
 *   `scopeFilter` to `'all'` so all matching category labs render immediately.
 */
export function resolveCategorySelection(
  nextCategory: VerificationLabCategoryId,
  enabledPacks: readonly LabsPluginPackId[],
  scopeFilter: VerificationLabScopeFilter,
): VerificationLabCategorySelectionResult {
  const autoEnableKernel =
    nextCategory === 'kernel' && !enabledPacks.includes('barocss.studio.labs.kernel-qa');
  const nextPacks = autoEnableKernel
    ? toggleOptionalLabPack(enabledPacks, 'barocss.studio.labs.kernel-qa')
    : enabledPacks;
  const pool = entriesForEnabledPacks(nextPacks);
  const matchingInScope = pool.find(
    (e) => e.category === nextCategory && (scopeFilter === 'all' || e.scope === scopeFilter),
  );
  if (matchingInScope) {
    return {
      nextPacks,
      packsChanged: autoEnableKernel,
      nextScopeFilter: scopeFilter,
      preferredLab: matchingInScope,
    };
  }
  const firstInCategory = pool.find((e) => e.category === nextCategory);
  return {
    nextPacks,
    packsChanged: autoEnableKernel,
    nextScopeFilter: firstInCategory ? 'all' : scopeFilter,
    preferredLab: firstInCategory,
  };
}

export interface DisabledPackSearchHit {
  readonly packId: LabsPluginPackId;
  readonly matchCount: number;
  readonly firstLab: VerificationLabEntry;
}

export function pickKoreanWaGwa(word: string): '와' | '과' {
  const trimmed = word.trim().replace(/["'”’)\]]+$/g, '');
  if (!trimmed) return '와';
  const lastCode = trimmed.charCodeAt(trimmed.length - 1);
  if (lastCode >= 0xac00 && lastCode <= 0xd7a3) {
    return (lastCode - 0xac00) % 28 !== 0 ? '과' : '와';
  }
  return '와';
}

export function findMatchingDisabledLabPacks(
  query: string,
  enabledPackIds: readonly LabsPluginPackId[],
  resolveSummary?: (summaryKey: VerificationLabSummaryKey) => string,
  resolveLabel?: (id: VerificationLabId) => string,
): readonly DisabledPackSearchHit[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [];
  const enabledSet = new Set<LabsPluginPackId>(enabledPackIds);
  const allMatches = filterVerificationLabs(query, 'all', 'all', resolveSummary, undefined, resolveLabel).entries;
  const grouped = new Map<LabsPluginPackId, { count: number; firstLab: VerificationLabEntry }>();
  for (const entry of allMatches) {
    const packId = getLabPackId(entry.id);
    if (enabledSet.has(packId)) continue;
    const prev = grouped.get(packId);
    if (prev) prev.count += 1;
    else grouped.set(packId, { count: 1, firstLab: entry });
  }
  return [...grouped.entries()].map(([packId, info]) => ({
    packId,
    matchCount: info.count,
    firstLab: info.firstLab,
  }));
}

export function filterVerificationLabs(
  query: string,
  category: VerificationLabCategoryFilter,
  scope: VerificationLabScopeFilter = 'all',
  resolveSummary?: (summaryKey: VerificationLabSummaryKey) => string,
  enabledPackIds?: readonly LabsPluginPackId[],
  resolveLabel?: (id: VerificationLabId) => string,
): FilteredVerificationLabs {
  const baseEntries = entriesForEnabledPacks(enabledPackIds);
  const scopePool = scope === 'all'
    ? baseEntries
    : baseEntries.filter((e) => e.scope === scope);

  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return {
      entries: category === 'all'
        ? scopePool
        : scopePool.filter((e) => e.category === category),
      isGlobalSearch: category === 'all',
    };
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const scored: { readonly entry: VerificationLabEntry; readonly score: number }[] = [];

  for (const entry of scopePool) {
    const labelLower = entry.label.toLowerCase();
    const localizedLabelLower = resolveLabel ? resolveLabel(entry.id).toLowerCase() : '';
    const catLower = VERIFICATION_LAB_CATEGORY_LABELS[entry.category].toLowerCase();
    const summaryLower = resolveSummary ? resolveSummary(entry.summaryKey).toLowerCase() : '';
    const haystack = [
      labelLower,
      localizedLabelLower,
      entry.id.toLowerCase(),
      entry.scope,
      catLower,
      summaryLower,
      ...(entry.keywords ?? []),
    ].join(' ');

    if (!tokens.every((t) => haystack.includes(t))) continue;

    let score = 0;
    if (labelLower.startsWith(trimmed) || (localizedLabelLower && localizedLabelLower.startsWith(trimmed))) score += 100;
    else if (labelLower.includes(trimmed) || (localizedLabelLower && localizedLabelLower.includes(trimmed))) score += 60;
    if (tokens.every((t) => labelLower.includes(t) || (localizedLabelLower && localizedLabelLower.includes(t)))) score += 30;
    if (summaryLower && summaryLower.includes(trimmed)) score += 15;
    if (category !== 'all' && entry.category === category) score += 5;

    scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    entries: scored.map((s) => s.entry),
    isGlobalSearch: true,
  };
}

export interface VerificationLabScopeCounts {
  readonly all: number;
  readonly 'live-model': number;
  readonly solver: number;
  readonly fixture: number;
}

export function countVerificationLabsByScope(
  category: VerificationLabCategoryFilter = 'all',
  enabledPackIds?: readonly LabsPluginPackId[],
): VerificationLabScopeCounts {
  const baseEntries = entriesForEnabledPacks(enabledPackIds);
  const pool = category === 'all'
    ? baseEntries
    : baseEntries.filter((e) => e.category === category);
  let liveModel = 0;
  let solver = 0;
  let fixture = 0;
  for (const entry of pool) {
    if (entry.scope === 'live-model') liveModel += 1;
    else if (entry.scope === 'solver') solver += 1;
    else fixture += 1;
  }
  return {
    all: pool.length,
    'live-model': liveModel,
    solver,
    fixture,
  };
}

export interface VerificationLabCategoryCounts {
  readonly all: number;
  readonly domain: number;
  readonly simulation: number;
  readonly 'ai-agents': number;
  readonly kernel: number;
}

export function countVerificationLabsByCategory(
  scope: VerificationLabScopeFilter = 'all',
  enabledPackIds?: readonly LabsPluginPackId[],
): VerificationLabCategoryCounts {
  const baseEntries = entriesForEnabledPacks(enabledPackIds);
  const pool = scope === 'all'
    ? baseEntries
    : baseEntries.filter((e) => e.scope === scope);
  let domain = 0;
  let simulation = 0;
  let aiAgents = 0;
  let kernel = 0;
  for (const entry of pool) {
    if (entry.category === 'domain') domain += 1;
    else if (entry.category === 'simulation') simulation += 1;
    else if (entry.category === 'ai-agents') aiAgents += 1;
    else kernel += 1;
  }
  return {
    all: pool.length,
    domain,
    simulation,
    'ai-agents': aiAgents,
    kernel,
  };
}

export function getVerificationLabIndexInCategory(
  labId: VerificationLabId,
  category: VerificationLabCategoryFilter,
  scope: VerificationLabScopeFilter = 'all',
  enabledPackIds?: readonly LabsPluginPackId[],
): { readonly index: number; readonly total: number } {
  const pool = entriesForEnabledPacks(enabledPackIds).filter(
    (e) => (category === 'all' || e.category === category) && (scope === 'all' || e.scope === scope),
  );
  if (pool.length === 0) return { index: 0, total: 0 };
  const idx = pool.findIndex((e) => e.id === labId);
  return {
    index: idx >= 0 ? idx + 1 : 1,
    total: pool.length,
  };
}

export function stepVerificationLabInCategory(
  labId: VerificationLabId,
  category: VerificationLabCategoryFilter,
  delta: -1 | 1,
  scope: VerificationLabScopeFilter = 'all',
  enabledPackIds?: readonly LabsPluginPackId[],
): VerificationLabEntry {
  const baseEntries = entriesForEnabledPacks(enabledPackIds);
  const pool = baseEntries.filter(
    (e) => (category === 'all' || e.category === category) && (scope === 'all' || e.scope === scope),
  );
  if (pool.length === 0) return baseEntries[0] ?? VERIFICATION_LAB_ENTRIES[0];
  const idx = Math.max(
    0,
    pool.findIndex((e) => e.id === labId),
  );
  const nextIdx = (idx + delta + pool.length) % pool.length;
  return pool[nextIdx];
}

export function loadLabsWorkbenchMode(
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
): LabsWorkbenchMode {
  try {
    const raw = storage?.getItem(LABS_WORKBENCH_MODE_STORAGE_KEY);
    if (raw === 'workbench' || raw === 'drawer') return raw;
  } catch {
    // Ignore private-mode / sandboxed storage errors.
  }
  return 'drawer';
}

export function saveLabsWorkbenchMode(
  mode: LabsWorkbenchMode,
  storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage,
): void {
  try {
    storage?.setItem(LABS_WORKBENCH_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore quota / sandboxed storage errors.
  }
}
