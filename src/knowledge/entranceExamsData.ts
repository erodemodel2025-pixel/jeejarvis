import { KnowledgeEntry } from '../types';

export const entranceExamsData: KnowledgeEntry[] = [
  // --- JEE MAIN & JEE ADVANCED ---
  {
    id: "EXAM-JEE-001",
    category: "JEE Main",
    subcategory: "Eligibility & Structure",
    question: "What is the examination pattern and scoring system of JEE Main?",
    answer: "JEE Main Paper 1 (for B.E./B.Tech) consists of 75 compulsory questions across Physics, Chemistry, and Mathematics (25 questions each: 20 MCQs and 5 compulsory Numerical Value Questions). Total marks are 300. Marking scheme: +4 for correct answer, -1 negative marking for incorrect answer (applicable to BOTH MCQs and Numerical Value Questions), and 0 for unattempted.",
    language: "en",
    difficulty: "beginner",
    keywords: ["jee main", "exam pattern", "marking scheme", "nta", "negative marking"],
    relatedTopics: ["Engineering Admissions", "JEE Preparation"],
    sourceName: "National Testing Agency (NTA) Official Information Bulletin",
    lastVerified: "2025-2026"
  },
  {
    id: "EXAM-JEE-002",
    category: "JEE Main",
    subcategory: "Percentile Calculation",
    question: "How is the NTA Percentile Score calculated in JEE Main?",
    answer: "The NTA Percentile Score reflects the percentage of candidates who scored equal to or less than a given raw score in a specific session: Percentile = (100 * Total candidates in session with raw score ≤ candidate's score) / (Total candidates who appeared in that session). Because different sessions vary in difficulty, raw marks are normalized to percentile scores calculated to 7 decimal places to prevent ties.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["nta percentile", "normalization", "raw score", "jee rank", "percentile formula"],
    relatedTopics: ["JEE Main", "Rank Calculation"],
    sourceName: "NTA Normalization Procedures Guide",
    lastVerified: "2025-2026"
  },
  {
    id: "EXAM-JEE-003",
    category: "JEE Advanced",
    subcategory: "Eligibility & Qualification",
    question: "What is the eligibility criteria to qualify for JEE Advanced?",
    answer: "To be eligible for JEE Advanced: 1. A candidate must rank among the top 2,50,000 successful candidates (across all categories: General, EWS, OBC-NCL, SC, ST) in JEE Main B.E./B.Tech paper. 2. Must be within the maximum limit of two consecutive attempts in consecutive years. 3. Must have appeared for Class 12 board exams for the first time in either the current or preceding year. 4. For final admission to IITs, candidates must secure either at least 75% aggregate in Class 12 boards (65% for SC/ST/PwD) or be in the top 20 percentile of their respective qualifying board.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["jee advanced", "iit eligibility", "75 percent rule", "top 20 percentile", "attempts"],
    relatedTopics: ["IIT Admissions", "JoSAA Counselling"],
    sourceName: "JEE Advanced Information Brochure & Joint Implementation Committee",
    lastVerified: "2025-2026"
  },
  {
    id: "EXAM-JEE-004",
    category: "JEE Advanced",
    subcategory: "IIT Admissions vs NIT Admissions",
    question: "What is the difference between IIT admissions and NIT/IIIT admissions?",
    answer: "IIT admissions are strictly based on All India Rank (AIR) in JEE Advanced through JoSAA counselling. NITs, IIITs, and CFTIs (Centrally Funded Technical Institutions) admit students based on their JEE Main CRL / Category Rank. JEE Main qualification alone does not grant admission to IITs, but acts as the screening stage for JEE Advanced.",
    language: "en",
    difficulty: "beginner",
    keywords: ["iit vs nit", "jee main vs advanced", "josaa", "cfti", "admissions"],
    relatedTopics: ["JoSAA Counselling", "Indian admission systems"],
    sourceName: "Joint Seat Allocation Authority (JoSAA) Rules",
    lastVerified: "2025-2026"
  },

  // --- BITSAT, VITEEE, SRMJEEE ---
  {
    id: "EXAM-BIT-001",
    category: "Indian admission systems",
    subcategory: "BITSAT Admission Process",
    question: "What is BITSAT and what is its eligibility criteria for BITS Pilani campuses?",
    answer: "BITSAT (BITS Admission Test) is an online computer-based exam conducted by BITS Pilani for admissions to its Pilani, Goa, and Hyderabad campuses. Eligibility requires a minimum 75% aggregate marks in Physics, Chemistry, and Mathematics (PCM) in Class 12 boards, with at least 60% in each subject individually, plus proficiency in English. It does not use reservation quotas.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["bitsat", "bits pilani", "eligibility", "75 percent pcm", "no reservation"],
    relatedTopics: ["Private Engineering Colleges", "Entrance Exams"],
    sourceName: "BITS Admissions Official Bulletin",
    lastVerified: "2025-2026"
  },
  {
    id: "EXAM-VIT-001",
    category: "Indian admission systems",
    subcategory: "VITEEE & Category Slabs",
    question: "How does VITEEE counselling and the Category 1 to 5 fee structure work?",
    answer: "VITEEE ranks candidates for admission across Vellore, Chennai, AP, and Bhopal campuses. VIT implements a 5-category tuition fee slab system: Category 1 offers the lowest tuition fee (approx ₹1.98 Lakh/year for Group B branches), whereas Category 5 carries the highest tuition fee (approx ₹4.98 Lakh/year). Seats are allotted strictly in rank order: when Category 1 seats fill, subsequent candidates must choose higher fee categories to secure the branch.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["viteee", "vit vellore", "fee category", "category 1 to 5", "counselling"],
    relatedTopics: ["Private College Counselling", "Engineering Fees"],
    sourceName: "Vellore Institute of Technology (VIT) Admissions Guidelines",
    lastVerified: "2025-2026"
  },
  {
    id: "EXAM-SRM-001",
    category: "Indian admission systems",
    subcategory: "SRMJEEE Admission Process",
    question: "What is SRMJEEE and how are admissions conducted for SRM IST?",
    answer: "SRMJEEE is the online entrance examination conducted by SRM Institute of Science and Technology for admissions to its Kattankulathur (Main Campus), Ramapuram, Vadapalani, Ghaziabad, and Tiruchirappalli campuses. Top rankers (AIR 1 to 100) receive 100% tuition scholarships. High demand branches like CSE at the flagship Kattankulathur campus typically close in early phases.",
    language: "en",
    difficulty: "beginner",
    keywords: ["srmjeee", "srm ktr", "kattankulathur", "scholarships", "counselling"],
    relatedTopics: ["Private Engineering Colleges", "Engineering Admissions"],
    sourceName: "SRM IST Directorate of Admissions",
    lastVerified: "2025-2026"
  },

  // --- TNEA & TAMIL NADU ADMISSIONS ---
  {
    id: "EXAM-TNEA-001",
    category: "Tamil Nadu engineering admissions",
    subcategory: "TNEA Cutoff Calculation",
    question: "How is the TNEA engineering cutoff calculated out of 200 marks?",
    answer: "TNEA cutoff is calculated from Class 12 board marks in Mathematics, Physics, and Chemistry: Cutoff = Mathematics (100) + [Physics / 2] (50) + [Chemistry / 2] (50) = 200 Total Marks. For example, a student scoring 98 in Math, 94 in Physics, and 96 in Chemistry has: 98 + 47 + 48 = 193.00 cutoff out of 200.",
    language: "en",
    difficulty: "beginner",
    keywords: ["tnea cutoff", "formula", "200 marks", "maths physics chemistry", "dote"],
    relatedTopics: ["TNEA", "Tamil Nadu Engineering Admissions"],
    sourceName: "Directorate of Technical Education (DoTE) Tamil Nadu",
    lastVerified: "2025-2026"
  },
  {
    id: "EXAM-TNEA-002",
    category: "Tamil Nadu engineering admissions",
    subcategory: "TNEA Tanglish Cutoff Guide",
    question: "TNEA cutoff epdi calculate panradhu, top colleges ku evalo venum?",
    answer: "TNEA cutoff total 200 marks ku calculate pannuvanga: Maths marks direct ah 100 ku edukkuranga, Physics ah 2 aala divide panni 50 ku edukkuranga, Chemistry ah 2 aala divide panni 50 ku edukkuranga. Formula: Maths + (Physics/2) + (Chemistry/2) = 200. CEG Anna University, MIT, and PSG Tech CSE ku minimum 197+ cutoff thevaipadum.",
    language: "tanglish",
    difficulty: "beginner",
    keywords: ["tnea cutoff formula", "tanglish", "ceg", "mit", "psg tech", "cutoff marks"],
    relatedTopics: ["TNEA Cutoff", "College Counselling"],
    sourceName: "DoTE Tamil Nadu & Anna University Official Portal",
    lastVerified: "2025-2026"
  },
  {
    id: "EXAM-TNEA-003",
    category: "Tamil Nadu engineering admissions",
    subcategory: "Top Engineering Colleges in Tamil Nadu",
    question: "Which are the top autonomous and government engineering colleges under TNEA in Tamil Nadu?",
    answer: "Top Government/University Colleges: 1. College of Engineering Guindy (CEG), Anna University, 2. Madras Institute of Technology (MIT), Chromepet, 3. Government College of Technology (GCT), Coimbatore, 4. Alagappa Chettiar Government College of Engineering and Technology (ACGCET), Karaikudi. Top Autonomous Private Colleges: 1. PSG College of Technology, Coimbatore, 2. SSN College of Engineering, Chennai, 3. Coimbatore Institute of Technology (CIT), 4. Thiagarajar College of Engineering (TCE), Madurai, 5. Kumaraguru College of Technology (KCT), 6. Sri Krishna College of Engineering and Technology (SKCET).",
    language: "en",
    difficulty: "intermediate",
    keywords: ["top engineering colleges", "tnea", "ceg", "mit anna university", "ssn", "psg tech", "gct"],
    relatedTopics: ["College Selection", "Tamil Nadu Admissions"],
    sourceName: "NIRF India Rankings & TNEA Official Seat Allotment Data",
    lastVerified: "2025-2026"
  },
  {
    id: "EXAM-TNEA-004",
    category: "Tamil Nadu engineering admissions",
    subcategory: "7.5% Government School Quota",
    question: "What is the 7.5% Government School Quota in TNEA and who is eligible?",
    answer: "The Tamil Nadu Government reserves 7.5% of seats on a preferential basis across all engineering colleges (government, aided, and private self-financing) for students who studied from Class 6 to Class 12 continuously in Tamil Nadu Government schools. For eligible students, the state government bears the entire educational expenses, including tuition fees, hostel fees, and transport charges.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["7.5 quota", "government school", "free education", "tnea", "preferential allotment"],
    relatedTopics: ["Scholarships", "Tamil Nadu Admissions"],
    sourceName: "Tamil Nadu Legislative Assembly Act No. 14 & DoTE Guidelines",
    lastVerified: "2025-2026"
  },

  // --- JOSAA & CSAB COUNSELLING ---
  {
    id: "EXAM-JOSAA-001",
    category: "Indian admission systems",
    subcategory: "JoSAA Seat Allocation Options",
    question: "What is the difference between Freeze, Float, and Slide options in JoSAA counselling?",
    answer: "Freeze: The candidate accepts the offered seat and branch contentedly, opting out of all further rounds of counselling. Float: The candidate accepts the offered seat but wants to be considered for any higher-preferred academic program across ANY participating institute in subsequent rounds. Slide: The candidate accepts the offered seat but wants to be considered for higher-preferred branches ONLY within the SAME allotted institute.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["freeze", "float", "slide", "josaa", "seat allotment", "counselling"],
    relatedTopics: ["JoSAA Counselling", "NIT Admission"],
    sourceName: "JoSAA Business Rules Chapter 6",
    lastVerified: "2025-2026"
  },
  {
    id: "EXAM-JOSAA-002",
    category: "Indian admission systems",
    subcategory: "CSAB Special Rounds",
    question: "What is CSAB Special Round and how does it differ from JoSAA rounds?",
    answer: "CSAB (Central Seat Allocation Board) conducts 2 Special Rounds after all regular JoSAA rounds conclude to fill remaining vacant seats across NITs, IIITs, IIEST Shibpur, and CFTIs (excluding IITs). Candidates who did not register for JoSAA, who were not allotted any seat, or who wish to upgrade their allotted seat can participate in CSAB Special Rounds with fresh choice filling.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["csab", "special rounds", "vacant seats", "nit admissions", "cfti"],
    relatedTopics: ["JoSAA Counselling", "College Admissions"],
    sourceName: "CSAB Special Rounds Business Rules",
    lastVerified: "2025-2026"
  },
  {
    id: "EXAM-JOSAA-003",
    category: "Indian admission systems",
    subcategory: "Home State vs Other State Quota in NITs",
    question: "How do Home State (HS) and Other State (OS) quotas work in NIT admissions?",
    answer: "In all National Institutes of Technology (NITs), 50% of the total seats are reserved for Home State (HS) candidates whose qualifying examination (Class 12) was completed within the state where the NIT is situated. The remaining 50% are Other State (OS) seats open to candidates from across the rest of India. HS cutoffs are generally lower than OS cutoffs for popular branches due to restricted candidate pools.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["home state quota", "other state quota", "nit admissions", "josaa", "state eligibility"],
    relatedTopics: ["NIT Admissions", "JoSAA Business Rules"],
    sourceName: "Ministry of Education & JoSAA Allocation Rules",
    lastVerified: "2025-2026"
  }
];
