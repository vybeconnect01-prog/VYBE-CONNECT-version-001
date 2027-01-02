import {
  GiftAnimationLevel,
  GiftAnimationType,
  GiftCategoryConfig,
  GiftRarity,
  GiftSoundEffect,
  GiftTier,
} from '../types/vybe';

export const VYBE_SAFARI_CATEGORY_NAMES = [
  'African Safari',
  'African Wildlife',
  'Small Wildlife',
  'Predators',
  'Birds',
  'Reptiles',
  'Amphibians',
  'Marine Animals',
  'Exotic Wildlife',
  'Rare and Premium Animals',
] as const;

export type VybeSafariCategoryName = (typeof VYBE_SAFARI_CATEGORY_NAMES)[number];

export const VYBE_SAFARI_CATEGORY_CONFIGS: GiftCategoryConfig[] = [
  { id: 'cat_safari_african_safari', name: 'African Safari', description: 'Iconic savannah encounters & classic Big Five favorites', icon: '🦁', sortOrder: 10, active: true },
  { id: 'cat_safari_african_wildlife', name: 'African Wildlife', description: 'Savannah grazers, forests & desert species across Africa', icon: '🦒', sortOrder: 11, active: true },
  { id: 'cat_safari_small_wildlife', name: 'Small Wildlife', description: 'Agile, compact & curious companions from $1 to $25', icon: '🦎', sortOrder: 12, active: true },
  { id: 'cat_safari_predators', name: 'Predators', description: 'Apex big cats, wolves, raptors & hunters', icon: '🐆', sortOrder: 13, active: true },
  { id: 'cat_safari_birds', name: 'Birds', description: 'Eagles, cranes, owls, parrots & coastal flyers', icon: '🦅', sortOrder: 14, active: true },
  { id: 'cat_safari_reptiles', name: 'Reptiles', description: 'Chameleons, tortoises, crocodilians & serpents', icon: '🐊', sortOrder: 15, active: true },
  { id: 'cat_safari_amphibians', name: 'Amphibians', description: 'Tree frogs, giant frogs & aquatic salamanders', icon: '🐸', sortOrder: 16, active: true },
  { id: 'cat_safari_marine', name: 'Marine Animals', description: 'Dolphins, sharks, whales, rays & deep-sea legends', icon: '🐋', sortOrder: 17, active: true },
  { id: 'cat_safari_exotic', name: 'Exotic Wildlife', description: 'Unique global wildlife from rainforests to polar seas', icon: '🐼', sortOrder: 18, active: true },
  { id: 'cat_safari_rare_premium', name: 'Rare and Premium Animals', description: 'Signature rare wildlife & elite showcase gifts ($100–$500)', icon: '👑', sortOrder: 19, active: true },
];

type SafariTuple = [
  safariId: string,
  name: string,
  usd: number,
  collection: 'A' | 'B' | 'C' | 'D',
  emoji: string,
  primaryCategory: VybeSafariCategoryName,
  extraCategories: VybeSafariCategoryName[],
  speciesBehavior: string,
];

