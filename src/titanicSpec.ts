// Single source of truth for every dimension. 1 unit = 1 metre.
// Ship frame: +X forward (stem at +HALF_LOA), +Y up, +Z starboard, Y=0 at the load waterline amidships.

export const LOA = 269.1;
export const LBP = 259.1;
export const HALF_LOA = LOA / 2; // 134.55
export const STEM_X = HALF_LOA;
export const STERN_X = -HALF_LOA;
export const AFT_PERP_X = STEM_X - LBP; // rudder post, -124.55
export const BEAM = 28.2;
export const HALF_BEAM = BEAM / 2;
export const DRAFT = 10.54;
export const KEEL_Y = -DRAFT;

/** Convert a distance measured aft of the stem to ship-frame X. */
export const aftOfStem = (d: number): number => STEM_X - d;

export const DECK = {
  boat: 17.68,
  A: 14.78,
  B: 12.04,
  C: 9.3,
  D: 6.1,
  E: 3.35,
  F: 0.76,
  G: -1.68,
  orlop: -4.11,
  tankTop: -8.9,
} as const;
export type DeckName = keyof typeof DECK;

export const KEEL_TO_BOAT_DECK = 28.2;
export const KEEL_TO_FUNNEL_TOP_1_4 = 49.9;
export const KEEL_TO_FUNNEL_TOP_2_3 = 50.3;
export const MAST_TOP_Y = 62.5;

// Sheer: rise at stem/stern relative to the lowest point (amidships).
export const SHEER_BOW = 3.96;
export const SHEER_STERN = 1.52;
/** Smooth (C1) parabolic sheer. */
export function sheer(x: number): number {
  const u = x / HALF_LOA;
  return x >= 0 ? SHEER_BOW * u * u : SHEER_STERN * u * u;
}
export function deckY(deck: DeckName, x: number): number {
  return DECK[deck] + sheer(x);
}

// Deck extents
export const BOAT_DECK_FWD_X = aftOfStem(57.9); // navigating bridge front
export const BOAT_DECK_LEN = 152;
export const BOAT_DECK_AFT_X = BOAT_DECK_FWD_X - BOAT_DECK_LEN;
export const FORECASTLE_LEN = 38.1;
export const FORECASTLE_AFT_X = aftOfStem(FORECASTLE_LEN);
export const WELL_LEN = 15.2;
export const FWD_WELL_AFT_X = FORECASTLE_AFT_X - WELL_LEN;
export const POOP_LEN = 32.0;
export const POOP_FWD_X = STERN_X + POOP_LEN;
export const AFT_WELL_FWD_X = POOP_FWD_X + WELL_LEN;
// B deck (superstructure) runs between the wells; ~168 m long
export const B_DECK_FWD_X = FWD_WELL_AFT_X;
export const B_DECK_AFT_X = AFT_WELL_FWD_X;

// Funnels
export const FUNNEL_RAKE_DEG = 9.46;
export const FUNNEL_AXIS_FA = 7.47; // fore-aft
export const FUNNEL_AXIS_ATH = 5.79; // athwartships
export const FUNNEL_SPACING = 27.4;
export const FUNNEL_AFT_OF_STEM = [93, 120.4, 147.8, 175.2];
export const FUNNEL_X = FUNNEL_AFT_OF_STEM.map(aftOfStem);
export const FUNNEL_TOP_Y = [
  KEEL_TO_FUNNEL_TOP_1_4 - DRAFT,
  KEEL_TO_FUNNEL_TOP_2_3 - DRAFT,
  KEEL_TO_FUNNEL_TOP_2_3 - DRAFT,
  KEEL_TO_FUNNEL_TOP_1_4 - DRAFT,
];
export const FUNNEL_BLACK_TOP = 4.6;
export const FUNNEL_DUMMY_INDEX = 3;

// Masts
export const MAST_RAKE_DEG = FUNNEL_RAKE_DEG;
export const FOREMAST_X = aftOfStem(36);
export const MAINMAST_X = aftOfStem(219);
export const MAST_SPACING = FOREMAST_X - MAINMAST_X; // 183
export const CROWS_NEST_Y = 29;

