export type FeedbackCategory = 'bug' | 'ux-blocker' | 'feature-request' | 'question';

export interface CasualTrialEntry {
  url: string;
  examplePartId: string;
  requiresSignup: false;
}

export interface FeedbackSubmission {
  category: FeedbackCategory;
  summary: string;
  includeScreenshot: boolean;
  includeDocState: boolean;
  examplePartId?: string;
}

export interface HypothesisMetricEvent {
  metric: 'inverse_class1_plus0_ratio' | 'time_to_first_extrude_ms' | 'profile_not_closed_blocker';
  value: number;
  recordedAt: string;
}

export function buildCasualTrialEntry(baseUrl: string, examplePartId: string): CasualTrialEntry {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const encoded = encodeURIComponent(examplePartId);
  return {
    url: `${cleanBase}/?trial=1&example=${encoded}`,
    examplePartId,
    requiresSignup: false,
  };
}

export function formatFeedbackIssueBody(submission: FeedbackSubmission): string {
  const lines = [
    `Category: ${submission.category}`,
    `Summary: ${submission.summary.trim()}`,
    `Screenshot attached: ${submission.includeScreenshot ? 'yes' : 'no'}`,
    `Document state attached: ${submission.includeDocState ? 'yes' : 'no'}`,
  ];
  if (submission.examplePartId) {
    lines.push(`Example part: ${submission.examplePartId}`);
  }
  return lines.join('\n');
}

export function recordHypothesisMetric(
  events: HypothesisMetricEvent[],
  consentGranted: boolean,
  event: HypothesisMetricEvent,
): { events: HypothesisMetricEvent[]; recorded: boolean } {
  if (!consentGranted || !Number.isFinite(event.value)) {
    return { events, recorded: false };
  }
  return {
    events: [...events, event],
    recorded: true,
  };
}
