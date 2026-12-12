import { QuestionDomain } from '../types';
import {
  DifficultyLevel,
  normalizeUserQuery,
  NormalizedQueryResult,
} from './queryNormalizer';

export type DetailedIntentCategory =
  | 'engineering'
  | 'jee'
  | 'neet'
  | 'school_academics'
  | 'physics'
  | 'chemistry'
  | 'mathematics'
  | 'computer_science'
  | 'engineering_branches'
  | 'engineering_careers'
  | 'colleges'
  | 'entrance_exams'
  | 'government_exams'
  | 'scholarships'
  | 'salaries'
  | 'jobs'
  | 'science'
  | 'astronomy'
  | 'general_knowledge'
  | 'technology'
  | 'coding'
  | 'career_guidance'
  | 'college_comparison'
  | 'exam_preparation'
  | 'study_planning'
  | 'current_information'
  | 'casual_conversation'
  | 'greetings'
  | 'personal_social'
  | 'unclear_query';

export interface DomainClassificationResult {
  domain: QuestionDomain;
  detailedIntent: DetailedIntentCategory;
  difficultyLevel: DifficultyLevel;
  confidence: number;
  shouldUseCareerKb: boolean;
  isGenuineFollowUp: boolean;
  shouldIncludePriorContext: boolean;
  normalized: NormalizedQueryResult;
  reason: string;
}

const PERSONAL_SOCIAL_REGEX =
  /\b(kiss|hug|love|girlfriend|boyfriend|crush|date|dating|marriage|relationship|flirt|romance|friendship|breakup|heartbreak|sex|intimacy|consent|make friends|impress a girl|impress a boy|talk to girls|talk to boys)\b/i;

const EVERYDAY_CONVO_REGEX =
  /\b(how are you|good morning|good afternoon|good evening|good night|who are you|what is your name|tell me a joke|joke|funny|bored|tired|stressed|sad|happy|motivated|demotivated|lonely|sleep|food|recipe|movie|music|song|game|sports|cricket|football|vanakkam|eppadi irukinga|nalla iruken|thanks|thank you|nandri|bye|goodbye|ok|okay|nice|cool|awesome)\b/i;

const ENGINEERING_BRANCH_REGEX =
  /\b(cse|ece|eee|it branch|ai & ml|ai & ds|aiml|aids|mechanical|civil engineering|chemical engineering|biotech|biotechnology|biomedical|aerospace|aeronautical|automobile|automotive|robotics|mechatronics|marine engineering|petroleum|mining|metallurgy|metallurgical|production engineering|industrial engineering|environmental engineering|agricultural engineering|food technology|textile|instrumentation|telecommunication|vlsi|b\.?tech|b\.?e\.?|b\.?arch|engineering branch|which branch|choose branch)\b/i;

const COLLEGE_REGEX =
  /\b(iit|iits|nit|nits|iiit|iiits|gfti|gftis|iisc|iiser|bits pilani|bits goa|bits hyd|vit vellore|srm|manipal|amrita|ceg|anna university|psg tech|gct|tce|ssn|mit chromepet|college|colleges|university|campus|hostel|nirf|tier 1)\b/i;

const ENTRANCE_EXAM_REGEX =
  /\b(jee main|jee advanced|jee|neet|cuet|nda|bitsat|viteee|srmjeee|comedk|mht-?cet|kcet|tnea|nata|iiser iat|icar|imu-?cet|ugee|isi entrance|isi kolkata|cmi entrance|nest exam|wbjee|gate exam|upsc|ssc|ies|ese|psu|entrance exam|josaa|csab|counselling)\b/i;

const SCHOLARSHIP_REGEX =
  /\b(scholarship|scholarships|fee waiver|nsp|national scholarship|pm-usp|inspire scholarship|pragati|saksham|tuition fee|education loan|financial aid)\b/i;

const CAREER_SALARY_JOB_REGEX =
  /\b(career|careers|salary|salaries|package|ctc|lpa|placement|placements|job|jobs|scope|after 12th|after class 12|after btech|higher studies|mtech|ms abroad|mba|govt job|government job|startup|freelance|roadmap)\b/i;

const JEE_EXAM_PREP_REGEX =
  /\b(pyq|previous year|mock test|revision plan|study plan|timetable|time table|strategy|percentile|negative marking|weightage|important chapters|formula sheet|concept trap|jee prep|exam preparation|how to score|how to crack)\b/i;

