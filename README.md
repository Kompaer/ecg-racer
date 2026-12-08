# Super Marius Kart

A 3D multiplayer arcade kart racing party game built with **Nuxt 4**, **Three.js / TresJS**, **Rapier 3D Physics**, **Nitro WebSockets**, and a procedural **Web Audio** soundtrack & sound engine — themed around **Universität Duisburg-Essen (Campus Duisburg)**.

---

## Features

- **3D Campus Duisburg Secret Vault Intro** — Nighttime Campus Duisburg flyover (`Gebäude LE`, hexagonal `Universitätsbibliothek`, `Gesellschaftswissenschaften`, `Heizkraftwerk` smokestack & `Duisburger Stadtwald`) with twin hydraulic blast doors, a 6-digit PIN-locked Armored Vault Safe, and a 132-unit hyperspace warp tunnel.
- **Online Multiplayer Parties, Online Splitscreen & Lobby Chat** — Real-time WebSocket lobbies (`server/utils/gameRooms.ts`), host track selection, synchronized 3-2-1-GO countdowns, live remote kart interpolation, **real-time Lobby Chat**, and **Online Couch Guests** (add up to 4 local players on the same computer to race in splitscreen inside any online party!).
- **Live 3D Spectator / Watch Mode** — Joining a running online race drops you into an interactive 3D TV Broadcast with driver switching (click standings, `← / →`, `1–9`, or **Auto-TV Director**), 3 camera angles (**Chase TV**, **Heli Drone**, **Face Cam**), live spline minimap + event feed, toggleable Lobby Chat & Garage drawers, and live **Crowd Hype Reactions** (`📣 AIRHORN`, `🔥`, `😂`, `😱`, `🎉`) with floating bubbles and broadcast alerts.
- **2–4 Player Local Splitscreen (Couch Co-Op)** — True single-canvas WebGL scissor splitscreen inside one shared Rapier physics world (both offline Couch Cup and online party races):
  - **2 Players**: Top/Bottom or Side-by-Side split.
  - **3 Players**: 2×2 grid with a Live Standings & Race Clock monitor in the 4th quadrant.
  - **4 Players**: Classic 2×2 quad splitscreen.
  - Mix and match **WASD**, **Arrow Keys**, and **up to 4 connected controllers** in any combination, with a persistent **Couch Cup** scoreboard across offline races.
