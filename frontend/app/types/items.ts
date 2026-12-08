import raceTextData from "../data/raceText.json";

export type ItemId =
  | "mushroom"
  | "klausuren"
  | "overhead_projector"
  | "rammbock"
  | "vr_teleport"
  | "fanta_bottle";

export type RaceSpeedClass = "50cc" | "100cc" | "200cc";

export interface RaceSpeedClassConfig {
  id: RaceSpeedClass;
  label: string;
  subtitle: string;
  speedMult: number;
  accelMult: number;
  turnMult: number;
  accent: string;
}

export const RACE_SPEED_CLASSES: RaceSpeedClassConfig[] = [
  {
    id: "50cc",
    label: "50cc",
    subtitle: "Chill Campus",
    speedMult: 0.78,
    accelMult: 0.85,
    turnMult: 0.92,
    accent: "#4ade80",
  },
  {
    id: "100cc",
    label: "100cc",
    subtitle: "Standard GP",
    speedMult: 1.0,
    accelMult: 1.0,
    turnMult: 1.0,
    accent: "#ffd60a",
  },
  {
    id: "200cc",
    label: "200cc",
    subtitle: "Turbo Chaos",
    speedMult: 1.38,
    accelMult: 1.32,
    turnMult: 1.18,
    accent: "#ff2e63",
  },
];

export function getSpeedClassConfig(
  speedClass?: RaceSpeedClass | null,
): RaceSpeedClassConfig {
  return (
    RACE_SPEED_CLASSES.find((c) => c.id === speedClass) ??
    RACE_SPEED_CLASSES[1]!
  );
}

export function sanitizeSpeedClass(value: unknown): RaceSpeedClass {
  if (value === "50cc" || value === "100cc" || value === "200cc") {
    return value;
  }
  return "100cc";
}

export interface ItemDefinition {
  id: ItemId;
  name: string;
  shortName: string;
  icon: string;
  bgColor: string;
  textColor: string;
  description: string;
}

export const ITEM_DEFINITIONS: Record<ItemId, ItemDefinition> = {
  mushroom: {
    id: "mushroom",
    name: raceTextData.itemNames.mushroom || "Espresso-Boost",
    shortName: "BOOST",
    icon: "i-lucide-flame",
    bgColor: "#ff2e63",
    textColor: "#ffffff",
    description: "Instant turbo speed burst",
  },
  klausuren: {
    id: "klausuren",
    name: raceTextData.itemNames.klausuren || "Klausuren-Stapel",
    shortName: "KLAUSUR",
    icon: "i-lucide-file-warning",
    bgColor: "#f59e0b",
    textColor: "#090b1a",
    description: "Slaps failed exams on the racer ahead & slows them",
  },
  overhead_projector: {
    id: "overhead_projector",
    name: raceTextData.itemNames.overhead_projector || "Overhead-Projektor",
    shortName: "PROJEKTOR",
    icon: "i-lucide-sun",
    bgColor: "#fde047",
    textColor: "#090b1a",
    description: "Blinds every rival with 400W halogen classroom light",
  },
  rammbock: {
    id: "rammbock",
    name: raceTextData.itemNames.rammbock || "Drehstuhl-Rammbock",
    shortName: "RAMMBOCK",
    icon: "i-lucide-shield-alert",
    bgColor: "#a855f7",
    textColor: "#ffffff",
    description: "Spinning shield that launches rivals on contact",
  },
  vr_teleport: {
    id: "vr_teleport",
    name: raceTextData.itemNames.vr_teleport || "VR-Teleport",
    shortName: "VR BEAM",
    icon: "i-lucide-sparkles",
    bgColor: "#00e5ff",
    textColor: "#090b1a",
    description: "Swaps places with 1st place (or last if you are 1st!)",
  },
  fanta_bottle: {
    id: "fanta_bottle",
    name: raceTextData.itemNames.fanta_bottle || "Fanta-Flasche",
    shortName: "FANTA",
    icon: "i-lucide-cup-soda",
    bgColor: "#facc15",
    textColor: "#090b1a",
    description: "Drops a Fanta bottle behind you — makes rivals spin out!",
  },
};

export interface TrackHazardEntry {
  id: string;
  kind: "fanta_bottle";
  ownerId: string;
  ownerName: string;
  ownerFaceId?: string;
  pos: [number, number, number];
  rotY: number;
  createdAtMs: number;
}