const PHYSICS_REGEX =
  /\b(physics|newton|force|momentum|velocity|acceleration|kinematics|projectile|friction|torque|rotational|inertia|gravitation|kepler|thermodynamics|carnot|entropy|enthalpy|electrostatics|gauss|capacitor|capacitance|current electricity|kirchhoff|ohm|resistor|magnetism|ampere|faraday|lenz|optics|refraction|snell|diffraction|interference|modern physics|photoelectric|bohr|semiconductor|diode|transistor|shm|wave|doppler|bernoulli|fluid)\b/i;

const CHEMISTRY_REGEX =
  /\b(chemistry|organic|inorganic|physical chemistry|thermochemistry|gibbs|kinetics|half[- ]life|equilibrium|ph|buffer|electrochemistry|nernst|faraday|chemical bonding|vsepr|hybridization|mot|molecular orbital|coordination|ligand|cft|periodic|ionization|electronegativity|goc|carbocation|sn1|sn2|e1|e2|aldol|cannizzaro|wittig|grignard|aromatic|benzene|isomerism|mole|stoichiometry|molarity|nacl|h2so4|acid|base|redox)\b/i;

const MATH_REGEX =
  /\b(math|maths|mathematics|algebra|calculus|derivative|differentiation|integration|integral|definite integral|differential equation|quadratic|logarithm|log|trigonometry|sin|cos|tan|matrix|matrices|determinant|adjoint|vector|dot product|cross product|3d geometry|plane|straight line|circle|parabola|ellipse|hyperbola|conic|probability|bayes|permutation|combination|binomial|sequence|series|complex number|limit|continuity|theorem|equation)\b/i;

const CS_CODING_REGEX =
  /\b(code|coding|programming|python|javascript|typescript|java|c\+\+|react|html|css|sql|database|algorithm|data structure|dsa|recursion|dynamic programming|binary search|sorting|api|backend|frontend|bug|debug|compiler|operating system|computer science|software development|machine learning|neural network|llm|transformer|git)\b/i;

const ASTRONOMY_REGEX =
  /\b(astronomy|astrophysics|planet|solar system|galaxy|black hole|supernova|nebula|exoplanet|telescope|james webb|jwst|isro|nasa|chandrayaan|aditya l1|gaganyaan|rocket|orbital velocity|escape velocity|universe|cosmos|big bang)\b/i;

const SCIENCE_RESEARCH_REGEX =
  /\b(science|biology|botany|zoology|genetics|dna|rna|mrna|trna|evolution|cell|mitosis|meiosis|photosynthesis|mitochondria|chloroplast|enzyme|mendel|chromosome|anatomy|physiology|ecosystem|taxonomy|climate|quantum|relativity|research|scientist|vaccine|microbiology|yeast|experiment|samacheer|tamil\s+nadu\s+(?:state\s+)?board|tn\s+state\s+board|ncert)\b/i;

const CURRENT_INFO_REGEX =
  /\b(latest|breaking|news|headlines|today|right now|current|chief minister|prime minister|president|governor|who is|current affairs|2026|2027|recent update)\b/i;

const GENUINE_FOLLOWUP_REGEX =
  /^(?:why\??|how\??|example\??|give example|another example|explain more|tell me more|more details|in detail|elaborate|simplify|make it simpler|make it shorter|shorter|short answer|summarize|in tamil|in tanglish|tamil la sollu|tanglish la sollu|what about that|and what next|salary\??|eligibility\??|scope\??|cutoff\??|fees\??|what about|how about|compare both|continue that|go back to|now give me|(?:the\s+)?(?:first|second|third|fourth|last)\s+(?:one|method|step|point|option))\b/i;

