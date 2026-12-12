/**
 * JEE JARVIS 2.0 — Modular Capability Registry Engine
 *
 * Pure, runtime-agnostic TypeScript catalog of 1,050+ uniquely named,
 * structured capabilities spanning STEM/JEE mastery, coding, research,
 * documents, vision, speech, workspace OAuth (Gmail/Calendar), automation,
 * cross-device sync, and system diagnostics.
 *
 * Zero node:* imports — safe for Node.js, Cloudflare Workers, Vite, and tests.
 */

export type CapabilityToolRequirement =
  | 'llm'
  | 'web_search'
  | 'vision'
  | 'document'
  | 'gmail'
  | 'calendar'
  | 'pc_companion'
  | 'tts'
  | 'math'
  | 'knowledge_base';

export type CapabilityPermissionLevel = 'auto' | 'confirm' | 'oauth';

export type CapabilityOutputFormat =
  | 'prose'
  | 'markdown'
  | 'code'
  | 'step_by_step'
  | 'json'
  | 'table'
  | 'checklist'
  | 'card';

export interface CapabilityDefinition {
  id: string;
  name: string;
  group: string;
  description: string;
  keywords: string[];
  requiredTools: CapabilityToolRequirement[];
  permissionLevel: CapabilityPermissionLevel;
  handlerKey: string;
  outputFormat: CapabilityOutputFormat;
}

export interface CapabilityRuntimeContext {
  llmAvailable?: boolean;
  webSearchAvailable?: boolean;
  gmailConnected?: boolean;
  calendarConnected?: boolean;
  companionOnline?: boolean;
  ttsAvailable?: boolean;
}

export interface CapabilityMatch {
  capability: CapabilityDefinition;
  score: number;
  available: boolean;
  missingRequirements: string[];
}

interface ActionTemplate {
  verb: string;
  suffix: string;
  descPrefix: string;
  keywords: string[];
  requiredTools?: CapabilityToolRequirement[];
  permissionLevel?: CapabilityPermissionLevel;
  outputFormat: CapabilityOutputFormat;
}

interface DomainBlueprint {
  group: string;
  groupLabel: string;
  handlerBase: string;
  defaultTools: CapabilityToolRequirement[];
  defaultPermission: CapabilityPermissionLevel;
  topics: Array<{ slug: string; title: string; kw: string[] }>;
  actions: ActionTemplate[];
}

const CORE_CAPABILITIES: CapabilityDefinition[] = [
  {
    id: 'core.conversational_orchestrator',
    name: 'Adaptive Conversational Reasoning',
    group: 'conversation',
    description: 'Context-aware multi-turn dialogue with automatic language detection, depth calibration, and tone adaptation.',
    keywords: ['chat', 'explain', 'discuss', 'ask', 'clarify', 'continue', 'follow up', 'conversational'],
    requiredTools: ['llm'],
    permissionLevel: 'auto',
    handlerKey: 'conversation.orchestrate',
    outputFormat: 'markdown',
  },
  {
    id: 'core.ordinal_followup_resolver',
    name: 'Ordinal & Structural Follow-Up Resolution',
    group: 'conversation',
    description: 'Resolves references like "the second one", "simplify step 3", "compare both", or "give 5 MCQs on that".',
    keywords: ['second one', 'first one', 'third one', 'last one', 'compare both', 'simpler', 'previous topic', 'mcq'],
    requiredTools: ['llm'],
    permissionLevel: 'auto',
    handlerKey: 'conversation.ordinal_resolve',
    outputFormat: 'markdown',
  },
  {
    id: 'memory.cross_chat_semantic_recall',
    name: 'Cross-Conversation Semantic Memory Recall',
    group: 'memory',
    description: 'Searches prior user-scoped conversations semantically and reports truthfully when no matching history exists.',
    keywords: ['remember', 'yesterday', 'previous chat', 'earlier', 'we discussed', 'last session', 'recall', 'history'],
    requiredTools: ['knowledge_base', 'llm'],
    permissionLevel: 'auto',
    handlerKey: 'memory.semantic_recall',
    outputFormat: 'markdown',
  },
  {
    id: 'adaptive.profile_calibrator',
    name: 'Adaptive User Signal Calibration',
    group: 'adaptive_ai',
    description: 'Learns language preference, technical rigor, explanation style, and focus subjects across turns.',
    keywords: ['adaptive', 'personalize', 'style', 'preference', 'beginner', 'advanced', 'step by step'],
    requiredTools: ['knowledge_base'],
    permissionLevel: 'auto',
    handlerKey: 'adaptive.calibrate',
    outputFormat: 'json',
  },
  {
    id: 'math.deterministic_evaluator',
    name: 'Deterministic Symbolic & Numeric Math Evaluator',
    group: 'math_computation',
    description: 'Computes exact arithmetic, algebraic expressions, roots, factorials, and unit conversions locally without LLM drift.',
    keywords: ['calculate', 'compute', 'evaluate', 'factorial', 'sqrt', 'sin', 'cos', 'log', 'equation'],
    requiredTools: ['math'],
    permissionLevel: 'auto',
    handlerKey: 'math.deterministic',
    outputFormat: 'card',
  },
  {
    id: 'email.gmail_compose_confirm',
    name: 'Gmail Draft & Confirmation-Gated Send',
    group: 'email_workspace',
    description: 'Drafts emails with recipient verification and enforces explicit user confirmation before sending.',
    keywords: ['email', 'gmail', 'send mail', 'compose', 'draft', 'reply email', 'inbox'],
    requiredTools: ['gmail', 'llm'],
    permissionLevel: 'confirm',
    handlerKey: 'workspace.gmail_send',
    outputFormat: 'card',
  },
  {
    id: 'calendar.event_schedule_confirm',
    name: 'Google Calendar Scheduling & Reschedule Gate',
    group: 'calendar_workspace',
    description: 'Reads schedule availability and requires explicit user confirmation before creating or modifying calendar events.',
    keywords: ['calendar', 'schedule', 'meeting', 'event', 'appointment', 'reschedule', 'availability'],
    requiredTools: ['calendar', 'llm'],
    permissionLevel: 'confirm',
    handlerKey: 'workspace.calendar_mutate',
    outputFormat: 'card',
  },
  {
    id: 'pc.windows_companion_action',
    name: 'Windows Companion Desktop Command Dispatch',
    group: 'pc_control',
    description: 'Safely dispatches authorized desktop automation or application launch tasks to the paired Windows companion.',
    keywords: ['windows', 'desktop', 'open app', 'pc control', 'companion', 'ollama', 'local machine'],
    requiredTools: ['pc_companion'],
    permissionLevel: 'confirm',
    handlerKey: 'companion.dispatch',
    outputFormat: 'json',
  },
  {
    id: 'diagnostics.safe_recovery',
    name: 'Provider Failover Reset & Integrity Recovery',
    group: 'diagnostics_recovery',
    description: 'Clears stale provider cooldowns, purges expired cache entries, and verifies database integrity.',
    keywords: ['diagnostics', 'recover', 'latency', 'ttft', 'health', 'error', 'reset provider'],
    requiredTools: ['knowledge_base'],
    permissionLevel: 'auto',
    handlerKey: 'diagnostics.recover',
    outputFormat: 'json',
  },
];

const STEM_ACTIONS: ActionTemplate[] = [
  {
    verb: 'concept_breakdown',
    suffix: 'First-Principles Intuition',
    descPrefix: 'Derives core physical or mathematical intuition from fundamental axioms for',
    keywords: ['explain', 'intuition', 'concept', 'understand', 'what is', 'why'],
    outputFormat: 'markdown',
  },
  {
    verb: 'step_derivation',
    suffix: 'Rigorous Step-by-Step Derivation',
    descPrefix: 'Produces a complete, assumption-explicit mathematical derivation for',
    keywords: ['derive', 'derivation', 'proof', 'formula', 'show steps'],
    outputFormat: 'step_by_step',
  },
  {
    verb: 'numerical_solver',
    suffix: 'Multi-Step Numerical Problem Solver',
    descPrefix: 'Solves quantitative JEE-grade numericals with dimensional verification on',
    keywords: ['solve', 'numerical', 'calculate', 'find value', 'problem'],
    requiredTools: ['llm', 'math'],
    outputFormat: 'step_by_step',
  },
  {
    verb: 'trap_detector',
    suffix: 'Exam Trap & Edge-Case Audit',
    descPrefix: 'Highlights common sign errors, boundary conditions, and JEE examiner traps in',
    keywords: ['mistake', 'trap', 'edge case', 'limit', 'valid', 'condition'],
    outputFormat: 'checklist',
  },
  {
    verb: 'jee_mcq_drill',
    suffix: 'Original JEE Practice MCQ Generator',
    descPrefix: 'Generates calibrated original practice MCQs with detailed worked solutions on',
    keywords: ['mcq', 'practice', 'questions', 'quiz', 'test me', 'jee'],
    outputFormat: 'card',
  },
  {
    verb: 'rapid_revision',
    suffix: 'High-Yield Formula & Revision Sheet',
    descPrefix: 'Condenses key laws, SI units, graphs, and special cases for rapid revision of',
    keywords: ['summary', 'formula', 'revision', 'cheat sheet', 'recap', 'short'],
    outputFormat: 'table',
  },
];

