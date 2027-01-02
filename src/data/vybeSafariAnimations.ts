export type SafariRigKind =
  | 'feline'
  | 'elephant'
  | 'giraffe'
  | 'hoofed'
  | 'heavy_quad'
  | 'canine'
  | 'primate'
  | 'bear'
  | 'rodent'
  | 'bird_raptor'
  | 'bird_wader'
  | 'bird_exotic'
  | 'bird_penguin'
  | 'whale'
  | 'shark'
  | 'dolphin'
  | 'ray'
  | 'octopus'
  | 'squid'
  | 'jellyfish'
  | 'nautilus'
  | 'crustacean'
  | 'seahorse'
  | 'fish'
  | 'pinniped'
  | 'turtle'
  | 'snake'
  | 'chameleon'
  | 'lizard'
  | 'crocodile'
  | 'tortoise'
  | 'frog'
  | 'axolotl'
  | 'butterfly'
  | 'bat';

export type SafariMotionScript =
  | 'walk_pause_roar'
  | 'crawl_eye_swivel'
  | 'trunk_raise_walk'
  | 'graceful_neck_stride'
  | 'sprint_run'
  | 'chest_display'
  | 'soar_glide'
  | 'head_turn_wingspan'
  | 'swim_leap'
  | 'undulating_glide'
  | 'tentacle_wave'
  | 'serpentine_slither'
  | 'waddle_slide'
  | 'slow_head_bob'
  | 'flap_fly'
  | 'leap_hop'
  | 'shark_cruise'
  | 'wing_fan_display'
  | 'prowl_pounce'
  | 'hover_pulse'
  | 'scuttle_sideways'
  | 'float_drift'
  | 'cobra_hood_rise'
  | 'sentry_pop';

export type SafariPattern =
  | 'solid'
  | 'spots'
  | 'stripes'
  | 'rosette'
  | 'banded'
  | 'iridescent'
  | 'bicolor';

export interface SafariSpeciesAnimationSpec {
  safariId: string;
  name: string;
  rig: SafariRigKind;
  motion: SafariMotionScript;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  pattern: SafariPattern;
  scale: number;
  hasMane?: boolean;
  hasHorns?: 'none' | 'curved' | 'straight' | 'spiral' | 'antler' | 'rhino';
  hasTusks?: boolean;
  hasShell?: boolean;
  hasCrest?: boolean;
  hasFinSail?: boolean;
  hasHood?: boolean;
  hasBill?: boolean;
  hasEarTufts?: boolean;
  longEars?: boolean;
  longNeck?: boolean;
  bigTail?: boolean;
  speed: number;
}

const S = (
  safariId: string,
  name: string,
  rig: SafariRigKind,
  motion: SafariMotionScript,
  primaryHex: string,
  secondaryHex: string,
  accentHex: string,
  pattern: SafariPattern,
  scale: number,
  speed: number,
  extras: Partial<Omit<SafariSpeciesAnimationSpec, 'safariId' | 'name' | 'rig' | 'motion' | 'primaryHex' | 'secondaryHex' | 'accentHex' | 'pattern' | 'scale' | 'speed'>> = {}
): SafariSpeciesAnimationSpec => ({
  safariId,
  name,
  rig,
  motion,
  primaryHex,
  secondaryHex,
  accentHex,
  pattern,
  scale,
  speed,
  ...extras,
});

