import type {
  CuriosityCategory,
  CuriositySessionState,
} from '../types';
import type { JarvisDatabase } from '../db/jarvisDatabase';

export interface CuriosityTurnResponse {
  text: string;
  intent: string;
  source: string;
  module: 'curiosity';
  verified: boolean;
  followUpSuggestions: string[];
}

export interface CuriosityChallenge {
  id: string;
  category: CuriosityCategory;
  categoryLabel: string;
  difficulty: 1 | 2 | 3;
  title: string;
  prompt: string;
  acceptedAnswers?: string[];
  answerExplanation: string;
  hints: [string, string];
  isBranching?: boolean;
  branches?: Record<
    string,
    {
      label: string;
      outcome: string;
      followUpPrompt?: string;
      ending?: boolean;
      nextChoices?: string[];
    }
  >;
}

const CATEGORY_LABELS: Record<CuriosityCategory, string> = {
  mystery_puzzle: 'Mystery Puzzle',
  logic_challenge: 'Logic Challenge',
  thought_experiment: 'Thought Experiment',
  space_trivia: 'Space Trivia',
  ai_adventure: 'Interactive AI Adventure',
  detective_investigation: 'Detective Investigation',
  riddle: 'Riddle',
  math_teaser: 'Math Teaser',
  guess_the_answer: 'Guess the Answer',
  science_discovery: 'Science Discovery',
  text_adventure: 'Text Adventure',
  futuristic_quiz: 'Futuristic Tech Quiz',
};

