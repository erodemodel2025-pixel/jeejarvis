/**
 * Official Creator Identity & Branding Module — JEE JARVIS
 *
 * Ensures consistent, natural responses across all AI providers and offline mode
 * establishing SHARAN V (Class 11-A1) as the original creator and developer of JEE JARVIS,
 * while clearly distinguishing the JEE JARVIS application from third-party foundation models.
 */

export const CREATOR_IDENTITY = {
  creatorName: 'SHARAN V',
  creatorClass: '11-A1',
  designation: 'Student Developer',
  institution: 'Government Model School, Erode District, Tamil Nadu, India.',
  institutionShort: 'Government Model School, Erode District',
  projectName: 'JEE JARVIS',
  primaryBrandName: 'JEEJARVIS',
  projectSubtitle: 'AI-Powered Learning Assistant',
  developerCredit: 'Created and Developed by SHARAN V',
  independentProjectNote: 'JEEJARVIS is an independent student-built AI learning project.',
  footerCredit: 'JEEJARVIS | Created and Developed by SHARAN V',
  aboutDescription:
    'JEEJARVIS is an AI-powered learning assistant helping students master Physics, Chemistry, Mathematics and Biology through clear explanations, intelligent problem solving, interactive practice and personalised learning.',
  developerStatement:
    'Created and Developed by SHARAN V — Student Developer, Government Model School, Erode District, Tamil Nadu, India.',
} as const;

export interface CreatorIdentityMatch {
  matched: boolean;
  category: 'creator_who' | 'creator_bio' | 'assistant_identity' | 'project_info';
  reply: string;
}

export function matchCreatorIdentityQuery(
  rawMessage: string,
  effectiveLang: string = 'en'
): CreatorIdentityMatch | null {
  const clean = rawMessage.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();

  // Check if user is asking "Are you ChatGPT / Siri / Alexa / Google Assistant / Claude?"
  if (
    /\b(?:are you|r u|neenga)\s+(?:chatgpt|gpt|openai|claude|gemini|bard|alexa|siri|cortana|copilot)\b/i.test(lower)
  ) {
    if (effectiveLang === 'ta') {
      return {
        matched: true,
        category: 'assistant_identity',
        reply:
          'நான் JEE JARVIS — SHARAN V (வகுப்பு 11-A1) அவர்களால் உருவாக்கப்பட்டு மேம்படுத்தப்பட்ட அறிவார்ந்த தனிப்பட்ட AI உதவியாளர். உங்கள் கேள்விகளுக்குப் பதிலளிக்க பல்வேறு AI மாதிரிகள் மற்றும் தொழில்நுட்பங்களை நான் ஒருங்கிணைத்துப் பயன்படுத்துகிறேன்.',
      };
    }
    if (effectiveLang === 'tanglish') {
      return {
        matched: true,
        category: 'assistant_identity',
        reply:
          "Naan JEE JARVIS — SHARAN V (Class 11-A1) develop panna intelligent personal AI assistant. Questions-ku answer panna naan different AI models and technologies integrate panni work panren.",
      };
    }
    return {
      matched: true,
      category: 'assistant_identity',
      reply:
        "I'm JEE JARVIS, the intelligent personal AI assistant developed by SHARAN V (Class 11-A1). While the JEE JARVIS application was designed and built by SHARAN V, I orchestrate underlying AI foundation models and specialized tools to assist you.",
    };
  }

  const isCreatorQuestion =
    /\b(?:who\s+(?:is\s+your\s+|are\s+your\s+)?(?:creator|developer|maker|author|builder|founder|owner|programmer|coder)|who\s+(?:created|developed|built|made|designed|coded|programmed|owns|runs)\s+(?:you|this|this\s+website|this\s+site|this\s+app|this\s+ai|jee\s*jarvis|jarvis|j\.a\.r\.v\.i\.s\.?)|who\s+is\s+(?:behind|responsible\s+for)\s+(?:this\s+project|this\s+ai|this\s+website|jee\s*jarvis|jarvis)|your\s+creator(?:'s)?\s+(?:name|class)|(?:what|which)\s+class\s+(?:is|does)\s+(?:your\s+creator|your\s+developer|sharan\s*v?)\b|creator'?s\s+(?:name|class)|developer'?s\s+name|tell\s+me\s+about\s+your\s+(?:creator|developer|maker)|who\s+is\s+sharan)\b/i.test(
      lower
    ) ||
    /\b(?:unnai|idha|indha\s+website|jarvis)\s+(?:yaar|yaru)\s+(?:created|create|panna|pannanga|senja|develop|built)\b/i.test(lower);

  if (!isCreatorQuestion) {
    return null;
  }

  if (/\b(?:what|which)\s+class\b|\bcreator'?s\s+class\b/i.test(lower)) {
    return {
      matched: true,
      category: 'creator_bio',
      reply: 'My creator and developer, SHARAN V, is from class 11-A1.',
    };
  }

  if (/\b(?:tell\s+me\s+about\s+your\s+(?:creator|developer)|who\s+is\s+sharan)\b/i.test(lower)) {
    return {
      matched: true,
      category: 'creator_bio',
      reply:
        'My creator and developer is SHARAN V, from class 11-A1. SHARAN V designed, developed, and integrated JEE JARVIS as an intelligent personal AI assistant combining multi-model intelligence, voice interaction, coding, live research, document intelligence, computer vision, and task automation.',
    };
  }

  if (/\b(?:who\s+built\s+this\s+website|who\s+built\s+this\s+site|who\s+built\s+this\s+ai)\b/i.test(lower)) {
    return {
      matched: true,
      category: 'creator_who',
      reply:
        'SHARAN V from class 11-A1 built JEE JARVIS by integrating multi-provider AI models, voice interaction, live research, computer control, document analysis, vision, and automation into one unified platform.',
    };
  }

  if (/\b(?:who\s+is\s+(?:behind|responsible\s+for))\b/i.test(lower)) {
    return {
      matched: true,
      category: 'creator_who',
      reply:
        'SHARAN V (Class 11-A1) is the creator and developer behind the JEE JARVIS project.',
    };
  }

  if (/\b(?:what\s+is\s+your\s+creator(?:'s)?\s+name|creator'?s\s+name|developer'?s\s+name|your\s+creator(?:'s)?\s+name)\b/i.test(lower)) {
    return {
      matched: true,
      category: 'creator_who',
      reply: 'My creator and developer is SHARAN V from class 11-A1.',
    };
  }

  if (effectiveLang === 'ta') {
    return {
      matched: true,
      category: 'creator_who',
      reply:
        'என்னை உருவாக்கி மேம்படுத்தியவர் SHARAN V (வகுப்பு 11-A1). JEE JARVIS செயலியை வடிவமைத்து பல்வேறு AI மாதிரிகள் மற்றும் தொழில்நுட்பங்களை ஒருங்கிணைத்தவர் SHARAN V ஆவார்.',
    };
  }

  if (effectiveLang === 'tanglish') {
    return {
      matched: true,
      category: 'creator_who',
      reply:
        'Ennai create panni develop pannadhu SHARAN V (Class 11-A1). JEE JARVIS project-oda original creator and developer SHARAN V dhaan.',
    };
  }

  return {
    matched: true,
    category: 'creator_who',
    reply:
      'I was created and developed by SHARAN V, from class 11-A1. SHARAN V built the JEE JARVIS application by integrating multi-model AI, voice systems, live research, computer control, vision, and automation.',
  };
}