// Official Vybe Safari 150-Animal Master Catalogue (100 VC = $1.00 USD)
// Every entry has a single canonical ID (`safari_001` .. `safari_150`).
const SAFARI_SEEDS: SafariTuple[] = [
  // COLLECTION A — ORIGINAL AFRICAN SAFARI (001–018)
  ['001', 'Chameleon', 1, 'A', '🦎', 'African Safari', ['Reptiles', 'Small Wildlife', 'African Wildlife'], 'Crawls slowly left to right, swivels eyes independently, shifts color subtly, pauses and exits.'],
  ['002', 'Meerkat', 2, 'A', '🐿️', 'African Safari', ['Small Wildlife', 'African Wildlife'], 'Pops upright on sentry watch, glances left and right, dips down and scurries away.'],
  ['003', 'Dwarf Mongoose', 5, 'A', '🦦', 'African Safari', ['Small Wildlife', 'African Wildlife', 'Predators'], 'Darts forward in quick bounding hops, perks ears, inspects ahead and exits.'],
  ['004', 'Dik-dik', 10, 'A', '🦌', 'African Safari', ['Small Wildlife', 'African Wildlife'], 'Steps delicately across the frame, twitches ears, bounds briskly away.'],
  ['005', 'Steenbok', 15, 'A', '🦌', 'African Safari', ['Small Wildlife', 'African Wildlife'], 'Trots alertly, freezes in a poised silhouette, leaps forward and exits.'],
  ['006', 'Jackal', 20, 'A', '🦊', 'African Safari', ['Predators', 'African Wildlife'], 'Lopes across with bushy tail raised, pauses to scent the breeze, exits smoothly.'],
  ['007', 'Baboon', 30, 'A', '🐒', 'African Safari', ['African Wildlife'], 'Strides forward, perches briefly looking out over the viewer, turns and exits.'],
  ['008', 'Warthog', 40, 'A', '🐗', 'African Safari', ['African Wildlife'], 'Trots boldly with tail straight up, pauses tossing its tusks slightly, charges off.'],
  ['009', 'Impala', 50, 'A', '🦌', 'African Safari', ['African Wildlife'], 'Bounds into frame, executes a graceful mid-air leap, lands smoothly and exits.'],
  ['010', 'Cheetah', 75, 'A', '🐆', 'African Safari', ['Predators', 'African Wildlife'], 'Sprints rapidly across the frame with fluid spine extension and exits right.'],
  ['011', 'Leopard', 100, 'A', '🐆', 'African Safari', ['Predators', 'African Wildlife', 'Rare and Premium Animals'], 'Stalks stealthily, pauses locking amber eyes on the viewer, leaps cleanly off.'],
  ['012', 'Hyena', 125, 'A', '🐺', 'African Safari', ['Predators', 'African Wildlife', 'Rare and Premium Animals'], 'Paces with rolling shoulder gait, lifts head alertly, trots across and exits.'],
  ['013', 'Lion', 150, 'A', '🦁', 'African Safari', ['Predators', 'African Wildlife', 'Rare and Premium Animals'], 'Walks left to right, pauses, faces the viewer, roars, turns and exits right.'],
  ['014', 'Zebra', 200, 'A', '🦓', 'African Safari', ['African Wildlife', 'Rare and Premium Animals'], 'Canters across showing crisp stripe contrast, tosses mane briefly, exits right.'],
  ['015', 'African Buffalo', 250, 'A', '🐃', 'African Safari', ['African Wildlife', 'Rare and Premium Animals'], 'Advances heavily, lowers curved horns in a steady nod, marches onward.'],
  ['016', 'White Rhinoceros', 300, 'A', '🦏', 'African Safari', ['African Wildlife', 'Rare and Premium Animals'], 'Treads steadily with grounded weight, turns horned head slightly, exits calmly.'],
  ['017', 'Hippopotamus', 400, 'A', '🦛', 'African Safari', ['African Wildlife', 'Rare and Premium Animals'], 'Lumbers forward, opens jaws in a wide territorial yawn, closes and exits.'],
  ['018', 'African Elephant', 500, 'A', '🐘', 'African Safari', ['African Wildlife', 'Rare and Premium Animals'], 'Walks forward with heavy poise, fans wide ears and raises its trunk high.'],

  // COLLECTION B — EXPANDED AFRICAN WILDLIFE (019–050)
  ['019', 'Gecko', 1, 'B', '🦎', 'African Wildlife', ['Reptiles', 'Small Wildlife'], 'Scurries smoothly in quick zig-zag steps, pauses nodding head, exits.'],
  ['020', 'Tree Frog', 2, 'B', '🐸', 'Amphibians', ['African Wildlife', 'Small Wildlife'], 'Crouches slightly, performs an elastic forward leap, lands softly and hops off.'],
  ['021', 'Butterfly', 3, 'B', '🦋', 'Small Wildlife', ['African Wildlife', 'Exotic Wildlife'], 'Flaps delicate wings in a buoyant figure-eight arc and flutters away.'],
  ['022', 'Hedgehog', 4, 'B', '🦔', 'Small Wildlife', ['African Wildlife'], 'Waddles briskly with twitching snout, curls gently for a beat and uncurls onward.'],
  ['023', 'African Tortoise', 5, 'B', '🐢', 'Reptiles', ['African Wildlife', 'Small Wildlife'], 'Walks slowly and steadily while extending and turning its head calmly.'],
  ['024', 'Monitor Lizard', 7, 'B', '🦎', 'Reptiles', ['African Wildlife', 'Predators'], 'Sways body side to side in low lizard stride, flicks tongue and moves on.'],
  ['025', 'Hornbill', 10, 'B', '🐦', 'Birds', ['African Wildlife', 'Small Wildlife'], 'Flaps in undulating swoops, glides briefly showcasing curved bill, flies out.'],
  ['026', 'Flamingo', 15, 'B', '🦩', 'Birds', ['African Wildlife', 'Exotic Wildlife'], 'Steps gracefully on slender legs, lifts one wing softly and curves its neck.'],
  ['027', 'Secretary Bird', 20, 'B', '🦅', 'Birds', ['African Wildlife', 'Predators'], 'Strides tall with crest feathers alert, performs a crisp foot-tap and spreads wings.'],
  ['028', 'Ostrich', 30, 'B', '🦤', 'Birds', ['African Wildlife'], 'Runs swiftly with buoyant stride and outstretched wings for balance across frame.'],
  ['029', 'African Crowned Crane', 35, 'B', '🦚', 'Birds', ['African Wildlife', 'Exotic Wildlife'], 'Dances gracefully with golden crest bobbing, opens wide wings and bows once.'],
  ['030', 'Eagle', 40, 'B', '🦅', 'Birds', ['Predators', 'African Wildlife'], 'Spreads broad wings, banks into a soaring sweep across frame and exits skyward.'],
  ['031', 'Vulture', 45, 'B', '🦅', 'Birds', ['African Wildlife'], 'Glides steadily on wide thermals with subtle wingtip adjustments and exits.'],
  ['032', 'Wildebeest', 50, 'B', '🦬', 'African Wildlife', ['African Safari'], 'Canters with characteristic rocking gallop across the savannah line.'],
  ['033', 'Kudu', 60, 'B', '🦌', 'African Wildlife', ['African Safari'], 'Steps proudly raising spiraling horns, pauses scanning horizon, moves on.'],
  ['034', 'Eland', 70, 'B', '🐂', 'African Wildlife', ['African Safari'], 'Walks tall and composed with smooth shoulder roll and steady head carriage.'],
  ['035', 'Sable Antelope', 75, 'B', '🦌', 'African Wildlife', ['African Safari', 'Rare and Premium Animals'], 'Arches neck displaying sweeping scimitar horns, trots powerfully across.'],
  ['036', 'Waterbuck', 80, 'B', '🦌', 'African Wildlife', [], 'Advances calmly, lifts ringed horns alertly and strides steadily away.'],
  ['037', 'Giraffe', 100, 'B', '🦒', 'African Wildlife', ['African Safari', 'Rare and Premium Animals'], 'Walks gracefully with long sweeping neck motion and poised stride.'],
  ['038', 'African Wild Dog', 110, 'B', '🐕', 'Predators', ['African Wildlife', 'Rare and Premium Animals'], 'Trots energetically with oversized rounded ears angled forward, exits fast.'],
  ['039', 'Crocodile', 125, 'B', '🐊', 'Reptiles', ['Predators', 'African Wildlife', 'Rare and Premium Animals'], 'Glides low with undulating tail sweep, opens jaws briefly and continues forward.'],
  ['040', 'Camel', 150, 'B', '🐪', 'African Wildlife', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Paces calmly with rhythmic swaying gait, turns head briefly and moves onward.'],
  ['041', 'Ostrich Pair', 175, 'B', '🦤', 'Birds', ['African Wildlife', 'Rare and Premium Animals'], 'Synchronized pair strides gracefully together, lifting wings in tandem.'],
  ['042', 'Giant Forest Hog', 200, 'B', '🐗', 'African Wildlife', ['Rare and Premium Animals'], 'Advances heavily through the frame with bold bristle posture and steady stride.'],
  ['043', 'Gorilla', 225, 'B', '🦍', 'African Wildlife', ['Rare and Premium Animals'], 'Knuckle-walks forward, rises upright for a natural chest-display gesture and exits.'],
  ['044', 'Chimpanzee', 250, 'B', '🐒', 'African Wildlife', ['Rare and Premium Animals'], 'Bounds forward energetically, pauses waving an arm in a lively greet and exits.'],
  ['045', 'Polar Bear', 275, 'B', '🐻‍❄️', 'Predators', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Walks with heavy arctic poise, pauses raising snout to the breeze and exits.'],
  ['046', 'Brown Bear', 300, 'B', '🐻', 'Predators', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Strides powerfully, briefly rises tall on hind legs, drops forward and exits.'],
  ['047', 'Tiger', 350, 'B', '🐅', 'Predators', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Prowls with muscular striped grace, pauses with low roar and exits smoothly.'],
  ['048', 'Black Panther', 400, 'B', '🐆', 'Predators', ['African Wildlife', 'Rare and Premium Animals'], 'Emerges silently, circles into a sleek crouching leap and glides out of frame.'],
  ['049', 'White Lion', 450, 'B', '🦁', 'Predators', ['African Safari', 'African Wildlife', 'Rare and Premium Animals'], 'Walks with luminous ivory mane, turns toward viewer, delivers majestic roar and exits.'],
  ['050', 'Golden Eagle', 500, 'B', '🦅', 'Birds', ['Predators', 'Rare and Premium Animals'], 'Sweeps downward with blazing golden wingbeats, banks majestically and ascends out.'],

  // COLLECTION C — GLOBAL WILDLIFE (051–100)
  ['051', 'Red Fox', 3, 'C', '🦊', 'Small Wildlife', ['Predators', 'Exotic Wildlife'], 'Trots lightly with fluffy tipped tail, performs a playful hop and dashes off.'],
  ['052', 'Raccoon', 5, 'C', '🦝', 'Small Wildlife', ['Exotic Wildlife'], 'Waddles briskly, pauses rubbing front paws curiously, glances around and exits.'],
  ['053', 'Rabbit', 2, 'C', '🐇', 'Small Wildlife', ['Exotic Wildlife'], 'Hops softly with twitching upright ears, pauses upright and bounds out.'],
  ['054', 'Squirrel', 1, 'C', '🐿️', 'Small Wildlife', ['Exotic Wildlife'], 'Scampers quickly, curls bushy tail upward on pause, darts out swiftly.'],
  ['055', 'Sloth', 10, 'C', '🦥', 'Exotic Wildlife', ['Small Wildlife'], 'Moves in calm deliberate slow motion, turns head gently with serene pause.'],
  ['056', 'Koala', 15, 'C', '🐨', 'Exotic Wildlife', ['Small Wildlife'], 'Climbs gently into view, tilts round fuzzy ears and blinks calmly before exiting.'],
  ['057', 'Kangaroo', 25, 'C', '🦘', 'Exotic Wildlife', [], 'Bounds across in rhythmic high kangaroo leaps stabilized by long tail.'],
  ['058', 'Wallaby', 12, 'C', '🦘', 'Exotic Wildlife', ['Small Wildlife'], 'Springs nimbly in brisk low hops, pauses attentively and springs away.'],
  ['059', 'Panda', 50, 'C', '🐼', 'Exotic Wildlife', [], 'Ambles warmly, rolls playfully sideways once, sits upright and waves onward.'],
  ['060', 'Snow Leopard', 150, 'C', '🐆', 'Predators', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Bounds gracefully over high air with thick balancing tail sweeping smoothly.'],
  ['061', 'Arctic Wolf', 100, 'C', '🐺', 'Predators', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Trots cleanly through frost light, raises muzzle in quiet howl pose and exits.'],
  ['062', 'Grey Wolf', 75, 'C', '🐺', 'Predators', ['Exotic Wildlife'], 'Paces deliberately, pauses facing viewer intently, turns and lopes onward.'],
  ['063', 'Red Panda', 35, 'C', '🐼', 'Exotic Wildlife', ['Small Wildlife'], 'Steps softly with ringed tail swaying, stands briefly raising paws and trots on.'],
  ['064', 'Lynx', 80, 'C', '🐈', 'Predators', ['Exotic Wildlife'], 'Prowls quietly showing tufted ears, pauses scanning sharply and pads out.'],
  ['065', 'Bobcat', 60, 'C', '🐈', 'Predators', ['Exotic Wildlife'], 'Advances low and poised, makes a crisp forward spring and slips cleanly off.'],
  ['066', 'Moose', 100, 'C', '🫎', 'Exotic Wildlife', ['Rare and Premium Animals'], 'Strides solidly with broad palmated antlers swaying gently and exits steadily.'],
  ['067', 'Reindeer', 40, 'C', '🦌', 'Exotic Wildlife', [], 'Prances briskly with lifted head and crisp branching antlers across frame.'],
  ['068', 'Bison', 125, 'C', '🦬', 'Exotic Wildlife', ['Rare and Premium Animals'], 'Marches with massive shoulder hump momentum, snorts softly and continues on.'],
  ['069', 'Yak', 90, 'C', '🐃', 'Exotic Wildlife', [], 'Plods steadily with thick flowing skirt coat swaying softly left to right.'],
  ['070', 'Mountain Goat', 50, 'C', '🐐', 'Exotic Wildlife', [], 'Steps with sure-footed agility along an invisible ridge line and exits neatly.'],
  ['071', 'Peacock', 75, 'C', '🦚', 'Birds', ['Exotic Wildlife'], 'Struts proudly, fans shimmering iridescent tail plumes wide and folds away.'],
  ['072', 'Parrot', 20, 'C', '🦜', 'Birds', ['Small Wildlife', 'Exotic Wildlife'], 'Flaps vibrantly, tilts head playfully mid-hover and darts cleanly off.'],
  ['073', 'Macaw', 45, 'C', '🦜', 'Birds', ['Exotic Wildlife'], 'Sweeps wide scarlet-and-blue wings in a long rhythmic arc across frame.'],
  ['074', 'Toucan', 25, 'C', '🦤', 'Birds', ['Small Wildlife', 'Exotic Wildlife'], 'Bobs colorful oversized bill through a cheerful buoyant flight glide.'],
  ['075', 'Owl', 30, 'C', '🦉', 'Birds', ['Predators', 'Exotic Wildlife'], 'Turns head smoothly to face viewer, spreads silent feathered wings and glides out.'],
  ['076', 'Falcon', 100, 'C', '🦅', 'Birds', ['Predators', 'Rare and Premium Animals'], 'Executes a razor-sharp stoop dive, levels out swiftly and shoots off right.'],
  ['077', 'Swan', 60, 'C', '🦢', 'Birds', ['Exotic Wildlife'], 'Glides gracefully with S-curved neck and subtle arched wing flourish.'],
  ['078', 'Pelican', 35, 'C', '🦤', 'Birds', ['Exotic Wildlife'], 'Sweeps smoothly just above the horizon line with steady rhythmic wingbeats.'],
  ['079', 'Kingfisher', 15, 'C', '🐦', 'Birds', ['Small Wildlife', 'Exotic Wildlife'], 'Hovers rapidly in crisp turquoise flash, darts diagonally and zips out.'],
  ['080', 'Penguin', 50, 'C', '🐧', 'Birds', ['Marine Animals', 'Exotic Wildlife'], 'Waddles charmingly, drops onto belly for a joyful slide and exits right.'],
  ['081', 'Great White Shark', 250, 'C', '🦈', 'Marine Animals', ['Predators', 'Rare and Premium Animals'], 'Cruises powerfully with sinusoidal tail drive and sleek dorsal silhouette.'],
  ['082', 'Dolphin', 100, 'C', '🐬', 'Marine Animals', ['Rare and Premium Animals'], 'Swims swiftly into frame, performs a graceful arcing leap and dives away.'],
  ['083', 'Blue Whale', 500, 'C', '🐋', 'Marine Animals', ['Rare and Premium Animals'], 'Glides majestically across the entire stage with slow powerful fluke sweep.'],
  ['084', 'Orca', 400, 'C', '🐋', 'Marine Animals', ['Predators', 'Rare and Premium Animals'], 'Breaches boldly in crisp monochrome contrast, arcs cleanly and glides out.'],
  ['085', 'Sea Turtle', 25, 'C', '🐢', 'Marine Animals', ['Reptiles', 'Small Wildlife'], 'Flies calmly through water with long sweeping flipper strokes.'],
  ['086', 'Octopus', 75, 'C', '🐙', 'Marine Animals', ['Exotic Wildlife'], 'Pulses mantle softly while moving all eight curling tentacles independently.'],
  ['087', 'Giant Squid', 200, 'C', '🦑', 'Marine Animals', ['Rare and Premium Animals'], 'Propels gracefully with trailing long tentacles and rhythmic fin ripples.'],
  ['088', 'Manta Ray', 150, 'C', '🐟', 'Marine Animals', ['Rare and Premium Animals'], 'Soars effortlessly with broad undulating pectoral wing waves.'],
  ['089', 'Stingray', 50, 'C', '🐟', 'Marine Animals', [], 'Glides smoothly in sweeping horizontal wave motion with trailing tail whip.'],
  ['090', 'Seahorse', 10, 'C', '🐠', 'Marine Animals', ['Small Wildlife'], 'Floats upright bobbing delicately while curled tail gently sways.'],
  ['091', 'Jellyfish', 20, 'C', '🪼', 'Marine Animals', ['Small Wildlife'], 'Pulses translucent bell upward while trailing silky drifting tentacles.'],
  ['092', 'Lobster', 15, 'C', '🦞', 'Marine Animals', ['Small Wildlife'], 'Marches smoothly raising articulated claws gently before reversing cleanly.'],
  ['093', 'Crab', 5, 'C', '🦀', 'Marine Animals', ['Small Wildlife'], 'Scuttles sideways briskly, raises pincers once and zips cleanly out.'],
  ['094', 'Sea Lion', 80, 'C', '🦭', 'Marine Animals', ['Exotic Wildlife'], 'Porpoises smoothly through frame, turns whiskered head up and glides off.'],
  ['095', 'Walrus', 125, 'C', '🦭', 'Marine Animals', ['Rare and Premium Animals'], 'Glides heavily showcasing twin ivory tusks and calm sweeping flipper motion.'],
  ['096', 'Seal', 40, 'C', '🦭', 'Marine Animals', [], 'Swims playfully with a gentle barrel roll and bright curious glance.'],
  ['097', 'Komodo Dragon', 175, 'C', '🦎', 'Reptiles', ['Predators', 'Exotic Wildlife', 'Rare and Premium Animals'], 'Walks heavily swaying muscular tail, flicks forked tongue and strides on.'],
  ['098', 'Iguana', 20, 'C', '🦎', 'Reptiles', ['Small Wildlife', 'Exotic Wildlife'], 'Steps smoothly displaying dorsal ridge crest, nods twice and moves forward.'],
  ['099', 'Python Snake', 100, 'C', '🐍', 'Reptiles', ['Predators', 'Rare and Premium Animals'], 'Slithers smoothly in wide muscular S-curves across the screen.'],
  ['100', 'Anaconda', 300, 'C', '🐍', 'Reptiles', ['Predators', 'Exotic Wildlife', 'Rare and Premium Animals'], 'Coils and glides powerfully with deep sinuous serpentine undulation.'],

  // COLLECTION D — RARE AFRICAN WILDLIFE AND MARINE COLLECTION (101–150)
  ['101', 'African Civet', 5, 'D', '🦡', 'African Wildlife', ['Small Wildlife', 'Predators'], 'Trots stealthily with banded coat markings and alert low posture.'],
  ['102', 'Aardvark', 10, 'D', '🦔', 'African Wildlife', ['Small Wildlife'], 'Shuffles steadily with long snout angled down and tubular ears swiveling.'],
  ['103', 'Pangolin', 15, 'D', '🦔', 'African Wildlife', ['Small Wildlife', 'Exotic Wildlife'], 'Walks deliberately balancing armored scaled tail cleanly off the ground.'],
  ['104', 'Caracal', 25, 'D', '🐈', 'African Wildlife', ['Predators', 'Small Wildlife'], 'Stalks smoothly showing long black ear tufts, performs a crisp vertical leap.'],
  ['105', 'Serval', 30, 'D', '🐆', 'African Wildlife', ['Predators'], 'Steps tall on slender legs, tilts large radar ears and executes a neat pounce.'],
  ['106', 'Fennec Fox', 10, 'D', '🦊', 'African Wildlife', ['Small Wildlife', 'Exotic Wildlife'], 'Trots lightly bobbing oversized ears, spins briskly and darts out.'],
  ['107', 'Bat', 5, 'D', '🦇', 'Small Wildlife', ['African Wildlife'], 'Flaps leathery wings swiftly along an agile swooping flight line.'],
  ['108', 'Fruit Bat', 10, 'D', '🦇', 'African Wildlife', ['Small Wildlife', 'Exotic Wildlife'], 'Glides smoothly with wide slow wingbeats against twilight depth.'],
  ['109', 'Porcupine', 15, 'D', '🦔', 'African Wildlife', ['Small Wildlife'], 'Marches calmly raising bristled crest quills briefly before lowering and exiting.'],
  ['110', 'Honey Badger', 40, 'D', '🦡', 'African Wildlife', ['Predators', 'African Safari'], 'Strides fearlessly low to the ground with brisk determined momentum.'],
  ['111', 'African Hare', 3, 'D', '🐇', 'African Wildlife', ['Small Wildlife'], 'Sprints in nimble zig-zag bounds with long ears swept neatly back.'],
  ['112', 'Springbok', 25, 'D', '🦌', 'African Wildlife', ['African Safari'], 'Performs an athletic pronking spring bounce and sails cleanly onward.'],
  ['113', 'Gemsbok', 50, 'D', '🦌', 'African Wildlife', ['African Safari'], 'Trots strikingly with long straight spear horns silhouetted cleanly.'],
  ['114', 'Nyala', 60, 'D', '🦌', 'African Wildlife', [], 'Steps quietly with striped flank coat and spiral horns lifted gracefully.'],
  ['115', 'Roan Antelope', 75, 'D', '🦌', 'African Wildlife', [], 'Paces boldly showing swept-back horns and crisp facial contrast.'],
  ['116', 'Bongo Antelope', 100, 'D', '🦌', 'African Wildlife', ['Rare and Premium Animals'], 'Emerges calmly displaying chestnut white-striped coat and tilted horns.'],
  ['117', 'Hartebeest', 45, 'D', '🦌', 'African Wildlife', [], 'Gallops with brisk sloping stride across the savannah horizon.'],
  ['118', 'Topi', 35, 'D', '🦌', 'African Wildlife', [], 'Canters alertly with sleek dark-shouldered poise and smooth head bob.'],
  ['119', 'Reedbuck', 30, 'D', '🦌', 'African Wildlife', [], 'Bounds gently with flashing white tail tuft and neat hooked horns.'],
  ['120', 'Klipspringer', 20, 'D', '🦌', 'African Wildlife', ['Small Wildlife'], 'Hops with pinpoint balance across elevated imaginary ledges and pauses alert.'],
  ['121', 'Mandrill', 100, 'D', '🐒', 'African Wildlife', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Strides confidently with vivid facial palette, pauses looking forward and exits.'],
  ['122', 'Colobus Monkey', 35, 'D', '🐒', 'African Wildlife', ['Exotic Wildlife'], 'Leaps gracefully with sweeping white mantle hair and long plumed tail trailing.'],
  ['123', 'Vervet Monkey', 15, 'D', '🐒', 'African Wildlife', ['Small Wildlife'], 'Darts playfully forward, performs a quick agile hop and scampers off.'],
  ['124', 'Red River Hog', 50, 'D', '🐗', 'African Wildlife', ['Exotic Wildlife'], 'Trots brightly with tufted ears and russet coat moving smoothly right.'],
  ['125', 'African Golden Cat', 150, 'D', '🐈', 'Predators', ['African Wildlife', 'Rare and Premium Animals'], 'Prowls softly with rare amber coat, pauses sharply and glides away.'],
  ['126', 'Snowy Owl', 75, 'D', '🦉', 'Birds', ['Predators', 'Exotic Wildlife'], 'Rotates head calmly, spreads pure white wings and glides silently out.'],
  ['127', 'Bald Eagle', 150, 'D', '🦅', 'Birds', ['Predators', 'Rare and Premium Animals'], 'Soars broadly showing white crown and tail fan before banking swiftly away.'],
  ['128', 'Harpy Eagle', 200, 'D', '🦅', 'Birds', ['Predators', 'Exotic Wildlife', 'Rare and Premium Animals'], 'Flies deliberately with double-crest feathers raised and powerful broad wings.'],
  ['129', 'Shoebill', 125, 'D', '🦤', 'Birds', ['African Wildlife', 'Rare and Premium Animals'], 'Steps with prehistoric stillness, slowly raises broad shoe-shaped bill and bows.'],
  ['130', 'King Cobra', 200, 'D', '🐍', 'Reptiles', ['Predators', 'Exotic Wildlife', 'Rare and Premium Animals'], 'Slithers in, rises dramatically flaring wide neck hood, sways steadily and exits.'],
  ['131', 'Black Mamba', 150, 'D', '🐍', 'Reptiles', ['Predators', 'African Wildlife', 'Rare and Premium Animals'], 'Glides rapidly with sleek elongated grace and raised alert head sweep.'],
  ['132', 'Green Tree Python', 75, 'D', '🐍', 'Reptiles', ['Exotic Wildlife'], 'Uncoils smoothly in emerald loops, drifts forward sinuously and retreats.'],
  ['133', 'Panther Chameleon', 50, 'D', '🦎', 'Reptiles', ['African Wildlife', 'Exotic Wildlife'], 'Crawls steadily transitioning vivid turquoise-to-emerald sheen while eyes swivel.'],
  ['134', 'Goliath Frog', 100, 'D', '🐸', 'Amphibians', ['African Wildlife', 'Rare and Premium Animals'], 'Crouches deeply, launches a huge athletic leap forward and lands smoothly.'],
  ['135', 'Axolotl', 25, 'D', '🦎', 'Amphibians', ['Small Wildlife', 'Exotic Wildlife', 'Marine Animals'], 'Swims gently with feathery external gills waving softly and serene glide.'],
  ['136', 'Electric Eel', 125, 'D', '🐟', 'Marine Animals', ['Predators', 'Exotic Wildlife', 'Rare and Premium Animals'], 'Undulates sleek ribbon fin across screen with crisp turquoise pulse ripples.'],
  ['137', 'Hammerhead Shark', 200, 'D', '🦈', 'Marine Animals', ['Predators', 'Rare and Premium Animals'], 'Cruises with wide T-shaped head sweeping smoothly side to side.'],
  ['138', 'Whale Shark', 350, 'D', '🦈', 'Marine Animals', ['Rare and Premium Animals'], 'Glides serenely showing subtle spotted expanse and calm sweeping caudal fin.'],
  ['139', 'Swordfish', 100, 'D', '🐟', 'Marine Animals', ['Predators', 'Rare and Premium Animals'], 'Slices rapidly across frame with elongated bill and high crescent dorsal fin.'],
  ['140', 'Sailfish', 125, 'D', '🐟', 'Marine Animals', ['Predators', 'Rare and Premium Animals'], 'Bursts swiftly raising dramatic iridescent dorsal sail fin across the view.'],
  ['141', 'Blue Marlin', 175, 'D', '🐟', 'Marine Animals', ['Predators', 'Rare and Premium Animals'], 'Arcs rapidly from deep glide into a sleek leaping exit right.'],
  ['142', 'Barracuda', 75, 'D', '🐟', 'Marine Animals', ['Predators'], 'Darts sleekly in silver burst, holds brief poised glide and shoots off.'],
  ['143', 'Moray Eel', 50, 'D', '🐍', 'Marine Animals', ['Reptiles', 'Predators'], 'Waves sinuous ribbon body smoothly forward with alert head tilt.'],
  ['144', 'Nautilus', 100, 'D', '🐚', 'Marine Animals', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Drifts backward gracefully showing spiral pearlescent shell and tiny swaying arms.'],
  ['145', 'Sea Otter', 75, 'D', '🦦', 'Marine Animals', ['Small Wildlife', 'Exotic Wildlife'], 'Floats serenely on its back kicking tail gently with paws tucked neatly.'],
  ['146', 'Narwhal', 250, 'D', '🐋', 'Marine Animals', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Glides calmly extending spiral ivory tusk diagonally through shimmering arc.'],
  ['147', 'Humpback Whale', 300, 'D', '🐋', 'Marine Animals', ['Rare and Premium Animals'], 'Performs a towering graceful breach, sweeping broad pectoral fins as it exits.'],
  ['148', 'Giant Pacific Octopus', 250, 'D', '🐙', 'Marine Animals', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Billows smoothly outward with sweeping independent multi-tentacle choreography.'],
  ['149', 'Emperor Penguin', 150, 'D', '🐧', 'Birds', ['Marine Animals', 'Exotic Wildlife', 'Rare and Premium Animals'], 'Marches regally upright with golden collar sheen, dips into a smooth slide and exits.'],
  ['150', 'Giant Tortoise', 200, 'D', '🐢', 'Reptiles', ['Exotic Wildlife', 'Rare and Premium Animals'], 'Walks slowly with ancient domed shell poise, lifting and turning head steadily.'],
];

export interface SafariPricingDeps {
  vcPerUsd: number;
  coinToKesRate: number;
  creatorSharePercent: number;
  getTierSpecForCost: (
    costVc: number,
    id: string
  ) => {
    rarity: GiftRarity;
    animationLevel: GiftAnimationLevel;
    animationType: GiftAnimationType;
    animationAsset: string;
    soundEffect: GiftSoundEffect;
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function buildVybeSafariGifts(deps: SafariPricingDeps): GiftTier[] {
  return SAFARI_SEEDS.map(
    ([
      safariId,
      name,
      usd,
      collection,
      emoji,
      primaryCategory,
      extraCategories,
      speciesBehavior,
    ]) => {
      const id = `safari_${safariId}`;
      // Exact official Vybe Connect conversion: 100 VC = $1.00 USD
      const costVc = Math.round(usd * deps.vcPerUsd);
      const tier = deps.getTierSpecForCost(costVc, id);
      const kesValue = round2(costVc * deps.coinToKesRate);
      const usdValue = round2(usd);
      const creatorEarningsKes = round4(
        kesValue * (deps.creatorSharePercent / 100)
      );
      const platformCommissionKes = round4(kesValue - creatorEarningsKes);

      const uniqueCategories = Array.from(
        new Set<string>([primaryCategory, ...extraCategories])
      );

      return {
        id,
        safariId,
        name,
        category: primaryCategory,
        categories: uniqueCategories,
        collection,
        speciesBehavior,
        reservedModelPath: `vybe-uploads/models3d/official-vybeconnect01/safari_${safariId}.glb`,
        reservedArtworkPath: `vybe-uploads/artwork/official-vybeconnect01/safari_${safariId}.webp`,
        emoji,
        minorRestricted: costVc > 500,
        costVc,
        kesValue,
        usdValue,
        creatorEarningsKes,
        platformCommissionKes,
        rarity: tier.rarity,
        animationLevel: tier.animationLevel,
        animationType: tier.animationType,
        animationAsset: `vybe-safari-3d-${safariId}`,
        soundEffect: tier.soundEffect,
        active: true,
        description: `Vybe Safari · ${name} (${uniqueCategories.join(' · ')}) · $${usd} (${costVc.toLocaleString()} VC)`,
      };
    }
  );
}

export function isSafariGift(gift: Pick<GiftTier, 'id' | 'safariId'>): boolean {
  return Boolean(gift.safariId || gift.id.startsWith('safari_'));
}

export function giftMatchesCategory(
  gift: Pick<GiftTier, 'id' | 'category' | 'categories' | 'safariId'>,
  categoryName: string
): boolean {
  if (!categoryName || categoryName === 'All') return true;
  if (categoryName === 'Vybe Safari') {
    return Boolean(gift.safariId || gift.id?.startsWith?.('safari_'));
  }
  if (gift.category === categoryName) return true;
  return Array.isArray(gift.categories) && gift.categories.includes(categoryName);
}