// Exact 150 unique species-specific 3D rigs & choreography specs (`safari_001` .. `safari_150`)
export const SAFARI_ANIMATION_LIST: SafariSpeciesAnimationSpec[] = [
  // Collection A (001-018)
  S('001', 'Chameleon', 'chameleon', 'crawl_eye_swivel', '#14b8a6', '#2dd4bf', '#f59e0b', 'banded', 0.9, 0.55, { hasCrest: true, bigTail: true }),
  S('002', 'Meerkat', 'rodent', 'sentry_pop', '#c29b6e', '#7c5c3e', '#26201a', 'banded', 0.85, 0.95),
  S('003', 'Dwarf Mongoose', 'rodent', 'sprint_run', '#8b6543', '#5c4028', '#d4b895', 'solid', 0.8, 1.25),
  S('004', 'Dik-dik', 'hoofed', 'leap_hop', '#b88b61', '#ead7c1', '#3b2b1e', 'solid', 0.78, 1.2, { hasHorns: 'straight' }),
  S('005', 'Steenbok', 'hoofed', 'leap_hop', '#c97c46', '#f2e4d5', '#36261a', 'solid', 0.82, 1.15, { hasHorns: 'straight' }),
  S('006', 'Jackal', 'canine', 'prowl_pounce', '#9a8466', '#2b241e', '#e3d1b8', 'bicolor', 0.92, 1.1, { bigTail: true }),
  S('007', 'Baboon', 'primate', 'chest_display', '#7a6f59', '#4a4236', '#d8cfc0', 'solid', 0.98, 0.9),
  S('008', 'Warthog', 'heavy_quad', 'sprint_run', '#6b5e54', '#3b332d', '#d9d2c7', 'solid', 0.96, 1.05, { hasTusks: true }),
  S('009', 'Impala', 'hoofed', 'leap_hop', '#c47b3d', '#f5e9db', '#211c17', 'bicolor', 1.0, 1.25, { hasHorns: 'spiral' }),
  S('010', 'Cheetah', 'feline', 'sprint_run', '#e3b358', '#1e1914', '#f7e6c4', 'spots', 1.05, 1.75),
  S('011', 'Leopard', 'feline', 'prowl_pounce', '#d9a44c', '#1c1610', '#f0dec0', 'rosette', 1.08, 1.15),
  S('012', 'Hyena', 'canine', 'prowl_pounce', '#9c8669', '#3d3022', '#c7b59a', 'spots', 1.04, 1.05),
  S('013', 'Lion', 'feline', 'walk_pause_roar', '#d69e4a', '#7c4e1c', '#f4d599', 'solid', 1.22, 0.85, { hasMane: true }),
  S('014', 'Zebra', 'hoofed', 'sprint_run', '#f4f4f5', '#18181b', '#a1a1aa', 'stripes', 1.12, 1.2),
  S('015', 'African Buffalo', 'heavy_quad', 'walk_pause_roar', '#312f30', '#181617', '#6c6866', 'solid', 1.24, 0.72, { hasHorns: 'curved' }),
  S('016', 'White Rhinoceros', 'heavy_quad', 'slow_head_bob', '#85858a', '#52525b', '#d4d4d8', 'solid', 1.28, 0.65, { hasHorns: 'rhino' }),
  S('017', 'Hippopotamus', 'heavy_quad', 'walk_pause_roar', '#6f656e', '#9e848d', '#3e373d', 'solid', 1.32, 0.6),
  S('018', 'African Elephant', 'elephant', 'trunk_raise_walk', '#7d7a76', '#56534f', '#f4efe6', 'solid', 1.42, 0.58, { hasTusks: true }),

  // Collection B (019-050)
  S('019', 'Gecko', 'lizard', 'crawl_eye_swivel', '#22c55e', '#a3e635', '#facc15', 'spots', 0.82, 1.1),
  S('020', 'Tree Frog', 'frog', 'leap_hop', '#16a34a', '#bef264', '#f97316', 'solid', 0.84, 1.25),
  S('021', 'Butterfly', 'butterfly', 'flap_fly', '#06b6d4', '#f59e0b', '#0f172a', 'iridescent', 0.88, 1.15),
  S('022', 'Hedgehog', 'rodent', 'slow_head_bob', '#a18873', '#4b3b2d', '#e7dfd6', 'banded', 0.78, 0.85),
  S('023', 'African Tortoise', 'tortoise', 'slow_head_bob', '#7a684a', '#3d3426', '#cbb682', 'rosette', 0.9, 0.42, { hasShell: true }),
  S('024', 'Monitor Lizard', 'lizard', 'serpentine_slither', '#5d5f47', '#a8ab7c', '#2b2d22', 'spots', 1.0, 0.8),
  S('025', 'Hornbill', 'bird_exotic', 'flap_fly', '#1f2937', '#f8fafc', '#f59e0b', 'bicolor', 0.92, 1.05, { hasBill: true }),
  S('026', 'Flamingo', 'bird_wader', 'wing_fan_display', '#f472b6', '#fbcfe8', '#18181b', 'solid', 1.05, 0.75, { longNeck: true }),
  S('027', 'Secretary Bird', 'bird_wader', 'graceful_neck_stride', '#cbd5e1', '#1e293b', '#f97316', 'bicolor', 1.08, 0.9, { hasCrest: true }),
  S('028', 'Ostrich', 'bird_wader', 'sprint_run', '#18181b', '#f4f4f5', '#f5c2b8', 'bicolor', 1.18, 1.35, { longNeck: true }),
  S('029', 'African Crowned Crane', 'bird_wader', 'wing_fan_display', '#334155', '#f8fafc', '#facc15', 'bicolor', 1.08, 0.8, { hasCrest: true }),
  S('030', 'Eagle', 'bird_raptor', 'soar_glide', '#6b4423', '#3b2412', '#f59e0b', 'solid', 1.1, 1.0),
  S('031', 'Vulture', 'bird_raptor', 'soar_glide', '#3f3834', '#75665c', '#d1b7a5', 'bicolor', 1.08, 0.78),
  S('032', 'Wildebeest', 'hoofed', 'sprint_run', '#524f4d', '#242221', '#8e8881', 'stripes', 1.12, 1.1, { hasHorns: 'curved', hasMane: true }),
  S('033', 'Kudu', 'hoofed', 'graceful_neck_stride', '#8c7a69', '#f5f2ed', '#4f4338', 'stripes', 1.12, 0.88, { hasHorns: 'spiral' }),
  S('034', 'Eland', 'hoofed', 'slow_head_bob', '#b0916d', '#e5d8c8', '#423526', 'solid', 1.18, 0.75, { hasHorns: 'spiral' }),
  S('035', 'Sable Antelope', 'hoofed', 'walk_pause_roar', '#1e1c1c', '#f8fafc', '#71717a', 'bicolor', 1.14, 0.9, { hasHorns: 'curved' }),
  S('036', 'Waterbuck', 'hoofed', 'slow_head_bob', '#6d6259', '#e5e7eb', '#3a342f', 'bicolor', 1.1, 0.82, { hasHorns: 'curved' }),
  S('037', 'Giraffe', 'giraffe', 'graceful_neck_stride', '#eab354', '#78461c', '#fef0d5', 'rosette', 1.32, 0.7, { longNeck: true }),
  S('038', 'African Wild Dog', 'canine', 'sprint_run', '#855834', '#18181b', '#f3e8d2', 'spots', 1.02, 1.35, { longEars: true }),
  S('039', 'Crocodile', 'crocodile', 'serpentine_slither', '#4f5c41', '#2d3623', '#a3a37a', 'banded', 1.18, 0.65),
  S('040', 'Camel', 'hoofed', 'graceful_neck_stride', '#cfa674', '#8f6a3f', '#efe0cb', 'solid', 1.2, 0.68, { longNeck: true }),
  S('041', 'Ostrich Pair', 'bird_wader', 'wing_fan_display', '#18181b', '#f1f5f9', '#f9b7b0', 'bicolor', 1.22, 1.05, { longNeck: true }),
  S('042', 'Giant Forest Hog', 'heavy_quad', 'sprint_run', '#2b2522', '#171412', '#d6d3d1', 'solid', 1.12, 0.92, { hasTusks: true }),
  S('043', 'Gorilla', 'primate', 'chest_display', '#27272a', '#94a3b8', '#18181b', 'bicolor', 1.28, 0.72),
  S('044', 'Chimpanzee', 'primate', 'chest_display', '#292524', '#d6b49c', '#0f0e0d', 'solid', 1.08, 1.05),
  S('045', 'Polar Bear', 'bear', 'walk_pause_roar', '#f1f5f9', '#cbd5e1', '#1e293b', 'solid', 1.28, 0.7),
  S('046', 'Brown Bear', 'bear', 'walk_pause_roar', '#6c4529', '#3f2614', '#a67b56', 'solid', 1.28, 0.72),
  S('047', 'Tiger', 'feline', 'walk_pause_roar', '#ea7b24', '#18181b', '#fff7ed', 'stripes', 1.25, 0.92),
  S('048', 'Black Panther', 'feline', 'prowl_pounce', '#1c1d24', '#334155', '#14b8a6', 'rosette', 1.22, 1.18),
  S('049', 'White Lion', 'feline', 'walk_pause_roar', '#f5f2eb', '#cbd5e1', '#e2e8f0', 'solid', 1.28, 0.85, { hasMane: true }),
  S('050', 'Golden Eagle', 'bird_raptor', 'soar_glide', '#854d0e', '#facc15', '#422006', 'bicolor', 1.28, 1.12),

  // Collection C (051-100)
  S('051', 'Red Fox', 'canine', 'leap_hop', '#d95d24', '#f8fafc', '#1c1917', 'bicolor', 0.92, 1.15, { bigTail: true }),
  S('052', 'Raccoon', 'rodent', 'sentry_pop', '#71717a', '#18181b', '#e4e4e7', 'banded', 0.9, 0.92, { bigTail: true }),
  S('053', 'Rabbit', 'rodent', 'leap_hop', '#d6c7b8', '#f5f0eb', '#fda4af', 'solid', 0.85, 1.2, { longEars: true }),
  S('054', 'Squirrel', 'rodent', 'sprint_run', '#b45309', '#f5e7d6', '#78350f', 'solid', 0.8, 1.4, { bigTail: true }),
  S('055', 'Sloth', 'primate', 'slow_head_bob', '#96816a', '#594a3a', '#e8dfd5', 'solid', 0.92, 0.35),
  S('056', 'Koala', 'bear', 'slow_head_bob', '#9ca3af', '#f3f4f6', '#1f2937', 'bicolor', 0.88, 0.48),
  S('057', 'Kangaroo', 'hoofed', 'leap_hop', '#b86b3a', '#edd5c0', '#5c341d', 'solid', 1.08, 1.3, { bigTail: true }),
  S('058', 'Wallaby', 'hoofed', 'leap_hop', '#8e6d52', '#e8ddd0', '#3d2c1e', 'solid', 0.92, 1.35, { bigTail: true }),
  S('059', 'Panda', 'bear', 'slow_head_bob', '#f8fafc', '#111827', '#cbd5e1', 'bicolor', 1.15, 0.58),
  S('060', 'Snow Leopard', 'feline', 'prowl_pounce', '#d6d9df', '#3f444d', '#2dd4bf', 'rosette', 1.14, 1.05, { bigTail: true }),
  S('061', 'Arctic Wolf', 'canine', 'walk_pause_roar', '#f1f5f9', '#94a3b8', '#38bdf8', 'solid', 1.08, 1.0),
  S('062', 'Grey Wolf', 'canine', 'prowl_pounce', '#787e87', '#33373d', '#e5e7eb', 'bicolor', 1.06, 1.02),
  S('063', 'Red Panda', 'rodent', 'sentry_pop', '#c2410c', '#29150b', '#fef3c7', 'banded', 0.92, 0.85, { bigTail: true }),
  S('064', 'Lynx', 'feline', 'prowl_pounce', '#b8a082', '#3f3428', '#f5ebe0', 'spots', 1.02, 1.1, { hasEarTufts: true }),
  S('065', 'Bobcat', 'feline', 'prowl_pounce', '#ad835a', '#3b2b1e', '#f3e7d9', 'spots', 0.96, 1.12, { hasEarTufts: true }),
  S('066', 'Moose', 'hoofed', 'slow_head_bob', '#4a3525', '#2a1d13', '#8c7258', 'solid', 1.28, 0.65, { hasHorns: 'antler' }),
  S('067', 'Reindeer', 'hoofed', 'sprint_run', '#8b7355', '#ede5da', '#4f3f2c', 'bicolor', 1.06, 1.12, { hasHorns: 'antler' }),
  S('068', 'Bison', 'heavy_quad', 'walk_pause_roar', '#452c1b', '#27170d', '#7c5c43', 'solid', 1.28, 0.68, { hasHorns: 'curved', hasMane: true }),
  S('069', 'Yak', 'heavy_quad', 'slow_head_bob', '#262322', '#524943', '#d6d3d1', 'solid', 1.22, 0.62, { hasHorns: 'curved' }),
  S('070', 'Mountain Goat', 'hoofed', 'leap_hop', '#f4f4f5', '#cbd5e1', '#18181b', 'solid', 1.0, 0.92, { hasHorns: 'straight' }),
  S('071', 'Peacock', 'bird_exotic', 'wing_fan_display', '#0d9488', '#1d4ed8', '#eab308', 'iridescent', 1.12, 0.72, { hasCrest: true, bigTail: true }),
  S('072', 'Parrot', 'bird_exotic', 'flap_fly', '#16a34a', '#ef4444', '#facc15', 'iridescent', 0.92, 1.25, { hasBill: true }),
  S('073', 'Macaw', 'bird_exotic', 'flap_fly', '#dc2626', '#2563eb', '#facc15', 'iridescent', 1.04, 1.15, { hasBill: true, bigTail: true }),
  S('074', 'Toucan', 'bird_exotic', 'flap_fly', '#18181b', '#f97316', '#facc15', 'bicolor', 0.94, 1.05, { hasBill: true }),
  S('075', 'Owl', 'bird_raptor', 'head_turn_wingspan', '#8c6b4a', '#f5ebe0', '#fbbf24', 'spots', 1.0, 0.85, { hasEarTufts: true }),
  S('076', 'Falcon', 'bird_raptor', 'soar_glide', '#475569', '#e2e8f0', '#f59e0b', 'banded', 1.06, 1.55),
  S('077', 'Swan', 'bird_wader', 'wing_fan_display', '#f8fafc', '#cbd5e1', '#f97316', 'solid', 1.08, 0.65, { longNeck: true }),
  S('078', 'Pelican', 'bird_wader', 'soar_glide', '#e2e8f0', '#64748b', '#f59e0b', 'bicolor', 1.06, 0.82, { hasBill: true }),
  S('079', 'Kingfisher', 'bird_exotic', 'flap_fly', '#06b6d4', '#f97316', '#0f172a', 'iridescent', 0.88, 1.55, { hasBill: true }),
  S('080', 'Penguin', 'bird_penguin', 'waddle_slide', '#18181b', '#f8fafc', '#f59e0b', 'bicolor', 0.98, 0.95),
  S('081', 'Great White Shark', 'shark', 'shark_cruise', '#64748b', '#f1f5f9', '#1e293b', 'bicolor', 1.28, 0.95),
  S('082', 'Dolphin', 'dolphin', 'swim_leap', '#38bdf8', '#e0f2fe', '#0c4a6e', 'bicolor', 1.12, 1.2),
  S('083', 'Blue Whale', 'whale', 'undulating_glide', '#1d4ed8', '#93c5fd', '#0f172a', 'solid', 1.48, 0.45),
  S('084', 'Orca', 'whale', 'swim_leap', '#0f172a', '#f8fafc', '#38bdf8', 'bicolor', 1.32, 0.85),
  S('085', 'Sea Turtle', 'turtle', 'undulating_glide', '#0f766e', '#a7f3d0', '#134e4a', 'rosette', 0.98, 0.62, { hasShell: true }),
  S('086', 'Octopus', 'octopus', 'tentacle_wave', '#e11d48', '#fda4af', '#2dd4bf', 'spots', 1.06, 0.78),
  S('087', 'Giant Squid', 'squid', 'tentacle_wave', '#be123c', '#fda4af', '#38bdf8', 'solid', 1.18, 0.88),
  S('088', 'Manta Ray', 'ray', 'undulating_glide', '#1e293b', '#e2e8f0', '#2dd4bf', 'bicolor', 1.24, 0.68),
  S('089', 'Stingray', 'ray', 'undulating_glide', '#475569', '#cbd5e1', '#14b8a6', 'spots', 1.04, 0.72),
  S('090', 'Seahorse', 'seahorse', 'hover_pulse', '#f59e0b', '#fde68a', '#0d9488', 'banded', 0.86, 0.65),
  S('091', 'Jellyfish', 'jellyfish', 'hover_pulse', '#22d3ee', '#a5f3fc', '#6366f1', 'iridescent', 0.96, 0.52),
  S('092', 'Lobster', 'crustacean', 'scuttle_sideways', '#b91c1c', '#fca5a5', '#450a0a', 'solid', 0.95, 0.78),
  S('093', 'Crab', 'crustacean', 'scuttle_sideways', '#ea580c', '#fed7aa', '#431407', 'solid', 0.88, 1.05),
  S('094', 'Sea Lion', 'pinniped', 'swim_leap', '#7c5c43', '#453224', '#d4bfa6', 'solid', 1.06, 1.0),
  S('095', 'Walrus', 'pinniped', 'slow_head_bob', '#856757', '#4a382e', '#f8fafc', 'solid', 1.2, 0.58, { hasTusks: true }),
  S('096', 'Seal', 'pinniped', 'swim_leap', '#94a3b8', '#e2e8f0', '#1e293b', 'spots', 0.96, 0.95),
  S('097', 'Komodo Dragon', 'lizard', 'serpentine_slither', '#4b5548', '#2a3028', '#9ca38c', 'solid', 1.22, 0.65),
  S('098', 'Iguana', 'lizard', 'crawl_eye_swivel', '#16a34a', '#14532d', '#4ade80', 'banded', 0.96, 0.78, { hasCrest: true }),
  S('099', 'Python Snake', 'snake', 'serpentine_slither', '#a16207', '#422006', '#fef08a', 'rosette', 1.12, 0.85),
  S('100', 'Anaconda', 'snake', 'serpentine_slither', '#3f6212', '#1a2e05', '#facc15', 'spots', 1.28, 0.72),

  // Collection D (101-150)
  S('101', 'African Civet', 'rodent', 'prowl_pounce', '#d4d4d8', '#18181b', '#71717a', 'spots', 0.92, 0.95),
  S('102', 'Aardvark', 'heavy_quad', 'slow_head_bob', '#a68c7d', '#5c4b41', '#e8d9cf', 'solid', 1.0, 0.72, { longEars: true }),
  S('103', 'Pangolin', 'tortoise', 'slow_head_bob', '#9a7b4f', '#523e21', '#d9c3a0', 'banded', 0.94, 0.62, { hasShell: true, bigTail: true }),
  S('104', 'Caracal', 'feline', 'leap_hop', '#c47d4e', '#f5e1cf', '#18181b', 'solid', 0.98, 1.22, { hasEarTufts: true }),
  S('105', 'Serval', 'feline', 'prowl_pounce', '#dbb062', '#1f1a14', '#f7ecd8', 'spots', 1.02, 1.18, { longEars: true }),
  S('106', 'Fennec Fox', 'canine', 'sentry_pop', '#ebd4b7', '#cfa982', '#3f2e1f', 'solid', 0.82, 1.25, { longEars: true, bigTail: true }),
  S('107', 'Bat', 'bat', 'flap_fly', '#312e38', '#524f5e', '#14b8a6', 'solid', 0.86, 1.4),
  S('108', 'Fruit Bat', 'bat', 'soar_glide', '#4b3621', '#21170e', '#f59e0b', 'bicolor', 0.96, 0.95),
  S('109', 'Porcupine', 'rodent', 'slow_head_bob', '#27272a', '#f4f4f5', '#71717a', 'stripes', 0.96, 0.72),
  S('110', 'Honey Badger', 'rodent', 'sprint_run', '#18181b', '#e2e8f0', '#64748b', 'bicolor', 0.96, 1.08),
  S('111', 'African Hare', 'rodent', 'leap_hop', '#b08f70', '#efe4d7', '#3b2b1d', 'solid', 0.84, 1.38, { longEars: true }),
  S('112', 'Springbok', 'hoofed', 'leap_hop', '#cc8e54', '#f8fafc', '#3d2817', 'bicolor', 1.0, 1.32, { hasHorns: 'spiral' }),
  S('113', 'Gemsbok', 'hoofed', 'graceful_neck_stride', '#cfc2b2', '#18181b', '#f8fafc', 'bicolor', 1.14, 0.92, { hasHorns: 'straight' }),
  S('114', 'Nyala', 'hoofed', 'graceful_neck_stride', '#4b4642', '#f1f5f9', '#d97706', 'stripes', 1.08, 0.85, { hasHorns: 'spiral' }),
  S('115', 'Roan Antelope', 'hoofed', 'walk_pause_roar', '#9e846c', '#18181b', '#f5f0e8', 'bicolor', 1.16, 0.86, { hasHorns: 'curved' }),
  S('116', 'Bongo Antelope', 'hoofed', 'graceful_neck_stride', '#a84a20', '#f8fafc', '#29150c', 'stripes', 1.16, 0.88, { hasHorns: 'spiral' }),
  S('117', 'Hartebeest', 'hoofed', 'sprint_run', '#b57b4a', '#e8d7c3', '#3b2615', 'solid', 1.1, 1.12, { hasHorns: 'curved' }),
  S('118', 'Topi', 'hoofed', 'sprint_run', '#7a3f32', '#1c1917', '#eab308', 'bicolor', 1.08, 1.1),
  S('119', 'Reedbuck', 'hoofed', 'leap_hop', '#b88e5b', '#f3ede3', '#3b2b18', 'solid', 1.0, 1.08, { hasHorns: 'curved' }),
  S('120', 'Klipspringer', 'hoofed', 'leap_hop', '#8c8669', '#d4cfb8', '#29271e', 'solid', 0.84, 1.15, { hasHorns: 'straight' }),
  S('121', 'Mandrill', 'primate', 'chest_display', '#3f3f38', '#2563eb', '#dc2626', 'bicolor', 1.12, 0.88),
  S('122', 'Colobus Monkey', 'primate', 'leap_hop', '#18181b', '#f8fafc', '#94a3b8', 'bicolor', 1.02, 1.15, { bigTail: true }),
  S('123', 'Vervet Monkey', 'primate', 'sentry_pop', '#94907d', '#18181b', '#e2e8f0', 'bicolor', 0.9, 1.15, { bigTail: true }),
  S('124', 'Red River Hog', 'heavy_quad', 'sprint_run', '#b84723', '#f8fafc', '#1c1917', 'stripes', 1.04, 1.02, { hasEarTufts: true }),
  S('125', 'African Golden Cat', 'feline', 'prowl_pounce', '#b87333', '#3d220a', '#f7e4cf', 'spots', 1.08, 1.12),
  S('126', 'Snowy Owl', 'bird_raptor', 'head_turn_wingspan', '#f8fafc', '#cbd5e1', '#fbbf24', 'spots', 1.08, 0.85),
  S('127', 'Bald Eagle', 'bird_raptor', 'soar_glide', '#3b2616', '#f8fafc', '#facc15', 'bicolor', 1.2, 1.08),
  S('128', 'Harpy Eagle', 'bird_raptor', 'soar_glide', '#334155', '#f1f5f9', '#0f172a', 'bicolor', 1.24, 0.96, { hasCrest: true }),
  S('129', 'Shoebill', 'bird_wader', 'slow_head_bob', '#64748b', '#94a3b8', '#e2c290', 'solid', 1.16, 0.52, { hasBill: true, hasCrest: true }),
  S('130', 'King Cobra', 'snake', 'cobra_hood_rise', '#7c6f3e', '#262111', '#eab308', 'banded', 1.24, 0.82, { hasHood: true }),
  S('131', 'Black Mamba', 'snake', 'serpentine_slither', '#3f3f46', '#18181b', '#2dd4bf', 'solid', 1.18, 1.32),
  S('132', 'Green Tree Python', 'snake', 'serpentine_slither', '#16a34a', '#a3e635', '#facc15', 'spots', 1.04, 0.72),
  S('133', 'Panther Chameleon', 'chameleon', 'crawl_eye_swivel', '#06b6d4', '#14b8a6', '#f97316', 'banded', 1.06, 0.62, { hasCrest: true, bigTail: true }),
  S('134', 'Goliath Frog', 'frog', 'leap_hop', '#526348', '#2a3324', '#d4cfb8', 'spots', 1.12, 1.15),
  S('135', 'Axolotl', 'axolotl', 'float_drift', '#f9a8d4', '#f43f5e', '#fdf2f8', 'solid', 0.96, 0.65),
  S('136', 'Electric Eel', 'snake', 'undulating_glide', '#1e293b', '#06b6d4', '#67e8f9', 'solid', 1.18, 0.92),
  S('137', 'Hammerhead Shark', 'shark', 'shark_cruise', '#475569', '#e2e8f0', '#2dd4bf', 'bicolor', 1.24, 0.98),
  S('138', 'Whale Shark', 'shark', 'undulating_glide', '#1e3a5f', '#93c5fd', '#f8fafc', 'spots', 1.44, 0.52),
  S('139', 'Swordfish', 'fish', 'sprint_run', '#1d4ed8', '#cbd5e1', '#0f172a', 'bicolor', 1.16, 1.45, { hasBill: true }),
  S('140', 'Sailfish', 'fish', 'swim_leap', '#0284c7', '#2dd4bf', '#1e3a8a', 'iridescent', 1.22, 1.42, { hasBill: true, hasFinSail: true }),
  S('141', 'Blue Marlin', 'fish', 'swim_leap', '#1e40af', '#60a5fa', '#e0f2fe', 'stripes', 1.28, 1.38, { hasBill: true }),
  S('142', 'Barracuda', 'fish', 'sprint_run', '#64748b', '#e2e8f0', '#0f172a', 'stripes', 1.08, 1.55),
  S('143', 'Moray Eel', 'snake', 'serpentine_slither', '#3f6212', '#14b8a6', '#bef264', 'spots', 1.04, 0.78),
  S('144', 'Nautilus', 'nautilus', 'float_drift', '#f5ebe0', '#b45309', '#92400e', 'stripes', 1.02, 0.55, { hasShell: true }),
  S('145', 'Sea Otter', 'pinniped', 'float_drift', '#6b4c35', '#c8a98a', '#291c12', 'bicolor', 1.02, 0.75),
  S('146', 'Narwhal', 'whale', 'undulating_glide', '#475569', '#e2e8f0', '#fef08a', 'spots', 1.28, 0.75, { hasTusks: true }),
  S('147', 'Humpback Whale', 'whale', 'swim_leap', '#1e293b', '#94a3b8', '#38bdf8', 'bicolor', 1.42, 0.62),
  S('148', 'Giant Pacific Octopus', 'octopus', 'tentacle_wave', '#dc2626', '#fb923c', '#2dd4bf', 'spots', 1.28, 0.72),
  S('149', 'Emperor Penguin', 'bird_penguin', 'waddle_slide', '#0f172a', '#f8fafc', '#facc15', 'bicolor', 1.18, 0.85),
  S('150', 'Giant Tortoise', 'tortoise', 'slow_head_bob', '#57534e', '#292524', '#a8a29e', 'rosette', 1.28, 0.36, { hasShell: true }),
];

export const SAFARI_ANIMATION_BY_ID: Record<string, SafariSpeciesAnimationSpec> = Object.fromEntries(
  SAFARI_ANIMATION_LIST.map((spec) => [spec.safariId, spec])
);

export function getSafariAnimationSpec(giftIdOrSafariId?: string | null): SafariSpeciesAnimationSpec | null {
  if (!giftIdOrSafariId) return null;
  const cleaned = String(giftIdOrSafariId).replace(/^safari_/, '').trim();
  return SAFARI_ANIMATION_BY_ID[cleaned] || null;
}
