// The campaign: 21 sorties across 7 ranks, mirroring the structure of the
// original. Composition escalates; the briefings are fiction, not history.

export const RANKS = [
  { name: 'MIDSHIPMAN', abbr: 'MIDN' },
  { name: 'ENSIGN', abbr: 'ENS' },
  { name: 'LIEUTENANT (JG)', abbr: 'LTJG' },
  { name: 'LIEUTENANT', abbr: 'LT' },
  { name: 'LT. COMMANDER', abbr: 'LCDR' },
  { name: 'COMMANDER', abbr: 'CDR' },
  { name: 'CAPTAIN', abbr: 'CAPT' },
];

// title, brief, time of day, weather, island plan, ships, air waves, loadouts.
const SORTIES = [
  {
    title: 'FIRST LIGHT OVER KAHUNA',
    brief: 'A milk run to get you off the deck. Flatten the barracks on Kahuna and come home. Nothing out there shoots back with any conviction.',
    tod: 'day', weather: 'clear',
    plan: { barracks: 4, soldiers: 6 },
    ships: [], waves: [],
    loadouts: ['bombs'],
  },
  {
    title: 'PILLBOX ROW',
    brief: 'Kahuna garrison has dug in. Machine-gun pits along the ridge are chewing up our landing parties. Level them.',
    tod: 'day', weather: 'clear',
    plan: { barracks: 3, bunkers: 2, soldiers: 8 },
    ships: [], waves: [{ at: 45, count: 1, role: 'fighter', skill: 0.25 }],
    loadouts: ['bombs'],
  },
  {
    title: 'THE WELCOMING PARTY',
    brief: 'Two Zeros were spotted orbiting the island at dawn. Clear the air, then finish the installations.',
    tod: 'dawn', weather: 'scattered',
    plan: { barracks: 3, bunkers: 2, fuel: 1, soldiers: 8 },
    ships: [], waves: [{ at: 8, count: 2, role: 'fighter', skill: 0.3 }],
    loadouts: ['bombs', 'rockets'],
  },
  {
    title: 'FLAK ALLEY',
    brief: 'Rockets are on the racks. Anti-aircraft batteries have moved onto the high ground — they will not fall to hundred-pounders.',
    tod: 'day', weather: 'scattered',
    plan: { barracks: 3, bunkers: 2, aa: 2, soldiers: 8 },
    ships: [], waves: [{ at: 30, count: 2, role: 'fighter', skill: 0.35 }],
    loadouts: ['rockets', 'bombs'],
  },
  {
    title: 'EYES OF THE ENEMY',
    brief: 'They see us coming. Take down the search radar first, then work the rest of the island over at your leisure.',
    tod: 'day', weather: 'overcast',
    plan: { barracks: 2, bunkers: 2, aa: 2, radar: 2, soldiers: 6 },
    ships: [], waves: [{ at: 20, count: 2, role: 'fighter', skill: 0.4 }],
    loadouts: ['rockets', 'bombs'],
  },
  {
    title: 'TIN CAN',
    brief: 'A destroyer is shelling our beachhead. You get torpedoes. Drop low, drop level, and mind her guns on the way in.',
    tod: 'day', weather: 'clear',
    plan: { barracks: 2, aa: 2, soldiers: 5 },
    ships: [{ type: 'destroyer', at: 0.72 }],
    waves: [{ at: 35, count: 2, role: 'fighter', skill: 0.4 }],
    loadouts: ['torpedo', 'rockets', 'bombs'],
  },
  {
    title: 'ARMOUR ON THE BEACH',
    brief: 'Light tanks are working the coast road. They are fast and they shoot straight. Rockets, and keep your speed up.',
    tod: 'dusk', weather: 'scattered',
    plan: { barracks: 2, bunkers: 2, aa: 2, tanks: 3, soldiers: 6 },
    ships: [], waves: [{ at: 25, count: 3, role: 'fighter', skill: 0.45 }],
    loadouts: ['rockets', 'bombs'],
  },
  {
    title: 'NIGHT WORK',
    brief: 'First night sortie. You will not see the deck until you are on it. Fuel state matters more than your score tonight.',
    tod: 'night', weather: 'clear',
    plan: { barracks: 3, bunkers: 2, aa: 2, fuel: 2, soldiers: 6 },
    ships: [], waves: [{ at: 40, count: 2, role: 'fighter', skill: 0.45 }],
    loadouts: ['bombs', 'rockets'],
  },
  {
    title: 'THE TANK FARM',
    brief: 'Their fuel dumps are on the reverse slope. One good hit takes the whole field with it — do not be overhead when it goes.',
    tod: 'day', weather: 'scattered',
    plan: { barracks: 2, bunkers: 3, aa: 3, fuel: 3, soldiers: 8 },
    ships: [], waves: [{ at: 30, count: 3, role: 'fighter', skill: 0.5 }],
    loadouts: ['rockets', 'bombs'],
  },
  {
    title: 'STRIKE THE ESCORT',
    brief: 'A destroyer and a cruiser are screening a convoy. Sink both. The cruiser will take everything you have.',
    tod: 'day', weather: 'clear',
    plan: { aa: 2, bunkers: 1, soldiers: 4 },
    ships: [{ type: 'destroyer', at: 0.55 }, { type: 'cruiser', at: 0.82 }],
    waves: [{ at: 40, count: 3, role: 'fighter', skill: 0.5 }],
    loadouts: ['torpedo', 'rockets'],
  },
  {
    title: 'THEY CAME FOR THE VALIANT',
    brief: 'Bombers are inbound on our own deck. If the Valiant burns you have nowhere to land. Defend her.',
    tod: 'dawn', weather: 'overcast',
    plan: { barracks: 2, aa: 2, soldiers: 5 },
    ships: [], waves: [
      { at: 6, count: 2, role: 'bomber', skill: 0.5 },
      { at: 34, count: 2, role: 'fighter', skill: 0.55 },
      { at: 62, count: 2, role: 'bomber', skill: 0.55 },
    ],
    loadouts: ['rockets', 'bombs'],
  },
  {
    title: 'SQUALL LINE',
    brief: 'Weather is filthy and getting worse. Visibility is poor, the deck is pitching, and the island is fully alerted.',
    tod: 'dusk', weather: 'squall',
    plan: { barracks: 3, bunkers: 3, aa: 3, radar: 1, tanks: 2, soldiers: 8 },
    ships: [], waves: [{ at: 30, count: 3, role: 'fighter', skill: 0.55 }],
    loadouts: ['bombs', 'rockets'],
  },
  {
    title: 'THE BATTLEWAGON',
    brief: 'A battleship is anchored in the lee of the island. Four torpedoes will not be enough unless every one of them counts.',
    tod: 'day', weather: 'clear',
    plan: { aa: 3, bunkers: 2, soldiers: 5 },
    ships: [{ type: 'battleship', at: 0.7 }],
    waves: [{ at: 45, count: 3, role: 'fighter', skill: 0.6 }],
    loadouts: ['torpedo', 'rockets'],
  },
  {
    title: 'HORNETS NEST',
    brief: 'This island is a fighter strip. Expect them airborne before you arrive and expect them to keep coming.',
    tod: 'day', weather: 'scattered',
    plan: { barracks: 4, bunkers: 3, aa: 3, fuel: 2, radar: 1, soldiers: 10 },
    ships: [], waves: [
      { at: 4, count: 3, role: 'fighter', skill: 0.6 },
      { at: 45, count: 3, role: 'fighter', skill: 0.6 },
      { at: 85, count: 3, role: 'fighter', skill: 0.65 },
    ],
    loadouts: ['rockets', 'bombs'],
  },
  {
    title: 'MOONLIGHT ON THE STRAIT',
    brief: 'A destroyer group is running the strait under cover of dark. Torpedoes, by moonlight, with their gunners awake.',
    tod: 'night', weather: 'scattered',
    plan: { aa: 3, bunkers: 2, soldiers: 5 },
    ships: [{ type: 'destroyer', at: 0.5 }, { type: 'destroyer', at: 0.78 }],
    waves: [{ at: 40, count: 3, role: 'fighter', skill: 0.6 }],
    loadouts: ['torpedo', 'rockets'],
  },
  {
    title: 'THE FORTRESS',
    brief: 'Every ridge on this island is dug in and every approach is covered by flak. Take your time and pick it apart.',
    tod: 'day', weather: 'overcast',
    plan: { barracks: 5, bunkers: 4, aa: 5, radar: 2, fuel: 2, tanks: 3, soldiers: 12 },
    ships: [], waves: [
      { at: 25, count: 3, role: 'fighter', skill: 0.65 },
      { at: 70, count: 3, role: 'fighter', skill: 0.7 },
    ],
    loadouts: ['rockets', 'bombs'],
  },
  {
    title: 'CONVOY BREAKER',
    brief: 'Cruiser, destroyer, and a battleship in company. Sink the lot. You will be landing to rearm more than once.',
    tod: 'dusk', weather: 'clear',
    plan: { aa: 3, soldiers: 4 },
    ships: [{ type: 'destroyer', at: 0.45 }, { type: 'cruiser', at: 0.66 }, { type: 'battleship', at: 0.86 }],
    waves: [{ at: 50, count: 3, role: 'fighter', skill: 0.7 }],
    loadouts: ['torpedo', 'rockets'],
  },
  {
    title: 'BLACK SORTIE',
    brief: 'Night, full alert, and bombers already inbound on the Valiant. Nothing about this one is fair.',
    tod: 'night', weather: 'overcast',
    plan: { barracks: 4, bunkers: 3, aa: 4, radar: 2, soldiers: 10 },
    ships: [], waves: [
      { at: 10, count: 2, role: 'bomber', skill: 0.65 },
      { at: 40, count: 3, role: 'fighter', skill: 0.7 },
      { at: 80, count: 2, role: 'bomber', skill: 0.7 },
    ],
    loadouts: ['rockets', 'bombs'],
  },
  {
    title: 'FLATTOP',
    brief: 'We have found their carrier. Put her on the bottom. Her air group will be up and waiting.',
    tod: 'day', weather: 'clear',
    plan: { aa: 3, bunkers: 2, soldiers: 5 },
    ships: [{ type: 'carrier', at: 0.72 }, { type: 'destroyer', at: 0.5 }],
    waves: [
      { at: 5, count: 3, role: 'fighter', skill: 0.75 },
      { at: 55, count: 3, role: 'fighter', skill: 0.75 },
    ],
    loadouts: ['torpedo', 'rockets'],
  },
  {
    title: 'THE LAST BASTION',
    brief: 'Their strongest island position, fully garrisoned, with the fleet anchored offshore. This is the one that matters.',
    tod: 'dawn', weather: 'scattered',
    plan: { barracks: 5, bunkers: 4, aa: 5, radar: 2, fuel: 3, tanks: 4, soldiers: 14 },
    ships: [{ type: 'cruiser', at: 0.88 }],
    waves: [
      { at: 20, count: 3, role: 'fighter', skill: 0.8 },
      { at: 60, count: 3, role: 'fighter', skill: 0.8 },
      { at: 100, count: 3, role: 'fighter', skill: 0.85 },
    ],
    loadouts: ['rockets', 'bombs', 'torpedo'],
  },
  {
    title: 'WINGS OF FURY',
    brief: 'Everything they have left, in one place, at dusk. Sink the fleet, level the island, and bring the aircraft home.',
    tod: 'dusk', weather: 'squall',
    plan: { barracks: 5, bunkers: 4, aa: 6, radar: 2, fuel: 3, tanks: 4, soldiers: 14 },
    ships: [{ type: 'carrier', at: 0.9 }, { type: 'battleship', at: 0.62 }, { type: 'destroyer', at: 0.42 }],
    waves: [
      { at: 8, count: 3, role: 'fighter', skill: 0.85 },
      { at: 40, count: 2, role: 'bomber', skill: 0.8 },
      { at: 75, count: 3, role: 'fighter', skill: 0.9 },
      { at: 115, count: 3, role: 'fighter', skill: 0.9 },
    ],
    loadouts: ['torpedo', 'rockets', 'bombs'],
  },
];