export function classifyQuestionDomain(
  userText: string,
  conversationHistory: Array<{ role: string; content: string }> = [],
  activeTopic?: string | null
): DomainClassificationResult {
  const normalized = normalizeUserQuery(userText, conversationHistory, activeTopic);
  const text = normalized.resolvedQuery;
  const trimmed = userText.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  const isFollowUp =
    normalized.isFollowUp ||
    (GENUINE_FOLLOWUP_REGEX.test(trimmed) && conversationHistory.length > 0) ||
    (wordCount <= 4 &&
      Boolean(activeTopic || conversationHistory.length > 0) &&
      /^(yes|no|why|how|example|more|detail|short|shorter|tamil|tanglish|salary|scope|eligibility|cutoff|fees)\b/i.test(
        trimmed
      ));

  const shouldIncludePriorContext = isFollowUp;

  // 1. Personal / Social queries — never force engineering analogies
  if (PERSONAL_SOCIAL_REGEX.test(trimmed)) {
    return {
      domain: 'personal_social',
      detailedIntent: 'personal_social',
      difficultyLevel: 'BEGINNER',
      confidence: 0.94,
      shouldUseCareerKb: false,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Personal/social question — direct, respectful, empathetic guidance without technical analogies.',
    };
  }

  // 2. Unclear / empty / ultra-fragmented non-follow-up input
  if (trimmed.length <= 2 || (/^[?.,!\s]+$/.test(trimmed))) {
    return {
      domain: 'everyday_conversation',
      detailedIntent: 'unclear_query',
      difficultyLevel: 'BEGINNER',
      confidence: 0.85,
      shouldUseCareerKb: false,
      isGenuineFollowUp: false,
      shouldIncludePriorContext: false,
      normalized,
      reason: 'Input too brief or punctuation-only — ask concise clarification.',
    };
  }

  // 3. Pure Greetings / Casual conversation
  if (
    EVERYDAY_CONVO_REGEX.test(trimmed) &&
    !PHYSICS_REGEX.test(text) &&
    !CHEMISTRY_REGEX.test(text) &&
    !MATH_REGEX.test(text) &&
    !CS_CODING_REGEX.test(text) &&
    !ENGINEERING_BRANCH_REGEX.test(text) &&
    !COLLEGE_REGEX.test(text) &&
    !ENTRANCE_EXAM_REGEX.test(text)
  ) {
    const isGreet = /^(hi|hello|hey|vanakkam|good morning|good afternoon|good evening|who are you|what can you do)\b/i.test(
      trimmed
    );
    return {
      domain: 'everyday_conversation',
      detailedIntent: isGreet ? 'greetings' : 'casual_conversation',
      difficultyLevel: 'BEGINNER',
      confidence: 0.92,
      shouldUseCareerKb: false,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Greeting or everyday conversation.',
    };
  }

  // 4. Current live information check (unless static/NEET/JEE formula)
  if (
    CURRENT_INFO_REGEX.test(text) &&
    !/\b(newton|formula|integral|derivative|carnot|ohm|bond order)\b/i.test(text)
  ) {
    return {
      domain: COLLEGE_REGEX.test(text) || ENTRANCE_EXAM_REGEX.test(text) ? 'engineering_jee' : 'general_knowledge',
      detailedIntent: 'current_information',
      difficultyLevel: normalized.difficultyLevel,
      confidence: 0.86,
      shouldUseCareerKb: COLLEGE_REGEX.test(text) || ENTRANCE_EXAM_REGEX.test(text),
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Time-sensitive / current-information query requiring verification discipline.',
    };
  }

  // 5. College comparisons / Colleges
  if (COLLEGE_REGEX.test(text)) {
    const isCompare = /\b(vs|versus|compare|comparison|better|which is best|difference)\b/i.test(text);
    return {
      domain: 'engineering_jee',
      detailedIntent: isCompare ? 'college_comparison' : 'colleges',
      difficultyLevel: normalized.difficultyLevel,
      confidence: 0.93,
      shouldUseCareerKb: true,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'College / institute query.',
    };
  }

  // 6. Entrance Exams & Government Exams (unless asking a specific Physics/Chemistry/Math concept question)
  const hasStemSubjectTopic = PHYSICS_REGEX.test(text) || CHEMISTRY_REGEX.test(text) || MATH_REGEX.test(text);
  const isExamLogisticsQuery = /\b(eligibility|dates|syllabus|registration|counselling|score|rank|marks|cutoff|pattern|what is|which exam|apply)\b/i.test(text);
  if (ENTRANCE_EXAM_REGEX.test(text) && (!hasStemSubjectTopic || isExamLogisticsQuery)) {
    let detailedIntent: DetailedIntentCategory = 'entrance_exams';
    if (/\bneet\b/i.test(text)) detailedIntent = 'neet';
    else if (/\b(jee main|jee advanced|jee)\b/i.test(text) && JEE_EXAM_PREP_REGEX.test(text)) {
      detailedIntent = 'exam_preparation';
    } else if (/\b(jee main|jee advanced)\b/i.test(text)) {
      detailedIntent = 'jee';
    } else if (/\b(nda|upsc|ssc|ies|ese|psu|government exam)\b/i.test(text)) {
      detailedIntent = 'government_exams';
    }
    return {
      domain: 'engineering_jee',
      detailedIntent,
      difficultyLevel:
        normalized.difficultyLevel === 'ADVANCED'
          ? 'ADVANCED'
          : /\bneet\b/i.test(text)
          ? 'NEET'
          : 'JEE',
      confidence: 0.94,
      shouldUseCareerKb: true,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Entrance / competitive exam query.',
    };
  }

  // 7. Scholarships
  if (SCHOLARSHIP_REGEX.test(text)) {
    return {
      domain: 'career_guidance',
      detailedIntent: 'scholarships',
      difficultyLevel: 'SCHOOL',
      confidence: 0.92,
      shouldUseCareerKb: true,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Scholarship / financial aid guidance query.',
    };
  }

  // 8. Engineering Branches
  if (ENGINEERING_BRANCH_REGEX.test(text)) {
    return {
      domain: 'career_guidance',
      detailedIntent: 'engineering_branches',
      difficultyLevel: normalized.difficultyLevel,
      confidence: 0.93,
      shouldUseCareerKb: true,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Engineering branch / specialization exploration.',
    };
  }

  // 9. Career, Salaries, Jobs, Study Planning
  if (CAREER_SALARY_JOB_REGEX.test(text)) {
    const detailedIntent: DetailedIntentCategory = /\b(salary|salaries|package|lpa|ctc)\b/i.test(text)
      ? 'salaries'
      : /\b(job|jobs|placement)\b/i.test(text)
      ? 'jobs'
      : /\b(study plan|timetable|roadmap)\b/i.test(text)
      ? 'study_planning'
      : /\b(engineering)\b/i.test(text)
      ? 'engineering_careers'
      : 'career_guidance';

    return {
      domain: 'career_guidance',
      detailedIntent,
      difficultyLevel: normalized.difficultyLevel,
      confidence: 0.9,
      shouldUseCareerKb: true,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Career, salary range, jobs, or roadmap guidance.',
    };
  }

  // 10. JEE Preparation & Study Planning (when not a direct subject problem)
  if (JEE_EXAM_PREP_REGEX.test(text) && !hasStemSubjectTopic) {
    return {
      domain: 'engineering_jee',
      detailedIntent: /\b(study plan|timetable|schedule|routine)\b/i.test(text) ? 'study_planning' : 'exam_preparation',
      difficultyLevel: normalized.difficultyLevel === 'SCHOOL' ? 'JEE' : normalized.difficultyLevel,
      confidence: 0.91,
      shouldUseCareerKb: true,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Exam preparation / study planning query.',
    };
  }

  // 11. Coding & Computer Science
  if (CS_CODING_REGEX.test(text)) {
    return {
      domain: 'computer_science',
      detailedIntent: /\b(code|bug|debug|python|javascript|typescript|java|c\+\+|react|sql|function|loop|program)\b/i.test(text)
        ? 'coding'
        : 'computer_science',
      difficultyLevel: normalized.difficultyLevel,
      confidence: 0.91,
      shouldUseCareerKb: false,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Computer science / software coding query.',
    };
  }

  // 12. Subject-specific STEM classification (Physics / Chemistry / Mathematics)
  const pScore = (text.match(new RegExp(PHYSICS_REGEX.source, 'gi')) || []).length;
  const cScore = (text.match(new RegExp(CHEMISTRY_REGEX.source, 'gi')) || []).length;
  const mScore = (text.match(new RegExp(MATH_REGEX.source, 'gi')) || []).length;

  if (pScore > 0 || cScore > 0 || mScore > 0) {
    if (pScore >= cScore && pScore >= mScore) {
      return {
        domain: 'physics',
        detailedIntent: 'physics',
        difficultyLevel: normalized.difficultyLevel,
        confidence: 0.9,
        shouldUseCareerKb: false,
        isGenuineFollowUp: isFollowUp,
        shouldIncludePriorContext,
        normalized,
        reason: 'Physics concept or numerical.',
      };
    }
    if (cScore >= pScore && cScore >= mScore) {
      return {
        domain: 'chemistry',
        detailedIntent: 'chemistry',
        difficultyLevel: normalized.difficultyLevel,
        confidence: 0.9,
        shouldUseCareerKb: false,
        isGenuineFollowUp: isFollowUp,
        shouldIncludePriorContext,
        normalized,
        reason: 'Chemistry concept, reaction, or calculation.',
      };
    }
    return {
      domain: 'mathematics',
      detailedIntent: 'mathematics',
      difficultyLevel: normalized.difficultyLevel,
      confidence: 0.9,
      shouldUseCareerKb: false,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Mathematics concept or calculation.',
    };
  }

  // 13. Astronomy / Space vs General Science vs Technology
  if (ASTRONOMY_REGEX.test(text)) {
    return {
      domain: 'science_research',
      detailedIntent: 'astronomy',
      difficultyLevel: normalized.difficultyLevel,
      confidence: 0.89,
      shouldUseCareerKb: false,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Astronomy & space science query.',
    };
  }

  if (SCIENCE_RESEARCH_REGEX.test(text)) {
    return {
      domain: 'science_research',
      detailedIntent: 'science',
      difficultyLevel: normalized.difficultyLevel,
      confidence: 0.86,
      shouldUseCareerKb: false,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Science & research query.',
    };
  }

  if (/\b(ai|blockchain|quantum computing|5g|semiconductor|ev|electric vehicle|cloud computing|iot|cybersecurity|drone|3d printing)\b/i.test(text)) {
    return {
      domain: 'general_knowledge',
      detailedIntent: 'technology',
      difficultyLevel: normalized.difficultyLevel,
      confidence: 0.84,
      shouldUseCareerKb: /\b(career|college|branch|jee|degree|b\.?tech)\b/i.test(text),
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'Modern technology explanation.',
    };
  }

  if (/\b(class 11|class 12|cbse|ncert|board exam)\b/i.test(text)) {
    return {
      domain: 'engineering_jee',
      detailedIntent: 'school_academics',
      difficultyLevel: 'SCHOOL',
      confidence: 0.85,
      shouldUseCareerKb: true,
      isGenuineFollowUp: isFollowUp,
      shouldIncludePriorContext,
      normalized,
      reason: 'School / Class 11-12 academics query.',
    };
  }

  return {
    domain: 'general_knowledge',
    detailedIntent: 'general_knowledge',
    difficultyLevel: normalized.difficultyLevel,
    confidence: 0.72,
    shouldUseCareerKb: false,
    isGenuineFollowUp: isFollowUp,
    shouldIncludePriorContext,
    normalized,
    reason: 'General knowledge query.',
  };
}