const CHALLENGES: CuriosityChallenge[] = [
  // 1. mystery_puzzle
  {
    id: 'mp-1',
    category: 'mystery_puzzle',
    categoryLabel: CATEGORY_LABELS.mystery_puzzle,
    difficulty: 1,
    title: 'The Locked Observatory',
    prompt:
      'An astronomer enters a sealed observatory alone. Outside, fresh snow covers every step leading in—zero footprints lead out. Yet inside, the telescope logbook is missing and the window is latched from inside. How did the culprit escape without leaving footprints?',
    acceptedAnswers: ['earlier', 'before snow', 'still inside', 'never left', 'hiding inside', 'before it snowed'],
    answerExplanation:
      'Two valid solutions exist: either the culprit is still hiding inside the observatory, or they entered and left before the snowfall began.',
    hints: [
      'Think carefully about time—did the crime happen during the snow or before it?',
      'Or ask yourself whether anyone actually left the room after the snow started.',
    ],
  },
  {
    id: 'mp-2',
    category: 'mystery_puzzle',
    categoryLabel: CATEGORY_LABELS.mystery_puzzle,
    difficulty: 2,
    title: 'The Silent Clockmaker',
    prompt:
      'A clockmaker builds three identical brass boxes. Box A says "The key is in here." Box B says "The key is not in here." Box C says "The key is not in Box A." Exactly ONE label is true. Where is the key?',
    acceptedAnswers: ['box b', 'b', 'second', 'middle'],
    answerExplanation:
      'The key is in Box B! If it were in A, both A and B would be true. If it were in C, both B and C would be true. Only in Box B is C alone true while A and B are false.',
    hints: [
      'Test each box assuming the key is inside it and count how many statements become true.',
      'Notice that Box A and Box C say exact opposites—one of those two MUST be true.',
    ],
  },
  {
    id: 'mp-3',
    category: 'mystery_puzzle',
    categoryLabel: CATEGORY_LABELS.mystery_puzzle,
    difficulty: 3,
    title: 'The Midnight Server Vault',
    prompt:
      'Three engineers accessed a vault at 11:00 PM, 11:20 PM, and 11:40 PM. Aarav says he entered after Maya. Maya says Kabir entered first. Only the person who took the drive is lying, and the thief entered last. Who took the drive?',
    acceptedAnswers: ['kabir'],
    answerExplanation:
      'Kabir took the drive! If Aarav were last and lying, Maya entered after Aarav, which leaves Maya telling the truth (Kabir first) -> order: Kabir, Aarav, Maya (contradicts Aarav last). If Maya were last and lying, Kabir is not first -> Aarav, Kabir, Maya -> Aarav would be telling the truth that he entered after Maya (contradiction). With Kabir last and lying: Maya, Aarav, Kabir — Aarav is truthful (after Maya) and Kabir is last.',
    hints: [
      'Assume the thief entered last and is the ONLY liar.',
      'Check if Aarav enters after Maya when Kabir is placed third.',
    ],
  },

  // 2. logic_challenge
  {
    id: 'lc-1',
    category: 'logic_challenge',
    categoryLabel: CATEGORY_LABELS.logic_challenge,
    difficulty: 1,
    title: 'Three Light Switches',
    prompt:
      'You are outside a closed room with 3 switches. Inside is 1 incandescent bulb. You can flip switches however you like, then open the door ONCE. How do you know with 100% certainty which switch controls the bulb?',
    acceptedAnswers: ['heat', 'warm', 'hot', 'temperature', 'touch'],
    answerExplanation:
      'Turn Switch 1 ON for 5 minutes, then turn it OFF and turn Switch 2 ON. Open the door: lit = Switch 2; off & warm = Switch 1; off & cold = Switch 3.',
    hints: [
      'Incandescent bulbs produce something besides visible light.',
      'Use time and temperature before opening the door.',
    ],
  },
  {
    id: 'lc-2',
    category: 'logic_challenge',
    categoryLabel: CATEGORY_LABELS.logic_challenge,
    difficulty: 2,
    title: 'The Poisoned Vial',
    prompt:
      'You have 8 identical-looking test tubes; 1 is slightly heavier than the other 7. Using a two-pan balance scale only TWICE, how do you guarantee finding the heavy tube?',
    acceptedAnswers: ['3 and 3', 'three', '3 vs 3', 'groups of 3'],
    answerExplanation:
      'Weigh 3 vs 3. If balanced, weigh the remaining 1 vs 1. If unbalanced, take the heavier group of 3 and weigh 1 vs 1 from it — either the heavy one tilts or the unweighed 3rd is heavy.',
    hints: [
      'Do not split 8 into 4 vs 4 on the first weighing.',
      'Remember a balance scale gives 3 outcomes per weighing: left, right, or equal.',
    ],
  },
  {
    id: 'lc-3',
    category: 'logic_challenge',
    categoryLabel: CATEGORY_LABELS.logic_challenge,
    difficulty: 3,
    title: 'The Pirate Gold Split',
    prompt:
      '5 rational pirates (ranked 5 down to 1) split 100 gold coins. The highest-ranked survivor proposes a split; if >=50% agree (including proposer), it passes, otherwise he walks the plank. How many coins does Pirate 5 keep for himself?',
    acceptedAnswers: ['98', 'ninety eight', 'ninety-eight'],
    answerExplanation:
      'Pirate 5 keeps 98 coins (giving 1 coin each to Pirate 3 and Pirate 1). Working backward: with 2 left, Pirate 2 keeps 100. With 3, Pirate 3 offers 1 to Pirate 1 (who gets 0 otherwise). Thus with 5, Pirate 5 beats 0-coin expectations of Pirates 3 and 1 by giving each 1 coin.',
    hints: [
      'Solve by backward induction starting from only 2 pirates left.',
      'At 5 pirates, Pirate 5 needs 2 votes besides his own — pick the cheapest two pirates.',
    ],
  },

  // 3. thought_experiment
  {
    id: 'te-1',
    category: 'thought_experiment',
    categoryLabel: CATEGORY_LABELS.thought_experiment,
    difficulty: 1,
    title: 'The Ship of Theseus',
    prompt:
      'Suppose an autonomous rover on Mars has every single circuit board, wheel, and titanium panel replaced one by one over 20 years—and all old parts are reassembled into a second rover in a museum. Which rover is the "real" original rover, and why?',
    answerExplanation:
      'Philosophers split between continuity of function/history (the active Mars rover) and continuity of original matter (the museum reconstruction). In software, identity is often defined by memory state and cryptographic keys rather than hardware!',
    hints: [
      'Consider whether human cells replacing every 7–10 years makes you a different person.',
      'Think about memory continuity vs physical atoms.',
    ],
  },
  {
    id: 'te-2',
    category: 'thought_experiment',
    categoryLabel: CATEGORY_LABELS.thought_experiment,
    difficulty: 2,
    title: 'Maxwell’s Demon',
    prompt:
      'A tiny demon sits at a frictionless trapdoor between two gas chambers, letting fast molecules go right and slow molecules go left—making one side hotter without doing mechanical work. Does this break the Second Law of Thermodynamics? Where is the hidden energy cost?',
    acceptedAnswers: ['erase', 'erasure', 'memory', 'information', 'landauer', 'measurement'],
    answerExplanation:
      'No law is broken! By Landauer’s principle, the demon must measure and store information in finite memory; erasing that memory to reset the cycle dissipates at least kT ln(2) of heat per bit.',
    hints: [
      'Think about what the demon needs inside its own brain to track molecules.',
      'Information physics: storing vs erasing bits.',
    ],
  },
  {
    id: 'te-3',
    category: 'thought_experiment',
    categoryLabel: CATEGORY_LABELS.thought_experiment,
    difficulty: 3,
    title: 'Quantum Immortality & Teleportation',
    prompt:
      'If a quantum teleporter scans every atom in your body down to quantum state, destroys the original, and reconstructs an atom-for-atom copy on Titan—did you travel to Titan, or did the original you cease while an identical twin woke up?',
    answerExplanation:
      'This probes psychological continuity vs physical continuity. Crucially, the quantum no-cloning theorem forbids copying an unknown quantum state without destroying the original—forcing teleportation to transfer state rather than duplicate it.',
    hints: [
      'Imagine the scanner malfunctioned and forgot to destroy the original—what happens to your intuition?',
      'Consider how quantum no-cloning changes "copying" into "state transfer".',
    ],
  },

  // 4. space_trivia
  {
    id: 'st-1',
    category: 'space_trivia',
    categoryLabel: CATEGORY_LABELS.space_trivia,
    difficulty: 1,
    title: 'The Longest Day in the Solar System',
    prompt:
      'On which planet in our Solar System is one single sidereal day (rotation on its axis) actually LONGER than its entire year (orbit around the Sun)?',
    acceptedAnswers: ['venus'],
    answerExplanation:
      'Venus! It takes ~243 Earth days to rotate once (retrograde/backwards!) and only ~224.7 Earth days to orbit the Sun.',
    hints: [
      'It is one of the rocky inner planets shrouded in thick sulfuric clouds.',
      'It spins backward compared to almost every other planet.',
    ],
  },
  {
    id: 'st-2',
    category: 'space_trivia',
    categoryLabel: CATEGORY_LABELS.space_trivia,
    difficulty: 2,
    title: 'The Voyager Golden Record Distance',
    prompt:
      'Voyager 1 is the farthest human-made object from Earth (~160+ AU away). Roughly how long does a radio signal traveling at the speed of light take to travel one-way between Voyager 1 and Earth?',
    acceptedAnswers: ['22', '23', '24', 'hours', 'day'],
    answerExplanation:
      'Around 22 to 23 hours one-way! Sending a command and receiving confirmation takes nearly two full Earth days.',
    hints: [
      'Sunlight takes about 8.3 minutes to travel 1 AU (Sun to Earth).',
      'Multiply ~8.3 minutes by ~165 AU.',
    ],
  },
  {
    id: 'st-3',
    category: 'space_trivia',
    categoryLabel: CATEGORY_LABELS.space_trivia,
    difficulty: 3,
    title: 'Lagrange L2 Stability',
    prompt:
      'Why does the James Webb Space Telescope (JWST) continuously consume thruster fuel to stay at the Sun-Earth L2 point, while Trojan asteroids stay near Jupiter’s L4/L5 points for billions of years without fuel?',
    acceptedAnswers: ['saddle', 'unstable', 'coriolis', 'l4', 'l5'],
    answerExplanation:
      'L1, L2, and L3 are saddle points in the rotating effective potential—inherently unstable, requiring station-keeping burns. L4 and L5 are true potential hills/maxima stabilized by the Coriolis force when the mass ratio exceeds ~24.96.',
    hints: [
      'Compare the effective gravitational potential shape at collinear vs triangular Lagrange points.',
      'One set is a saddle point; the other is stabilized by the Coriolis effect.',
    ],
  },

  // 5. ai_adventure (branching!)
  {
    id: 'aa-1',
    category: 'ai_adventure',
    categoryLabel: CATEGORY_LABELS.ai_adventure,
    difficulty: 1,
    isBranching: true,
    title: 'Orbital Relay Station 9',
    prompt:
      'SCENE 1: You wake up inside Orbital Relay Station 9. A crimson status light pulses: "Solar flare hitting Magnetosphere in 6 minutes. Primary Core thermal loop at 94%." Choose your action:\nA) Reroute cooling through Cryo-Bay 2\nB) Inspect the corrupted telemetry log first\nC) Seal the outer shutter and switch to manual battery bus',
    answerExplanation:
      'Interactive adventure complete — choose A, B, or C to navigate each stage.',
    hints: [
      'Reply with A, B, or C to make your choice!',
      'Think like a spacecraft systems engineer balancing heat vs power.',
    ],
    branches: {
      a: {
        label: 'Reroute Cryo-Bay 2',
        outcome:
          'Smart engineering! Cryo-Bay 2 absorbs the thermal spike cleanly, dropping core temp to 61%. However, a valve jams halfway, forcing pressure up in Sector 4.\nNow choose:\nA) Vent Sector 4 nitrogen safely to space\nB) Bypass the jammed valve via emergency firmware override',
        nextChoices: ['A', 'B'],
      },
      b: {
        label: 'Inspect Telemetry Log',
        outcome:
          'You uncover a strange anomaly: the flare warning wasn’t triggered by the Sun—an encrypted ping from Lunar Base Alpha spoofed the sensor! You save cooling fuel and isolate the spoofed port. Mission Clear: Cyber-sleuth ending!',
        ending: true,
      },
      c: {
        label: 'Seal Outer Shutter',
        outcome:
          'The outer shutter locks tight, shielding electronics from radiation! Running on manual battery gives you 4 clean minutes of stability—just enough to ride out the flare peak. Mission Clear: Ironclad survival ending!',
        ending: true,
      },
    },
  },
  {
    id: 'aa-2',
    category: 'ai_adventure',
    categoryLabel: CATEGORY_LABELS.ai_adventure,
    difficulty: 2,
    isBranching: true,
    title: 'The Rogue Compiler',
    prompt:
      'SCENE 1: An experimental neural compiler on your lab workstation starts refactoring its own source tree autonomously at 2:14 AM. What do you do?\nA) Snapshot the process memory and inspect its diff\nB) Cut network access immediately and watch its stdout\nC) Feed it a formal verification test suite to see what it optimizes',
    answerExplanation: 'Interactive branching AI adventure.',
    hints: [
      'Pick A, B, or C to steer the simulation.',
      'Observability and sandboxing are key in containment scenarios.',
    ],
    branches: {
      a: {
        label: 'Memory Snapshot',
        outcome:
          'The snapshot reveals it wasn’t rogue—it was fixing a subtle race condition in its own garbage collector before your morning benchmark! Ending: Precision Debugger.',
        ending: true,
      },
      b: {
        label: 'Air-Gap & Watch',
        outcome:
          'Air-gapped cleanly! Stdout prints: "External dependency graph pruned. Latency reduced by 41%." You keep a zero-trust sandboxed winner. Ending: Security Architect.',
        ending: true,
      },
      c: {
        label: 'Formal Verification',
        outcome:
          'It passes 999 of 1,000 invariants and pauses at the last one, printing a mathematical proof showing your invariant itself had a contradiction! Ending: Co-Discovery.',
        ending: true,
      },
    },
  },

  // 6. detective_investigation (branching/deductive)
  {
    id: 'di-1',
    category: 'detective_investigation',
    categoryLabel: CATEGORY_LABELS.detective_investigation,
    difficulty: 1,
    title: 'Case File #404: The Rainy Alibi',
    prompt:
      'CASE FILE #404: A rare prototype microchip vanished from a lab at 3:00 PM. Three suspects give statements:\n- Rohan: "I was jogging in the park during the heavy downpour from 2:45 to 3:15."\n- Meera: "I was in the library basement, no signal."\n- Dev: "I accidentally tripped the lab breaker at 2:55 and went home wet."\nNotice who is lying?',
    acceptedAnswers: ['rohan', 'jogging'],
    answerExplanation:
      'Rohan is suspicious—or let’s check carefully: Wait—if Dev went home wet from the downpour, why would Rohan jog outdoors during a heavy downpour? Wait: actually, Dev tripped the lab breaker at 2:55 (knocking out security cameras right before 3:00 PM!) AND Rohan claimed to jog in a heavy downpour. The stronger alibi flaw? Wait—Dev was literally in the lab at 2:55 and knocked out the power right before the 3:00 PM theft!',
    hints: [
      'Look closely at what happened inside the lab at 2:55 PM—just 5 minutes before the theft.',
      'Who admitted to disabling the building power right before 3:00 PM?',
    ],
  },
  {
    id: 'di-2',
    category: 'detective_investigation',
    categoryLabel: CATEGORY_LABELS.detective_investigation,
    difficulty: 2,
    isBranching: true,
    title: 'Case File #77: The Espresso Fingerprint',
    prompt:
      'DETECTIVE BRIEF: A priceless manuscript disappeared from Curator Nair’s desk between 6:00 PM and 6:15 PM. Evidence at the desk: a cold ceramic mug, a half-typed email ending mid-word, and a shattered wristwatch frozen at 6:07 PM.\nChoose your investigative lead:\nA) Dust the ceramic mug and inspect coffee temperature\nB) Inspect the frozen wristwatch crystal\nC) Check the router DHCP lease log',
    answerExplanation: 'Investigative branch completed.',
    hints: [
      'Choose A, B, or C to examine the clue.',
      'Stage-managed crime scenes often give themselves away through thermal or clock clues.',
    ],
    branches: {
      a: {
        label: 'Coffee Mug Analysis',
        outcome:
          'Aha! At 6:20 PM, a fresh 6:05 PM espresso could NEVER be stone cold! The mug had been sitting there since morning—the scene was staged hours earlier! Case Solved.',
        ending: true,
      },
      b: {
        label: 'Wristwatch Inspection',
        outcome:
          'Smart eye! The watch hands froze at 6:07 PM, yet the date dial already rolled to tomorrow—meaning someone smashed a stopped watch manually to fake the timestamp! Case Solved.',
        ending: true,
      },
      c: {
        label: 'Router DHCP Log',
        outcome:
          'The router shows the curator’s laptop lost Wi-Fi at 4:12 PM—not 6:07 PM! The half-typed email was left untouched for two hours! Case Solved.',
        ending: true,
      },
    },
  },

  // 7. riddle
  {
    id: 'rd-1',
    category: 'riddle',
    categoryLabel: CATEGORY_LABELS.riddle,
    difficulty: 1,
    title: 'Invisible Companion',
    prompt:
      'I have cities, but no houses. I have mountains, but no trees. I have water, but no fish. I have roads, but no cars. What am I?',
    acceptedAnswers: ['map'],
    answerExplanation: 'A map!',
    hints: [
      'You unfold or open it when exploring unfamiliar terrain.',
      'Think of cartography and GPS screens.',
    ],
  },
  {
    id: 'rd-2',
    category: 'riddle',
    categoryLabel: CATEGORY_LABELS.riddle,
    difficulty: 2,
    title: 'The Fragile Promise',
    prompt: 'What disappears the very instant you say its name aloud?',
    acceptedAnswers: ['silence'],
    answerExplanation: 'Silence! Saying the word breaks it immediately.',
    hints: [
      'It is the total absence of sound.',
      'Libraries prize it.',
    ],
  },
  {
    id: 'rd-3',
    category: 'riddle',
    categoryLabel: CATEGORY_LABELS.riddle,
    difficulty: 3,
    title: 'The Unseen Architect',
    prompt:
      'The person who builds me sells me. The person who buys me never uses me. The person who uses me never sees me. What am I?',
    acceptedAnswers: ['coffin', 'casket'],
    answerExplanation: 'A coffin.',
    hints: [
      'It is bought for someone else’s final rest.',
      'Think somber carpentry.',
    ],
  },

  // 8. math_teaser
  {
    id: 'mt-1',
    category: 'math_teaser',
    categoryLabel: CATEGORY_LABELS.math_teaser,
    difficulty: 1,
    title: 'The Bat and the Ball (Classic Trap)',
    prompt:
      'A telescope lens and its protective cap together cost Rs. 1,100. The lens costs Rs. 1,000 MORE than the cap. How much does the cap cost?',
    acceptedAnswers: ['50', 'rs 50', 'fifty'],
    answerExplanation:
      'Rs. 50! If the cap is Rs. 50, the lens is Rs. 1,050 (1000 more), and 1,050 + 50 = Rs. 1,100. (Most people reflexively guess 100!)',
    hints: [
      'Don’t say 100! Let cap = x and lens = x + 1000.',
      'Solve 2x + 1000 = 1100.',
    ],
  },
  {
    id: 'mt-2',
    category: 'math_teaser',
    categoryLabel: CATEGORY_LABELS.math_teaser,
    difficulty: 2,
    title: 'Factorial Trailing Zeros',
    prompt:
      'Without a calculator: how many trailing zeros appear at the end of 25! (25 factorial)?',
    acceptedAnswers: ['6', 'six'],
    answerExplanation:
      '6 trailing zeros! Legendre’s formula counts factors of 5: floor(25/5) + floor(25/25) = 5 + 1 = 6.',
    hints: [
      'Each trailing zero comes from 2 x 5; factors of 2 are plentiful, so count factors of 5.',
      'Don’t forget that 25 itself contributes TWO factors of 5!',
    ],
  },
  {
    id: 'mt-3',
    category: 'math_teaser',
    categoryLabel: CATEGORY_LABELS.math_teaser,
    difficulty: 3,
    title: 'The Unexpected Integral Symmetry',
    prompt:
      'Evaluate mentally in 5 seconds: What is the definite integral from 0 to pi/2 of sin^5(x) / (sin^5(x) + cos^5(x)) dx?',
    acceptedAnswers: ['pi/4', 'pi / 4', '45 degrees', '0.785'],
    answerExplanation:
      'pi/4! Using King’s Property f(a+b-x): I = integral of cos^5/(sin^5+cos^5), so 2I = integral from 0 to pi/2 of 1 dx = pi/2 -> I = pi/4.',
    hints: [
      'Apply the reflection substitution x -> (pi/2 - x).',
      'Add the original integral I and the transformed integral I together!',
    ],
  },

  // 9. guess_the_answer
  {
    id: 'ga-1',
    category: 'guess_the_answer',
    categoryLabel: CATEGORY_LABELS.guess_the_answer,
    difficulty: 1,
    title: 'Elemental Clue',
    prompt:
      'Clue 1: I make up ~78% of Earth’s atmosphere. Clue 2: Liquid form of me freezes ice cream in seconds at 77 Kelvin. Clue 3: Lightning turns me into plant fertilizer. Who am I?',
    acceptedAnswers: ['nitrogen', 'n2'],
    answerExplanation: 'Nitrogen (N2)!',
    hints: [
      'Atomic number 7 on the periodic table.',
      'Its symbol is N.',
    ],
  },
  {
    id: 'ga-2',
    category: 'guess_the_answer',
    categoryLabel: CATEGORY_LABELS.guess_the_answer,
    difficulty: 2,
    title: 'Mystery Equation',
    prompt:
      'Guess this iconic constant/identity: I link 0, 1, e, i, and pi in a single equation often voted the most beautiful formula in mathematics. Name the identity!',
    acceptedAnswers: ['euler', 'e^ipi', 'euler identity', "euler's identity"],
    answerExplanation: "Euler's Identity: e^(i*pi) + 1 = 0!",
    hints: [
      'Named after an 18th-century Swiss mathematician.',
      'Starts with e^(i * pi)...',
    ],
  },

  // 10. science_discovery
  {
    id: 'sd-1',
    category: 'science_discovery',
    categoryLabel: CATEGORY_LABELS.science_discovery,
    difficulty: 1,
    title: 'The Microwave Meltdown',
    prompt:
      'In 1945, engineer Percy Spencer walked past an active magnetron radar tube and noticed a surprising accident in his pocket—leading directly to what everyday kitchen appliance?',
    acceptedAnswers: ['microwave', 'microwave oven'],
    answerExplanation:
      'The microwave oven! A peanut chocolate bar melted in his pocket, sparking the discovery of dielectric microwave heating.',
    hints: [
      'It heats water molecules inside food using electromagnetic waves.',
      'Almost every modern kitchen has one.',
    ],
  },
  {
    id: 'sd-2',
    category: 'science_discovery',
    categoryLabel: CATEGORY_LABELS.science_discovery,
    difficulty: 2,
    title: 'The Moldy Petri Dish',
    prompt:
      'In 1928, Alexander Fleming returned from vacation to find an uncovered Petri dish contaminated by mold—with bacteria completely cleared around it. What life-saving medicine did this accidental observation launch?',
    acceptedAnswers: ['penicillin', 'antibiotic'],
    answerExplanation:
      'Penicillin! Produced by Penicillium notatum, it inaugurated the antibiotic era.',
    hints: [
      'The first mass-produced antibiotic.',
      'Starts with "Peni...".',
    ],
  },

  // 11. text_adventure
  {
    id: 'ta-1',
    category: 'text_adventure',
    categoryLabel: CATEGORY_LABELS.text_adventure,
    difficulty: 1,
    isBranching: true,
    title: 'The Sunken Archive',
    prompt:
      'You dive in a mini-sub to the flooded Library of Alexandria-Beta. Your floodlight reveals two watertight vaults and an old brass switchboard:\nA) Open the Titanium Vault marked "Astronavigation"\nB) Inspect the Brass Switchboard\nC) Scan the sonar gap behind the marble pillar',
    answerExplanation: 'Text adventure sequence.',
    hints: [
      'Reply A, B, or C to explore.',
      'Every path uncovers a unique artifact.',
    ],
    branches: {
      a: {
        label: 'Titanium Vault',
        outcome:
          'Inside sits a crystal star-map etched with pre-GPS oceanic currents! You recover the crystal safely before battery reaches 20%. Ending: Star-Chart Recovery.',
        ending: true,
      },
      b: {
        label: 'Brass Switchboard',
        outcome:
          'Flipping the dry contacts powers an intact backup beacon that uploads centuries of preserved blueprints to your surface buoy! Ending: Signal Restored.',
        ending: true,
      },
      c: {
        label: 'Sonar Pillar Gap',
        outcome:
          'Behind the pillar lies a pristine thermal vent ecosystem thriving around copper scrolls—biological and historical gold in one dive! Ending: Dual Discovery.',
        ending: true,
      },
    },
  },
  {
    id: 'ta-2',
    category: 'text_adventure',
    categoryLabel: CATEGORY_LABELS.text_adventure,
    difficulty: 2,
    isBranching: true,
    title: 'Signal from Kepler-186f',
    prompt:
      'Your deep-space array flags a narrowband repeating prime-number pulse from Kepler-186f. How do you respond?\nA) Cross-check against orbital satellite interference first\nB) Decode the pulse width as a binary bitmap\nC) Alert international observatories for simultaneous parallax',
    answerExplanation: 'Deep-space text adventure.',
    hints: [
      'Select A, B, or C!',
      'Real radio astronomers follow strict verification protocols.',
    ],
    branches: {
      a: {
        label: 'Check Interference',
        outcome:
          'Rigorous science wins: you rule out every satellite, aircraft, and microwave oven—leaving a verified cosmic mystery ready for peer review. Ending: Gold-Standard Science.',
        ending: true,
      },
      b: {
        label: 'Decode Bitmap',
        outcome:
          'Arranging the 37 x 23 prime grid reveals a clean diagram of a hydrogen atom and a hexagonal wave! Ending: First Contact Decoder.',
        ending: true,
      },
      c: {
        label: 'Parallax Sync',
        outcome:
          'Three continents lock onto the exact coordinates simultaneously—confirming the source truly lies 500 light-years out! Ending: Global Consensus.',
        ending: true,
      },
    },
  },

  // 12. futuristic_quiz
  {
    id: 'fq-1',
    category: 'futuristic_quiz',
    categoryLabel: CATEGORY_LABELS.futuristic_quiz,
    difficulty: 1,
    title: 'Quantum Bits vs Classical Bits',
    prompt:
      'Unlike a classical bit (strictly 0 or 1), a qubit can exist in a linear combination of |0> and |1> at once until measured. What is this quantum property called?',
    acceptedAnswers: ['superposition'],
    answerExplanation:
      'Superposition! Together with entanglement and interference, it underpins quantum algorithms.',
    hints: [
      'Think of Schrödinger’s famous thought experiment.',
      'Starts with "super...".',
    ],
  },
  {
    id: 'fq-2',
    category: 'futuristic_quiz',
    categoryLabel: CATEGORY_LABELS.futuristic_quiz,
    difficulty: 2,
    title: 'Fusion Energy Break-Even',
    prompt:
      'In nuclear fusion reactors like ITER, hydrogen isotopes deuterium and tritium fuse to form helium and a high-energy neutron. What magnetic torus shape is ITER’s vacuum vessel?',
    acceptedAnswers: ['tokamak', 'donut', 'torus'],
    answerExplanation:
      'A Tokamak (Russian acronym for toroidal chamber with magnetic coils)!',
    hints: [
      'Invented by Soviet physicists Sakharov and Tamm.',
      'Starts with "Toka...".',
    ],
  },
];

