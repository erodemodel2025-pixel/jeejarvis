import { KnowledgeEntry } from '../types';

export const curatedQuestionsData: KnowledgeEntry[] = [
  // --- EMERGING TECHNOLOGIES & APPLIED ENGINEERING ---
  {
    id: "TECH-QC-001",
    category: "Emerging technologies",
    subcategory: "Quantum Computing",
    question: "What is a Qubit and what are Superposition and Quantum Entanglement?",
    answer: "A classical bit is strictly 0 or 1. A Quantum Bit (Qubit) can exist in a linear superposition of both states simultaneously: |ψ⟩ = α|0⟩ + β|1⟩, where |α|^2 + |β|^2 = 1. Entanglement is a quantum phenomenon where two or more qubits become correlated such that the quantum state of one cannot be described independently of the other, enabling exponential parallelism in Shor's and Grover's algorithms.",
    language: "en",
    difficulty: "advanced",
    keywords: ["qubit", "quantum computing", "superposition", "entanglement", "shors algorithm"],
    relatedTopics: ["Computer science", "Physics"],
    sourceName: "Quantum Computation and Quantum Information by Nielsen & Chuang",
    lastVerified: "2025-2026"
  },
  {
    id: "TECH-IOT-001",
    category: "Emerging technologies",
    subcategory: "Internet of Things",
    question: "What communication protocols are used in IoT and what is MQTT?",
    answer: "IoT systems use protocols like MQTT, CoAP, BLE (Bluetooth Low Energy), Zigbee, and LoRaWAN. MQTT (Message Queuing Telemetry Transport) is a lightweight publish-subscribe messaging protocol operating over TCP/IP, designed for constrained devices and low-bandwidth, high-latency networks with minimal 2-byte header overhead.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["iot", "mqtt", "protocols", "embedded systems", "sensors"],
    relatedTopics: ["Computer Networks", "Electronics"],
    sourceName: "OASIS MQTT Standard Specification",
    lastVerified: "2025-2026"
  },
  {
    id: "TECH-CYBER-001",
    category: "Emerging technologies",
    subcategory: "Cybersecurity",
    question: "What is the difference between Symmetric and Asymmetric Cryptography?",
    answer: "Symmetric Cryptography (e.g. AES-256) uses a single shared secret key for both encryption and decryption, offering high computational speed for bulk data transmission. Asymmetric Cryptography (e.g. RSA, Elliptic Curve Cryptography ECC) uses a mathematically linked key pair: a public key for encryption and a private key for decryption, resolving the key distribution dilemma across open networks.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["cryptography", "aes", "rsa", "public key", "cybersecurity"],
    relatedTopics: ["Computer science", "Network Security"],
    sourceName: "Cryptography and Network Security by William Stallings",
    lastVerified: "2025-2026"
  },
  {
    id: "TECH-EV-001",
    category: "Emerging technologies",
    subcategory: "Electric Vehicle Engineering",
    question: "What are the core components of an Electric Vehicle (EV) powertrain?",
    answer: "An EV powertrain consists of: 1. High-voltage Traction Battery Pack (typically Lithium-ion NMC or LFP cells), 2. Battery Management System (BMS) for thermal management and cell balancing, 3. Traction Inverter converting DC battery power to variable-frequency AC, 4. Electric Traction Motor (typically Permanent Magnet Synchronous Motor PMSM or AC Induction Motor), and 5. Single-speed reduction transmission with regenerative braking capability.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["ev powertrain", "bms", "lithium ion", "inverter", "pmsm motor", "electric vehicles"],
    relatedTopics: ["Electrical engineering", "Mechanical engineering"],
    sourceName: "Society of Automotive Engineers (SAE International)",
    lastVerified: "2025-2026"
  },

  // --- TAMIL & TANGLISH ENGINEERING ENTRANCE & SUBJECT QUESTIONS ---
  {
    id: "TN-TAM-001",
    category: "Tamil Nadu engineering admissions",
    subcategory: "TNEA Process Tamil",
    question: "TNEA கலந்தாய்வு செயல்முறை எவ்வாறு செயல்படுகிறது?",
    answer: "TNEA கலந்தாய்வு இணையவழி ஒற்றைச் சாளர முறையில் நடைபெறுகிறது: 1. இணையதளப் பதிவு மற்றும் சான்றிதழ் சரிபார்ப்பு, 2. தரவரிசைப் பட்டியல் வெளியீடு, 3. தரவரிசை வாரியான கட்டணம் செலுத்துதல், 4. கல்லூரி மற்றும் பாடப்பிரிவு தேர்வு (Choice Filling), 5. தற்காலிக ஒதுக்கீடு, 6. ஒதுக்கீட்டு உறுதிப்படுத்தல், மற்றும் 7. இறுதிக் கல்லூரிச் சேர்க்கை.",
    language: "ta",
    difficulty: "beginner",
    keywords: ["tnea tamil", "கலந்தாய்வு", "கட் ஆஃப்", "அண்ணா பல்கலைக்கழகம்"],
    relatedTopics: ["Tamil Nadu engineering admissions"],
    sourceName: "தமிழ்நாடு தொழில்நுட்பக் கல்வி இயக்ககம் (DoTE)",
    lastVerified: "2025-2026"
  },
  {
    id: "TN-TANG-001",
    category: "JEE Main",
    subcategory: "Preparation Strategy Tanglish",
    question: "JEE Main crack panna epdi prepare pannanum?",
    answer: "JEE Main crack panna 3 core steps follow pannanum: 1. NCERT books ah line-by-line clear ah padikanum, especially Chemistry ku. 2. Past 10 years previous year questions (PYQs) solve panni speed and accuracy build pannanum. 3. Regular ah timed mock tests eduthu weak topics analysis pannanum. Daily 6-8 hours focused study consistent ah irundha 99 percentile kandippa edukka mudiyum.",
    language: "tanglish",
    difficulty: "intermediate",
    keywords: ["jee main preparation", "tanglish", "ncert", "pyq", "mock tests", "percentile"],
    relatedTopics: ["JEE Main", "Study Strategy"],
    sourceName: "National Testing Agency (NTA) JEE Guidelines",
    lastVerified: "2025-2026"
  },
  {
    id: "TN-TANG-002",
    category: "Engineering branches",
    subcategory: "CSE vs ECE Tanglish",
    question: "CSE nalladha illa ECE nalladha, edha choose panradhu?",
    answer: "Ungalukku coding, software development, algorithms, and apps create panradhula interest irundha CSE dhan best choice. Adhe ungalukku electronics hardware, chips, robotics, embedded systems and telecommunications layum interest irundhu, both software and hardware jobs try panna virumbina ECE excellent choice. Rendume high-paying careers tharum.",
    language: "tanglish",
    difficulty: "beginner",
    keywords: ["cse vs ece", "tanglish", "software vs hardware", "branch selection"],
    relatedTopics: ["Engineering branches", "Engineering careers"],
    sourceName: "IEEE Engineering Career Guidance Cell",
    lastVerified: "2025-2026"
  },
  {
    id: "ENG-BIOMED-002",
    category: "Biotechnology",
    subcategory: "Biomedical Engineering",
    question: "What is Biomedical Engineering and what do biomedical engineers develop?",
    answer: "Biomedical Engineering bridges engineering principles with biological and medical sciences to advance healthcare. Biomedical engineers develop diagnostic devices like MRI and CT scanners, implantable devices like pacemakers and artificial heart valves, advanced robotic surgical tools, prosthetic limbs, and tissue-engineered biological replacements.",
    language: "en",
    difficulty: "beginner",
    keywords: ["biomedical engineering", "medical devices", "pacemakers", "prosthetics", "healthcare"],
    relatedTopics: ["Biotechnology", "Electronics"],
    sourceName: "Biomedical Engineering Society (BMES)",
    lastVerified: "2025-2026"
  },
  {
    id: "ENG-CHEM-002",
    category: "Chemical engineering",
    subcategory: "Chemical Engineering Fundamentals",
    question: "What is Chemical Engineering and what are unit operations?",
    answer: "Chemical Engineering applies physical sciences (chemistry and physics) and mathematics to transform raw chemical materials into valuable products safely and cost-effectively. Unit operations are individual physical steps in chemical processing plants, such as distillation, fluid transport, heat exchange, evaporation, absorption, and crystallization.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["chemical engineering", "unit operations", "distillation", "heat exchange", "refinery"],
    relatedTopics: ["Chemical engineering", "Thermodynamics"],
    sourceName: "American Institute of Chemical Engineers (AIChE)",
    lastVerified: "2025-2026"
  },
  {
    id: "ENG-ENV-002",
    category: "Civil engineering",
    subcategory: "Environmental Engineering",
    question: "What is Environmental Engineering and what is an Environmental Impact Assessment (EIA)?",
    answer: "Environmental Engineering develops scientific and engineering solutions to protect human health and ecological systems from pollution. An Environmental Impact Assessment (EIA) is a formal statutory evaluation process analyzing the potential positive and negative environmental, socio-economic, and cultural consequences of a proposed industrial or infrastructure project before implementation.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["environmental engineering", "eia", "pollution control", "water treatment"],
    relatedTopics: ["Civil engineering", "Sustainability"],
    sourceName: "Central Pollution Control Board (CPCB) India",
    lastVerified: "2025-2026"
  }
];
