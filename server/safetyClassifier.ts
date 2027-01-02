import {
  SUBSTANCE_EDUCATION_CARDS,
  VERIFIED_SUPPORT_RESOURCES,
  assessSubstanceContent,
  type SubstanceAssessmentResult,
} from '../src/data/substanceSafety';

export interface ServerSafetyAssessment extends SubstanceAssessmentResult {
  reviewedBy: 'automated-policy-v1';
  allowRecoveryDiscussion: boolean;
  publicLabelingAllowed: false;
}

/**
 * Server-side policy helper for substance abuse awareness & protection.
 * - Flags prohibited illegal sales, dangerous challenges, and harmful instructions.
 * - Explicitly allows educational, prevention, and recovery discussions without penalty.
 * - Never publicly labels or diagnoses any user.
 */
export function evaluatePostSubstanceSafety(caption: string): ServerSafetyAssessment {
  const base = assessSubstanceContent(caption);
  return {
    ...base,
    reviewedBy: 'automated-policy-v1',
    allowRecoveryDiscussion: base.classification === 'educational_recovery',
    publicLabelingAllowed: false,
  };
}

export function getPublicSafetyResourcesPayload() {
  return {
    educationCards: SUBSTANCE_EDUCATION_CARDS,
    supportResources: VERIFIED_SUPPORT_RESOURCES,
    policySummary: {
      prohibited: [
        'Illegal drug sales, distribution, or trading',
        'Dangerous substance consumption or abuse challenges',
        'Instructions for harmful substance misuse',
      ],
      permitted: [
        'Educational and public-health awareness content',
        'Prevention, harm reduction, and recovery stories',
        'Responsible community support discussions',
      ],
    },
  };
}
