export type SubstanceCategory =
  | 'alcohol'
  | 'tobacco'
  | 'nicotine'
  | 'vaping'
  | 'illegal_drugs'
  | 'prescription_misuse';

export interface SubstanceEducationCard {
  id: string;
  category: SubstanceCategory;
  title: string;
  summary: string;
  keyFacts: string[];
  guidanceNote: string;
}

export interface VerifiedSupportResource {
  id: string;
  region: string;
  name: string;
  contact: string;
  url: string;
  description: string;
}

export const SUBSTANCE_EDUCATION_CARDS: readonly SubstanceEducationCard[] = [
  {
    id: 'edu_alcohol',
    category: 'alcohol',
    title: 'Alcohol Awareness & Safer Choices',
    summary:
      'Alcohol slows reaction times, affects judgement, and can lead to dependence over time. Knowing standard drink sizes and pacing supports informed choices.',
    keyFacts: [
      'Mixing alcohol with medications or other substances increases health risks.',
      'Heavy or frequent drinking affects sleep, liver health, and mental wellbeing.',
      'Support is confidential and available for anyone questioning their drinking habits.',
    ],
    guidanceNote: 'No judgement — educational information to support personal wellbeing.',
  },
  {
    id: 'edu_tobacco',
    category: 'tobacco',
    title: 'Tobacco & Smoking Health Facts',
    summary:
      'Combustible tobacco exposes lungs and heart tissue to tar, carbon monoxide, and carcinogenic compounds. Quitting reduces risk at any age.',
    keyFacts: [
      'Secondhand smoke impacts family members and people nearby.',
      'Within weeks of stopping, circulation and breathing begin to improve.',
      'Gradual plans, counseling, and medical support improve quit outcomes.',
    ],
    guidanceNote: 'Recovery and quit journeys are welcome and respected on Vybe Connect.',
  },
  {
    id: 'edu_nicotine',
    category: 'nicotine',
    title: 'Understanding Nicotine Dependence',
    summary:
      'Nicotine is highly addictive and strongly affects developing brains. Recognizing triggers helps people make calmer, healthier choices.',
    keyFacts: [
      'Nicotine pouches, gums, and smokeless products still carry dependence risks.',
      'Cravings typically peak within minutes and pass with grounding strategies.',
      'Healthcare professionals can discuss evidence-based tapering options.',
    ],
    guidanceNote: 'Information only — talk with a licensed clinician for personal care.',
  },
  {
    id: 'edu_vaping',
    category: 'vaping',
    title: 'Vaping & Aerosol Awareness',
    summary:
      'E-cigarette aerosols can contain nicotine, flavorings, and ultrafine particles that irritate airways. Unregulated cartridges carry added safety hazards.',
    keyFacts: [
      'Many flavored pods contain high nicotine concentrations comparable to packs of cigarettes.',
      'Avoid unregulated or altered cartridges with unknown additives.',
      'Young adults are especially vulnerable to rapid nicotine reinforcement.',
    ],
    guidanceNote: 'Shared to help communities stay informed without stigma.',
  },
  {
    id: 'edu_illegal_drugs',
    category: 'illegal_drugs',
    title: 'Illicit Substance Risks & Harm Reduction',
    summary:
      'Unregulated drugs carry unpredictable potency and contamination risks. Vybe Connect strictly prohibits selling, trading, or promoting illegal drugs.',
    keyFacts: [
      'Illicit supplies may contain unexpected synthetic substances that increase overdose danger.',
      'Never hesitate to call emergency services if someone is unresponsive or struggling to breathe.',
      'Honest education, prevention, and recovery stories remain welcome on this platform.',
    ],
    guidanceNote: 'If you or someone near you is in immediate danger, contact local emergency services.',
  },
  {
    id: 'edu_prescription',
    category: 'prescription_misuse',
    title: 'Safe Prescription Medication Use',
    summary:
      'Taking prescription medicine in higher doses, more often, or without a prescription can cause serious harm and dependence.',
    keyFacts: [
      'Never share prescription painkillers, sedatives, or stimulants with others.',
      'Store medications securely and dispose of unused prescriptions safely.',
      'Ask a pharmacist or doctor before combining prescriptions with alcohol or supplements.',
    ],
    guidanceNote: 'Always follow guidance from a licensed healthcare professional.',
  },
];