- **Campus Chaos Item Roster (Online & Local Splitscreen)** — Position-weighted prismatic Campus Item Boxes with 6 chaotic items:
  - **Espresso-Boost**: Instant turbo speed burst.
  - **Klausuren-Stapel**: Slaps tilted, stamped German exam sheets with editable funny quotes across the victim's screen and briefly slows them down.
  - **Overhead-Projektor**: Floats a classic classroom overhead projector into every rival's viewport and blinds them with 400W halogen light for a few seconds.
  - **Drehstuhl-Rammbock**: Activates a spinning 3D energy shield around your kart — colliding with rivals blasts them sideways with huge knockback and smashes Fanta bottles cleanly.
  - **VR-Teleport**: Fires a 3D parabolic cyan VR teleportation arc with glowing ground target rings and swaps places (position + lap/checkpoint progress) with 1st place (or with last place if you're already 1st; when solo, safely teleports to your current checkpoint).
  - **Fanta-Flasche**: Drops a bright German-yellow 3D PET Fanta bottle behind your kart — rivals who hit it spin out 720°!
- **Spline-Based Live Minimap** — Smooth Catmull-Rom spline track radar built from ordered checkpoints, showing live avatar-colored markers for all racers and Ghost karts.
- **Overtake Trash-Talk & Live Event Feed** — Automatically detects overtakes (online & local splitscreen), triggers character voice clips, and posts live commentary + item alerts in a lower-center viewer ticker. All quotes & messages live in one editable JSON file (`frontend/app/data/raceText.json`).
- **Mario Kart Difficulty Scaling (`50cc`, `100cc`, `200cc`) & Mirrored Mode** — Selectable per online lobby or local splitscreen match; Mirrored Mode flips the 3D track horizontally and inverts steering cleanly while keeping HUD text crisp.
- **Ghost Racer (Solo Record Replays)** — Automatically records completed runs per track, engine class, and mirror setting into `frontend/server/data/ghosts/`, and spawns a translucent holographic 3D Ghost Kart of the #1 record (or chosen top run) when playing solo.
- **Arcade Kart Physics & Juice** — Drift hopping, 3-tier Mini-Turbo / Super Turbo / Ultra Turbo charges, boost pads, wall/tunnel camera occlusion clamping, kart-to-kart bumps, character voice taunts, and an animated **Player-Face Victory Podium Ceremony**.
- **Adaptive Procedural Web Audio Music & SFX** — 5 selectable adaptive arcade soundtracks that dynamically react to kart speed, boosting, drifting, off-road surfaces, and Final Lap tempo surges, plus per-character voice clips and an in-game Audio Settings popover.
- **Built-in 3D Track Editor (`/editor`) & Kart Editor (`/car-editor`)** — Build custom courses with GLTF meshes, colliders, boost pads, checkpoints, and item boxes, or design custom karts (e.g. `office-chair.json`, `shelf.json`) saved directly to `frontend/server/data/`.
- **Multi-Device Input** — Keyboard, Xbox / PlayStation / Nintendo gamepads (including full spatial menu navigation & dual-rumble), and auto-activating mobile multi-touch pedals with haptics.

---

## Quick Start

### 1. Local Development

Requires **Node.js 22+** and **pnpm 12+** (`corepack enable`).

```bash
# Copy environment template at repo root (optional in dev)
cp .env.example .env

# Install & start Nuxt dev server
cd frontend
pnpm install
pnpm dev
```

Open `http://localhost:3000`.

### 2. Docker Compose (Production)

```bash
cp .env.example .env
# Edit .env and set your 6-digit ACCESS_PASSWORD & COOKIE_SECRET

docker compose up -d --build
```

The server listens on port `3700` by default (configurable via `PORT` in `.env`) and persists tracks, karts, and leaderboards in `./frontend/server/data`.

### Environment Variables (`.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `ACCESS_PASSWORD` | `071226` | 6-digit numeric PIN required to unlock the 3D Campus Duisburg Safe |
| `COOKIE_SECRET` | auto-derived | HMAC secret used to sign the HTTP-only unlock session cookie |
| `PORT` | `3700` | Exposed host port for `docker-compose.yml` |

### Scripts (`frontend/package.json`)

```bash
pnpm dev        # Start local dev server
pnpm build      # Production build
pnpm preview    # Preview production build
pnpm typecheck  # Run vue-tsc / nuxt typecheck
pnpm lint       # Run ESLint
```

---

## Controls

### Single-Player / Online Mode
| Action | Keyboard | Controller | Mobile Touch |
| --- | --- | --- | --- |
| Accelerate / Brake | `W / S` or `↑ / ↓` | `RT / A` · `LT / B` | Auto-gas / Brake pedal |
| Steer | `A / D` or `← / →` | Left Stick / D-Pad | Steer pad |
| Hop & Drift | `Space` | `RB` | Drift button |
| Use Item / Boost | `E` or `Shift` | `LB` or `X` | Boost button |
| Menu Navigation | Mouse / Keyboard | D-Pad / Stick, `A`/`B`, `LB`/`RB`, `X`/`Y`, `Start` | Tap / Swipe showroom |

### Local Splitscreen Mode (2–4 Players)
| Binding | Drive / Steer | Hop & Drift | Use Item |
| --- | --- | --- | --- |
| **WASD** | `W A S D` | `Space` or `Left Shift` | `E` or `Q` |
| **ARROWS** | `↑ ← ↓ →` | `Right Shift`, `Right Ctrl`, `Num 0`, or `.` | `Enter`, `/`, `Backspace`, or `Num 1` |
| **PAD 1 – PAD 4** | `RT / A` + `L-Stick / D-Pad` | `RB` | `LB` or `X` |

---

## Architecture & Directory Map

```text
ecg-racer/
├── Dockerfile                        # Multi-stage Node 22 + pnpm production image
├── docker-compose.yml                # Container config & persistent server/data volume
├── .env.example                      # Access PIN, cookie secret, and port template
└── frontend/                         # Nuxt 4 full-stack application (client + Nitro server)
    ├── public/
    │   ├── avatars/                  # Driver head portraits & face textures
    │   ├── models/                   # Shared GLTF/GLB 3D assets (karts, tracks, avatar rig)
    │   ├── sounds/                   # Per-character voice clips
    │   ├── og.png                    # Open Graph preview image
    │   └── robots.txt                # Blocks search engine crawling
    ├── server/
    │   ├── middleware/auth.ts        # Cookie auth guard for API & WebSocket routes
    │   ├── routes/_ws.ts             # Nitro WebSocket entrypoint for multiplayer rooms
    │   ├── api/
    │   │   ├── auth/                 # PIN verification, status, and vault lock/logout
    │   │   ├── cars/                 # CRUD API for custom karts
    │   │   ├── courses/              # CRUD API for custom race tracks
    │   │   ├── leaderboard.get.ts    # Global championship & track record standings
    │   │   └── sessions.get.ts       # Active multiplayer rooms list
    │   ├── utils/
    │   │   ├── authGate.ts           # Signed cookie verification & 6-digit PIN check
    │   │   ├── gameRooms.ts          # Authoritative multiplayer room & race state machine
    │   │   ├── carStorage.ts         # JSON persistence for karts (ID + filename lookup)
    │   │   ├── courseStorage.ts      # JSON persistence for courses
    │   │   └── leaderboardStorage.ts # Persistent global & per-track race records
    │   └── data/                     # Persisted courses, karts, and leaderboard.json
    └── app/
        ├── app.vue                   # Root shell: vault gate, navbar, SEO/OG metadata
        ├── assets/css/main.css       # Neo-arcade party theme, hard shadows, tactile tiles
        ├── pages/
        │   ├── index.vue             # Entry route delegating to test.vue
        │   ├── test.vue              # Main game screen router (Menu, Local 2-4P, Lobby, Race)
        │   ├── editor.vue            # 3D Course / Track Editor
        │   └── car-editor.vue        # 3D Kart Chassis & Wheel Editor
        ├── composables/
        │   ├── usePlayerProfile.ts       # Primary driver name/kart/avatar & localStorage
        │   ├── useLocalSplitscreen.ts    # 2-4P couch splitscreen & Couch Cup state machine
        │   ├── useMultiplayerSession.ts  # WebSocket multiplayer client & state sync
        │   ├── useCarControls.ts         # Multi-input kart physics controller (WASD/Arrows/Pads)
        │   ├── useGamepad.ts             # Multi-gamepad slot polling, rumble & spatial menu nav
        │   ├── useTouchControls.ts       # Mobile touch controls & showroom swipe spin
        │   ├── useAudioSettings.ts       # Persistent music/SFX volumes, mute & soundtrack choice
        │   ├── useGameMusic.ts           # 5-soundtrack adaptive Web Audio music engine
        │   ├── useRaceAudio.ts           # Engine synth, drift sparks, boost, impact & UI SFX
        │   ├── useFaceSounds.ts          # Per-character voice clips with impact cooldowns
        │   ├── useVaultAudio.ts          # Campus Duisburg intro overture & unlock anthem synth
        │   └── useVaultAuth.ts           # Client auth status & PIN verification helper
        ├── utils/
        │   ├── followCamera.ts           # Shared arcade chase-camera solver (1P & 2-4P)
        │   ├── cameraCollision.ts        # Rapier + BVH raycast wall/tunnel occlusion clamp
        │   ├── raceAssetLoader.ts        # Unified course + kart + avatar GLTF preloader
        │   ├── raceMath.ts               # Grid spawns, oriented-box checks & progress ranking
        │   ├── gltfCache.ts              # Cached GLTF & texture loader
        │   └── uiMotion.ts               # Pop, slam, pulse-flash & stagger UI motion helpers
        ├── types/
        │   ├── avatar.ts                 # Character roster, voice mappings & suit palettes
        │   ├── car.ts                    # Kart schema & default Office Chair definition
        │   ├── course.ts                 # Track meshes, colliders, checkpoints & item boxes
        │   └── race.ts                   # Shared room, race results & leaderboard types
        └── components/
            ├── Landing/
            │   ├── AdventVaultLanding.client.vue  # Vault gate UI, PIN keypad & title drop
            │   └── AdventCalendarScene.client.vue # 3D Campus Duisburg, Safe & Warp Tunnel
            ├── Menu/
            │   ├── DriverCheckInModal.client.vue  # First-time driver face & callsign check-in
            │   ├── ShowroomStage.client.vue       # Interactive 3D showroom + taunt/shuffle
            │   └── LeaderboardPanel.client.vue    # Championship & track time tables
            ├── Lobby/
            │   ├── PartyLobbyView.client.vue      # Online lobby, starting grid & track picker
            │   └── WaitingRoomView.client.vue     # Mid-race spectator & next-round customizer
            ├── Race/
            │   ├── OnlineRaceHud.client.vue       # Single-player / online broadcast HUD
            │   ├── RaceJuiceOverlay.client.vue    # Speedlines, boost vignette & drift gauge
            │   ├── TouchControlsOverlay.client.vue# Mobile multi-touch steering & pedals
            │   ├── LocalSplitscreenSetup.client.vue # 2-4P setup cards & Couch Cup standings
            │   ├── LocalSplitscreenHud.client.vue # Per-quadrant splitscreen HUD & 3P monitor
            │   └── VictoryCeremonyOverlay.client.vue # Animated player-face podium & fireworks
            ├── CourseEditor/
            │   ├── CoursePlaytest.client.vue          # Online / single-user 3D race physics
            │   ├── LocalSplitscreenPlaytest.client.vue# 2-4P WebGL scissor splitscreen engine
            │   ├── CourseCollider.client.vue          # Rapier solid & trimesh course colliders
            │   ├── EditorCanvas.client.vue            # Track editor 3D viewport
            │   └── GltfModel.client.vue               # Cached GLTF mesh renderer
            ├── Kart/
            │   ├── KartModel.client.vue           # Kart chassis, spinning wheels & seated avatar
            │   └── KartPreview.client.vue         # Showroom turntable preview
            ├── Avatar/AvatarModel.client.vue      # 3D character mesh & dynamic suit/face materials
            ├── Audio/AudioSettingsPopover.client.vue # Volume sliders, toggles & jukebox switcher
            ├── CarEditor/                         # 3D kart editor canvas & playtest
            └── CarGame/RemoteCar.client.vue       # Interpolated remote multiplayer kart
```

---

## Extending the Game

- **Edit Item Quotes, Overtake Trash-Talk & Event Messages**: Open `frontend/app/data/raceText.json` to customize `klausurenQuotes`, `overtakeLines`, `projectorCaptions`, `eventMessages`, and `itemNames` without touching code.
- **Add a new Track**: Visit `/editor` in the browser and click **Save**, or drop a track JSON file into `frontend/server/data/courses/`.
- **Add a new Kart**: Visit `/car-editor` and click **Save**, or add a kart JSON file to `frontend/server/data/cars/` (the server resolves both filenames and `meta.id`).
- **Add a new Character**: Place their portrait/texture in `frontend/public/avatars/`, optional voice clips in `frontend/public/sounds/`, and register them in `frontend/app/types/avatar.ts`.
- **Add a new Soundtrack**: Append a new `SoundtrackDefinition` to `GAME_SOUNDTRACKS` in `frontend/app/composables/useGameMusic.ts` — it automatically appears in the Audio Settings jukebox.
