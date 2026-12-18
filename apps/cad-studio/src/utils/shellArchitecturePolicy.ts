export type QualityGateId = 'G1' | 'G2' | 'G3';

export interface ShellMetricsSnapshot {
  readonly importantRuleCount: number;
  readonly inlineStyleCount: number;
  readonly initialCanvasRatio: number;
  readonly overlapCount: number;
  readonly developerUiVisibleByDefault: boolean;
}

export interface GateCheckResult {
  readonly gate: QualityGateId;
  readonly passed: boolean;
  readonly violations: readonly string[];
}

export interface ComponentPackDescriptor {
  readonly componentId: string;
  readonly pack: 'core' | 'developer';
}

const DEVELOPER_ONLY_COMPONENTS: ReadonlySet<string> = new Set([
  'TierAKernelControls',
  'KernelDiagnosticsDrawer',
  'QaBenchmarkOverlay',
]);

export function classifyComponentPack(componentId: string): ComponentPackDescriptor {
  return {
    componentId,
    pack: DEVELOPER_ONLY_COMPONENTS.has(componentId) ? 'developer' : 'core',
  };
}

export function isComponentVisible(
  componentId: string,
  options: { readonly developerModeEnabled: boolean },
): boolean {
  const descriptor = classifyComponentPack(componentId);
  if (descriptor.pack === 'core') return true;
  return options.developerModeEnabled;
}

export function evaluateShellQualityGate(
  gate: QualityGateId,
  metrics: ShellMetricsSnapshot,
): GateCheckResult {
  const violations: string[] = [];

  if (gate === 'G1') {
    if (metrics.initialCanvasRatio < 0.7) {
      violations.push(`initialCanvasRatio below 0.70 (${metrics.initialCanvasRatio.toFixed(2)})`);
    }
    if (metrics.overlapCount > 0) {
      violations.push(`overlapCount must be 0 (${metrics.overlapCount})`);
    }
    if (metrics.developerUiVisibleByDefault) {
      violations.push('developer UI must be hidden by default');
    }
  } else if (gate === 'G2') {
    if (metrics.overlapCount > 0) {
      violations.push(`layout slot overlap detected (${metrics.overlapCount})`);
    }
    if (metrics.developerUiVisibleByDefault) {
      violations.push('developer UI leaks into core shell');
    }
  } else if (gate === 'G3') {
    if (metrics.importantRuleCount > 0) {
      violations.push(`remaining CSS !important rules (${metrics.importantRuleCount})`);
    }
    if (metrics.inlineStyleCount > 50) {
      violations.push(`inline style count exceeds budget (${metrics.inlineStyleCount})`);
    }
  }

  return {
    gate,
    passed: violations.length === 0,
    violations,
  };
}