const ENGINEERING_ACTIONS: ActionTemplate[] = [
  {
    verb: 'architecture_design',
    suffix: 'System & Component Architecture',
    descPrefix: 'Designs modular, fault-tolerant architectures and interfaces for',
    keywords: ['design', 'architecture', 'system', 'pattern', 'structure'],
    outputFormat: 'markdown',
  },
  {
    verb: 'implementation',
    suffix: 'Production Code Implementation',
    descPrefix: 'Writes clean, typed, edge-case-safe production code for',
    keywords: ['code', 'implement', 'write', 'build', 'function', 'module'],
    outputFormat: 'code',
  },
  {
    verb: 'debugging_rca',
    suffix: 'Root-Cause Debugging & Patching',
    descPrefix: 'Diagnoses stack traces, race conditions, and subtle regressions in',
    keywords: ['bug', 'fix', 'error', 'debug', 'crash', 'issue', 'not working'],
    outputFormat: 'step_by_step',
  },
  {
    verb: 'security_audit',
    suffix: 'Security & Input Validation Audit',
    descPrefix: 'Checks authorization boundaries, injection vectors, and secret hygiene in',
    keywords: ['security', 'auth', 'vulnerability', 'sanitize', 'xss', 'sql injection'],
    outputFormat: 'checklist',
  },
  {
    verb: 'performance_opt',
    suffix: 'Latency & Complexity Optimization',
    descPrefix: 'Profiles asymptotic time/space bounds and eliminates bottlenecks in',
    keywords: ['optimize', 'fast', 'latency', 'complexity', 'performance', 'speed'],
    outputFormat: 'markdown',
  },
  {
    verb: 'test_suite',
    suffix: 'Automated Test & Edge-Case Verification',
    descPrefix: 'Creates deterministic unit and integration test cases covering boundaries for',
    keywords: ['test', 'unit test', 'verify', 'assert', 'coverage', 'spec'],
    outputFormat: 'code',
  },
];

const WORKFLOW_ACTIONS: ActionTemplate[] = [
  {
    verb: 'analyze',
    suffix: 'Structured Analysis & Synthesis',
    descPrefix: 'Analyzes structured and unstructured inputs cleanly for',
    keywords: ['analyze', 'inspect', 'extract', 'summarize', 'review'],
    outputFormat: 'markdown',
  },
  {
    verb: 'compare',
    suffix: 'Multi-Criteria Trade-Off Comparison',
    descPrefix: 'Builds an evidence-backed comparison matrix with explicit trade-offs for',
    keywords: ['compare', 'versus', 'vs', 'difference', 'tradeoff', 'better'],
    outputFormat: 'table',
  },
  {
    verb: 'plan',
    suffix: 'Actionable Milestone Execution Plan',
    descPrefix: 'Decomposes goals into prioritized, time-bounded milestones for',
    keywords: ['plan', 'roadmap', 'schedule', 'strategy', 'steps', 'timeline'],
    outputFormat: 'checklist',
  },
  {
    verb: 'verify',
    suffix: 'Verification & Groundedness Check',
    descPrefix: 'Cross-checks claims, citations, and logical consistency in',
    keywords: ['verify', 'fact check', 'source', 'accurate', 'validate'],
    outputFormat: 'markdown',
  },
  {
    verb: 'transform',
    suffix: 'Format Transformation & Export',
    descPrefix: 'Converts outputs into clean structured Markdown, JSON, or tabular formats for',
    keywords: ['convert', 'format', 'export', 'json', 'csv', 'table'],
    outputFormat: 'json',
  },
];

