import type { FourGateEvaluation } from './buildFourGateEvaluator';

export interface FivePromptBenchmarkEntry {
  readonly id:
    | 'cnc-mill'
    | 'mars-rover'
    | 'clamp-hanger'
    | 'right-angle-gearbox'
    | 'vented-enclosure';
  readonly prompt: string;
  readonly domainHint: string;
}

/** Canonical 5 short-prompt engineering benchmark suite for Phase 2 4-Gate validation. */
export const FIVE_PROMPT_ENGINEERING_BENCHMARK: readonly FivePromptBenchmarkEntry[] = [
  {
    id: 'cnc-mill',
    prompt: '데스크탑 미니 CNC 밀링 머신 만들어줘',
    domainHint: 'Multi-axis linear sliders, clearance bores, spindle stack',
  },
  {
    id: 'mars-rover',
    prompt: '4륜 탐사 로버 만들어줘',
    domainHint: 'DRY wheel/bogie instancing, revolute suspension clearance',
  },
  {
    id: 'clamp-hanger',
    prompt: '책상 모서리에 끼우는 헤드폰 클램프 행거 만들어줘',
    domainHint: 'Assumptions (desk thickness), preload clamping load case, fillets',
  },
  {
    id: 'right-angle-gearbox',
    prompt: '직교 베벨 기어박스 만들어줘',
    domainHint: 'Seated bevel/worm gear train, shaft/bearing alignment, trade-offs',
  },
  {
    id: 'vented-enclosure',
    prompt: '방열 슬롯과 스냅핏이 있는 전자기기 케이스 만들어줘',
    domainHint: 'Shell, planar-face vents, bosses/ribs, snap-fit latches',
  },
] as const;

export interface FivePromptBenchmarkResult {
  readonly id: FivePromptBenchmarkEntry['id'];
  readonly prompt: string;
  readonly evaluation: FourGateEvaluation;
}

export interface BenchmarkFourGateSummary {
  readonly total: number;
  readonly gate1PassCount: number;
  readonly gate2PassCount: number;
  readonly gate3PassCount: number;
  readonly gate4PassCount: number;
  readonly allPassedCount: number;
  readonly gate1PassRatePct: number;
  readonly gate2PassRatePct: number;
  readonly gate3PassRatePct: number;
  readonly gate4PassRatePct: number;
  readonly overallPassRatePct: number;
}

function pct(passCount: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((passCount / total) * 100);
}

/** Summarizes per-gate and overall 4-gate pass rates across the 5-prompt benchmark results. */
export function summarizeBenchmarkFourGates(
  results: readonly FivePromptBenchmarkResult[],
): BenchmarkFourGateSummary {
  const total = results.length;
  let gate1PassCount = 0;
  let gate2PassCount = 0;
  let gate3PassCount = 0;
  let gate4PassCount = 0;
  let allPassedCount = 0;

  for (const r of results) {
    const e = r.evaluation;
    if (e.gate1Manifold.passed) gate1PassCount += 1;
    if (e.gate2StaticInterference.passed) gate2PassCount += 1;
    if (e.gate3KinematicStroke.passed) gate3PassCount += 1;
    if (e.gate4StressCoherence.passed) gate4PassCount += 1;
    if (e.allPassed) allPassedCount += 1;
  }

  return {
    total,
    gate1PassCount,
    gate2PassCount,
    gate3PassCount,
    gate4PassCount,
    allPassedCount,
    gate1PassRatePct: pct(gate1PassCount, total),
    gate2PassRatePct: pct(gate2PassCount, total),
    gate3PassRatePct: pct(gate3PassCount, total),
    gate4PassRatePct: pct(gate4PassCount, total),
    overallPassRatePct: pct(allPassedCount, total),
  };
}