export const VERIFIED_SUPPORT_RESOURCES: readonly VerifiedSupportResource[] = [
  {
    id: 'res_nacada',
    region: 'Kenya',
    name: 'NACADA Kenya Helpline',
    contact: '1192 (Toll-Free)',
    url: 'https://nacada.go.ke',
    description:
      'National Authority for the Campaign Against Alcohol and Drug Abuse — confidential guidance and referral support.',
  },
  {
    id: 'res_befrienders_ke',
    region: 'Kenya',
    name: 'Befrienders Kenya',
    contact: '+254 722 178 177',
    url: 'https://www.befrienderskenya.org',
    description: 'Confidential emotional support and crisis listening across Kenya.',
  },
  {
    id: 'res_who',
    region: 'Global',
    name: 'WHO Substance Use & Health Information',
    contact: 'Online evidence-based guides',
    url: 'https://www.who.int/health-topics/substance-abuse',
    description: 'World Health Organization prevention, treatment, and public-health resources.',
  },
  {
    id: 'res_samhsa',
    region: 'United States',
    name: 'SAMHSA National Helpline',
    contact: '1-800-662-4357 (24/7)',
    url: 'https://www.samhsa.gov/find-help/national-helpline',
    description: 'Free, confidential treatment referral and information service.',
  },
  {
    id: 'res_frank',
    region: 'United Kingdom',
    name: 'Talk to FRANK',
    contact: '0300 123 6600',
    url: 'https://www.talktofrank.com',
    description: 'Honest, confidential information and support around drugs and alcohol.',
  },
  {
    id: 'res_findahelpline',
    region: 'Global (130+ countries)',
    name: 'Find A Helpline',
    contact: 'Directory by country',
    url: 'https://findahelpline.com',
    description: 'Verified free and confidential support lines worldwide.',
  },
];

export const SUBSTANCE_REPORT_REASONS: readonly string[] = [
  'Illegal drug sales, distribution, or trading',
  'Dangerous substance consumption or abuse challenge',
  'Instructions for harmful substance misuse',
  'Graphic violence, blood, or exploitative injury content',
];

export interface SubstanceAssessmentResult {
  classification: 'none' | 'educational_recovery' | 'sensitive_discussion' | 'prohibited_promotion';
  matchedCategories: SubstanceCategory[];
  requiresWarning: boolean;
  isProhibited: boolean;
  reason?: string;
}

const EDUCATIONAL_OR_RECOVERY_RE =
  /\b(recovery|sober|sobriety|rehab|quit(?:ting)?|awareness|education|prevention|support|helpline|harm reduction|addiction story|overcame|clean for|mental health|doctor|pharmacist|nacada|counseling|counselling)\b/i;

const PROHIBITED_PROMOTION_RE =
  /\b(selling\s+(?:weed|cocaine|heroin|meth|molly|pills|xanax|drugs|vapes)|buy\s+(?:cocaine|heroin|meth|drugs|fentanyl)|dm\s+(?:for|me for)\s+(?:plug|pills|coke|weed|molly|drugs|percs)|drug\s+plug|how to\s+(?:cook meth|make lean|overdose|snort|inject)|substance\s+challenge|blackout\s+challenge|chug\s+challenge)\b/i;

const CATEGORY_PATTERNS: Array<{ category: SubstanceCategory; re: RegExp }> = [
  { category: 'alcohol', re: /\b(alcohol|drunk|vodka|whiskey|beer|wine|hangover|liquor|binge drinking|changaa|busaa)\b/i },
  { category: 'tobacco', re: /\b(tobacco|cigarette|smoking|cigar|shisha|hookah)\b/i },
  { category: 'nicotine', re: /\b(nicotine|snus|zyn|nicotine pouch)\b/i },
  { category: 'vaping', re: /\b(vape|vaping|e-cig|e-cigarette|juul|puff bar)\b/i },
  { category: 'illegal_drugs', re: /\b(cocaine|heroin|meth|fentanyl|ecstasy|mdma|ketamine|lsd|illegal drugs?|narcotics?)\b/i },
  { category: 'prescription_misuse', re: /\b(xanax|oxycodone|percocet|tramadol|codeine|lean|prescription misuse|pill popping|adderall)\b/i },
];

/**
 * Respectful, privacy-preserving text classifier:
 * - Prohibits sales, dangerous challenges, and harmful instructions.
 * - NEVER penalizes or labels users discussing addiction, education, prevention, or recovery.
 */
export function assessSubstanceContent(text: string): SubstanceAssessmentResult {
  const clean = String(text || '').trim();
  if (!clean) {
    return {
      classification: 'none',
      matchedCategories: [],
      requiresWarning: false,
      isProhibited: false,
    };
  }

  const matchedCategories: SubstanceCategory[] = [];
  for (const { category, re } of CATEGORY_PATTERNS) {
    if (re.test(clean)) matchedCategories.push(category);
  }

  if (PROHIBITED_PROMOTION_RE.test(clean)) {
    return {
      classification: 'prohibited_promotion',
      matchedCategories: matchedCategories.length > 0 ? matchedCategories : ['illegal_drugs'],
      requiresWarning: true,
      isProhibited: true,
      reason:
        'Content promoting illegal drug sales, dangerous consumption challenges, or instructions for harmful substance use is not permitted.',
    };
  }

  if (matchedCategories.length === 0) {
    return {
      classification: 'none',
      matchedCategories: [],
      requiresWarning: false,
      isProhibited: false,
    };
  }

  if (EDUCATIONAL_OR_RECOVERY_RE.test(clean)) {
    return {
      classification: 'educational_recovery',
      matchedCategories,
      requiresWarning: true,
      isProhibited: false,
      reason: 'Educational, prevention, or recovery discussion touching on substance topics.',
    };
  }

  return {
    classification: 'sensitive_discussion',
    matchedCategories,
    requiresWarning: true,
    isProhibited: false,
    reason: 'This post references substance use. You can skip it or view support resources anytime.',
  };
}