/** Full mission descriptor for index 0..20. */
export function getMission(index) {
  const i = Math.max(0, Math.min(SORTIES.length - 1, index));
  const s = SORTIES[i];
  const rankIndex = Math.min(RANKS.length - 1, Math.floor(i / 3));

  // The world grows with the campaign so later islands feel like real targets.
  const carrierX = 900;
  const islandLeft = 3800 + rankIndex * 60;
  const islandWidth = 2200 + rankIndex * 420;
  const islandRight = islandLeft + islandWidth;
  const worldRight = islandRight + 1400;

  // Ships must end up in water. The `at` fraction indexes the combined length
  // of the open stretches either side of the island, never the island itself.
  const zones = [
    [carrierX + 780, islandLeft - 280],
    [islandRight + 280, worldRight - 220],
  ].filter(([a, b]) => b - a > 420);
  const waterLength = zones.reduce((sum, [a, b]) => sum + (b - a), 0);

  const placeInWater = (t) => {
    let d = t * waterLength;
    for (const [a, b] of zones) {
      const span = b - a;
      if (d <= span) return Math.round(a + d);
      d -= span;
    }
    const last = zones[zones.length - 1];
    return Math.round(last ? last[1] : carrierX + 1200);
  };

  const placed = [];
  const ships = (s.ships || []).map((sh) => {
    let x = placeInWater(sh.at);
    // Nudge apart anything that would otherwise be moored on top of another.
    let guard = 0;
    while (placed.some((px) => Math.abs(px - x) < 460) && guard++ < 20) x += 300;
    placed.push(x);
    return {
      type: sh.type,
      x,
      dir: sh.dir ?? (Math.random() < 0.5 ? -1 : 1),
    };
  });

  return {
    index: i,
    number: i + 1,
    total: SORTIES.length,
    title: s.title,
    brief: s.brief,
    rankIndex,
    rank: RANKS[rankIndex],
    timeOfDay: s.tod,
    weather: s.weather,
    seed: 1000 + i * 977,
    world: { carrierX, islandLeft, islandRight, worldLeft: 0, worldRight },
    islandHeight: 190 + rankIndex * 26,
    plan: s.plan,
    ships,
    waves: s.waves || [],
    loadouts: s.loadouts,
    aircraft: 3,
    maxAirborne: 3 + Math.floor(rankIndex / 2),
  };
}

export const MISSION_COUNT = SORTIES.length;