// Lifeboats
export const LIFEBOAT = { length: 9.14, beam: 2.77, depth: 1.22 };
export const CUTTER = { length: 7.6, beam: 2.13, depth: 1.0 };
export const COLLAPSIBLE = { length: 8.2, beam: 2.4, depth: 0.95 };
export type BoatKind = 'lifeboat' | 'cutter' | 'collapsible';
export interface BoatSpec {
  id: string;
  kind: BoatKind;
  side: 1 | -1; // +1 starboard, -1 port
  aftOfStem: number;
  onRoof?: boolean;
  /** ship time of lowering, hh:mm (null = floated off) */
  lowered: string | null;
  occupants: number;
  davit: boolean;
}
export const BOATS: BoatSpec[] = [
  { id: '1', kind: 'cutter', side: 1, aftOfStem: 64.5, lowered: '01:05', occupants: 12, davit: true },
  { id: '3', kind: 'lifeboat', side: 1, aftOfStem: 76.0, lowered: '01:00', occupants: 32, davit: true },
  { id: '5', kind: 'lifeboat', side: 1, aftOfStem: 86.5, lowered: '00:55', occupants: 36, davit: true },
  { id: '7', kind: 'lifeboat', side: 1, aftOfStem: 97.0, lowered: '00:45', occupants: 28, davit: true },
  { id: '2', kind: 'cutter', side: -1, aftOfStem: 64.5, lowered: '01:45', occupants: 26, davit: true },
  { id: '4', kind: 'lifeboat', side: -1, aftOfStem: 76.0, lowered: '01:50', occupants: 40, davit: true },
  { id: '6', kind: 'lifeboat', side: -1, aftOfStem: 86.5, lowered: '00:55', occupants: 24, davit: true },
  { id: '8', kind: 'lifeboat', side: -1, aftOfStem: 97.0, lowered: '01:00', occupants: 27, davit: true },
  { id: '9', kind: 'lifeboat', side: 1, aftOfStem: 166.0, lowered: '01:30', occupants: 56, davit: true },
  { id: '11', kind: 'lifeboat', side: 1, aftOfStem: 176.5, lowered: '01:35', occupants: 60, davit: true },
  { id: '13', kind: 'lifeboat', side: 1, aftOfStem: 187.0, lowered: '01:40', occupants: 55, davit: true },
  { id: '15', kind: 'lifeboat', side: 1, aftOfStem: 197.5, lowered: '01:41', occupants: 60, davit: true },
  { id: '10', kind: 'lifeboat', side: -1, aftOfStem: 166.0, lowered: '01:20', occupants: 55, davit: true },
  { id: '12', kind: 'lifeboat', side: -1, aftOfStem: 176.5, lowered: '01:30', occupants: 30, davit: true },
  { id: '14', kind: 'lifeboat', side: -1, aftOfStem: 187.0, lowered: '01:30', occupants: 40, davit: true },
  { id: '16', kind: 'lifeboat', side: -1, aftOfStem: 197.5, lowered: '01:20', occupants: 53, davit: true },
  { id: 'C', kind: 'collapsible', side: 1, aftOfStem: 64.5, lowered: '02:00', occupants: 44, davit: false },
  { id: 'D', kind: 'collapsible', side: -1, aftOfStem: 64.5, lowered: '02:05', occupants: 44, davit: false },
  { id: 'A', kind: 'collapsible', side: 1, aftOfStem: 80.0, onRoof: true, lowered: null, occupants: 0, davit: false },
  { id: 'B', kind: 'collapsible', side: -1, aftOfStem: 80.0, onRoof: true, lowered: null, occupants: 0, davit: false },
];
export const LIFEBOAT_POV_ID = '6';

// Running gear
export const WING_PROP_DIAM = 7.2;
export const CENTER_PROP_DIAM = 5.0;
export const RUDDER_HEIGHT = 23.9;
export const RUDDER_CHORD = 4.6;
export const BILGE_KEEL_LEN = 90;

// Watertight subdivision: 15 transverse bulkheads -> 16 compartments (bow to stern)
export const BULKHEAD_AFT_OF_STEM = [
  14.6, 29.0, 44.0, 59.5, 77.0, 94.5, 112.0, 130.0, 148.0, 166.0, 184.0, 202.0, 221.0, 240.0, 251.0,
];
export const BULKHEAD_X = BULKHEAD_AFT_OF_STEM.map(aftOfStem);
export const COMPARTMENTS = 16;
/** Bulkhead tops (height above waterline): E deck forward and aft, D deck in the middle (simplified). */
export const BULKHEAD_TOP = [9.3, 6.1, 3.35, 3.35, 3.35, 3.35, 3.35, 3.35, 3.35, 3.35, 3.35, 3.35, 3.35, 6.1, 9.3];
export function compartmentOf(x: number): number {
  const d = STEM_X - x;
  let i = 0;
  while (i < BULKHEAD_AFT_OF_STEM.length && d > BULKHEAD_AFT_OF_STEM[i]) i++;
  return i;
}

// Breakup: between funnels 3 and 4 at the aft expansion joint
export const BREAK_X = aftOfStem(161.5);
export const BREAK_ANGLE = 30; // degrees of bow-down trim at fracture

// World
export const LATITUDE = 41.73;
export const LONGITUDE = -49.95;
export const SEED = 1912;
export const ICEBERG_POS = { x: -1350, z: 900 }; // starboard aft, ~1.6 km

export const SPEC_TABLE = {
  loa: LOA,
  beam: BEAM,
  keelToBoatDeck: KEEL_TO_BOAT_DECK,
  keelToFunnelTop: [KEEL_TO_FUNNEL_TOP_1_4, KEEL_TO_FUNNEL_TOP_2_3, KEEL_TO_FUNNEL_TOP_2_3, KEEL_TO_FUNNEL_TOP_1_4],
  funnelRake: FUNNEL_RAKE_DEG,
  funnelSpacing: FUNNEL_SPACING,
  funnelAxes: [FUNNEL_AXIS_FA, FUNNEL_AXIS_ATH],
  mastTop: MAST_TOP_Y,
  mastSpacing: MAST_SPACING,
  sheerBow: SHEER_BOW,
  sheerStern: SHEER_STERN,
  decks: DECK,
  lifeboats: BOATS.length,
};