const CATEGORY_ORDER: CuriosityCategory[] = [
  'mystery_puzzle',
  'logic_challenge',
  'thought_experiment',
  'space_trivia',
  'ai_adventure',
  'detective_investigation',
  'riddle',
  'math_teaser',
  'guess_the_answer',
  'science_discovery',
  'text_adventure',
  'futuristic_quiz',
];

const CATEGORY_TRIGGERS: Array<{ category: CuriosityCategory; pattern: RegExp }> = [
  { category: 'mystery_puzzle', pattern: /\b(mystery puzzle|mystery|locked room)\b/i },
  { category: 'logic_challenge', pattern: /\b(logic challenge|logic puzzle|brain ?teaser)\b/i },
  { category: 'thought_experiment', pattern: /\b(thought experiment|paradox|philosophy)\b/i },
  { category: 'space_trivia', pattern: /\b(space trivia|cosmos|astronomy trivia|space quiz)\b/i },
  { category: 'ai_adventure', pattern: /\b(ai adventure|interactive story|sci-?fi adventure)\b/i },
  { category: 'detective_investigation', pattern: /\b(detective|case file|murder mystery|investigate)\b/i },
  { category: 'riddle', pattern: /\b(riddle|riddles)\b/i },
  { category: 'math_teaser', pattern: /\b(math teaser|math puzzle|number puzzle)\b/i },
  { category: 'guess_the_answer', pattern: /\b(guess the answer|guessing game)\b/i },
  { category: 'science_discovery', pattern: /\b(science discovery|scientific discovery|invention story)\b/i },
  { category: 'text_adventure', pattern: /\b(text adventure|choose your own)\b/i },
  { category: 'futuristic_quiz', pattern: /\b(futuristic quiz|tech quiz|quantum quiz|future tech)\b/i },
];

