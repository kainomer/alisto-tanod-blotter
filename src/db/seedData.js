// Made-up sample data used by the seed script. No real people.
export const DEMO_PASSWORD = 'Bolasi@2026';

// Purok names are sample names (the real purok list should come from the barangay).
// Their locations follow Bolasi's real geography from OpenStreetMap: Highway 55 runs
// SW-NE through the middle, the beach is on the Lingayen Gulf to the west, fish ponds
// sit north of the river on the south side. `points` are [lat, lng] spots on real
// roads in each area; the first one is the purok marker and incident pins are placed
// near one of them so they land on streets, not in the sea or the river.
// `places` are location phrases that actually fit that part of the barangay.
// Purok names: Bagket is placed by Bagket Bridge on OpenStreetMap (Highway 55 river crossing).
// Saldo is a real place in Bolasi but its exact location is not yet confirmed. The others are
// numbered until the barangay confirms their names (change them here and run `npm run seed`).
export const PUROKS = [
  {
    code: 'P1', name: 'Purok 1', landmark: 'Bolasi Elementary School, Highway 55',
    points: [[16.1481, 120.4231], [16.1485, 120.4215], [16.1494, 120.4236], [16.1478, 120.4226], [16.1497, 120.4232]],
    places: ['in front of Bolasi Elementary School', 'along Highway 55 near the school', 'at the waiting shed on Highway 55', 'beside a sari-sari store near the school'],
  },
  {
    code: 'P2', name: 'Purok 2 Saldo', landmark: 'Barangay road east of Highway 55',
    points: [[16.1478, 120.4264], [16.1474, 120.4249], [16.1491, 120.4269], [16.1503, 120.4280], [16.1469, 120.4258]],
    places: ['along the barangay road east of the highway', 'at the corner of the east barangay road and Highway 55', 'near the water pump on the east road'],
  },
  {
    code: 'P3', name: 'Purok 3', landmark: 'Inner roads west of Highway 55, near the orchard',
    points: [[16.1515, 120.4212], [16.1499, 120.4186], [16.1530, 120.4192], [16.1542, 120.4205], [16.1505, 120.4230]],
    places: ['along the inner road west of the highway', 'near the orchard west of the highway', 'at the dead end of the inner road'],
  },
  {
    code: 'P4', name: 'Purok 4 Bagket', landmark: 'Highway 55 near Bagket Bridge (river crossing)',
    points: [[16.1457, 120.4208], [16.1461, 120.4216], [16.1448, 120.4205], [16.1461, 120.4252], [16.1455, 120.4249]],
    places: ['near the river crossing on Highway 55', 'along the riverbank', 'at the side road by the river'],
  },
  {
    code: 'P5', name: 'Purok 5', landmark: 'North end of Highway 55, near the chapel',
    points: [[16.1529, 120.4257], [16.1523, 120.4250], [16.1535, 120.4255], [16.1531, 120.4252], [16.1525, 120.4247]],
    places: ['along Highway 55 near the chapel', 'at the side road beside the chapel', 'at the northern end of Highway 55 before Mabilao'],
  },
  {
    code: 'P6', name: 'Purok 6', landmark: 'Fish ponds north of the river',
    points: [[16.1450, 120.4176], [16.1443, 120.4175], [16.1453, 120.4173], [16.1446, 120.4162], [16.1437, 120.4172]],
    places: ['along the fish pond dikes', 'on the road to the fish ponds', 'near the bangus pond huts'],
  },
  {
    code: 'P7', name: 'Purok 7', landmark: 'Beach front along the Lingayen Gulf',
    points: [[16.1473, 120.4139], [16.1465, 120.4134], [16.1478, 120.4150], [16.1487, 120.4162], [16.1468, 120.4155]],
    places: ['at the beach front', 'along the beach access road', 'near the fishing boats on the shore'],
  },
];

export const FIRST_NAMES = [
  'Ramon', 'Teresita', 'Rogelio', 'Marites', 'Danilo', 'Erlinda', 'Arnel', 'Rowena', 'Jerome', 'Lorna',
  'Ricardo', 'Gemma', 'Edgardo', 'Cristina', 'Noel', 'Mylene', 'Reynaldo', 'Josephine', 'Rolando', 'Analyn',
  'Ferdinand', 'Shirley', 'Alfredo', 'Liza', 'Romeo', 'Imelda', 'Benjamin', 'Corazon', 'Nestor', 'Maricel',
  'Jun', 'Aileen', 'Wilfredo', 'Rosalie', 'Ernesto', 'Jocelyn', 'Virgilio', 'Charito', 'Leonardo', 'Divina',
];

export const LAST_NAMES = [
  'Abalos', 'Bautista', 'Caronan', 'De Guzman', 'Estrada', 'Fernandez', 'Gamboa', 'Ignacio', 'Javier', 'Lomibao',
  'Macaraeg', 'Nable', 'Oca', 'Padilla', 'Quiambao', 'Rosario', 'Sison', 'Tamayo', 'Untalan', 'Viray',
  'Aquino', 'Biagtan', 'Cayabyab', 'Datuin', 'Ebreo', 'Frias', 'Garcia', 'Manaois', 'Ocampo', 'Perez',
];


