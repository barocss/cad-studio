export const CAM_MATE_GUIDANCE_KEY = 'camMate.status.experimentalGuidance' as const;

export interface CamMateStatusInfo {
  isConstrainedByPrimarySolver: false;
  statusCode: 'CAM_EXPERIMENTAL_LIMIT';
  guidanceKey: typeof CAM_MATE_GUIDANCE_KEY;
}

export function getCamMateStatusInfo(): CamMateStatusInfo {
  return {
    isConstrainedByPrimarySolver: false,
    statusCode: 'CAM_EXPERIMENTAL_LIMIT',
    guidanceKey: CAM_MATE_GUIDANCE_KEY,
  };
}
