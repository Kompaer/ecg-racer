/**
 * Avatar customisation registry.
 *
 * The avatar model (TestAvatar.glb) has these relevant materials:
 *  - `Cloth1`   -> suit colour 1
 *  - `Cloth2`   -> suit colour 2
 *  - `Material` -> face texture (currently "david")
 *
 * To add a new face: drop the texture into `public/avatars/faces/` and add an
 * entry to `AVATAR_FACES`. The selected face id travels with every player
 * (local + remote) as `player.avatar.faceId`, so sound effects can be chosen
 * per face via `getAvatarFace(faceId).sounds` / `useFaceSounds()`.
 */

/** Gameplay moments that can trigger a face-specific sound effect. */
export type FaceSoundEvent =
  | "select"
  | "raceStart"
  | "itemPickup"
  | "boost"
  | "wallCollision"
  | "playerCollision"
  | "lap"
  | "finalLap"
  | "finish"
  | "win"
  | "lose"
  | "respawn";

export interface AvatarFace {
  id: string;
  name: string;
  /** Texture applied to the face material (UV layout of the avatar head). */
  texture: string;
  /** Optional nicer image for UI lists. Falls back to `texture`. */
  thumbnail?: string;
  /**
   * Sound files per event (relative to /public). An array picks a random entry.
   * Leave empty until sound effects exist.
   */
  sounds?: Partial<Record<FaceSoundEvent, string | string[]>>;
}

export interface SuitColorCombo {
  id: string;
  name: string;
  suit1: string;
  suit2: string;
}

export interface AvatarSelection {
  faceId: string;
  suitComboId: string;
}

export const AVATAR_MODEL_URL = "/models/TestAvatar.glb";

export const AVATAR_MATERIALS = {
  suit1: "Cloth1",
  suit2: "Cloth2",
  face: "Material",
} as const;

export const AVATAR_FACES: AvatarFace[] = [
  {
    id: "anastasia",
    name: "Anastasia",
    texture: "/avatars/faces/anastasia.png",
    sounds: {
      select: [
        "/sounds/maic/milk.wav",
        "/sounds/maic/hanging.wav",
        "/sounds/maic/sheriff.wav",
        "/sounds/maic/pony.wav",
      ],
      wallCollision: [
        "/sounds/maic/fire.wav",
        "/sounds/maic/suiii.wav",
        "/sounds/maic/hyaa.wav",
      ],
    },
  },

  {
    id: "marius",
    name: "Marius",
    texture: "/avatars/faces/marius.png",
    sounds: {
      select: [
        "/sounds/marius/be_there.mp3",
        "/sounds/marius/proud.mp3",
        "/sounds/marius/fear.mp3",
        "/sounds/marius/failure.mp3",
        "/sounds/marius/adoption.mp3",
      ],
      wallCollision: [
        "/sounds/marius/shame.mp3",
        "/sounds/marius/too_much.mp3",
        "/sounds/marius/too_much_2.mp3",
        "/sounds/marius/eww.mp3",
        "/sounds/marius/bye.mp3",
      ],
    },
  },
  {
    id: "julius",
    name: "Julius",
    texture: "/avatars/faces/julius.png",
    sounds: {
      select: ["/sounds/julius/yes.wav", "/sounds/julius/weapons.wav"],
      wallCollision: [
        "/sounds/julius/death.wav",
        "/sounds/julius/come.wav",
        "/sounds/julius/who.wav",
      ],
    },
  },
  {
    id: "vera",
    name: "Vera",
    texture: "/avatars/faces/vera.png",
    sounds: {
      select: [
        "/sounds/vera/yummy.mp3",
        "/sounds/vera/can_do.mp3",
        "/sounds/vera/bla2.mp3",
        "/sounds/vera/cannot.mp3",
      ],
      wallCollision: [
        "/sounds/vera/yummy.mp3",
        "/sounds/vera/bla.mp3",
        "/sounds/vera/hehe.mp3",
        "/sounds/vera/bye.mp3",
        "/sounds/vera/eww.mp3",
      ],
    },
  },
  {
    id: "sophia",
    name: "Sophia",
    texture: "/avatars/faces/sophia.png",
    sounds: {
      select: [
        "/sounds/sophia/bastards.wav",
        "/sounds/sophia/sidekick.wav",
        "/sounds/sophia/look.wav",
      ],
      wallCollision: [
        "/sounds/sophia/unstoppable.wav",
        "/sounds/sophia/kill.wav",
        "/sounds/sophia/rampage.wav",
      ],
    },
  },
  {
    id: "richard",
    name: "Richard",
    texture: "/avatars/faces/richard.png",
    sounds: {
      select: ["/sounds/richard/grade_20.mp3", "/sounds/richard/baloon.mp3"],
      wallCollision: ["/sounds/richard/steer.mp3"],
    },
  },
  {
    id: "lars",
    name: "Lars",
    texture: "/avatars/faces/lars.png",
    sounds: {
      select: ["/sounds/lars/67.mp3", "/sounds/lars/mayo.mp3"],
      wallCollision: ["/sounds/lars/bye.mp3", "/sounds/lars/knock.mp3"],
    },
  },
  {
    id: "david",
    name: "David",
    texture: "/avatars/faces/david.png",
    sounds: {
      select: [
        "/sounds/david/proud.mp3",
        "/sounds/david/insecure2.mp3",
        "/sounds/david/cola.mp3",
      ],
      wallCollision: [
        "/sounds/david/whaa.mp3",
        "/sounds/david/insecure.mp3",
        "/sounds/david/hit.mp3",
        "/sounds/david/child.mp3",
        "/sounds/david/shame.mp3",
      ],
      // e.g. raceStart: '/sounds/david/lets-go.mp3',
      //      win: ['/sounds/david/win1.mp3', '/sounds/david/win2.mp3']
    },
  },
];

