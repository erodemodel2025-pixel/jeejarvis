import { KnowledgeEntry } from '../types';

export const coreEngineeringData: KnowledgeEntry[] = [
  // --- COMPUTER SCIENCE: PROGRAMMING, DSA, OS, NETWORKS ---
  {
    id: "CSE-DSA-001",
    category: "Computer science",
    subcategory: "Data Structures",
    question: "What is the difference between an Array and a Linked List?",
    answer: "An Array stores elements in contiguous memory locations, offering O(1) constant time random access by index, but static sizing and O(n) worst-case insertions and deletions. A Linked List stores nodes dynamically with pointers in non-contiguous memory, offering O(1) insertions/deletions at known positions, but O(n) sequential access and extra pointer memory overhead.",
    language: "en",
    difficulty: "beginner",
    keywords: ["array", "linked list", "data structures", "time complexity", "memory"],
    relatedTopics: ["Data Structures", "Algorithms"],
    sourceName: "Introduction to Algorithms (CLRS)",
    lastVerified: "2025-2026"
  },
  {
    id: "CSE-DSA-002",
    category: "Computer science",
    subcategory: "Algorithms",
    question: "What is Big-O notation and what are the time complexities of Quicksort and Mergesort?",
    answer: "Big-O notation describes the upper bound on the asymptotic growth rate of an algorithm's runtime or space as input size n grows. Mergesort provides guaranteed O(n log n) time in best, average, and worst cases with O(n) auxiliary space. Quicksort has an average time of O(n log n) and O(log n) auxiliary stack space, but degrades to O(n^2) worst case when unbalanced pivots are selected.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["big o", "quicksort", "mergesort", "asymptotic complexity", "sorting"],
    relatedTopics: ["Algorithms", "Competitive Programming"],
    sourceName: "Thomas H. Cormen (CLRS) Algorithms",
    lastVerified: "2025-2026"
  },
  {
    id: "CSE-DSA-003",
    category: "Computer science",
    subcategory: "Data Structures",
    question: "What is a Hash Table and how are collisions resolved?",
    answer: "A Hash Table maps keys to values using a hash function, achieving O(1) average time complexity for insert, search, and delete operations. Collisions (two keys hashing to the same slot) are resolved by: 1. Separate Chaining (linked lists or balanced trees at each bucket slot), or 2. Open Addressing (probing empty slots via Linear Probing, Quadratic Probing, or Double Hashing).",
    language: "en",
    difficulty: "intermediate",
    keywords: ["hash table", "hash map", "collision resolution", "chaining", "open addressing"],
    relatedTopics: ["Algorithms", "System Design"],
    sourceName: "Data Structures & Algorithms in Java by Robert Lafore",
    lastVerified: "2025-2026"
  },
  {
    id: "CSE-OS-001",
    category: "Computer science",
    subcategory: "Operating Systems",
    question: "What is the difference between a Process and a Thread?",
    answer: "A Process is an independent program in execution with its own private virtual address space, memory pages, file descriptors, and PCB (Process Control Block). A Thread is a lightweight dispatchable unit of execution within a process that shares code, data, and heap with peer threads, but retains its own program counter, stack, and registers.",
    language: "en",
    difficulty: "beginner",
    keywords: ["process", "thread", "operating systems", "multithreading", "context switch"],
    relatedTopics: ["Operating Systems", "Concurrency"],
    sourceName: "Operating System Concepts by Silberschatz, Galvin & Gagne",
    lastVerified: "2025-2026"
  },
  {
    id: "CSE-OS-002",
    category: "Computer science",
    subcategory: "Operating Systems",
    question: "What are the four necessary Coffman conditions for a Deadlock to occur?",
    answer: "A deadlock requires four conditions simultaneously: 1. Mutual Exclusion (non-shareable resources), 2. Hold and Wait (processes hold allocated resources while requesting others), 3. No Preemption (resources cannot be forcibly taken away), and 4. Circular Wait (a closed chain of processes each waiting for a resource held by the next). Breaking any single condition prevents deadlock.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["deadlock", "coffman conditions", "bankers algorithm", "concurrency"],
    relatedTopics: ["Operating Systems", "Resource Allocation"],
    sourceName: "Silberschatz Operating Systems 10th Edition",
    lastVerified: "2025-2026"
  },
  {
    id: "CSE-NET-001",
    category: "Computer science",
    subcategory: "Computer Networks",
    question: "What is the difference between TCP and UDP?",
    answer: "TCP (Transmission Control Protocol) is connection-oriented, reliable, guarantees in-order delivery via sequence numbers and acknowledgements, and provides flow/congestion control using a 3-way handshake. UDP (User Datagram Protocol) is connectionless, lightweight, has minimal 8-byte headers, does not guarantee delivery or packet order, and is optimized for low-latency live streaming, DNS, and online gaming.",
    language: "en",
    difficulty: "beginner",
    keywords: ["tcp", "udp", "transport layer", "three way handshake", "networking"],
    relatedTopics: ["Computer Networks", "Distributed Systems"],
    sourceName: "Computer Networks by Andrew S. Tanenbaum",
    lastVerified: "2025-2026"
  },
  {
    id: "CSE-NET-002",
    category: "Computer science",
    subcategory: "Computer Networks",
    question: "What are the 7 layers of the OSI Model and their responsibilities?",
    answer: "Layer 7: Application (HTTP, FTP, DNS); Layer 6: Presentation (encryption, compression, SSL/TLS); Layer 5: Session (session tokens, RPC dialogues); Layer 4: Transport (TCP/UDP segments, ports); Layer 3: Network (IP routing, packets); Layer 2: Data Link (MAC framing, Ethernet switches); Layer 1: Physical (bits over copper wires, fiber optics, radio waves).",
    language: "en",
    difficulty: "intermediate",
    keywords: ["osi model", "7 layers", "tcp ip", "routing", "transport"],
    relatedTopics: ["Computer Networks", "Network Security"],
    sourceName: "Kurose & Ross Computer Networking: A Top-Down Approach",
    lastVerified: "2025-2026"
  },
  {
    id: "CSE-DBMS-001",
    category: "Computer science",
    subcategory: "Databases",
    question: "What are the ACID properties in database management systems?",
    answer: "Atomicity: A transaction executes completely or rolls back entirely (all-or-nothing). Consistency: Transactions transition the database from one valid state to another, satisfying all integrity constraints. Isolation: Concurrent transactions execute without mutual interference as if serial. Durability: Once committed, updates persist permanently even through sudden power crashes.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["acid", "database", "transactions", "rdbms", "sql"],
    relatedTopics: ["Database Systems", "Software Architecture"],
    sourceName: "Database Management Systems by Ramakrishnan & Gehrke",
    lastVerified: "2025-2026"
  },

  // --- ARTIFICIAL INTELLIGENCE & MACHINE LEARNING ---
  {
    id: "AI-ML-001",
    category: "Artificial intelligence",
    subcategory: "Machine Learning Fundamentals",
    question: "What is the difference between Supervised, Unsupervised, and Reinforcement Learning?",
    answer: "Supervised Learning trains on labeled input-output pairs to predict targets (e.g. classification, regression). Unsupervised Learning identifies hidden patterns and groupings in unlabeled data (e.g. k-means clustering, PCA). Reinforcement Learning trains an autonomous agent to maximize cumulative rewards through trial-and-error interactions within a dynamic environment (e.g. Q-learning, AlphaGo).",
    language: "en",
    difficulty: "beginner",
    keywords: ["supervised learning", "unsupervised", "reinforcement learning", "machine learning"],
    relatedTopics: ["Deep Learning", "Data Science"],
    sourceName: "Pattern Recognition and Machine Learning by Christopher Bishop",
    lastVerified: "2025-2026"
  },
  {
    id: "AI-DL-001",
    category: "Artificial intelligence",
    subcategory: "Deep Learning & Neural Networks",
    question: "What is Backpropagation and how does Gradient Descent update neural weights?",
    answer: "Backpropagation uses the calculus chain rule to calculate the partial derivative of the scalar loss function with respect to every weight in a multi-layer neural network. Gradient Descent then updates each weight in the direction of steepest descent: w_new = w_old - η * (∂Loss/∂w), where η is the learning rate hyperparameter.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["backpropagation", "gradient descent", "chain rule", "neural networks", "loss function"],
    relatedTopics: ["Deep Learning", "Artificial Intelligence"],
    sourceName: "Deep Learning by Goodfellow, Bengio & Courville",
    lastVerified: "2025-2026"
  },
  {
    id: "AI-TRANS-001",
    category: "Artificial intelligence",
    subcategory: "Transformer Architecture",
    question: "What is the Self-Attention mechanism in the Transformer architecture?",
    answer: "Self-attention computes dynamic relevance scores between all tokens in a sequence regardless of distance. For Query (Q), Key (K), and Value (V) projections, Attention(Q,K,V) = softmax(QK^T / √d_k) * V. The scaling factor √d_k prevents vanishing gradients during softmax for large embedding dimensions. It underpins modern Large Language Models like GPT-4.",
    language: "en",
    difficulty: "advanced",
    keywords: ["transformer", "self attention", "query key value", "llm", "deep learning"],
    relatedTopics: ["Natural Language Processing", "Foundation Models"],
    sourceName: "Vaswani et al. 'Attention Is All You Need' (NeurIPS 2017)",
    lastVerified: "2025-2026"
  },

  // --- ELECTRONICS & COMMUNICATION ENGINEERING ---
  {
    id: "ECE-SEMI-001",
    category: "Electronics",
    subcategory: "Semiconductor Devices",
    question: "How does a MOSFET work as an electronic switch?",
    answer: "A MOSFET (Metal-Oxide-Semiconductor Field-Effect Transistor) controls current flow between its Drain and Source terminals via an applied Gate voltage (V_GS). When V_GS exceeds the threshold voltage (V_th), an electric field inverts the channel beneath the thin SiO2 dielectric gate, creating a conductive inversion layer. With zero gate voltage, the channel stays pinched off, blocking conduction.",
    language: "en",
    difficulty: "beginner",
    keywords: ["mosfet", "transistor", "gate voltage", "semiconductor", "cmos"],
    relatedTopics: ["VLSI Design", "Digital Circuits"],
    sourceName: "Microelectronic Circuits by Sedra & Smith",
    lastVerified: "2025-2026"
  },
  {
    id: "ECE-DIG-001",
    category: "Electronics",
    subcategory: "Digital Logic",
    question: "Why are NAND and NOR gates called Universal Gates?",
    answer: "NAND and NOR gates are universal gates because any combinational or sequential Boolean logic function (AND, OR, NOT, XOR, XNOR, multiplexers, latches) can be constructed entirely using only NAND gates or only NOR gates. This property simplifies silicon IC fabrication using standard CMOS cell libraries.",
    language: "en",
    difficulty: "beginner",
    keywords: ["universal gates", "nand", "nor", "digital logic", "boolean algebra"],
    relatedTopics: ["Digital Systems", "VLSI"],
    sourceName: "Digital Design by M. Morris Mano",
    lastVerified: "2025-2026"
  },
  {
    id: "ECE-VLSI-001",
    category: "Electronics",
    subcategory: "VLSI Design",
    question: "What is Moore's Law and what physical limits does it face today?",
    answer: "Gordon Moore observed in 1965 that the number of transistors packed onto a microchip doubles approximately every two years. Modern sub-3nm nodes face quantum tunneling gate leakage, extreme ultraviolet lithography (EUV) diffraction limits, and thermal power density dissipation bottlenecks, driving the shift toward chiplets, 3D stacking, and FinFET/GAAFET architectures.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["moores law", "vlsi", "finfet", "quantum tunneling", "chiplets"],
    relatedTopics: ["Semiconductor Manufacturing", "Microprocessors"],
    sourceName: "IEEE Solid-State Circuits Society",
    lastVerified: "2025-2026"
  },
  {
    id: "ECE-SIG-001",
    category: "Electronics",
    subcategory: "Signals & Systems",
    question: "What is the Nyquist-Shannon Sampling Theorem?",
    answer: "The Nyquist-Shannon Sampling Theorem states that to reconstruct a continuous analog bandlimited signal without aliasing distortion, the sampling frequency f_s must be strictly greater than twice the maximum frequency component f_max contained in the signal: f_s ≥ 2 * f_max (where 2f_max is called the Nyquist rate).",
    language: "en",
    difficulty: "intermediate",
    keywords: ["nyquist rate", "sampling theorem", "aliasing", "dsp", "analog to digital"],
    relatedTopics: ["Digital Signal Processing", "Telecommunications"],
    sourceName: "Signals and Systems by Oppenheim & Willsky",
    lastVerified: "2025-2026"
  },

  // --- ELECTRICAL ENGINEERING ---
  {
    id: "EEE-MACH-001",
    category: "Electrical engineering",
    subcategory: "Electrical Machines",
    question: "Why does a 3-phase induction motor require no external starting mechanism unlike a single-phase motor?",
    answer: "A balanced 3-phase stator winding supplied with 3-phase currents creates a constant-magnitude Rotating Magnetic Field (RMF) that rotates at synchronous speed N_s = 120f/P. This RMF naturally induces currents in the rotor bars to generate starting torque by Lenz's Law. Single-phase induction motors produce only a pulsating field that has zero net starting torque until split into two rotating components.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["induction motor", "rmf", "rotating magnetic field", "synchronous speed"],
    relatedTopics: ["Electrical Machines", "Industrial Drives"],
    sourceName: "Electric Machinery by Fitzgerald & Kingsley",
    lastVerified: "2025-2026"
  },
  {
    id: "EEE-POW-001",
    category: "Electrical engineering",
    subcategory: "Power Systems",
    question: "Why is electrical power transmitted over long distances at high AC voltages?",
    answer: "Power transmitted is P = V * I. Transmitting at ultra-high voltages reduces line current I proportionally. Since Joule heating dissipation in transmission line resistance is P_loss = I^2 * R, doubling voltage halves current and quarters resistive power losses, allowing lighter copper/aluminum conductor cables over hundreds of kilometers.",
    language: "en",
    difficulty: "beginner",
    keywords: ["power transmission", "high voltage", "i2r loss", "grid", "transformers"],
    relatedTopics: ["Power Systems", "Transformers"],
    sourceName: "Power System Analysis by Hadi Saadat",
    lastVerified: "2025-2026"
  },

  // --- MECHANICAL ENGINEERING ---
  {
    id: "MEC-THERMO-001",
    category: "Mechanical engineering",
    subcategory: "Applied Thermodynamics",
    question: "What is the Carnot Cycle and why is 100% thermal efficiency impossible?",
    answer: "The Carnot cycle is an ideal reversible thermodynamic cycle consisting of two reversible isotherms and two reversible adiabatics. Its thermal efficiency is η = 1 - (T_cold / T_hot). 100% efficiency requires T_cold = 0 Kelvin (absolute zero, physically unattainable by the Third Law of Thermodynamics) or T_hot = infinity, as reinforced by Kelvin-Planck's statement of the Second Law.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["carnot cycle", "efficiency", "second law", "thermodynamics", "entropy"],
    relatedTopics: ["Heat Engines", "Refrigeration"],
    sourceName: "Thermodynamics: An Engineering Approach by Cengel & Boles",
    lastVerified: "2025-2026"
  },
  {
    id: "MEC-FLUID-001",
    category: "Mechanical engineering",
    subcategory: "Fluid Mechanics",
    question: "What is Reynolds Number and what does it indicate about fluid flow?",
    answer: "Reynolds Number (Re = ρvD/μ = vD/ν) is a dimensionless ratio of fluid inertial forces to viscous forces. For flow inside circular pipes: Re < 2000 indicates smooth laminar flow; 2000 < Re < 4000 indicates transitional flow; Re > 4000 indicates chaotic turbulent flow characterized by eddy vortices and rapid momentum mixing.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["reynolds number", "laminar flow", "turbulent flow", "viscosity", "fluid dynamics"],
    relatedTopics: ["Fluid Mechanics", "Aerodynamics"],
    sourceName: "Frank M. White Fluid Mechanics 8th Edition",
    lastVerified: "2025-2026"
  },

  // --- CIVIL ENGINEERING ---
  {
    id: "CIV-STRUCT-001",
    category: "Civil engineering",
    subcategory: "Structural Engineering",
    question: "What is the difference between RCC and Prestressed Concrete?",
    answer: "Reinforced Cement Concrete (RCC) embeds steel rebar into concrete to handle tensile stresses that concrete naturally cannot bear. Prestressed Concrete introduces high internal compressive stresses into the concrete prior to loading using tensioned high-strength steel tendons (pre-tensioning or post-tensioning), preventing crack formation under heavy bridge spans.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["rcc", "prestressed concrete", "civil engineering", "structural design"],
    relatedTopics: ["Structural Engineering", "Bridge Engineering"],
    sourceName: "Design of Reinforced Concrete Structures by N. Krishna Raju",
    lastVerified: "2025-2026"
  },
  {
    id: "CIV-BIM-001",
    category: "Civil engineering",
    subcategory: "Construction Technology",
    question: "What is Building Information Modeling (BIM) in modern civil engineering?",
    answer: "Building Information Modeling (BIM) is a collaborative digital process that generates and manages 3D, intelligent, data-rich digital representations of physical infrastructure across its entire lifecycle (design, structural clash detection, scheduling 4D, cost estimating 5D, and facility maintenance 7D).",
    language: "en",
    difficulty: "intermediate",
    keywords: ["bim", "autodesk revit", "civil engineering", "clash detection", "construction"],
    relatedTopics: ["Construction Management", "Architectural Engineering"],
    sourceName: "American Society of Civil Engineers (ASCE)",
    lastVerified: "2025-2026"
  },

  // --- AEROSPACE & AERONAUTICAL ENGINEERING ---
  {
    id: "AERO-PROP-001",
    category: "Aerospace",
    subcategory: "Propulsion",
    question: "What are the four fundamental aerodynamic forces acting on an aircraft in steady flight?",
    answer: "1. Lift: Mechanical aerodynamic force generated by airflow across airfoils acting perpendicular to the flight path. 2. Weight (Gravity): Downward gravitational force acting toward Earth's center of mass. 3. Thrust: Forward propulsive force generated by jet engines or propellers. 4. Drag: Backward aerodynamic resistive force opposing motion. In steady unaccelerated level flight, Lift = Weight and Thrust = Drag.",
    language: "en",
    difficulty: "beginner",
    keywords: ["lift", "drag", "thrust", "weight", "aerodynamics", "aerospace"],
    relatedTopics: ["Aerodynamics", "Aeronautical Engineering"],
    sourceName: "Introduction to Flight by John D. Anderson",
    lastVerified: "2025-2026"
  },

  // --- ROBOTICS & CONTROL SYSTEMS ---
  {
    id: "ROB-CTRL-001",
    category: "Robotics",
    subcategory: "Control Systems",
    question: "What is a PID Controller and what does each term (P, I, D) do?",
    answer: "A Proportional-Integral-Derivative (PID) controller calculates an error value as the difference between a desired setpoint and measured process variable: u(t) = K_p*e(t) + K_i*∫e(t)dt + K_d*(de(t)/dt). The Proportional term drives response based on current error; Integral eliminates steady-state residual error; Derivative predicts future error trajectory to dampen overshoot.",
    language: "en",
    difficulty: "intermediate",
    keywords: ["pid controller", "control systems", "robotics", "feedback loop", "overshoot"],
    relatedTopics: ["Control Systems", "Industrial Automation"],
    sourceName: "Modern Control Engineering by Katsuhiko Ogata",
    lastVerified: "2025-2026"
  }
];