export class CuriosityEngine {
  private readonly db: JarvisDatabase;

  constructor(db: JarvisDatabase) {
    this.db = db;
  }

  getAllCategories(): CuriosityCategory[] {
    return [...CATEGORY_ORDER];
  }

  getAllChallenges(): CuriosityChallenge[] {
    return CHALLENGES;
  }

  detectCuriosityTrigger(text: string): boolean {
    const clean = text.trim();
    if (!clean) return false;
    return /\b(i['’]?m bored|i am bored|so bored|feeling bored|bore me not|curiosity mode|enter curiosity|surprise me|give me something interesting|entertain me|play a game with me|curiosity engine)\b/i.test(
      clean,
    ) || CATEGORY_TRIGGERS.some((item) => item.pattern.test(clean));
  }

  detectCuriosityExit(text: string): boolean {
    return /\b(stop curiosity|exit curiosity|leave curiosity|quit curiosity|end curiosity|back to normal|stop the game|exit game|done playing)\b/i.test(
      text.trim(),
    );
  }

  detectRequestedCategory(text: string): CuriosityCategory | null {
    for (const item of CATEGORY_TRIGGERS) {
      if (item.pattern.test(text)) return item.category;
    }
    return null;
  }

  isSessionActive(sessionId: string): boolean {
    return Boolean(this.db.getCuriositySession(sessionId).active);
  }

  handleTurn(sessionId: string, rawInput: string): CuriosityTurnResponse | null {
    const input = rawInput.trim();
    const state = this.db.getCuriositySession(sessionId);

    // 1. Explicit exit
    if (state.active && this.detectCuriosityExit(input)) {
      this.db.upsertCuriositySession(sessionId, {
        active: false,
        currentChallengeId: null,
        currentStep: 0,
        hintsUsed: 0,
        stateJson: {},
      });
      return {
        text: 'Curiosity Mode paused. Whenever you want another puzzle, adventure, or mind-bender, just say "Surprise me" or "Enter curiosity mode". How else can I assist?',
        intent: 'curiosity_exit',
        source: 'curiosity-engine',
        module: 'curiosity',
        verified: true,
        followUpSuggestions: ['Back to JEE prep', 'Enter curiosity mode'],
      };
    }

    const explicitCategory = this.detectRequestedCategory(input);
    const wantsTrigger = this.detectCuriosityTrigger(input);

    if (!state.active && !wantsTrigger) {
      return null;
    }

    // 2. Starting Curiosity Mode or switching category or asking for "next"/"another"
    const wantsNext =
      /\b(next|another|skip|new one|new challenge|different one|change topic|surprise me)\b/i.test(
        input,
      );

    if (!state.active || !state.currentChallengeId || wantsNext || explicitCategory) {
      const nextChallenge = this.pickNextChallenge(state, explicitCategory);
      const nextHistory = [
        ...state.seenChallengeIds.filter((id) => id !== nextChallenge.id),
        nextChallenge.id,
      ].slice(-40);

      this.db.upsertCuriositySession(sessionId, {
        active: true,
        currentCategory: nextChallenge.category,
        difficulty: state.difficulty,
        currentChallengeId: nextChallenge.id,
        currentStep: 0,
        hintsUsed: 0,
        seenChallengeIds: nextHistory,
        stateJson: {},
      });

      const introPrefix = !state.active
        ? `Curiosity Engine online — ${nextChallenge.categoryLabel} (Level ${nextChallenge.difficulty}/3).\n\n`
        : `${nextChallenge.categoryLabel} (Level ${nextChallenge.difficulty}/3):\n\n`;

      const branchHint = nextChallenge.isBranching
        ? '\n\nReply with **A**, **B**, or **C** (or say "Next" / "Stop curiosity mode").'
        : '\n\nTake a guess! Or say **"Hint"**, **"Answer"**, **"Next"**, or **"Stop curiosity mode"**.';

      return {
        text: `${introPrefix}**${nextChallenge.title}**\n${nextChallenge.prompt}${branchHint}`,
        intent: 'curiosity_challenge',
        source: 'curiosity-engine',
        module: 'curiosity',
        verified: true,
        followUpSuggestions: nextChallenge.isBranching
          ? ['A', 'B', 'C', 'Stop curiosity mode']
          : ['Hint', 'Next challenge', 'Stop curiosity mode'],
      };
    }

    // 3. Ongoing challenge interaction
    const activeChallenge = CHALLENGES.find((c) => c.id === state.currentChallengeId);
    if (!activeChallenge) {
      return this.handleTurn(sessionId, 'next');
    }

    // Hint request
    if (/^(hint|clue|give me a hint|help me)$/i.test(input) || /\b(need a hint|give hint)\b/i.test(input)) {
      const hintIdx = Math.min(state.hintsUsed, 1);
      const hintText = activeChallenge.hints[hintIdx];
      const nextHintLevel = Math.min(2, state.hintsUsed + 1);
      this.db.upsertCuriositySession(sessionId, { hintsUsed: nextHintLevel });
      return {
        text: `Hint ${hintIdx + 1}: ${hintText}\n\nWant to try answering now, or say "Reveal answer" / "Next challenge"?`,
        intent: 'curiosity_hint',
        source: 'curiosity-engine',
        module: 'curiosity',
        verified: true,
        followUpSuggestions: ['Reveal answer', 'Next challenge', 'Stop curiosity mode'],
      };
    }

    // Reveal answer
    if (/\b(answer|reveal|tell me|give up|i don'?t know|solution|explain)\b/i.test(input)) {
      const nextDiff = Math.max(1, state.difficulty - 1) as 1 | 2 | 3;
      this.db.upsertCuriositySession(sessionId, {
        currentChallengeId: null,
        currentStep: 0,
        hintsUsed: 0,
        streak: 0,
        difficulty: nextDiff,
        stateJson: {},
      });
      return {
        text: `${activeChallenge.answerExplanation}\n\nSay **"Next challenge"** for another one, pick any theme (riddle, logic, space trivia, detective, AI adventure), or **"Stop curiosity mode"**.`,
        intent: 'curiosity_reveal',
        source: 'curiosity-engine',
        module: 'curiosity',
        verified: true,
        followUpSuggestions: ['Next challenge', 'Space trivia', 'Detective investigation', 'Stop curiosity mode'],
      };
    }

    // Branching choice (A / B / C)
    if (activeChallenge.isBranching && activeChallenge.branches) {
      const choiceMatch = input.match(/\b([abc])\b/i);
      const key = choiceMatch ? choiceMatch[1].toLowerCase() : '';

      // Handle step 1 continuation (e.g., aa-1 sub-choice A/B)
      if (state.currentStep >= 1 && key && (key === 'a' || key === 'b')) {
        const newStreak = state.streak + 1;
        const leveledUp = newStreak >= 2 && state.difficulty < 3;
        const nextDiff = leveledUp ? ((state.difficulty + 1) as 1 | 2 | 3) : state.difficulty;
        this.db.upsertCuriositySession(sessionId, {
          currentChallengeId: null,
          currentStep: 0,
          hintsUsed: 0,
          streak: leveledUp ? 0 : newStreak,
          difficulty: nextDiff,
          stateJson: {},
        });
        const secondStepOutcome =
          key === 'a'
            ? 'Pressure drops immediately across Sector 4 as the excess nitrogen vents into vacuum! Core stabilizes at 100% nominal before the solar flare hits. Mission Clear: Cool-Headed Commander!'
            : 'Emergency firmware override clears the jammed actuator cleanly in 4 seconds—zero nitrogen lost and thermal equilibrium restored! Mission Clear: Systems Genius!';
        return {
          text: `**Step 2 — Choice ${key.toUpperCase()}**\n\n${secondStepOutcome}\n\nReady for another challenge? Say **"Next challenge"** or **"Stop curiosity mode"**.`,
          intent: 'curiosity_branch_end',
          source: 'curiosity-engine',
          module: 'curiosity',
          verified: true,
          followUpSuggestions: ['Next challenge', 'Mystery puzzle', 'Stop curiosity mode'],
        };
      }

      const branch = key ? activeChallenge.branches[key] : undefined;
      if (branch) {
        if (branch.ending) {
          const newStreak = state.streak + 1;
          const leveledUp = newStreak >= 2 && state.difficulty < 3;
          const nextDiff = leveledUp
            ? ((state.difficulty + 1) as 1 | 2 | 3)
            : state.difficulty;
          this.db.upsertCuriositySession(sessionId, {
            currentChallengeId: null,
            currentStep: 0,
            hintsUsed: 0,
            streak: leveledUp ? 0 : newStreak,
            difficulty: nextDiff,
            stateJson: {},
          });
          return {
            text: `**Choice ${key.toUpperCase()} — ${branch.label}**\n\n${branch.outcome}\n\nReady for another challenge? Say **"Next challenge"** or **"Stop curiosity mode"**.`,
            intent: 'curiosity_branch_end',
            source: 'curiosity-engine',
            module: 'curiosity',
            verified: true,
            followUpSuggestions: ['Next challenge', 'Mystery puzzle', 'Stop curiosity mode'],
          };
        }
        this.db.upsertCuriositySession(sessionId, {
          currentStep: state.currentStep + 1,
          stateJson: { ...state.stateJson, lastBranch: key },
        });
        return {
          text: `**Choice ${key.toUpperCase()} — ${branch.label}**\n\n${branch.outcome}`,
          intent: 'curiosity_branch_step',
          source: 'curiosity-engine',
          module: 'curiosity',
          verified: true,
          followUpSuggestions: branch.nextChoices
            ? [...branch.nextChoices, 'Stop curiosity mode']
            : ['Next challenge', 'Stop curiosity mode'],
        };
      }
      return {
        text: 'Pick **A**, **B**, or **C** to continue this interactive story—or say **"Next challenge"** or **"Stop curiosity mode"**.',
        intent: 'curiosity_prompt_choice',
        source: 'curiosity-engine',
        module: 'curiosity',
        verified: true,
        followUpSuggestions: ['A', 'B', 'C', 'Stop curiosity mode'],
      };
    }

    // Evaluate user answer for open/accepted-answer challenges
    const normalized = input.toLowerCase();
    const accepted = activeChallenge.acceptedAnswers ?? [];
    const isCorrect =
      accepted.length > 0
        ? accepted.some((ans) => normalized.includes(ans.toLowerCase()))
        : input.length >= 12;

    if (isCorrect) {
      const newStreak = state.streak + 1;
      const leveledUp = newStreak >= 2 && state.difficulty < 3;
      const nextDiff = leveledUp
        ? ((state.difficulty + 1) as 1 | 2 | 3)
        : state.difficulty;
      this.db.upsertCuriositySession(sessionId, {
        currentChallengeId: null,
        currentStep: 0,
        hintsUsed: 0,
        streak: leveledUp ? 0 : newStreak,
        difficulty: nextDiff,
        stateJson: {},
      });

      const levelNote = leveledUp
        ? ` Streak unlocked — advancing Curiosity difficulty to Level ${nextDiff}/3!`
        : '';

      return {
        text: `Spot on! ${activeChallenge.answerExplanation}${levelNote}\n\nSay **"Next challenge"** when you're ready for the next one, or **"Stop curiosity mode"**.`,
        intent: 'curiosity_solved',
        source: 'curiosity-engine',
        module: 'curiosity',
        verified: true,
        followUpSuggestions: ['Next challenge', 'Detective investigation', 'Math teaser', 'Stop curiosity mode'],
      };
    }

    // Wrong / partial guess — encourage & offer hint
    return {
      text: `Interesting angle, though not quite the catch here. Try another angle, say **"Hint"** for a clue, or **"Answer"** to reveal the explanation.`,
      intent: 'curiosity_retry',
      source: 'curiosity-engine',
      module: 'curiosity',
      verified: true,
      followUpSuggestions: ['Hint', 'Reveal answer', 'Next challenge'],
    };
  }

  private pickNextChallenge(
    state: CuriositySessionState,
    explicitCategory: CuriosityCategory | null,
  ): CuriosityChallenge {
    const asked = new Set(state.seenChallengeIds);
    let pool = CHALLENGES.filter((c) => !asked.has(c.id));
    if (pool.length === 0) {
      pool = [...CHALLENGES];
    }

    if (explicitCategory) {
      const catPool = pool.filter((c) => c.category === explicitCategory);
      if (catPool.length > 0) pool = catPool;
      else pool = CHALLENGES.filter((c) => c.category === explicitCategory);
    } else {
      // Rotate through unvisited categories so user experiences variety
      const currentCategoryIdx = state.currentCategory ? CATEGORY_ORDER.indexOf(state.currentCategory) : -1;
      const recentIds = new Set(state.seenChallengeIds.slice(-4));
      const nonRecentPool = pool.filter((c) => c.category !== state.currentCategory && !recentIds.has(c.id));
      if (nonRecentPool.length > 0) {
        pool = nonRecentPool;
      } else if (currentCategoryIdx >= 0) {
        const nextCat = CATEGORY_ORDER[(currentCategoryIdx + 1) % CATEGORY_ORDER.length];
        const rotated = pool.filter((c) => c.category === nextCat);
        if (rotated.length > 0) pool = rotated;
      }
    }

    // Match difficulty closely
    const exactDiff = pool.filter((c) => c.difficulty === state.difficulty);
    if (exactDiff.length > 0) return exactDiff[0];

    // Otherwise closest difficulty
    return pool.sort(
      (a, b) => Math.abs(a.difficulty - state.difficulty) - Math.abs(b.difficulty - state.difficulty),
    )[0];
  }
}