export function getItemDefinition(
  itemId: string | null | undefined,
): ItemDefinition | null {
  if (!itemId) return null;
  if (itemId in ITEM_DEFINITIONS) {
    return ITEM_DEFINITIONS[itemId as ItemId];
  }
  return null;
}

/**
 * Position-aware Mario Kart item box roulette.
 * Keeps every item rollable for maximum party chaos while favoring comeback tools behind.
 */
export function rollRandomItem(position: number, totalRacers: number): ItemId {
  let weights: Array<[ItemId, number]>;

  if (totalRacers <= 1) {
    // Solo / Time Trial: favor boost & fun testable campus items
    weights = [
      ["mushroom", 36],
      ["fanta_bottle", 18],
      ["rammbock", 18],
      ["klausuren", 12],
      ["overhead_projector", 10],
      ["vr_teleport", 6],
    ];
  } else if (position <= 1) {
    // 1st place: defensive Fanta bottles, boost, shield, klausuren, projector — and rare risky VR-Teleport!
    weights = [
      ["fanta_bottle", 30],
      ["mushroom", 24],
      ["rammbock", 22],
      ["klausuren", 12],
      ["overhead_projector", 8],
      ["vr_teleport", 4],
    ];
  } else if (position >= totalRacers) {
    // Last place: comeback chaos! High VR-Teleport & Overhead-Projektor odds
    weights = [
      ["vr_teleport", 30],
      ["overhead_projector", 22],
      ["rammbock", 18],
      ["klausuren", 12],
      ["mushroom", 10],
      ["fanta_bottle", 8],
    ];
  } else {
    // Mid-pack: balanced campus mayhem
    weights = [
      ["fanta_bottle", 20],
      ["klausuren", 20],
      ["overhead_projector", 18],
      ["rammbock", 16],
      ["vr_teleport", 14],
      ["mushroom", 12],
    ];
  }

  const total = weights.reduce((acc, [, w]) => acc + w, 0);
  let r = Math.random() * total;
  for (const [id, w] of weights) {
    r -= w;
    if (r <= 0) return id;
  }
  return "mushroom";
}

export interface KlausurQuote {
  stamp: string;
  grade: string;
  title: string;
  quote: string;
}

export function getKlausurenQuotes(): KlausurQuote[] {
  return raceTextData.klausurenQuotes;
}

export function getProjectorCaptions(): string[] {
  return raceTextData.projectorCaptions;
}

function interpolateTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? "");
}

export function pickOvertakeLine(attacker: string, victim: string): string {
  const pool = raceTextData.overtakeLines;
  const raw =
    pool[Math.floor(Math.random() * pool.length)] ??
    "{attacker} überholt {victim}!";
  return interpolateTemplate(raw, { attacker, victim });
}

export type RaceEventMessageKey = keyof typeof raceTextData.eventMessages;

export function formatRaceEventMessage(
  key: RaceEventMessageKey,
  vars: Record<string, string>,
): string {
  const raw = raceTextData.eventMessages[key] ?? "";
  return interpolateTemplate(raw, vars);
}

export interface ActiveItemEffectsState {
  /** Remaining seconds of Overhead-Projektor blinding flash (0 = inactive). */
  projectorBlindRemaining: number;
  /** Total duration of current blinding flash for smooth animation curve. */
  projectorBlindDuration: number;
  projectorCaption: string;
  projectorAttacker: string | null;
  /** Remaining seconds of Klausuren-Stapel screen clutter & slowdown (0 = inactive). */
  klausurenRemaining: number;
  klausurenSeed: number;
  klausurenAttacker: string | null;
  /** Remaining seconds of Drehstuhl-Rammbock protective knockback shield (0 = inactive). */
  rammbockRemaining: number;
  /** 0..1 decaying cyan VR teleportation screen flash. */
  vrTeleportFlash: number;
}

export function createEmptyItemEffects(): ActiveItemEffectsState {
  return {
    projectorBlindRemaining: 0,
    projectorBlindDuration: 3.4,
    projectorCaption: "",
    projectorAttacker: null,
    klausurenRemaining: 0,
    klausurenSeed: 0,
    klausurenAttacker: null,
    rammbockRemaining: 0,
    vrTeleportFlash: 0,
  };
}

export interface RaceFeedEvent {
  id: string;
  text: string;
  badge: string;
  icon: string;
  accent: "yellow" | "cyan" | "magenta" | "green" | "violet";
  faceId?: string;
  createdAt: number;
}

export interface VrTeleportBeamEffect {
  id: string;
  from: [number, number, number];
  to: [number, number, number];
  createdAtMs: number;
  durationMs: number;
}