/** Title and narrative templates per category. {c} complainant, {r} respondent, {place}, {purok}. */
export const TEMPLATES = {
  theft: [
    ['Missing motorcycle helmet', '{c} reported that a motorcycle helmet left on a parked motorcycle {place} was taken. A neighbor saw an unknown person walking toward the highway. Tanods searched the area but did not recover the item.'],
    ['Stolen chickens from backyard pen', '{c} reported that three native chickens were missing from the backyard pen in {purok}. The pen latch was found open in the morning. {c} suspects {r}, who was seen nearby late at night.'],
  ],
  physical_injury: [
    ['Fistfight after a basketball game', '{c} and {r} had an argument over a foul during a pickup game {place}. The argument turned into a fistfight. {c} had a small cut on the lip. Tanods separated the two and brought them to the barangay hall.'],
    ['Altercation during a drinking session', '{c} reported being pushed and slapped by {r} during a drinking session {place}. Both parties were advised to come back sober for a meeting with the barangay secretary.'],
  ],
  threats: [
    ['Verbal threats over a parking spot', '{c} reported that {r} shouted threats at them after an argument about a tricycle parked {place}. No one was hurt. Both parties were asked to attend a mediation meeting.'],
    ['Defamatory remarks posted online', '{c} reported that {r} posted insulting remarks about their family on social media. {c} brought screenshots to the barangay hall and asked for mediation.'],
  ],
  noise: [
    ['Loud videoke past 10 PM', 'Residents of {purok} complained about loud videoke {place} going on past 10 PM. {r}, the owner of the unit, was reminded of the barangay noise ordinance and turned it off.'],
    ['Repeated loud music at night', '{c} reported loud music from the house of {r} for the third night in a row. Tanods visited and gave a verbal warning.'],
  ],
  public_disturbance: [
    ['Shouting and scandal on the road', '{r} was shouting and challenging passersby {place} around midnight. Residents called the tanod hotline. Tanods calmed the person and brought them home to their family.'],
  ],
  intoxication: [
    ['Intoxicated person lying on the road', 'Tanods on patrol found {r} asleep and intoxicated {place}. The person was assisted home and the family was advised.'],
  ],
  trespassing: [
    ['Unauthorized entry into a fenced lot', '{c} reported that {r} entered their fenced lot in {purok} without permission to gather coconuts. Both parties were invited to the barangay hall.'],
  ],
  vandalism: [
    ['Graffiti on the waiting shed', '{c}, a barangay kagawad, reported spray paint graffiti on the waiting shed {place}. Tanods checked nearby residents but no one admitted to it.'],
    ['Broken window of a store', '{c} reported that the window of their store {place} was broken with a stone. {r} was named by a witness.'],
  ],
  property_dispute: [
    ['Boundary fence dispute between neighbors', '{c} complained that {r} moved the bamboo fence about one meter into their lot in {purok}. Both parties agreed to bring their land documents to a mediation meeting.'],
  ],
  unpaid_debt: [
    ['Unpaid loan for store goods', '{c}, a sari-sari store owner, reported that {r} has not paid a store credit (utang) for over three months despite several reminders. {c} asked the barangay to mediate a payment plan.'],
    ['Unpaid personal loan', '{c} reported that {r} borrowed money for a fishing boat engine repair and has not paid back as agreed.'],
  ],
  animal: [
    ['Dog bite incident', '{c} was bitten on the leg by a dog owned by {r} {place}. The victim was referred to the rural health unit for anti-rabies vaccination.'],
    ['Stray goats eating crops', '{c} reported that goats owned by {r} entered their vegetable plot and ate the crops in {purok}.'],
  ],
  traffic: [
    ['Tricycle and bicycle collision', 'A tricycle driven by {r} and a bicycle ridden by {c} collided {place}. The cyclist had minor scratches. Both agreed to settle repair costs at the barangay.'],
  ],
  lost_found: [
    ['Found wallet turned over to tanods', '{c} turned over a wallet found {place} to the tanods on duty. The wallet was logged and kept at the barangay hall for the owner to claim.'],
  ],
  other: [
    ['Fallen tree branch blocking the road', 'A large branch fell across the road {place} after strong winds. Tanods placed warning signs and coordinated with residents to clear it.'],
  ],
};

/** How often each category appears in the sample data (weights). */
export const CATEGORY_WEIGHTS = {
  noise: 8, physical_injury: 6, theft: 6, unpaid_debt: 6, threats: 5, animal: 5, property_dispute: 4,
  intoxication: 4, public_disturbance: 4, vandalism: 3, trespassing: 3, traffic: 3, lost_found: 2, other: 2,
};

export const PATROL_OBSERVATIONS = {
  routine: [
    'Checked the barangay road and waiting shed. All clear.',
    'Roved around the purok. Street lights working, no unusual activity.',
    'Checked the beach front cottages. Visitors reminded of the 10 PM curfew on loud music.',
    'Visited the fish landing area. Boats secured, no unusual activity.',
    'Checked the school gate and perimeter fence. Gate locked.',
  ],
  observation: [
    'Street light near the chapel is busted. Reported to the barangay hall for repair.',
    'Group of young adults drinking near the basketball court. Advised to keep noise down.',
    'Unfamiliar motorcycle parked for hours near the store. Plate number noted.',
    'Water pipe leak along the road. Informed the water district hotline.',
  ],
  incident: [
    'Responded to a call about a heated argument. Parties separated and invited to the barangay hall.',
    'Assisted at the scene of a minor road collision. Traffic managed until the vehicles were moved.',
  ],
  assistance: [
    'Assisted an elderly resident going home from the wake.',
    'Helped a resident bring a sick family member to the tricycle terminal.',
    'Assisted motorists during heavy rain near the flooded portion of the road.',
  ],
};