export const SUIT_COLOR_COMBOS: SuitColorCombo[] = [
  {
    id: "classic-red",
    name: "Classic Red",
    suit1: "#d62828",
    suit2: "#1d4ed8",
  },
  { id: "royal", name: "Royal", suit1: "#7c3aed", suit2: "#facc15" },
  { id: "lime-rider", name: "Lime Rider", suit1: "#65a30d", suit2: "#f8fafc" },
  { id: "ocean", name: "Ocean", suit1: "#0ea5e9", suit2: "#0f172a" },
  { id: "sunset", name: "Sunset", suit1: "#f97316", suit2: "#be123c" },
  { id: "bubblegum", name: "Bubblegum", suit1: "#ec4899", suit2: "#a5f3fc" },
  { id: "stealth", name: "Stealth", suit1: "#1f2937", suit2: "#6b7280" },
  { id: "gold-rush", name: "Gold Rush", suit1: "#eab308", suit2: "#78350f" },
  { id: "mint", name: "Mint Chip", suit1: "#34d399", suit2: "#3f2a1d" },
  { id: "police", name: "Patrol", suit1: "#1e3a8a", suit2: "#e5e7eb" },
  { id: "toxic", name: "Toxic", suit1: "#a3e635", suit2: "#581c87" },
  { id: "ice", name: "Glacier", suit1: "#e0f2fe", suit2: "#38bdf8" },
  { id: "lava", name: "Lava", suit1: "#7f1d1d", suit2: "#fb923c" },
  { id: "retro", name: "Retro", suit1: "#14b8a6", suit2: "#f472b6" },
  { id: "panda", name: "Panda", suit1: "#f8fafc", suit2: "#111827" },
  { id: "forest", name: "Forest", suit1: "#166534", suit2: "#a16207" },
];

export const DEFAULT_AVATAR: AvatarSelection = {
  faceId: AVATAR_FACES[0]!.id,
  suitComboId: SUIT_COLOR_COMBOS[0]!.id,
};

export function getAvatarFace(faceId?: string | null): AvatarFace {
  return AVATAR_FACES.find((f) => f.id === faceId) ?? AVATAR_FACES[0]!;
}

export function getSuitCombo(comboId?: string | null): SuitColorCombo {
  return (
    SUIT_COLOR_COMBOS.find((c) => c.id === comboId) ?? SUIT_COLOR_COMBOS[0]!
  );
}

/** Coerces unknown input (e.g. from the network) into a valid selection. */
export function sanitizeAvatarSelection(raw: unknown): AvatarSelection {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  return {
    faceId: getAvatarFace(typeof obj.faceId === "string" ? obj.faceId : null)
      .id,
    suitComboId: getSuitCombo(
      typeof obj.suitComboId === "string" ? obj.suitComboId : null,
    ).id,
  };
}
