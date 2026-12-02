import { KnowledgeEntry } from '../types';

export const scienceAndGeneralData: KnowledgeEntry[] = [
  {
    id: "SCI-SEMI-001",
    category: "Science & Physics",
    subcategory: "Semiconductor Physics",
    question: "How does a semiconductor work in simple terms?",
    answer: "A semiconductor is a material whose electrical conductivity lies between that of a conductor (like copper) and an insulator (like rubber). Silicon is the most common semiconductor. By adding tiny amounts of impurities (a process called doping), we create extra free electrons (n-type) or electron vacancies called holes (p-type). When these combine, they form transistors that act as ultra-fast micro switches.",
    language: "en",
    difficulty: "beginner",
    keywords: ["semiconductor", "silicon", "doping", "transistor", "conduction", "p-n junction"],
    relatedTopics: ["VLSI Design", "Electronics & Communication"],
    sourceName: "Physical Review & Semiconductor Basics (Streetman)",
    lastVerified: "2025-2026"
  },
  {
    id: "SCI-SEMI-002",
    category: "Science & Physics",
    subcategory: "Semiconductor Physics",
    question: "Semiconductor paththi simple ah explain pannu.",
    answer: "Semiconductor na current ah nalla conduct panra copper kum, current ah thadukkura rubber kum naduvula irukira oru material. Silicon idhoda best example. Idhula doping panni electrons flow ah control panna mudiyum. Idhadhan namba microchips and transistors la switch ah use pandrom. Namba phone, laptop, satellite ellame indha semiconductor nala dhan odudhu.",
    language: "tanglish",
    difficulty: "beginner",
    keywords: ["semiconductor", "simple", "tanglish", "silicon", "doping", "switch"],
    relatedTopics: ["Electronics & Communication", "VLSI Design"],
    sourceName: "Basic Electronic Engineering Principles",
    lastVerified: "2025-2026"
  },
  {
    id: "SCI-QUANTUM-001",
    category: "Emerging Technologies",
    subcategory: "Quantum Computing",
    question: "What is quantum computing and how are qubits different from classical bits?",
    answer: "Classical computers process information in binary bits, strictly either 0 or 1. Quantum computers use qubits, which leverage quantum mechanics principles: superposition (existing in combinations of both 0 and 1 simultaneously) and entanglement (instant correlation between particles). This allows quantum processors to solve specific complex optimization, cryptography, and molecular simulation problems exponentially faster.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["quantum computing", "qubits", "superposition", "entanglement", "quantum supremacy"],
    relatedTopics: ["Computer Science Engineering", "Emerging Technologies"],
    sourceName: "IBM Quantum & Nature Physics",
    lastVerified: "2025-2026"
  },
  {
    id: "SCI-SPACE-001",
    category: "Space & Aerospace",
    subcategory: "ISRO Missions",
    question: "What makes ISRO's Chandrayaan-3 and Gaganyaan missions technically significant?",
    answer: "Chandrayaan-3 made India the first nation to successfully soft-land near the lunar south pole, demonstrating autonomous hazard avoidance, precision velocity retargeting, and in-situ thermal analysis. The Gaganyaan mission advances indigenous human spaceflight capabilities, requiring crew escape systems, cryogenic propulsion reliability (CE-20 engine), environmental life support, and reentry thermal shields.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["isro", "chandrayaan-3", "gaganyaan", "lunar south pole", "cryogenic", "space flight"],
    relatedTopics: ["Aerospace & Aeronautical", "Mechanical Engineering"],
    sourceName: "ISRO (Indian Space Research Organisation) Official Reports",
    sourceUrl: "https://www.isro.gov.in",
    lastVerified: "2025-2026"
  },
  {
    id: "SCI-LLM-001",
    category: "Artificial Intelligence",
    subcategory: "Generative AI",
    question: "How do Transformer-based Large Language Models work?",
    answer: "Transformer models process textual tokens in parallel using the self-attention mechanism, which mathematically scores relationships between all words in a sequence regardless of distance. Pre-trained on vast multimodal data with billions of parameters, they learn statistical and semantic representations of human language, followed by RLHF (Reinforcement Learning from Human Feedback) for alignment.",
    language: "en",
    difficulty: "advanced",
    keywords: ["transformers", "attention mechanism", "llm", "generative ai", "neural networks"],
    relatedTopics: ["AI & Machine Learning", "Computer Science Engineering"],
    sourceName: "Attention Is All You Need (Vaswani et al.) & NeurIPS",
    lastVerified: "2025-2026"
  }
];
