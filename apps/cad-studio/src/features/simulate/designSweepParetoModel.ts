export interface SweepCandidate {
  id: string;
  label: string;
  params: Record<string, number>;
  metrics: {
    massG: number;
    maxStressMpa: number;
  };
  constraintsSatisfied: boolean;
}

export interface ParetoSummary {
  feasibleCount: number;
  paretoFront: SweepCandidate[];
  recommendedKneeId: string | null;
}

function assertValidMetrics(
  metrics: { massG: number; maxStressMpa: number },
  label: string,
): void {
  if (!Number.isFinite(metrics.massG) || metrics.massG < 0) {
    throw new RangeError(`${label} massG must be a finite non-negative number.`);
  }
  if (!Number.isFinite(metrics.maxStressMpa) || metrics.maxStressMpa < 0) {
    throw new RangeError(`${label} maxStressMpa must be a finite non-negative number.`);
  }
}

function dominates(a: SweepCandidate, b: SweepCandidate): boolean {
  const notWorse =
    a.metrics.massG <= b.metrics.massG &&
    a.metrics.maxStressMpa <= b.metrics.maxStressMpa;
  const strictlyBetter =
    a.metrics.massG < b.metrics.massG ||
    a.metrics.maxStressMpa < b.metrics.maxStressMpa;
  return notWorse && strictlyBetter;
}

export function computeParetoFrontAndKnee(
  candidates: readonly SweepCandidate[],
): ParetoSummary {
  for (const cand of candidates) {
    assertValidMetrics(cand.metrics, `Candidate "${cand.id}"`);
  }

  const feasible = candidates.filter((c) => c.constraintsSatisfied);
  if (feasible.length === 0) {
    return {
      feasibleCount: 0,
      paretoFront: [],
      recommendedKneeId: null,
    };
  }

  const front = feasible
    .filter(
      (cand) =>
        !feasible.some((other) => other.id !== cand.id && dominates(other, cand)),
    )
    .sort((a, b) => a.metrics.massG - b.metrics.massG);

  const minMass = Math.min(...front.map((c) => c.metrics.massG));
  const maxMass = Math.max(...front.map((c) => c.metrics.massG));
  const minStress = Math.min(...front.map((c) => c.metrics.maxStressMpa));
  const maxStress = Math.max(...front.map((c) => c.metrics.maxStressMpa));

  const massSpan = maxMass - minMass || 1;
  const stressSpan = maxStress - minStress || 1;

  let kneeCandidate = front[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const cand of front) {
    const dm = (cand.metrics.massG - minMass) / massSpan;
    const ds = (cand.metrics.maxStressMpa - minStress) / stressSpan;
    const distance = Math.hypot(dm, ds);
    if (distance < bestDistance) {
      bestDistance = distance;
      kneeCandidate = cand;
    }
  }

  return {
    feasibleCount: feasible.length,
    paretoFront: front,
    recommendedKneeId: kneeCandidate.id,
  };
}

export interface CandidateApplyTransaction {
  candidateId: string;
  beforeParams: Record<string, number>;
  afterParams: Record<string, number>;
  massDeltaG: number;
  stressDeltaMpa: number;
  undoable: true;
}

export function buildCandidateApplyTransaction(
  currentParams: Record<string, number>,
  currentMetrics: { massG: number; maxStressMpa: number },
  candidate: SweepCandidate,
): CandidateApplyTransaction {
  assertValidMetrics(currentMetrics, 'Current');
  assertValidMetrics(candidate.metrics, `Candidate "${candidate.id}"`);
  return {
    candidateId: candidate.id,
    beforeParams: { ...currentParams },
    afterParams: { ...candidate.params },
    massDeltaG: Number((candidate.metrics.massG - currentMetrics.massG).toFixed(3)),
    stressDeltaMpa: Number(
      (candidate.metrics.maxStressMpa - currentMetrics.maxStressMpa).toFixed(3),
    ),
    undoable: true,
  };
}