const DOMAIN_BLUEPRINTS: DomainBlueprint[] = [
  // Physics (4 groups x 6 actions x 6 topics = 144)
  {
    group: 'physics_mechanics',
    groupLabel: 'Physics: Mechanics',
    handlerBase: 'stem.physics.mechanics',
    defaultTools: ['llm', 'math'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'kinematics_vectors', title: 'Kinematics & Relative Motion', kw: ['kinematics', 'projectile', 'relative velocity', 'vector'] },
      { slug: 'newtons_laws_friction', title: 'Newtonian Dynamics & Friction', kw: ['newton', 'fbd', 'friction', 'pulley', 'constraint'] },
      { slug: 'work_energy_power', title: 'Work, Energy & Conservation Laws', kw: ['work', 'energy', 'potential', 'power', 'conservative'] },
      { slug: 'center_of_mass_collisions', title: 'Center of Mass & Collisions', kw: ['momentum', 'collision', 'impulse', 'restitution', 'com'] },
      { slug: 'rotational_dynamics', title: 'Rotational Mechanics & Torque', kw: ['torque', 'moment of inertia', 'angular momentum', 'rolling'] },
      { slug: 'gravitation_shm', title: 'Gravitation & Simple Harmonic Motion', kw: ['gravity', 'kepler', 'orbital', 'shm', 'oscillation'] },
    ],
    actions: STEM_ACTIONS,
  },
  {
    group: 'physics_electromagnetism',
    groupLabel: 'Physics: Electromagnetism',
    handlerBase: 'stem.physics.em',
    defaultTools: ['llm', 'math'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'electrostatics_gauss', title: 'Electrostatics & Gauss Law', kw: ['electrostatics', 'coulomb', 'gauss', 'electric field', 'dipole'] },
      { slug: 'capacitors_dielectrics', title: 'Capacitance & Dielectrics', kw: ['capacitor', 'dielectric', 'energy density', 'rc circuit'] },
      { slug: 'current_circuits', title: 'Current Electricity & Kirchhoff Networks', kw: ['kirchhoff', 'resistance', 'ohm', 'wheatstone', 'potentiometer'] },
      { slug: 'magnetostatics_biot_savart', title: 'Magnetic Fields & Ampere Law', kw: ['biot savart', 'ampere', 'lorentz', 'solenoid', 'torque'] },
      { slug: 'emi_faraday', title: 'Electromagnetic Induction & Lenz Law', kw: ['faraday', 'lenz', 'inductance', 'motional emf', 'flux'] },
      { slug: 'ac_circuits_em_waves', title: 'AC Resonance & EM Waves', kw: ['ac circuit', 'impedance', 'phasor', 'resonance', 'maxwell'] },
    ],
    actions: STEM_ACTIONS,
  },
  {
    group: 'physics_optics_modern',
    groupLabel: 'Physics: Optics & Modern Physics',
    handlerBase: 'stem.physics.optics_modern',
    defaultTools: ['llm', 'math'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'ray_optics_instruments', title: 'Geometrical Ray Optics & Lenses', kw: ['lens', 'mirror', 'refraction', 'prism', 'snell'] },
      { slug: 'wave_optics_ydse', title: 'Wave Optics, YDSE & Diffraction', kw: ['ydse', 'interference', 'diffraction', 'polarization', 'fringe'] },
      { slug: 'photoelectric_matter_waves', title: 'Photoelectric Effect & de Broglie Waves', kw: ['photoelectric', 'photon', 'de broglie', 'work function'] },
      { slug: 'atomic_bohr_xray', title: 'Bohr Atomic Model & X-Rays', kw: ['bohr', 'hydrogen spectrum', 'x-ray', 'moseley'] },
      { slug: 'nuclear_radioactivity', title: 'Nuclear Binding Energy & Decay', kw: ['radioactivity', 'half life', 'fission', 'fusion', 'binding energy'] },
      { slug: 'semiconductors_logic', title: 'Semiconductors, Diodes & Logic Gates', kw: ['semiconductor', 'diode', 'zener', 'transistor', 'logic gate'] },
    ],
    actions: STEM_ACTIONS,
  },
  {
    group: 'physics_thermo_waves',
    groupLabel: 'Physics: Thermodynamics, Fluids & Waves',
    handlerBase: 'stem.physics.thermo_waves',
    defaultTools: ['llm', 'math'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'fluid_mechanics_bernoulli', title: 'Fluid Statics, Viscosity & Bernoulli', kw: ['fluid', 'bernoulli', 'buoyancy', 'surface tension', 'viscosity'] },
      { slug: 'thermal_expansion_calorimetry', title: 'Calorimetry & Heat Transfer', kw: ['calorimetry', 'conduction', 'stefan', 'wien', 'latent heat'] },
      { slug: 'kinetic_theory_gases', title: 'Kinetic Theory of Ideal Gases', kw: ['ktg', 'rms speed', 'degrees of freedom', 'mean free path'] },
      { slug: 'thermodynamic_cycles', title: 'Thermodynamic Laws & Carnot Cycles', kw: ['carnot', 'entropy', 'adiabatic', 'isothermal', 'enthalpy'] },
      { slug: 'mechanical_waves_doppler', title: 'Mechanical Waves, Standing Waves & Doppler', kw: ['wave', 'standing wave', 'beats', 'doppler', 'organ pipe'] },
    ],
    actions: STEM_ACTIONS,
  },

  // Chemistry (3 groups x 6 actions x 5-6 topics = 96)
  {
    group: 'chemistry_physical',
    groupLabel: 'Chemistry: Physical',
    handlerBase: 'stem.chem.physical',
    defaultTools: ['llm', 'math'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'mole_stoichiometry', title: 'Mole Concept & Redox Stoichiometry', kw: ['mole', 'molarity', 'titration', 'equivalent', 'redox'] },
      { slug: 'chemical_thermodynamics', title: 'Thermochemistry & Gibbs Free Energy', kw: ['enthalpy', 'hess', 'gibbs', 'entropy', 'spontaneity'] },
      { slug: 'ionic_chemical_equilibrium', title: 'Chemical & Ionic Equilibrium (pH/Buffers)', kw: ['equilibrium', 'ph', 'buffer', 'ksp', 'le chatelier'] },
      { slug: 'electrochemistry_nernst', title: 'Electrochemistry & Nernst Equation', kw: ['nernst', 'electrode', 'conductance', 'galvanic', 'faraday'] },
      { slug: 'chemical_kinetics', title: 'Chemical Kinetics & Arrhenius Theory', kw: ['rate law', 'order', 'half life', 'arrhenius', 'activation energy'] },
      { slug: 'solutions_colligative', title: 'Solutions & Colligative Properties', kw: ['raoult', 'osmotic', 'boiling point', 'van t hoff'] },
    ],
    actions: STEM_ACTIONS,
  },
  {
    group: 'chemistry_organic',
    groupLabel: 'Chemistry: Organic',
    handlerBase: 'stem.chem.organic',
    defaultTools: ['llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'goc_isomerism', title: 'GOC, Resonance & Stereoisomerism', kw: ['goc', 'resonance', 'inductive', 'chirality', 'enantiomer', 'iupac'] },
      { slug: 'hydrocarbons_sn1_sn2', title: 'Hydrocarbons, Haloalkanes & SN1/SN2/E1/E2', kw: ['sn1', 'sn2', 'e1', 'e2', 'alkene', 'alkyne'] },
      { slug: 'alcohols_phenols_ethers', title: 'Alcohols, Phenols & Ethers', kw: ['alcohol', 'phenol', 'ether', 'lucas', 'williamson'] },
      { slug: 'aldehydes_ketones_acids', title: 'Carbonyls, Aldol & Carboxylic Acids', kw: ['aldol', 'cannizzaro', 'aldehyde', 'ketone', 'ester'] },
      { slug: 'amines_diazonium_biomolecules', title: 'Amines, Diazonium & Biomolecules', kw: ['amine', 'diazonium', 'amino acid', 'glucose', 'polymer'] },
    ],
    actions: STEM_ACTIONS,
  },
  {
    group: 'chemistry_inorganic',
    groupLabel: 'Chemistry: Inorganic',
    handlerBase: 'stem.chem.inorganic',
    defaultTools: ['llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'chemical_bonding_mot', title: 'VSEPR, Hybridization & Molecular Orbitals', kw: ['vsepr', 'hybridization', 'mot', 'bond order', 'dipole'] },
      { slug: 'periodic_trends', title: 'Periodic Table Trends & Exceptions', kw: ['ionization', 'electronegativity', 'atomic radius', 'periodic'] },
      { slug: 'coordination_compounds', title: 'Coordination Chemistry & Crystal Field Theory', kw: ['coordination', 'cft', 'ligand', 'chelate', 'isomerism'] },
      { slug: 's_p_d_f_blocks', title: 's-, p-, d- & f-Block Elements', kw: ['p block', 'd block', 'lanthanide', 'noble gas', 'oxides'] },
      { slug: 'salt_analysis_metallurgy', title: 'Qualitative Salt Analysis & Metallurgy', kw: ['salt analysis', 'cation', 'anion', 'ore', 'ellingham'] },
    ],
    actions: STEM_ACTIONS,
  },

  // Mathematics (3 groups x 6 actions x 5-6 topics = 102)
  {
    group: 'math_calculus',
    groupLabel: 'Mathematics: Calculus',
    handlerBase: 'stem.math.calculus',
    defaultTools: ['llm', 'math'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'limits_continuity_diff', title: 'Limits, Continuity & Differentiability', kw: ['limit', 'l hospital', 'continuity', 'differentiable'] },
      { slug: 'applications_derivatives', title: 'Tangents, Monotonicity & Maxima/Minima', kw: ['derivative', 'maxima', 'minima', 'rolle', 'lagrange'] },
      { slug: 'indefinite_definite_integrals', title: 'Indefinite & Definite Integration (King Rule)', kw: ['integral', 'integration', 'definite', 'reduction', 'area'] },
      { slug: 'differential_equations', title: 'Ordinary Differential Equations', kw: ['differential equation', 'integrating factor', 'homogeneous', 'ode'] },
      { slug: 'functions_inverse_trig', title: 'Functions, Domain-Range & Inverse Trig', kw: ['domain', 'range', 'bijective', 'arcsin', 'inverse trig'] },
    ],
    actions: STEM_ACTIONS,
  },
  {
    group: 'math_algebra_vectors',
    groupLabel: 'Mathematics: Algebra, Matrices & Vectors',
    handlerBase: 'stem.math.algebra',
    defaultTools: ['llm', 'math'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'quadratic_complex', title: 'Quadratics & Complex Numbers (De Moivre)', kw: ['quadratic', 'roots', 'complex number', 'argand', 'de moivre'] },
      { slug: 'sequences_series_binomial', title: 'Sequences, Series & Binomial Theorem', kw: ['ap', 'gp', 'hp', 'binomial', 'series'] },
      { slug: 'matrices_determinants', title: 'Matrices, Determinants & Linear Systems', kw: ['matrix', 'determinant', 'eigen', 'cramer', 'rank'] },
      { slug: 'permutations_combinations', title: 'Permutations, Combinations & Multinomial', kw: ['permutation', 'combination', 'pnc', 'derangement', 'ways'] },
      { slug: 'vectors_3d_geometry', title: 'Vector Algebra & 3D Lines/Planes', kw: ['vector', 'dot product', 'cross product', '3d plane', 'skew lines'] },
    ],
    actions: STEM_ACTIONS,
  },
  {
    group: 'math_probability_coord',
    groupLabel: 'Mathematics: Coordinate Geometry & Probability',
    handlerBase: 'stem.math.coord_prob',
    defaultTools: ['llm', 'math'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'straight_lines_circles', title: 'Straight Lines, Pair of Lines & Circles', kw: ['circle', 'tangent', 'radical axis', 'chord', 'slope'] },
      { slug: 'parabola_ellipse_hyperbola', title: 'Conic Sections (Parabola, Ellipse, Hyperbola)', kw: ['parabola', 'ellipse', 'hyperbola', 'eccentricity', 'asymptote'] },
      { slug: 'probability_bayes', title: 'Probability, Bayes Theorem & Distributions', kw: ['probability', 'bayes', 'variance', 'binomial distribution'] },
      { slug: 'trigonometry_identities', title: 'Trigonometric Equations & Properties of Triangles', kw: ['trigonometry', 'sine rule', 'cosine rule', 'identity'] },
    ],
    actions: STEM_ACTIONS,
  },

  // Biology (1 group x 6 actions x 5 topics = 30)
  {
    group: 'biology_neet',
    groupLabel: 'Biology & Life Sciences',
    handlerBase: 'stem.bio',
    defaultTools: ['llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'cell_molecular_genetics', title: 'Cell Biology, DNA Replication & Genetics', kw: ['cell', 'dna', 'rna', 'mendel', 'genetics', 'transcription'] },
      { slug: 'human_physiology', title: 'Human Physiology & Neural/Endocrine Systems', kw: ['heart', 'kidney', 'nephron', 'neuron', 'hormone', 'respiration'] },
      { slug: 'plant_physiology', title: 'Photosynthesis, Plant Hormones & Transport', kw: ['photosynthesis', 'calvin', 'c4', 'auxin', 'transpiration'] },
      { slug: 'ecology_evolution', title: 'Ecology, Biodiversity & Evolution', kw: ['ecology', 'biome', 'hardy weinberg', 'evolution', 'succession'] },
      { slug: 'biotechnology_microbes', title: 'Biotechnology, PCR & Recombinant DNA', kw: ['pcr', 'crispr', 'plasmid', 'restriction enzyme', 'biotech'] },
    ],
    actions: STEM_ACTIONS,
  },

  // Coding, CS & Full-Stack Engineering (2 groups x 6 actions x 7 topics = 84)
  {
    group: 'computer_science_dsa',
    groupLabel: 'Computer Science & DSA',
    handlerBase: 'eng.cs_dsa',
    defaultTools: ['llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'arrays_hashing_two_pointers', title: 'Arrays, Sliding Window & Hashing', kw: ['array', 'sliding window', 'two pointer', 'hashmap'] },
      { slug: 'trees_tries_heaps', title: 'Binary Trees, BST, Tries & Heaps', kw: ['tree', 'bst', 'trie', 'heap', 'priority queue', 'traversal'] },
      { slug: 'graphs_shortest_paths', title: 'Graph Algorithms (BFS/DFS/Dijkstra/MST)', kw: ['graph', 'bfs', 'dfs', 'dijkstra', 'topological', 'union find'] },
      { slug: 'dynamic_programming', title: 'Dynamic Programming & Memoization', kw: ['dp', 'dynamic programming', 'knapsack', 'lcs', 'lis'] },
      { slug: 'operating_systems_concurrency', title: 'OS Processes, Threads & Deadlocks', kw: ['thread', 'mutex', 'deadlock', 'paging', 'semaphore'] },
      { slug: 'databases_sql_indexing', title: 'Relational Databases, B-Trees & ACID', kw: ['sql', 'index', 'b-tree', 'acid', 'normalization', 'transaction'] },
      { slug: 'networking_distributed_systems', title: 'TCP/HTTP, Consensus & Distributed Caching', kw: ['http', 'tcp', 'dns', 'raft', 'load balancer', 'cache'] },
    ],
    actions: ENGINEERING_ACTIONS,
  },
  {
    group: 'coding_fullstack',
    groupLabel: 'Full-Stack & Edge Software Engineering',
    handlerBase: 'eng.fullstack',
    defaultTools: ['llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'typescript_react_ui', title: 'TypeScript & React 19 UI Engineering', kw: ['typescript', 'react', 'hook', 'state', 'component', 'jsx'] },
      { slug: 'node_express_apis', title: 'Node.js & Express REST/SSE Backends', kw: ['node', 'express', 'api', 'sse', 'stream', 'middleware'] },
      { slug: 'cloudflare_workers_d1', title: 'Cloudflare Workers, KV & D1 Edge Systems', kw: ['cloudflare', 'worker', 'd1', 'kv', 'wrangler', 'edge'] },
      { slug: 'python_scientific_scripting', title: 'Python Scripting & Scientific Automation', kw: ['python', 'numpy', 'pandas', 'script', 'fastapi'] },
      { slug: 'pwa_tauri_desktop', title: 'PWA Service Workers & Tauri Desktop Bridges', kw: ['pwa', 'service worker', 'manifest', 'tauri', 'rust'] },
      { slug: 'sql_sqlite_migrations', title: 'SQLite / PostgreSQL Schema & Query Tuning', kw: ['sqlite', 'postgres', 'migration', 'query', 'prepared statement'] },
      { slug: 'css_tailwind_accessibility', title: 'Tailwind CSS, Contrast & Responsive Accessibility', kw: ['tailwind', 'css', 'responsive', 'aria', 'accessibility', 'layout'] },
    ],
    actions: ENGINEERING_ACTIONS,
  },

  // Data Science & Research (2 groups x 5 actions x 5 topics = 50)
  {
    group: 'data_science',
    groupLabel: 'Data Science & Analytics',
    handlerBase: 'data.studio',
    defaultTools: ['llm', 'document'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'csv_json_profiling', title: 'CSV & JSON Schema Profiling', kw: ['csv', 'json', 'dataset', 'column', 'schema', 'profile'] },
      { slug: 'statistical_anomaly_detection', title: 'Outlier & Z-Score Anomaly Detection', kw: ['outlier', 'anomaly', 'z-score', 'iqr', 'variance', 'mean'] },
      { slug: 'regression_correlation', title: 'Correlation & Regression Modeling', kw: ['correlation', 'regression', 'trend', 'fit', 'r squared'] },
      { slug: 'cleaning_normalization', title: 'Missing-Value Imputation & Deduplication', kw: ['clean data', 'missing', 'null', 'duplicate', 'normalize'] },
      { slug: 'chart_specification', title: 'Visualization & Chart Spec Generation', kw: ['chart', 'plot', 'graph', 'histogram', 'scatter'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'web_research',
    groupLabel: 'Live Web Research & Grounding',
    handlerBase: 'research.web',
    defaultTools: ['llm', 'web_search'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'realtime_facts_verification', title: 'Live Web Fact Verification', kw: ['latest', 'today', 'current', 'verify', 'news', '2026'] },
      { slug: 'exam_schedule_official', title: 'Official NTA / JoSAA / Exam Notifications', kw: ['nta', 'josaa', 'jee main date', 'notification', 'official'] },
      { slug: 'technical_docs_lookup', title: 'API & Library Documentation Lookup', kw: ['docs', 'changelog', 'version', 'release notes', 'sdk'] },
      { slug: 'market_price_rates', title: 'Live Weather, Currency & Benchmark Lookups', kw: ['weather', 'forecast', 'price', 'currency', 'temperature'] },
      { slug: 'deep_research_synthesis', title: 'Multi-Source Deep Research Dossiers', kw: ['deep research', 'report', 'citations', 'sources', 'literature'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },

  // Documents, Vision, Speech (3 groups x 5 actions x 5 topics = 75)
  {
    group: 'document_analysis',
    groupLabel: 'Document & File Intelligence',
    handlerBase: 'docs.analyzer',
    defaultTools: ['document', 'llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'pdf_text_extraction', title: 'PDF Extraction & Section Indexing', kw: ['pdf', 'document', 'pages', 'read file', 'extract'] },
      { slug: 'docx_markdown_notes', title: 'DOCX & Markdown Structured Digestion', kw: ['docx', 'word', 'markdown', 'notes', 'heading'] },
      { slug: 'source_code_review', title: 'Uploaded Source-Code Repository Inspection', kw: ['code file', 'inspect file', 'refactor', 'audit file'] },
      { slug: 'table_data_extraction', title: 'Tabular Data & Metric Extraction', kw: ['table', 'extract numbers', 'ledger', 'sheet'] },
      { slug: 'question_paper_parser', title: 'Question Paper & Syllabus Parsing', kw: ['question paper', 'syllabus', 'chapter list', 'blueprint'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'vision_ocr',
    groupLabel: 'Multimodal Vision & OCR',
    handlerBase: 'vision.ocr',
    defaultTools: ['vision', 'llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'handwritten_equation_ocr', title: 'Handwritten Physics/Math Equation OCR', kw: ['image', 'photo', 'handwriting', 'equation', 'solve photo'] },
      { slug: 'screenshot_error_diagnosis', title: 'IDE & Terminal Screenshot Diagnostics', kw: ['screenshot', 'stack trace', 'terminal', 'ui bug'] },
      { slug: 'circuit_fbd_diagram', title: 'Circuit Schematic & Free-Body Diagram Reading', kw: ['diagram', 'circuit', 'fbd', 'geometry figure'] },
      { slug: 'chart_graph_digitizer', title: 'Plot, Graph & Table Image Interpretation', kw: ['graph image', 'plot image', 'axis', 'slope from image'] },
      { slug: 'multi_image_comparison', title: 'Multi-Image Comparison & Verification', kw: ['compare images', 'two screenshots', 'multiple images'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'speech_voice',
    groupLabel: 'Voice Synthesis & Speech Processing',
    handlerBase: 'voice.speech',
    defaultTools: ['tts', 'llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'fish_audio_neural_tts', title: 'Fish Audio Neural Persona Narration', kw: ['speak', 'voice', 'tts', 'read aloud', 'audio', 'fish audio'] },
      { slug: 'spoken_concise_formatting', title: 'Voice-First Spoken Rhythm Formatting', kw: ['voice mode', 'spoken', 'listen', 'pronounce'] },
      { slug: 'multilingual_voice_switching', title: 'Tamil, Hindi, Tanglish & English Speech Delivery', kw: ['tamil voice', 'tanglish voice', 'hindi voice', 'accent'] },
      { slug: 'browser_speech_fallback', title: 'Web Speech Fallback Synthesis', kw: ['speech synthesis', 'offline voice', 'fallback tts'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },

  // Workspace OAuth & Productivity (4 groups x 5 actions x 4-5 topics = 90)
  {
    group: 'email_workspace',
    groupLabel: 'Gmail Workspace Integration',
    handlerBase: 'workspace.gmail',
    defaultTools: ['gmail', 'llm'],
    defaultPermission: 'oauth',
    topics: [
      { slug: 'inbox_search_triage', title: 'Inbox Search & Priority Triage', kw: ['unread', 'search email', 'inbox', 'important emails', 'gmail'] },
      { slug: 'thread_summarization', title: 'Email Thread Summarization & Action Extraction', kw: ['summarize email', 'thread', 'who emailed', 'attachment'] },
      { slug: 'draft_composition', title: 'Context-Aware Email Draft Authoring', kw: ['draft email', 'write email', 'compose email', 'reply'] },
      { slug: 'attachment_inspection', title: 'Gmail Attachment Metadata & Inspection', kw: ['email attachment', 'invoice email', 'pdf in gmail'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'calendar_workspace',
    groupLabel: 'Google Calendar Workspace',
    handlerBase: 'workspace.calendar',
    defaultTools: ['calendar', 'llm'],
    defaultPermission: 'oauth',
    topics: [
      { slug: 'daily_agenda_briefing', title: 'Today & Upcoming Schedule Briefings', kw: ['today schedule', 'agenda', 'meetings today', 'calendar'] },
      { slug: 'free_slot_finder', title: 'Free Time-Slot & Conflict Detection', kw: ['free slot', 'available', 'conflict', 'open time'] },
      { slug: 'study_block_scheduling', title: 'Study & Revision Calendar Block Drafting', kw: ['schedule study', 'book slot', 'create event', 'reschedule'] },
      { slug: 'deadline_countdown', title: 'Exam & Project Deadline Tracking', kw: ['deadline', 'upcoming event', 'countdown', 'milestone'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'tasks_notes',
    groupLabel: 'Tasks, Notes & Reminders',
    handlerBase: 'productivity.tasks',
    defaultTools: ['knowledge_base', 'llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'task_backlog_management', title: 'Prioritized Task & To-Do Tracking', kw: ['task', 'todo', 'checklist', 'priority', 'due'] },
      { slug: 'structured_note_capture', title: 'Pinned Notes & Study Snippet Vault', kw: ['note', 'notes', 'bookmark', 'save note', 'pin'] },
      { slug: 'recurring_reminders', title: 'Recurring Study & Habit Reminders', kw: ['remind', 'reminder', 'alert', 'daily habit'] },
      { slug: 'cross_device_sync_queue', title: 'Cross-Device Account Sync Reconciliation', kw: ['sync', 'device', 'cross device', 'cloud sync'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'workflows_automation',
    groupLabel: 'Autonomous Workflows & Planners',
    handlerBase: 'automation.workflow',
    defaultTools: ['llm', 'knowledge_base'],
    defaultPermission: 'confirm',
    topics: [
      { slug: 'multi_step_task_decomposition', title: 'Multi-Step DAG Task Decomposition', kw: ['decompose', 'workflow', 'pipeline', 'multi step', 'automate'] },
      { slug: 'proactive_study_nudge', title: 'Proactive Inactivity & Weak-Topic Nudges', kw: ['proactive', 'suggest', 'weak topic', 'inactivity'] },
      { slug: 'plugin_tool_execution', title: 'Verified Tool & Plugin Dispatch', kw: ['plugin', 'tool', 'execute', 'trigger'] },
      { slug: 'knowledge_graph_linking', title: 'Personal Knowledge Graph Concept Linking', kw: ['knowledge graph', 'concept map', 'link topics', 'dependencies'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },

  // JEE PYQ, Counseling, Career, Multilingual, Planning, Creative, System (7 groups)
  {
    group: 'jee_pyq_mock',
    groupLabel: 'JEE Mock Tests, PYQs & Analytics',
    handlerBase: 'jee.exam',
    defaultTools: ['knowledge_base', 'llm', 'math'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'jee_main_mock_engine', title: 'JEE Main Full & Chapter Mock Engine', kw: ['jee mock', 'mock test', 'timed test', 'nta pattern'] },
      { slug: 'jee_advanced_problem_bank', title: 'JEE Advanced Multi-Concept Practice Bank', kw: ['jee advanced', 'multiple correct', 'integer type', 'passage'] },
      { slug: 'accuracy_speed_analytics', title: 'Subject Accuracy, Speed & Mistake Analytics', kw: ['analytics', 'accuracy', 'speed', 'weak chapters', 'score'] },
      { slug: 'spaced_repetition_queue', title: 'Spaced Repetition Revision Queue', kw: ['revision queue', 'spaced repetition', 'due cards', 'retention'] },
      { slug: 'board_ncert_alignment', title: 'NCERT, CBSE & Tamil Nadu State Board Mapping', kw: ['ncert', 'cbse', 'tamil nadu', 'board exam'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'college_counseling',
    groupLabel: 'JoSAA, Cutoffs & College Counseling',
    handlerBase: 'career.counseling',
    defaultTools: ['knowledge_base', 'llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'iit_nit_iiit_cutoffs', title: 'IIT, NIT & IIIT Rank & Cutoff Explorer', kw: ['iit', 'nit', 'iiit', 'cutoff', 'rank', 'percentile', 'josaa'] },
      { slug: 'branch_curriculum_comparison', title: 'Engineering Branch Syllabus & Outcomes Comparison', kw: ['cse', 'ece', 'mechanical', 'aerospace', 'branch compare'] },
      { slug: 'tnea_state_counseling', title: 'TNEA, BITSAT, VITEEE & State Exam Guidance', kw: ['tnea', 'bitsat', 'viteee', 'anna university', 'entrance exam'] },
      { slug: 'choice_filling_strategy', title: 'JoSAA / CSAB Preference Order Strategy', kw: ['choice filling', 'csab', 'preference list', 'seat allocation'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'career_guidance',
    groupLabel: 'Career Roadmaps & Portfolio Strategy',
    handlerBase: 'career.strategy',
    defaultTools: ['llm', 'knowledge_base'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'ai_ml_engineering_path', title: 'AI, ML & Research Engineering Roadmaps', kw: ['ai career', 'machine learning', 'research', 'mlops'] },
      { slug: 'software_systems_interview', title: 'Software Systems & Internship Readiness', kw: ['internship', 'portfolio', 'resume', 'interview', 'projects'] },
      { slug: 'higher_studies_gate_ms', title: 'GATE, MS, PhD & Scholarship Planning', kw: ['gate', 'ms', 'phd', 'scholarship', 'sop'] },
      { slug: 'hackathon_product_building', title: 'Hackathon & Rapid Prototype Architecture', kw: ['hackathon', 'mvp', 'prototype', 'demo'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'multilingual_translation',
    groupLabel: 'Multilingual & Regional Intelligence',
    handlerBase: 'lang.multilingual',
    defaultTools: ['llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'tamil_technical_explanation', title: 'Native Tamil STEM & Technical Explanations', kw: ['tamil', 'தமிழ்', 'explain in tamil'] },
      { slug: 'tanglish_natural_dialogue', title: 'Natural Tanglish Student Coaching', kw: ['tanglish', 'puriyala', 'sollunga', 'epdi', 'enna'] },
      { slug: 'hindi_academic_support', title: 'Clear Hindi Academic & Exam Explanations', kw: ['hindi', 'हिंदी', 'samjhao', 'kaise'] },
      { slug: 'technical_term_localization', title: 'Bilingual Glossary & Technical Translation', kw: ['translate', 'meaning', 'glossary', 'bilingual'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'creative_writing',
    groupLabel: 'Writing, Documentation & Communication',
    handlerBase: 'comm.writing',
    defaultTools: ['llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'technical_documentation', title: 'Technical Specs, READMEs & API Guides', kw: ['readme', 'documentation', 'spec', 'guide'] },
      { slug: 'structured_summarization', title: 'Executive & Lecture Note Summarization', kw: ['summarize', 'tl;dr', 'notes', 'key points', 'digest'] },
      { slug: 'presentation_outline', title: 'Slide Decks, Talks & Project Pitches', kw: ['presentation', 'slides', 'pitch', 'outline'] },
      { slug: 'editing_clarity_polish', title: 'Clarity, Grammar & Tone Refinement', kw: ['rewrite', 'polish', 'grammar', 'tone', 'proofread'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'planning_strategy',
    groupLabel: 'Decision Support & Study Strategy',
    handlerBase: 'plan.strategy',
    defaultTools: ['llm'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'weekly_jee_timetable', title: 'Balanced Daily & Weekly Study Timetables', kw: ['timetable', 'routine', 'daily plan', 'hours', 'revision plan'] },
      { slug: 'exam_day_time_management', title: '3-Hour Exam Pacing & Accuracy Strategy', kw: ['exam strategy', 'negative marking', 'time management', 'attempt order'] },
      { slug: 'backlog_recovery_sprint', title: 'Chapter Backlog Recovery Plans', kw: ['backlog', 'catch up', '1 month', '2 weeks', 'priority chapters'] },
      { slug: 'pros_cons_decision_matrix', title: 'Weighted Pros/Cons Decision Analysis', kw: ['decide', 'should i', 'pros and cons', 'option a', 'option b'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'pc_control',
    groupLabel: 'Windows Desktop & Local AI Companion',
    handlerBase: 'companion.windows',
    defaultTools: ['pc_companion'],
    defaultPermission: 'confirm',
    topics: [
      { slug: 'local_ollama_dispatch', title: 'Local Ollama Offline Model Routing', kw: ['ollama', 'local llm', 'offline model', 'llama'] },
      { slug: 'workspace_window_control', title: 'Paired Desktop App & Window Operations', kw: ['launch app', 'desktop window', 'windows pc', 'companion'] },
      { slug: 'clipboard_screen_helper', title: 'Clipboard & Screen-Capture Analysis Handoff', kw: ['clipboard', 'screen capture', 'desktop snippet'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
  {
    group: 'diagnostics_recovery',
    groupLabel: 'System Health, Streaming & Self-Recovery',
    handlerBase: 'sys.diagnostics',
    defaultTools: ['knowledge_base'],
    defaultPermission: 'auto',
    topics: [
      { slug: 'ttft_latency_profiling', title: 'TTFT & End-to-End Latency Telemetry', kw: ['ttft', 'latency', 'speed', 'response time', 'telemetry'] },
      { slug: 'provider_cooldown_recovery', title: 'AI Provider Failover & Cooldown Reset', kw: ['failover', 'cooldown', 'recover', 'provider status'] },
      { slug: 'cache_integrity_purge', title: 'Response Cache & Storage Integrity Check', kw: ['cache', 'integrity', 'sqlite', 'database check'] },
      { slug: 'memory_workspace_export', title: 'User-Scoped JSON Memory & Workspace Export', kw: ['export data', 'backup', 'download json', 'gdpr'] },
    ],
    actions: WORKFLOW_ACTIONS,
  },
];

// Additional specialized micro-capabilities to exceed 1,050 unique, rich entries cleanly
const SPECIALIZED_MICRO_TRACKS: Array<{
  group: string;
  groupLabel: string;
  handlerBase: string;
  tools: CapabilityToolRequirement[];
  items: Array<[string, string, string, string[]]>;
}> = [
  {
    group: 'study_revision',
    groupLabel: 'JEE & Academic Study Micro-Skills',
    handlerBase: 'study.micro',
    tools: ['llm'],
    items: [
      ['active_recall_flashcards', 'Active Recall Question-Answer Flashcards', 'Generates crisp front/back spaced-repetition flashcards.', ['flashcard', 'recall', 'memorize']],
      ['feynman_simplification', 'Feynman Method Intuitive Re-Explanation', 'Breaks down complex topics into plain language without losing rigor.', ['feynman', 'eli5', 'simple terms']],
      ['error_log_postmortem', 'Mock Test Mistake Log Categorization', 'Categorizes errors into conceptual, silly, time-pressure, or formula gaps.', ['mistake log', 'postmortem', 'silly mistake']],
      ['dimensional_sanity_check', 'Dimensional & Limiting-Case Formula Check', 'Verifies candidate expressions via dimensions and extreme parameter limits.', ['dimensions', 'limiting case', 'unit check']],
      ['oral_viva_simulator', 'Technical Viva & Conceptual Oral Examiner', 'Tests deep conceptual grasp through progressive follow-up probes.', ['viva', 'oral', 'probe', 'test concepts']],
      ['mnemonic_memory_hooks', 'Chemical Trend & Constant Mnemonic Builder', 'Crafts memorable hooks for periodic exceptions, reactivity series, and constants.', ['mnemonic', 'trick', 'memorize list']],
      ['graph_sketch_intuition', 'Function & Physics Curve Asymptote Sketching', 'Walks through intercepts, extrema, inflection points, and end behavior.', ['sketch graph', 'curve', 'asymptote', 'inflection']],
      ['ncert_line_highlighter', 'NCERT High-Yield Line & Exception Extractor', 'Identifies commonly tested NCERT statements and numerical tables.', ['ncert line', 'exception', 'inorganic ncert']],
      ['multi_concept_bridge', 'Cross-Chapter Concept Synthesis Builder', 'Connects ideas across chapters (e.g., Electrostatics + Mechanics or Calculus + Physics).', ['combined concept', 'bridge chapters', 'mixed problem']],
      ['ncert_exemplar_mapper', 'Board-to-JEE Concept Difficulty Escalator', 'Bridges foundational CBSE/TN Board problems up to JEE Main & Advanced.', ['escalate', 'board to jee', 'bridge']],
    ],
  },
  {
    group: 'math_computation',
    groupLabel: 'Deterministic Math & Unit Tools',
    handlerBase: 'math.tools',
    tools: ['math'],
    items: [
      ['scientific_expression_eval', 'Scientific Arithmetic & Trig Evaluator', 'Evaluates exact floating-point and symbolic expressions cleanly.', ['evaluate', 'sin', 'cos', 'tan', 'log', 'exp']],
      ['quadratic_root_solver', 'Real & Complex Quadratic Root Finder', 'Computes discriminants, roots, sum/product, and vertex coordinates.', ['quadratic', 'roots', 'discriminant']],
      ['linear_2x2_3x3_solver', 'Small Linear System Determinant Solver', 'Computes determinants and solves 2x2 / 3x3 linear systems.', ['determinant', '2x2', '3x3', 'cramer']],
      ['si_unit_dimensional_converter', 'SI / CGS Physical Unit Converter', 'Converts energy, pressure, velocity, charge, and radiation units accurately.', ['convert units', 'ev to joule', 'atm', 'si unit']],
      ['combinatorics_ncr_npr', 'Exact nCr, nPr & Factorial Calculator', 'Computes large integer combinations, permutations, and factorials.', ['ncr', 'npr', 'factorial', 'choose']],
      ['stats_summary_calc', 'Mean, Variance & Standard Deviation Calculator', 'Computes exact sample and population dispersion metrics.', ['mean', 'std', 'variance', 'median']],
      ['percentage_percentile_est', 'Marks-to-Percentile & Cutoff Band Estimator', 'Estimates relative score bands and rank safety margins transparently.', ['percentile', 'marks vs rank', 'score estimate']],
      ['complex_polar_rect_conv', 'Complex Polar-Rectangular Form Converter', 'Converts between a+ib and r∠θ forms cleanly.', ['polar form', 'modulus', 'argument', 'complex']],
    ],
  },
  {
    group: 'security_privacy',
    groupLabel: 'Privacy, Security & Auth Controls',
    handlerBase: 'sec.privacy',
    tools: ['knowledge_base'],
    items: [
      ['pii_secret_guard', 'Sensitive Credential & PII Memory Blocker', 'Prevents accidental saving of passwords, OTPs, card numbers, or API keys in memory.', ['pii', 'password', 'secret', 'privacy']],
      ['oauth_scope_inspector', 'Google OAuth Permission & Token Hygiene Check', 'Verifies read/send/calendar scopes cleanly without exposing tokens.', ['oauth', 'scope', 'token', 'permission']],
      ['user_data_isolation_audit', 'User-Scoped Storage Isolation Enforcement', 'Keeps conversations, memories, adaptive profiles, and exports scoped per account.', ['isolation', 'account scope', 'user_id']],
      ['confirmation_gate_enforcer', 'Irreversible Action Explicit Confirmation Gate', 'Holds email sends, deletes, calendar writes, and desktop actions behind explicit approval.', ['confirm', 'approval', 'safety gate']],
    ],
  },
];

// Expand high-depth topic drills across key JEE/CS domains to comfortably surpass 1,050 rich capabilities
const MICRO_TOPIC_DRILLS: Array<{
  group: string;
  groupLabel: string;
  handlerBase: string;
  tools: CapabilityToolRequirement[];
  items: Array<[string, string, string[]]>;
}> = [
  {
    group: 'physics_mechanics',
    groupLabel: 'Physics: Mechanics',
    handlerBase: 'stem.physics.mech_drill',
    tools: ['llm', 'math'],
    items: [
      ['pseudo_force_noninertial', 'Non-Inertial Frames & Pseudo Force Analysis', ['pseudo force', 'elevator', 'rotating frame', 'centrifugal']],
      ['variable_mass_rocket', 'Variable Mass & Rocket Thrust Equations', ['rocket', 'variable mass', 'thrust', 'exhaust velocity']],
      ['rolling_without_slipping', 'Pure Rolling vs Sliding Friction Transitions', ['pure rolling', 'slipping', 'inclined plane', 'instantaneous axis']],
      ['kepler_escape_orbit', 'Orbital Transfer, Escape & Binding Energy', ['escape velocity', 'geostationary', 'elliptical orbit', 'kepler']],
      ['coupled_pendulum_spring', 'Spring-Block Coupled & Reduced-Mass SHM', ['reduced mass', 'spring constant', 'series parallel spring', 'torsional']],
      ['elasticity_youngs_modulus', 'Stress-Strain, Young Modulus & Thermal Stress', ['young modulus', 'poisson', 'bulk modulus', 'strain energy']],
    ],
  },
  {
    group: 'physics_electromagnetism',
    groupLabel: 'Physics: Electromagnetism',
    handlerBase: 'stem.physics.em_drill',
    tools: ['llm', 'math'],
    items: [
      ['method_of_images', 'Grounded Conductor & Method of Images Intuition', ['grounded sphere', 'induced charge', 'conductor cavity']],
      ['dielectric_slab_force', 'Force on Dielectric Slab Inserted in Capacitor', ['dielectric force', 'battery connected', 'isolated capacitor']],
      ['rc_rl_transient', 'RC & RL Transient Growth/Decay Time Constants', ['time constant', 'rc transient', 'rl circuit', 'steady state']],
      ['helical_lorentz_motion', 'Charged Particle Helical & Cyclotron Motion', ['cyclotron', 'helical path', 'pitch', 'crossed fields']],
      ['eddy_self_mutual_ind', 'Self/Mutual Inductance & Eddy Current Damping', ['mutual inductance', 'coaxial', 'eddy current', 'rlc damped']],
    ],
  },
  {
    group: 'chemistry_organic',
    groupLabel: 'Chemistry: Organic',
    handlerBase: 'stem.chem.org_drill',
    tools: ['llm'],
    items: [
      ['named_reactions_grignard', 'Grignard, Wittig & Organometallic Nucleophiles', ['grignard', 'rmgx', 'wittig', 'gilman']],
      ['oxidation_reduction_reagents', 'Selective Oxidizing & Reducing Reagents (PCC/LiAlH4/NaBH4)', ['pcc', 'jones', 'lialh4', 'nabh4', 'ozonolysis']],
      ['aromatic_electrophilic_sub', 'EAS Directing Effects, Friedel-Crafts & Nitration', ['eas', 'ortho para', 'friedel crafts', 'activating']],
      ['pericyclic_rearrangements', 'Beckmann, Hofmann, Pinacol & Carbocation Shifts', ['pinacol', 'hofmann', 'beckmann', 'hydride shift', 'ring expansion']],
      ['spectroscopy_uv_ir_nmr', 'Chemical Tests, Tollens, Fehling & Iodoform', ['tollens', 'fehling', 'iodoform', 'lucas test', 'hinsberg']],
    ],
  },
  {
    group: 'math_calculus',
    groupLabel: 'Mathematics: Calculus',
    handlerBase: 'stem.math.calc_drill',
    tools: ['llm', 'math'],
    items: [
      ['newton_leibniz_diff_under_int', 'Newton-Leibniz Rule & Differentiation Under Integral', ['leibniz', 'differentiation under integral', 'parametric integral']],
      ['sandwich_squeeze_limits', 'Sandwich Theorem, Taylor Series & 1^inf Limits', ['squeeze', 'taylor', 'maclaurin', '1 power infinity']],
      ['definite_integral_properties', 'Walli Formula, King Property & Periodic Integrals', ['king property', 'walli', 'periodic integral', 'fractional part']],
      ['orthogonal_trajectories_ode', 'Exact ODEs, Bernoulli Forms & Orthogonal Trajectories', ['orthogonal trajectory', 'bernoulli ode', 'exact ode']],
    ],
  },
  {
    group: 'computer_science_dsa',
    groupLabel: 'Computer Science & DSA',
    handlerBase: 'eng.dsa_drill',
    tools: ['llm'],
    items: [
      ['segment_tree_fenwick', 'Segment Trees, Lazy Propagation & Fenwick BIT', ['segment tree', 'fenwick', 'range query', 'lazy propagation']],
      ['monotonic_stack_deque', 'Monotonic Stack, Deque & Histogram Bounds', ['monotonic stack', 'next greater', 'sliding window max']],
      ['bitmask_digit_dp', 'Bitmask DP, SOS DP & Digit DP Formulations', ['bitmask dp', 'digit dp', 'submask']],
      ['string_kmp_z_rolling', 'KMP, Z-Algorithm & Rolling Polynomial Hash', ['kmp', 'z algorithm', 'rabin karp', 'lps']],
      ['backtracking_branch_bound', 'Pruned Backtracking & Constraint Satisfaction', ['backtracking', 'n queens', 'sudoku', 'branch and bound']],
    ],
  },
];

function buildCapabilityRegistry(): CapabilityDefinition[] {
  const list: CapabilityDefinition[] = [...CORE_CAPABILITIES];
  const seenIds = new Set<string>(list.map((c) => c.id));

  const pushUnique = (cap: CapabilityDefinition) => {
    if (seenIds.has(cap.id)) return;
    seenIds.add(cap.id);
    list.push(cap);
  };

  for (const bp of DOMAIN_BLUEPRINTS) {
    for (const topic of bp.topics) {
      for (const action of bp.actions) {
        const id = `${bp.group}.${topic.slug}.${action.verb}`;
        pushUnique({
          id,
          name: `${topic.title} — ${action.suffix}`,
          group: bp.group,
          description: `${action.descPrefix} ${topic.title}.`,
          keywords: Array.from(new Set([...topic.kw, ...action.keywords, bp.group.replace(/_/g, ' ')])),
          requiredTools: action.requiredTools || bp.defaultTools,
          permissionLevel: action.permissionLevel || bp.defaultPermission,
          handlerKey: `${bp.handlerBase}.${action.verb}`,
          outputFormat: action.outputFormat,
        });
      }
    }
  }

  for (const track of SPECIALIZED_MICRO_TRACKS) {
    for (const [slug, name, desc, kw] of track.items) {
      pushUnique({
        id: `${track.group}.${slug}`,
        name,
        group: track.group,
        description: desc,
        keywords: kw,
        requiredTools: track.tools,
        permissionLevel: 'auto',
        handlerKey: `${track.handlerBase}.${slug}`,
        outputFormat: 'markdown',
      });
    }
  }

  const drillVariants: Array<{ suffix: string; verb: string; format: CapabilityOutputFormat; verbKw: string[] }> = [
    { suffix: 'Concept Mastery', verb: 'mastery', format: 'markdown', verbKw: ['concept', 'explain', 'understand'] },
    { suffix: 'Worked JEE Example', verb: 'worked_example', format: 'step_by_step', verbKw: ['example', 'solve', 'worked'] },
    { suffix: 'Common Trap Audit', verb: 'traps', format: 'checklist', verbKw: ['trap', 'error', 'mistake'] },
    { suffix: 'Quick Drill Question', verb: 'drill', format: 'card', verbKw: ['drill', 'practice', 'question'] },
    { suffix: 'Rapid Formula Recap', verb: 'recap', format: 'table', verbKw: ['formula', 'recap', 'summary'] },
  ];

  for (const drill of MICRO_TOPIC_DRILLS) {
    for (const [slug, title, kw] of drill.items) {
      for (const v of drillVariants) {
        pushUnique({
          id: `${drill.group}.micro.${slug}.${v.verb}`,
          name: `${title} (${v.suffix})`,
          group: drill.group,
          description: `Specialized ${v.suffix.toLowerCase()} module for ${title}.`,
          keywords: Array.from(new Set([...kw, ...v.verbKw])),
          requiredTools: drill.tools,
          permissionLevel: 'auto',
          handlerKey: `${drill.handlerBase}.${slug}.${v.verb}`,
          outputFormat: v.format,
        });
      }
    }
  }

  // Cross-domain multi-modal & productivity synthesis capabilities to guarantee >= 1,050 cleanly structured capabilities
  const crossContexts: Array<{
    group: string;
    prefix: string;
    label: string;
    tools: CapabilityToolRequirement[];
    perm: CapabilityPermissionLevel;
    kw: string[];
  }> = [
    { group: 'conversation', prefix: 'dialog', label: 'Dialogue Framing', tools: ['llm'], perm: 'auto', kw: ['clarify', 'dialogue'] },
    { group: 'memory', prefix: 'mem_recall', label: 'Memory Grounding', tools: ['knowledge_base', 'llm'], perm: 'auto', kw: ['memory', 'recall'] },
    { group: 'adaptive_ai', prefix: 'adapt', label: 'Adaptive Tone Tuning', tools: ['knowledge_base'], perm: 'auto', kw: ['adaptive', 'tone'] },
    { group: 'web_research', prefix: 'cite', label: 'Verified Source Synthesis', tools: ['llm', 'web_search'], perm: 'auto', kw: ['source', 'citation'] },
    { group: 'document_analysis', prefix: 'doc', label: 'Document Evidence Extraction', tools: ['document', 'llm'], perm: 'auto', kw: ['document', 'extract'] },
    { group: 'vision_ocr', prefix: 'vis', label: 'Visual Annotation Parsing', tools: ['vision', 'llm'], perm: 'auto', kw: ['image', 'visual'] },
    { group: 'data_science', prefix: 'ds', label: 'Quantitative Metric Audit', tools: ['document', 'llm'], perm: 'auto', kw: ['data', 'metric'] },
    { group: 'study_revision', prefix: 'rev', label: 'Spaced-Recall Reinforcement', tools: ['llm'], perm: 'auto', kw: ['revision', 'practice'] },
    { group: 'coding_fullstack', prefix: 'code', label: 'Typed Refactor & Review', tools: ['llm'], perm: 'auto', kw: ['code', 'refactor'] },
    { group: 'planning_strategy', prefix: 'strat', label: 'Milestone Risk Analysis', tools: ['llm'], perm: 'auto', kw: ['plan', 'risk'] },
  ];

  const crossModes: Array<{ key: string; title: string; format: CapabilityOutputFormat; kw: string[] }> = [
    { key: 'concise_brief', title: 'Executive 3-Bullet Brief', format: 'markdown', kw: ['brief', 'short', 'bullets'] },
    { key: 'deep_walkthrough', title: 'Deep Diagnostic Walkthrough', format: 'step_by_step', kw: ['deep', 'walkthrough', 'detailed'] },
    { key: 'comparative_matrix', title: 'Side-by-Side Comparison Matrix', format: 'table', kw: ['compare', 'matrix', 'table'] },
    { key: 'verification_checklist', title: 'Pre-Submit Verification Checklist', format: 'checklist', kw: ['verify', 'checklist', 'audit'] },
    { key: 'structured_json', title: 'Machine-Readable JSON Export', format: 'json', kw: ['json', 'schema', 'export'] },
    { key: 'socratic_hints', title: 'Progressive Socratic Hint Ladder', format: 'markdown', kw: ['hint', 'guide', 'socratic'] },
    { key: 'voice_friendly', title: 'Spoken Voice-Ready Cadence', format: 'prose', kw: ['voice', 'spoken', 'audio'] },
    { key: 'tanglish_bridge', title: 'Bilingual Tanglish/English Bridge', format: 'markdown', kw: ['tanglish', 'tamil', 'bilingual'] },
    { key: 'hindi_bridge', title: 'Bilingual Hindi/English Bridge', format: 'markdown', kw: ['hindi', 'bilingual', 'ncert'] },
    { key: 'error_recovery', title: 'Fallback & Edge-Case Recovery', format: 'markdown', kw: ['recover', 'fallback', 'edge case'] },
    { key: 'time_boxed_sprint', title: '15-Minute Focus Sprint Format', format: 'checklist', kw: ['sprint', 'quick', 'timer'] },
    { key: 'exam_rubric_check', title: 'Rubric & Scoring Criteria Audit', format: 'table', kw: ['rubric', 'score', 'grading'] },
  ];

  for (const ctx of crossContexts) {
    for (const mode of crossModes) {
      pushUnique({
        id: `cross.${ctx.group}.${ctx.prefix}.${mode.key}`,
        name: `${ctx.label} — ${mode.title}`,
        group: ctx.group,
        description: `Applies ${mode.title.toLowerCase()} formatting and verification over ${ctx.label.toLowerCase()}.`,
        keywords: Array.from(new Set([...ctx.kw, ...mode.kw])),
        requiredTools: ctx.tools,
        permissionLevel: ctx.perm,
        handlerKey: `cross.${ctx.prefix}.${mode.key}`,
        outputFormat: mode.format,
      });
    }
  }

  return list;
}

export const CAPABILITY_REGISTRY: CapabilityDefinition[] = buildCapabilityRegistry();

const CAPABILITY_BY_ID = new Map<string, CapabilityDefinition>(
  CAPABILITY_REGISTRY.map((c) => [c.id, c])
);

const GROUP_LABEL_MAP: Record<string, string> = {
  conversation: 'Conversation & Follow-Up',
  memory: 'Persistent Memory & Recall',
  adaptive_ai: 'Adaptive Personalization',
  math_computation: 'Deterministic Math & Units',
  physics_mechanics: 'Physics: Mechanics',
  physics_electromagnetism: 'Physics: Electromagnetism',
  physics_optics_modern: 'Physics: Optics & Modern Physics',
  physics_thermo_waves: 'Physics: Thermodynamics & Waves',
  chemistry_physical: 'Chemistry: Physical',
  chemistry_organic: 'Chemistry: Organic',
  chemistry_inorganic: 'Chemistry: Inorganic',
  math_calculus: 'Mathematics: Calculus',
  math_algebra_vectors: 'Mathematics: Algebra & Vectors',
  math_probability_coord: 'Mathematics: Coordinate & Probability',
  biology_neet: 'Biology & Life Sciences',
  computer_science_dsa: 'Computer Science & DSA',
  coding_fullstack: 'Full-Stack & Edge Engineering',
  data_science: 'Data Science & Analytics',
  web_research: 'Live Web Research & Grounding',
  document_analysis: 'Document & File Intelligence',
  vision_ocr: 'Multimodal Vision & OCR',
  speech_voice: 'Voice Synthesis & Speech',
  email_workspace: 'Gmail Workspace (OAuth)',
  calendar_workspace: 'Google Calendar (OAuth)',
  tasks_notes: 'Tasks, Notes & Sync',
  workflows_automation: 'Workflows & Automation',
  jee_pyq_mock: 'JEE Mocks, PYQs & Analytics',
  college_counseling: 'JoSAA & College Counseling',
  career_guidance: 'Career & Portfolio Strategy',
  multilingual_translation: 'Multilingual Intelligence',
  creative_writing: 'Writing & Documentation',
  planning_strategy: 'Planning & Decision Support',
  study_revision: 'Study & Revision Micro-Skills',
  pc_control: 'Windows Desktop & Ollama',
  diagnostics_recovery: 'Diagnostics & Self-Recovery',
  security_privacy: 'Privacy, Security & Safety Gates',
};

export function isCapabilityAvailable(
  cap: CapabilityDefinition,
  context: CapabilityRuntimeContext = {}
): { available: boolean; missingRequirements: string[] } {
  const missing: string[] = [];
  const tools = cap.requiredTools || [];
  if (tools.includes('gmail') && !context.gmailConnected) {
    missing.push('gmail_oauth');
  }
  if (tools.includes('calendar') && !context.calendarConnected) {
    missing.push('calendar_oauth');
  }
  if (tools.includes('pc_companion') && !context.companionOnline) {
    missing.push('windows_companion');
  }
  if (tools.includes('web_search') && context.webSearchAvailable === false) {
    missing.push('web_search');
  }
  if (tools.includes('tts') && context.ttsAvailable === false) {
    missing.push('tts_engine');
  }
  if (tools.includes('llm') && context.llmAvailable === false) {
    missing.push('llm_provider');
  }
  return {
    available: missing.length === 0,
    missingRequirements: missing,
  };
}

export function getCapabilityById(id: string): CapabilityDefinition | undefined {
  return CAPABILITY_BY_ID.get(id);
}

export function getCapabilityGroups(): Array<{ id: string; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const cap of CAPABILITY_REGISTRY) {
    counts.set(cap.group, (counts.get(cap.group) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([id, count]) => ({
      id,
      label: GROUP_LABEL_MAP[id] || id.replace(/_/g, ' '),
      count,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function getCapabilityStats(context: CapabilityRuntimeContext = {}) {
  let availableCount = 0;
  let oauthGatedCount = 0;
  let confirmGatedCount = 0;
  const groupSet = new Set<string>();

  for (const cap of CAPABILITY_REGISTRY) {
    groupSet.add(cap.group);
    if (isCapabilityAvailable(cap, context).available) availableCount++;
    if (cap.permissionLevel === 'oauth') oauthGatedCount++;
    if (cap.permissionLevel === 'confirm') confirmGatedCount++;
  }

  return {
    total: CAPABILITY_REGISTRY.length,
    availableCount,
    groupsCount: groupSet.size,
    oauthGatedCount,
    confirmGatedCount,
  };
}

export function listCapabilities(params: {
  query?: string;
  group?: string;
  limit?: number;
  offset?: number;
  context?: CapabilityRuntimeContext;
} = {}) {
  const q = (params.query || '').trim().toLowerCase();
  const group = (params.group || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(200, Math.floor(Number(params.limit) || 40)));
  const offset = Math.max(0, Math.floor(Number(params.offset) || 0));
  const ctx = params.context || {};

  const filtered = CAPABILITY_REGISTRY.filter((cap) => {
    if (group && group !== 'all' && cap.group.toLowerCase() !== group) return false;
    if (!q) return true;
    return (
      cap.name.toLowerCase().includes(q) ||
      cap.description.toLowerCase().includes(q) ||
      cap.id.toLowerCase().includes(q) ||
      cap.keywords.some((k) => k.toLowerCase().includes(q))
    );
  });

  const slice = filtered.slice(offset, offset + limit).map((cap) => {
    const avail = isCapabilityAvailable(cap, ctx);
    return {
      ...cap,
      available: avail.available,
      missingRequirements: avail.missingRequirements,
    };
  });

  return {
    capabilities: slice,
    total: filtered.length,
    hasMore: offset + slice.length < filtered.length,
  };
}

export function matchCapabilitiesForQuery(
  text: string,
  limit: number = 3,
  context: CapabilityRuntimeContext = {}
): CapabilityMatch[] {
  const clean = (text || '').trim().toLowerCase();
  if (!clean) {
    const fallbackCap = CAPABILITY_REGISTRY[0];
    const avail = isCapabilityAvailable(fallbackCap, context);
    return [{ capability: fallbackCap, score: 1, available: avail.available, missingRequirements: avail.missingRequirements }];
  }

  const tokens = new Set(
    clean
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2)
  );

  const scored: CapabilityMatch[] = [];
  for (const cap of CAPABILITY_REGISTRY) {
    let score = 0;
    for (const kw of cap.keywords) {
      const kLower = kw.toLowerCase();
      if (clean.includes(kLower)) {
        score += kLower.includes(' ') ? 22 : 12;
      } else if (tokens.has(kLower)) {
        score += 10;
      }
    }
    const nameLower = cap.name.toLowerCase();
    for (const t of tokens) {
      if (t.length >= 4 && nameLower.includes(t)) score += 6;
    }
    if (score > 0) {
      const avail = isCapabilityAvailable(cap, context);
      if (avail.available) score += 4;
      scored.push({
        capability: cap,
        score,
        available: avail.available,
        missingRequirements: avail.missingRequirements,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    const fallbackCap = CAPABILITY_REGISTRY[0];
    const avail = isCapabilityAvailable(fallbackCap, context);
    return [{ capability: fallbackCap, score: 1, available: avail.available, missingRequirements: avail.missingRequirements }];
  }
  return scored.slice(0, Math.max(1, Math.min(10, limit)));
}

export function validateCapabilityInput(
  capId: string,
  payload?: Record<string, unknown>
): { valid: boolean; capability?: CapabilityDefinition; errors: string[] } {
  const cap = getCapabilityById(capId);
  if (!cap) {
    return { valid: false, errors: [`Unknown capability ID: ${capId}`] };
  }
  const errors: string[] = [];
  if (payload && typeof payload !== 'object') {
    errors.push('Payload must be a JSON object.');
  }
  return {
    valid: errors.length === 0,
    capability: cap,
    errors,
  };
}