const EMOTIONAL_DISTRESS_REGEX =
  /\b(i want to give up|want to end (?:it|my life)|kill myself|suicidal|self[- ]harm|worthless|hopeless|can'?t handle this anymore|too depressed to|breakdown|panicking about exam|nobody cares about me|i hate my life)\b/i;

export function isEmotionalDistressQuery(text: string): boolean {
  return EMOTIONAL_DISTRESS_REGEX.test((text || '').trim());
}

export function detectAmbiguousQuery(text: string): { isAmbiguous: boolean; clarificationPrompt: string | null } {
  const clean = (text || '').trim();
  const lower = clean.toLowerCase();

  // Missing physical parameters in calculation prompts (when no numbers/variables given)
  if (
    /^(?:calculate|find|compute)\s+(?:the\s+)?(projectile\s+range|kinetic\s+energy|potential\s+energy|work\s+done|force|momentum|velocity|acceleration|molarity|ph|ohms?\s+law\s+current|resistance)\b/i.test(
      lower
    ) &&
    !/\d/.test(clean) &&
    !/\b(formula|define|what is|explain|derive)\b/i.test(lower)
  ) {
    return {
      isAmbiguous: true,
      clarificationPrompt:
        'To compute that accurately, please share the given numerical values and units (or let me know if you want the general formula instead).',
    };
  }

  // Equations containing unresolved symbolic parameter (e.g. "find exact numerical value of k in x^2 + kx = 0") without extra condition
  if (
    /\b(?:find\s+the\s+numerical\s+value\s+of\s+x)\b/i.test(lower) &&
    !/=/.test(clean)
  ) {
    return {
      isAmbiguous: true,
      clarificationPrompt: 'Please provide the complete equation or relation so I can solve for $x$ accurately.',
    };
  }

  return { isAmbiguous: false, clarificationPrompt: null };
}

