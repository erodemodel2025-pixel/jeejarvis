import { KnowledgeEntry } from '../types';

export const stemEducationData: KnowledgeEntry[] = [
  // ==========================================
  // 1. ADVANCED PHYSICS (JEE / NEET / ENGINEERING)
  // ==========================================
  {
    id: "STEM-PHY-01",
    category: "Physics",
    subcategory: "Mechanics & Gravitation",
    question: "What are Kepler's Three Laws of Planetary Motion and their mathematical derivations?",
    answer: "1. Law of Orbits: All planets move in elliptical orbits with the Sun at one of the two foci (r = p / [1 + e cos θ]).\n2. Law of Areas: The line segment joining a planet and the Sun sweeps out equal areas during equal intervals of time (dA/dt = L / [2m] = constant, resulting directly from conservation of angular momentum under central gravitational force).\n3. Law of Periods: The square of the orbital period T is directly proportional to the cube of the semi-major axis a of its orbit: T² = (4π² / [G(M + m)]) * a³.",
    language: "en",
    difficulty: "advanced",
    keywords: ["kepler", "planetary motion", "orbital mechanics", "angular momentum", "gravitation"],
    relatedTopics: ["Astronomy", "Mechanics", "Gravitation"],
    sourceName: "NCERT Class 11 Physics Chapter 8 & Halliday-Resnick-Walker Principles of Physics",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-PHY-02",
    category: "Physics",
    subcategory: "Rotational Mechanics",
    question: "What is the condition for pure rolling without slipping on an inclined plane of angle θ?",
    answer: "For a body of mass M, radius R, and radius of gyration k rolling down an incline without slipping:\n1. Linear acceleration down incline: a = (g sin θ) / (1 + k²/R²).\n2. Minimum coefficient of static friction required: μ_s ≥ (tan θ) / (1 + R²/k²).\nFor example, for a solid sphere (k²/R² = 2/5 = 0.4), a = 5/7 g sin θ, and μ_s ≥ 2/7 tan θ. A solid sphere accelerates faster down an incline than a hollow sphere or ring.",
    language: "en",
    difficulty: "advanced",
    keywords: ["pure rolling", "inclined plane", "slipping", "moment of inertia", "radius of gyration"],
    relatedTopics: ["Rotational Motion", "Classical Mechanics"],
    sourceName: "I.E. Irodov Problems in General Physics & JEE Advanced Syllabus",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-PHY-03",
    category: "Physics",
    subcategory: "Electromagnetism & Maxwell Equations",
    question: "What are Maxwell's Four Equations in differential and integral forms?",
    answer: "1. Gauss's Law for Electrostatics: ∇·E = ρ / ε₀ (∮ E·dA = Q_enclosed / ε₀).\n2. Gauss's Law for Magnetism: ∇·B = 0 (∮ B·dA = 0, proving isolated magnetic monopoles do not exist).\n3. Faraday's Law of Induction: ∇ × E = -∂B/∂t (∮ E·dl = -dΦ_B/dt).\n4. Ampère-Maxwell Law: ∇ × B = μ₀(J + ε₀ ∂E/∂t) (∮ B·dl = μ₀(I_c + I_d), where I_d = ε₀ dΦ_E/dt is displacement current, predicting electromagnetic wave speed c = 1 / √(μ₀ε₀)).",
    language: "en",
    difficulty: "advanced",
    keywords: ["maxwell equations", "electromagnetism", "displacement current", "faraday", "gauss"],
    relatedTopics: ["Electromagnetism", "Optics"],
    sourceName: "Griffiths Introduction to Electrodynamics",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-PHY-04",
    category: "Physics",
    subcategory: "Modern Physics & Quantum",
    question: "What is the Photoelectric Effect equation and de Broglie matter wave hypothesis?",
    answer: "Einstein's Photoelectric Equation: K_max = hν - Φ = h(ν - ν₀) = e V_s, where h is Planck's constant (6.626 × 10⁻³⁴ J·s), ν is incident frequency, Φ is work function, and V_s is stopping potential. The de Broglie matter wave hypothesis states that every moving particle exhibits wave-particle duality with wavelength λ = h / p = h / (mv) = h / √(2mE_k). For an electron accelerated through potential V, λ = 12.27 / √V Ångströms.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["photoelectric effect", "work function", "de broglie", "wave particle duality", "quantum"],
    relatedTopics: ["Modern Physics", "Quantum Mechanics"],
    sourceName: "NCERT Class 12 Physics Dual Nature of Radiation and Matter",
    lastVerified: "2025-2026"
  },

  // ==========================================
  // 2. ADVANCED CHEMISTRY (JEE / NEET)
  // ==========================================
  {
    id: "STEM-CHM-01",
    category: "Chemistry",
    subcategory: "Organic Mechanisms",
    question: "What is the difference between SN1 and SN2 nucleophilic substitution reactions?",
    answer: "1. SN1 (Substitution Nucleophilic Unimolecular): Two-step mechanism via a planar carbocation intermediate. Kinetics: Rate = k[Substrate] (1st order). Stereochemistry: Racemization (with slight net inversion). Reactivity order: 3° > 2° > 1° > methyl. Favored by polar protic solvents (H₂O, alcohols) and weak nucleophiles.\n2. SN2 (Substitution Nucleophilic Bimolecular): Concerted single-step mechanism via a pentavalent transition state. Kinetics: Rate = k[Substrate][Nucleophile] (2nd order). Stereochemistry: Complete Walden inversion (100% optical inversion). Reactivity order: Methyl > 1° > 2° > 3° (steric hindrance slows SN2). Favored by polar aprotic solvents (DMSO, DMF, acetone) and strong nucleophiles.",
    language: "en",
    difficulty: "advanced",
    keywords: ["sn1", "sn2", "nucleophilic substitution", "walden inversion", "carbocation"],
    relatedTopics: ["Organic Chemistry", "Reaction Mechanisms"],
    sourceName: "Jerry March Advanced Organic Chemistry & Morrison and Boyd Organic Chemistry",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-CHM-02",
    category: "Chemistry",
    subcategory: "Coordination Compounds",
    question: "How does Crystal Field Theory (CFT) explain color and magnetic properties of octahedral complexes?",
    answer: "In an octahedral field, the electrostatic repulsion from 6 surrounding ligands splits degenerate d-orbitals into lower-energy triply degenerate t₂g (d_xy, d_yz, d_xz) and higher-energy doubly degenerate e_g (d_x²-y², d_z²) sets by energy Δ_o.\n- Strong field ligands (e.g., CN⁻, CO, NO₂⁻) create large Δ_o > pairing energy P, forcing low-spin electron pairing (diamagnetic or low paramagnetism).\n- Weak field ligands (e.g., I⁻, Br⁻, Cl⁻, F⁻) create small Δ_o < P, resulting in high-spin configurations.\nd-d electronic transitions absorb visible wavelengths, transmitting complementary colors. Magnetic moment μ = √(n(n + 2)) Bohr Magnetons, where n is unpaired electron count.",
    language: "en",
    difficulty: "advanced",
    keywords: ["cft", "crystal field theory", "octahedral", "t2g eg", "magnetic moment"],
    relatedTopics: ["Inorganic Chemistry", "Coordination Chemistry"],
    sourceName: "J.D. Lee Concise Inorganic Chemistry & NCERT Class 12",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-CHM-03",
    category: "Chemistry",
    subcategory: "Physical Chemistry & Thermodynamics",
    question: "What is Gibbs Free Energy and how does it determine reaction spontaneity?",
    answer: "Gibbs Free Energy is defined as G = H - TS. For a process at constant temperature and pressure:\nΔG = ΔH - TΔS.\n1. ΔG < 0: Spontaneous process.\n2. ΔG = 0: System is in dynamic chemical equilibrium (ΔG° = -RT ln K_eq).\n3. ΔG > 0: Non-spontaneous process (reverse direction is spontaneous).\n- If ΔH < 0 and ΔS > 0: Always spontaneous at all temperatures.\n- If ΔH > 0 and ΔS > 0: Spontaneous only at high temperatures (T > ΔH / ΔS).\n- If ΔH < 0 and ΔS < 0: Spontaneous only at low temperatures (T < ΔH / ΔS).\n- If ΔH > 0 and ΔS < 0: Never spontaneous at any temperature.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["gibbs free energy", "enthalpy", "entropy", "spontaneity", "chemical equilibrium"],
    relatedTopics: ["Thermodynamics", "Physical Chemistry"],
    sourceName: "P. Atkins Physical Chemistry & NCERT Class 11",
    lastVerified: "2025-2026"
  },

  // ==========================================
  // 3. ADVANCED MATHEMATICS (JEE ADVANCED & ENGINEERING)
  // ==========================================
  {
    id: "STEM-MTH-01",
    category: "Mathematics",
    subcategory: "Integral Calculus",
    question: "What is King's Property and Leibniz Rule of Differentiation under the Integral sign?",
    answer: "1. King's Property: ∫[a to b] f(x) dx = ∫[a to b] f(a + b - x) dx. For symmetric limits [0 to a], ∫[0 to a] f(x) dx = ∫[0 to a] f(a - x) dx. This converts complicated integrals involving sin(x)/(sin(x) + cos(x)) into elementary evaluations 2I = ∫ 1 dx = (b - a)/2.\n2. Leibniz Integral Rule: d/dx ∫[u(x) to v(x)] f(t) dt = f(v(x)) * v'(x) - f(u(x)) * u'(x). If f also depends on x: d/dx ∫[u(x) to v(x)] f(x, t) dt = f(v(x), x) * v'(x) - f(u(x), x) * u'(x) + ∫[u(x) to v(x)] (∂f/∂x) dt.",
    language: "en",
    difficulty: "advanced",
    keywords: ["kings property", "leibniz rule", "definite integral", "calculus", "differentiation under integral"],
    relatedTopics: ["Calculus", "Mathematics"],
    sourceName: "Thomas' Calculus & IIT JEE Advanced Mathematics Archive",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-MTH-02",
    category: "Mathematics",
    subcategory: "Linear Algebra & Matrices",
    question: "What are Eigenvalues and Eigenvectors, and how are they computed using the Characteristic Equation?",
    answer: "For an n × n square matrix A, a scalar λ is an eigenvalue and non-zero vector v is its corresponding eigenvector if:\nA v = λ v, or equivalently (A - λ I) v = 0.\nBecause v ≠ 0, non-trivial solutions require the characteristic determinant to vanish: det(A - λ I) = 0. Solving this nth-degree polynomial yields n eigenvalues λ₁, λ₂, ..., λₙ.\nFundamental properties:\n1. Sum of eigenvalues equals the Trace of A (Tr(A) = ∑ a_ii = ∑ λ_i).\n2. Product of eigenvalues equals the Determinant of A (det(A) = ∏ λ_i).\n3. If A is symmetric real, all eigenvalues are guaranteed real and eigenvectors corresponding to distinct eigenvalues are strictly orthogonal.",
    language: "en",
    difficulty: "advanced",
    keywords: ["eigenvalue", "eigenvector", "characteristic equation", "trace", "linear algebra"],
    relatedTopics: ["Linear Algebra", "Applied Mathematics"],
    sourceName: "Gilbert Strang Linear Algebra and Its Applications",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-MTH-03",
    category: "Mathematics",
    subcategory: "Probability & Bayes Theorem",
    question: "What is Bayes' Theorem and how does it calculate posterior probability from prior evidence?",
    answer: "Bayes' Theorem formalizes how prior belief updates with new observed data:\nP(A|B) = [P(B|A) * P(A)] / P(B),\nwhere P(A|B) is the posterior probability of event A given evidence B, P(A) is prior probability, P(B|A) is likelihood of observing B given A is true, and P(B) is the marginal evidence probability computed via Total Probability: P(B) = ∑ P(B|A_i) * P(A_i). It forms the mathematical backbone of Bayesian machine learning, medical diagnostic tests, and spam classification filters.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["bayes theorem", "conditional probability", "posterior probability", "likelihood", "statistics"],
    relatedTopics: ["Probability", "Artificial Intelligence", "Data Science"],
    sourceName: "Sheldon Ross A First Course in Probability & NCERT Class 12",
    lastVerified: "2025-2026"
  },

  // ==========================================
  // 4. BIOLOGY & NEET CORE CURRICULUM
  // ==========================================
  {
    id: "STEM-BIO-01",
    category: "Biotechnology",
    subcategory: "Molecular Biology & Genetics",
    question: "What is the Central Dogma of Molecular Biology and DNA replication mechanism?",
    answer: "Formulated by Francis Crick (1958), the Central Dogma describes the directional flow of genetic information: DNA replication -> Transcription into mRNA -> Translation into proteins (with reverse transcription in retroviruses via reverse transcriptase enzyme).\nDNA replication is semi-conservative (proven by Meselson and Stahl, 1958):\n1. Helicase unwinds the double helix at replication origins.\n2. Single-Stranded Binding Proteins (SSBPs) stabilize open strands.\n3. Primase synthesizes RNA primers.\n4. DNA Polymerase III elongates new DNA 5' to 3': continuously on leading strand, and discontinuously via Okazaki fragments on lagging strand.\n5. DNA Ligase seals the phosphodiester backbone.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["central dogma", "dna replication", "transcription", "okazaki fragments", "neet biology"],
    relatedTopics: ["Biology", "Genetics", "Biotechnology"],
    sourceName: "NCERT Class 12 Biology Chapter 6 Molecular Basis of Inheritance",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-BIO-02",
    category: "Biotechnology",
    subcategory: "Recombinant DNA Technology",
    question: "What are Restriction Endonucleases and Plasmids in Recombinant DNA Technology (Genetic Engineering)?",
    answer: "Recombinant DNA technology constructs chimeric DNA molecules using molecular tools:\n1. Restriction Endonucleases ('Molecular Scissors'): Bacterial enzymes (e.g., EcoRI, HindIII) that recognize specific palindromic 4-8 bp sequences and cleave double-stranded DNA leaving cohesive 'sticky ends' or blunt ends.\n2. Cloning Vectors (Plasmids, e.g., pBR322): Autonomous extrachromosomal circular DNA containing: Origin of Replication (ori), selectable antibiotic resistance markers (amp^R, tet^R), and unique cloning recognition sites.\n3. DNA Ligase ('Molecular Glue') seals complementary sticky ends by catalyzing 3'-5' phosphodiester bonds, allowing expression in host organisms like E. coli.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["restriction enzymes", "plasmids", "pbr322", "recombinant dna", "biotechnology"],
    relatedTopics: ["Biotechnology", "Genetics"],
    sourceName: "NCERT Class 12 Biology Biotechnology Principles and Processes",
    lastVerified: "2025-2026"
  },

  // ==========================================
  // 5. COMPUTER SCIENCE, AI, ROBOTICS & VLSI
  // ==========================================
  {
    id: "STEM-CS-01",
    category: "Computer science",
    subcategory: "Data Structures & Algorithms",
    question: "What is the time complexity difference between QuickSort, MergeSort, and HeapSort?",
    answer: "1. MergeSort: Best/Average/Worst time is O(n log n). Auxiliary space is O(n). It is stable, predictable, and excels in external sorting and linked lists.\n2. QuickSort: Average/Best time is O(n log n), but Worst-case is O(n²) if pivot choice is adversarial on sorted data. Auxiliary space is O(log n) stack space. In-place, cache-friendly, generally fastest in real-world arrays with randomized pivoting.\n3. HeapSort: Best/Average/Worst time is O(n log n). Auxiliary space is O(1) in-place. Not stable, poorer cache locality than QuickSort, but guarantees strict O(n log n) with zero memory overhead.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["quicksort", "mergesort", "heapsort", "time complexity", "algorithms", "sorting"],
    relatedTopics: ["Computer science", "Data structures"],
    sourceName: "Cormen, Leiserson, Rivest, Stein Introduction to Algorithms (CLRS)",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-CS-02",
    category: "Artificial intelligence",
    subcategory: "Deep Learning & Transformer Architecture",
    question: "How does the Self-Attention mechanism in the Transformer architecture work?",
    answer: "Introduced by Vaswani et al. (2017) in 'Attention Is All You Need', Scaled Dot-Product Attention computes token relationships across sequences:\nAttention(Q, K, V) = softmax( (Q K^T) / √d_k ) V,\nwhere Q (Query), K (Key), and V (Value) are linear projections of input embeddings of dimension d_k. Scaling by 1/√d_k prevents dot products from growing excessively large where softmax gradients vanish.\nMulti-Head Attention runs h parallel attention heads, enabling the model to jointly attend to information from different representation subspaces at different positions.",
    language: "en",
    difficulty: "advanced",
    keywords: ["transformer", "self attention", "multi head attention", "deep learning", "llm architecture"],
    relatedTopics: ["Artificial intelligence", "Machine learning"],
    sourceName: "Attention Is All You Need (Vaswani et al., 2017) & Stanford CS224N",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-CS-03",
    category: "Electronics",
    subcategory: "VLSI Design & Semiconductor Fabrication",
    question: "What is the ASIC/VLSI digital design flow from RTL to GDSII tapeout?",
    answer: "The semiconductor VLSI design flow translates high-level hardware descriptions to silicon lithography:\n1. Specification & Architecture: defining clock frequency, power budget, bus protocol.\n2. RTL Design: coding behavior in SystemVerilog / VHDL.\n3. RTL Verification: UVM simulation and formal verification.\n4. Logic Synthesis: mapping RTL to target foundry standard cell library gates (Synopsys Design Compiler).\n5. Static Timing Analysis (STA): verifying setup (t_setup) and hold (t_hold) slack.\n6. Physical Design: Floorplanning, Power Grid Planning, Placement, Clock Tree Synthesis (CTS), Routing.\n7. Physical Verification: DRC (Design Rule Check), LVS (Layout vs Schematic), and ERC.\n8. GDSII / OASIS Tapeout: generating photomask data for wafer fabrication in fabs (TSMC, Intel, Micron).",
    language: "en",
    difficulty: "advanced",
    keywords: ["vlsi", "asic", "rtl", "gdsii", "synthesis", "semiconductor fab", "static timing analysis"],
    relatedTopics: ["Electronics", "Computer hardware"],
    sourceName: "Jan Rabaey Digital Integrated Circuits & IEEE Solid-State Circuits Society",
    lastVerified: "2025-2026"
  },
  {
    id: "STEM-CS-04",
    category: "Robotics",
    subcategory: "Kinematics & Control",
    question: "What is Forward and Inverse Kinematics in robotic manipulators using DH Parameters?",
    answer: "1. Forward Kinematics (FK): Computes the end-effector position and orientation (x, y, z, roll, pitch, yaw) given joint angles (θ₁, θ₂, ..., θₙ). Denavit-Hartenberg (DH) convention uses 4 parameters per joint: link length a_i, link twist α_i, joint offset d_i, and joint angle θ_i, multiplying consecutive 4×4 homogeneous transformation matrices: T_total = T₁ · T₂ · ... · Tₙ.\n2. Inverse Kinematics (IK): Solves the required joint angles given desired spatial target coordinates. IK is non-linear, often yields multiple solutions or singularities (where Jacobian matrix det(J) = 0, causing loss of degrees of freedom), and is resolved using analytical geometry or numerical optimization (Levenberg-Marquardt, pseudo-inverse J^+).",
    language: "en",
    difficulty: "advanced",
    keywords: ["robotics", "dh parameters", "forward kinematics", "inverse kinematics", "jacobian"],
    relatedTopics: ["Robotics", "Mechanical engineering"],
    sourceName: "John J. Craig Introduction to Robotics: Mechanics and Control",
    lastVerified: "2025-2026"
  },

  // ==========================================
  // 6. ASTRONOMY & INDIAN SPACE PROGRAM (ISRO)
  // ==========================================
  {
    id: "STEM-AST-01",
    category: "Aerospace",
    subcategory: "ISRO Missions & Space Tech",
    question: "What were the key technical achievements of ISRO's Chandrayaan-3 and Aditya-L1 missions?",
    answer: "1. Chandrayaan-3 (August 23, 2023): Successfully executed a soft landing of the Vikram Lander and Pragyan Rover on the lunar South Pole near Shiv Shakti Point (69.37° S). Key payloads: ChaSTE (thermal probe measuring sub-surface temperature gradient), ILSA (lunar seismometer), and APXS / LIBS (elemental spectroscopy confirming presence of sulfur and oxygen in lunar regolith). India became the 4th nation to soft land on the Moon and the 1st to land near the South Pole.\n2. Aditya-L1 (September 2023): India's premier solar observatory stationed in a halo orbit around the Sun-Earth Lagrange Point 1 (L1, ~1.5 million km from Earth). Continuous unocculted observation of the solar corona, flares, coronal mass ejections (CMEs), and solar wind using VELC, SUIT, and ASPEX payloads.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["chandrayaan 3", "aditya l1", "isro", "vikram lander", "lagrange point 1", "space"],
    relatedTopics: ["Aerospace", "General science", "Technology developments"],
    sourceName: "Indian Space Research Organisation (ISRO) Official Technical Bulletins",
    lastVerified: "2025-2026"
  },

  // ==========================================
  // 7. CURRENT TECHNOLOGY DEVELOPMENTS & NATIONAL INITIATIVES
  // ==========================================
  {
    id: "STEM-CUR-01",
    category: "Technology developments",
    subcategory: "Semiconductor India Mission & Fab Setup",
    question: "What is the India Semiconductor Mission (ISM) and where are the upcoming semiconductor fabrication plants?",
    answer: "The India Semiconductor Mission (ISM) with a ₹76,000 crore incentive package aims to build a comprehensive domestic chip design, fabrication, and testing ecosystem:\n1. Tata Electronics & Powerchip (PSMC) Commercial Fab: India's first commercial semiconductor wafer fab established at Dholera, Gujarat (₹91,000 crore investment, producing 28nm, 40nm, 55nm, and 90nm chips for power management, automotive, and industrial microcontrollers).\n2. Micron Technology OSAT/ATMP Facility: Established at Sanand, Gujarat (assembly, testing, marking, and packaging of DRAM and NAND flash memory).\n3. Tata Semiconductor Assembly and Test (TSAT): Located at Jagiroad, Morigaon, Assam for advanced semiconductor packaging.\n4. CG Semi (Murugappa Group, Renesas, Stars Microelectronics): Outsourced assembly and testing facility in Sanand, Gujarat.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["india semiconductor mission", "dholera fab", "tata electronics", "micron", "sanand", "chips"],
    relatedTopics: ["Electronics", "Technology developments", "Engineering careers"],
    sourceName: "Ministry of Electronics and Information Technology (MeitY) & ISM Press Releases",
    lastVerified: "2025-2026"
  }
];
