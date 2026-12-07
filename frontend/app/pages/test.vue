<script setup lang="ts">
import {
  ref,
  reactive,
  computed,
  watch,
  onMounted,
  onUnmounted,
  nextTick,
} from "vue";
import { TresCanvas } from "@tresjs/core";
import { useMultiplayerSession } from "~/composables/useMultiplayerSession";
import { useVaultAuth } from "~/composables/useVaultAuth";
import { useFaceSounds } from "~/composables/useFaceSounds";
import { useRaceAudio } from "~/composables/useRaceAudio";
import { useGameMusic } from "~/composables/useGameMusic";
import { useGamepadMenuNav } from "~/composables/useGamepad";
import {
  addShowroomSwipeVelocity,
  triggerMobileVibration,
  useTouchControls,
} from "~/composables/useTouchControls";
import {
  animatePop,
  animatePulseFlash,
  animateSlam,
  animateStaggerIn,
  animateTabSweep,
} from "~/utils/uiMotion";
import CourseEditorCoursePlaytest from "~/components/CourseEditor/CoursePlaytest.client.vue";
import type { PlaytestHudState } from "~/components/CourseEditor/CoursePlaytest.client.vue";
import LocalSplitscreenPlaytest from "~/components/CourseEditor/LocalSplitscreenPlaytest.client.vue";
import type {
  LocalPlayerConfig,
  LocalPlayerHudState,
} from "~/components/CourseEditor/LocalSplitscreenPlaytest.client.vue";
import LocalSplitscreenSetup from "~/components/Race/LocalSplitscreenSetup.client.vue";
import type { LocalCupStanding } from "~/components/Race/LocalSplitscreenSetup.client.vue";
import LocalSplitscreenHud from "~/components/Race/LocalSplitscreenHud.client.vue";
import { LOCAL_CONTROL_BINDINGS } from "~/composables/useCarControls";
import type { ControlBinding } from "~/composables/useCarControls";
import { refreshConnectedGamepads } from "~/composables/useGamepad";
import KartPreview from "~/components/Kart/KartPreview.client.vue";
import RaceJuiceOverlay from "~/components/Race/RaceJuiceOverlay.client.vue";
import TouchControlsOverlay from "~/components/Race/TouchControlsOverlay.client.vue";
import VictoryCeremonyOverlay from "~/components/Race/VictoryCeremonyOverlay.client.vue";
import AudioSettingsPopover from "~/components/Audio/AudioSettingsPopover.client.vue";
import {
  AVATAR_FACES,
  AVATAR_MODEL_URL,
  DEFAULT_AVATAR,
  SUIT_COLOR_COMBOS,
  getAvatarFace,
  getSuitCombo,
  sanitizeAvatarSelection,
} from "~/types/avatar";
import type { AvatarSelection, FaceSoundEvent } from "~/types/avatar";
import { DEFAULT_KART_ID, createDefaultOfficeChairCar } from "~/types/car";
import type { CarData } from "~/types/car";
import { createDefaultCourse } from "~/types/course";
import type { CourseData } from "~/types/course";
import { formatRaceTime, ordinal } from "~/types/race";
import type { RaceResults } from "~/types/race";
import { preloadAssets } from "~/utils/gltfCache";

interface CourseListSummary {
  id: string;
  name: string;
  laps: number;
}

interface CarListSummary {
  id: string;
  name: string;
  archetype: string;
}

type HomeTab = "play" | "local" | "garage" | "records";

const HOME_TABS: Array<{ id: HomeTab; label: string }> = [
  { id: "play", label: "Online" },
  { id: "local", label: "Local 2-4P" },
  { id: "garage", label: "Garage" },
  { id: "records", label: "Records" },
];

const LOCAL_PLAYER_COLORS = ["#ffd60a", "#ff2e63", "#00e5ff", "#4ade80"];

const STORAGE_KEY = "mk_player_profile_v1";

const FUN_DRIVER_NAMES = [
  "Mensa-Blitz",
  "LF-DriftKing",
  "Audimax-Ace",
  "Turbo-Marius",
  "Ruhr-Rocket",
  "Bib-Blitzer",
  "Lothar-Legend",
  "Stuhl-Schumi",
  "Kaffee-King",
  "Duisburg-Drift",
  "Klausur-Crasher",
  "Regal-Raser",
  "Offen-Im-Drift",
  "Stadtwald-Speed",
];

const menuRootRef = ref<HTMLElement | null>(null);
const panelAnimRef = ref<HTMLElement | null>(null);
const lobbyMainRef = ref<HTMLElement | null>(null);
const lobbyDrawerRef = ref<HTMLElement | null>(null);
const driverPlateRef = ref<HTMLElement | null>(null);
const kartTitleRef = ref<HTMLElement | null>(null);
const stageFlashRef = ref<HTMLElement | null>(null);
const countdownElRef = ref<HTMLElement | null>(null);
const statusBannerElRef = ref<HTMLElement | null>(null);
const positionBadgeRef = ref<HTMLElement | null>(null);
const nameInputRef = ref<HTMLInputElement | null>(null);
const checkInInputRef = ref<HTMLInputElement | null>(null);

const homeTab = ref<HomeTab>("play");
const lastTabDir = ref<-1 | 1>(1);
const playerName = ref("");
const hasConfirmedName = ref(false);
const showNameCheckIn = ref(false);
const nameNudge = ref(false);
const editingLobbyName = ref(false);
const selectedKartId = ref(DEFAULT_KART_ID);
const selectedAvatar = reactive<AvatarSelection>({
  faceId: DEFAULT_AVATAR.faceId,
  suitComboId: DEFAULT_AVATAR.suitComboId,
});

const newSessionName = ref("Campus Duisburg Grand Prix");
const selectedCourseId = ref("mario-circuit-prototype");
const availableCourses = ref<CourseListSummary[]>([]);
const availableCars = ref<CarListSummary[]>([]);
const carsById = ref<Record<string, CarData>>({
  [DEFAULT_KART_ID]: createDefaultOfficeChairCar(),
});

const loadedCourseData = ref<CourseData | null>(null);
const isPreparingRaceAssets = ref(false);
const assetLoadProgress = ref({ done: 0, total: 0 });
const preparedRaceId = ref<string | null>(null);
const leaderboardTab = ref<"overall" | "tracks">("overall");
const leaderboardCourseFilter = ref("mario-circuit-prototype");
const showLobbyCustomizer = ref(false);
const ceremonyResults = ref<RaceResults | null>(null);

// =========================================================================
// LOCAL MULTIPLAYER (2-4 PLAYER SPLITSCREEN) STATE & CUP TRACKER
// =========================================================================
const localPlayers = ref<LocalPlayerConfig[]>([
  {
    id: "local-p1",
    slotIndex: 0,
    name: "Player 1",
    kartId: DEFAULT_KART_ID,
    avatar: { ...DEFAULT_AVATAR },
    binding: "kb_wasd",
    badgeColor: LOCAL_PLAYER_COLORS[0]!,
  },
  {
    id: "local-p2",
    slotIndex: 1,
    name: "Player 2",
    kartId: DEFAULT_KART_ID,
    avatar: {
      faceId: AVATAR_FACES[1]?.id ?? DEFAULT_AVATAR.faceId,
      suitComboId: SUIT_COLOR_COMBOS[1]?.id ?? DEFAULT_AVATAR.suitComboId,
    },
    binding: "kb_arrows",
    badgeColor: LOCAL_PLAYER_COLORS[1]!,
  },
]);
const localSplitLayout2P = ref<"horizontal" | "vertical">("horizontal");
const localRaceActive = ref(false);
const localRaceId = ref("local-race-1");
const localCanDrive = ref(false);
const localCountdownLabel = ref<string | null>(null);
const localFinishCountdownMs = ref<number | null>(null);
const localRaceElapsedMs = ref(0);
const localHuds = ref<LocalPlayerHudState[]>([]);
const localCupStandings = ref<LocalCupStanding[]>([]);
const lastLocalRaceResults = ref<RaceResults | null>(null);
const localRaceTimeouts: number[] = [];
let localClockInterval: number | null = null;
let localRaceRunStartAt = 0;

function clearLocalRaceTimers() {
  for (const id of localRaceTimeouts) window.clearTimeout(id);
  localRaceTimeouts.length = 0;
  if (localClockInterval !== null) {
    window.clearInterval(localClockInterval);
    localClockInterval = null;
  }
}

// Keep Local Player 1 synced with main Driver Pass until customized separately
watch(
  [
    playerName,
    selectedKartId,
    () => selectedAvatar.faceId,
    () => selectedAvatar.suitComboId,
  ],
  ([name, kartId, faceId, suitComboId]) => {
    const p1 = localPlayers.value[0];
    if (!p1) return;
    if (name.trim()) p1.name = name.trim();
    p1.kartId = kartId;
    p1.avatar = { faceId, suitComboId };
  },
);

const pickNextUnusedBinding = (): Exclude<ControlBinding, "all"> => {
  const used = new Set(localPlayers.value.map((p) => p.binding));
  const padsCount = refreshConnectedGamepads().length;
  // Prefer connected gamepads after WASD + Arrows, or any unused slot
  const preferredOrder: Array<Exclude<ControlBinding, "all">> =
    padsCount >= 3
      ? [
          "gamepad_0",
          "gamepad_1",
          "gamepad_2",
          "gamepad_3",
          "kb_wasd",
          "kb_arrows",
        ]
      : [
          "kb_wasd",
          "kb_arrows",
          "gamepad_0",
          "gamepad_1",
          "gamepad_2",
          "gamepad_3",
        ];
  for (const b of preferredOrder) {
    if (!used.has(b)) return b;
  }
  return LOCAL_CONTROL_BINDINGS[localPlayers.value.length % LOCAL_CONTROL_BINDINGS.length]!.id;
};

const addLocalPlayer = () => {
  if (localPlayers.value.length >= 4) return;
  const idx = localPlayers.value.length;
  const face = AVATAR_FACES[idx % AVATAR_FACES.length] ?? AVATAR_FACES[0]!;
  const suit =
    SUIT_COLOR_COMBOS[(idx * 2) % SUIT_COLOR_COMBOS.length] ??
    SUIT_COLOR_COMBOS[0]!;
  localPlayers.value.push({
    id: `local-p${idx + 1}-${Date.now()}`,
    slotIndex: idx,
    name: `Player ${idx + 1}`,
    kartId: DEFAULT_KART_ID,
    avatar: { faceId: face.id, suitComboId: suit.id },
    binding: pickNextUnusedBinding(),
    badgeColor: LOCAL_PLAYER_COLORS[idx] ?? "#00e5ff",
  });
  playUiSelect();
  recordAndPlayFaceSound(face.id, "select");
};

const removeLocalPlayer = (playerId: string) => {
  if (localPlayers.value.length <= 2) return;
  localPlayers.value = localPlayers.value
    .filter((p) => p.id !== playerId)
    .map((p, idx) => ({
      ...p,
      slotIndex: idx,
      badgeColor: LOCAL_PLAYER_COLORS[idx] ?? "#00e5ff",
    }));
  playUiBack();
};

const updateLocalPlayer = (payload: {
  playerId: string;
  patch: Partial<LocalPlayerConfig>;
}) => {
  const target = localPlayers.value.find((p) => p.id === payload.playerId);
  if (!target) return;
  Object.assign(target, payload.patch);
  if (payload.patch.binding || payload.patch.kartId || payload.patch.avatar) {
    playUiSelect();
  }
};

const rollLocalPlayerName = (playerId: string) => {
  const target = localPlayers.value.find((p) => p.id === playerId);
  if (!target) return;
  const used = new Set(localPlayers.value.map((p) => p.name.toLowerCase()));
  const pool = FUN_DRIVER_NAMES.filter((n) => !used.has(n.toLowerCase()));
  target.name =
    pool[Math.floor(Math.random() * pool.length)] ??
    FUN_DRIVER_NAMES[Math.floor(Math.random() * FUN_DRIVER_NAMES.length)]!;
  playUiSelect();
};

const selectLocalPlayerFace = (payload: {
  playerId: string;
  faceId: string;
}) => {
  const target = localPlayers.value.find((p) => p.id === payload.playerId);
  if (!target) return;
  target.avatar = { ...target.avatar, faceId: payload.faceId };
  playUiSelect();
  recordAndPlayFaceSound(payload.faceId, "select");
};

const autoAssignLocalInputs = () => {
  const padsCount = refreshConnectedGamepads().length;
  const count = localPlayers.value.length;
  let plan: Array<Exclude<ControlBinding, "all">>;
  if (padsCount >= count) {
    plan = ["gamepad_0", "gamepad_1", "gamepad_2", "gamepad_3"];
  } else if (count === 4 && padsCount === 2) {
    plan = ["kb_wasd", "kb_arrows", "gamepad_0", "gamepad_1"];
  } else if (count === 3 && padsCount === 1) {
    plan = ["kb_wasd", "kb_arrows", "gamepad_0"];
  } else {
    plan = ["kb_wasd", "kb_arrows", "gamepad_0", "gamepad_1"];
  }
  localPlayers.value.forEach((p, idx) => {
    p.binding = plan[idx] ?? "gamepad_0";
  });
  playUiSelect();
};

const launchLocalCountdown = () => {
  clearLocalRaceTimers();
  localCanDrive.value = false;
  localFinishCountdownMs.value = null;
  localRaceElapsedMs.value = 0;
  localCountdownLabel.value = "3";
  playCountdown(false);

  localRaceTimeouts.push(
    window.setTimeout(() => {
      localCountdownLabel.value = "2";
      playCountdown(false);
    }, 1000),
    window.setTimeout(() => {
      localCountdownLabel.value = "1";
      playCountdown(false);
    }, 2000),
    window.setTimeout(() => {
      localCountdownLabel.value = "GO!";
      localCanDrive.value = true;
      localRaceRunStartAt = performance.now();
      localClockInterval = window.setInterval(() => {
        localRaceElapsedMs.value = Math.max(
          0,
          Math.round(performance.now() - localRaceRunStartAt),
        );
      }, 60);
    }, 3000),
    window.setTimeout(() => {
      localCountdownLabel.value = null;
    }, 3950),
  );
};

const startLocalSplitscreenRace = async () => {
  playUiSelect();
  // Ensure every local player has a non-empty name
  localPlayers.value.forEach((p, idx) => {
    if (!p.name.trim()) p.name = `Player ${idx + 1}`;
  });

  localRaceActive.value = true;
  localCanDrive.value = false;
  localCountdownLabel.value = null;
  localFinishCountdownMs.value = null;
  localHuds.value = [];
  isPreparingRaceAssets.value = true;
  localRaceId.value = `local-race-${Date.now()}`;

  try {
    let course: CourseData | null = null;
    try {
      const res = await $fetch<{ course: CourseData }>(
        `/api/courses/${selectedCourseId.value}`,
      );
      course = res.course;
    } catch {
      course = createDefaultCourse();
    }

    const kartIds = new Set(localPlayers.value.map((p) => p.kartId));
    const loadedCars = await Promise.all(
      Array.from(kartIds).map((id) => ensureCarLoaded(id)),
    );

    const modelUrls: string[] = [AVATAR_MODEL_URL];
    for (const m of course.meshes) {
      if (m.file && m.file.trim()) modelUrls.push(m.file.trim());
    }
    for (const col of course.colliders) {
      if (col.type === "mesh" && col.file && col.file.trim()) {
        modelUrls.push(col.file.trim());
      }
    }
    for (const c of loadedCars) {
      for (const m of c.models) {
        if (m.file && m.file.trim()) modelUrls.push(m.file.trim());
      }
      for (const w of c.wheels) {
        if (w.file && w.file.trim()) modelUrls.push(w.file.trim());
      }
    }

    await preloadAssets(
      modelUrls,
      AVATAR_FACES.map((f) => f.texture),
      (done, total) => {
        assetLoadProgress.value = { done, total };
      },
    );

    loadedCourseData.value = course;
  } finally {
    isPreparingRaceAssets.value = false;
  }

  if (localRaceActive.value) {
    launchLocalCountdown();
  }
};

const restartLocalSplitscreenRace = () => {
  playUiSelect();
  localRaceId.value = `local-race-${Date.now()}`;
  localHuds.value = [];
  launchLocalCountdown();
};

const exitLocalSplitscreenRace = () => {
  clearLocalRaceTimers();
  playUiBack();
  localRaceActive.value = false;
  localCanDrive.value = false;
  localCountdownLabel.value = null;
  localFinishCountdownMs.value = null;
  homeTab.value = "local";
};

const handleLocalRaceComplete = (results: RaceResults) => {
  clearLocalRaceTimers();
  lastLocalRaceResults.value = results;

  // Update Couch Grand Prix Cup Standings
  const byId = new Map(localCupStandings.value.map((s) => [s.playerId, { ...s }]));
  for (const entry of results.entries) {
    const cfg = localPlayers.value.find((p) => p.id === entry.playerId);
    const existing = byId.get(entry.playerId);
    if (existing) {
      existing.name = entry.name;
      existing.faceId = entry.avatar.faceId;
      existing.points += entry.points;
      existing.races += 1;
      if (entry.position === 1) existing.wins += 1;
      byId.set(entry.playerId, existing);
    } else {
      byId.set(entry.playerId, {
        playerId: entry.playerId,
        name: entry.name,
        faceId: entry.avatar.faceId,
        badgeColor: cfg?.badgeColor ?? "#ffd60a",
        points: entry.points,
        wins: entry.position === 1 ? 1 : 0,
        races: 1,
      });
    }
  }
  localCupStandings.value = Array.from(byId.values()).sort(
    (a, b) => b.points - a.points || b.wins - a.wins,
  );

  ceremonyResults.value = results;
};

const handleCeremonyClose = () => {
  ceremonyResults.value = null;
  if (localRaceActive.value) {
    exitLocalSplitscreenRace();
  }
};

const raceHud = ref<PlaytestHudState>({
  lap: 1,
  totalLaps: 3,
  checkpointIndex: 0,
  totalCheckpoints: 3,
  surface: "road",
  boostActive: false,
  heldItem: null,
  statusBanner: null,
  speedKmh: 0,
  position: 1,
  totalRacers: 1,
  bestLapMs: null,
  finished: false,
});

const { lockVault } = useVaultAuth();
const gameMusic = useGameMusic();
const { playFaceSound } = useFaceSounds();
const { playCountdown, playUiMove, playUiSelect, playUiTab, playUiBack } =
  useRaceAudio();

const handleLockVault = async () => {
  gameMusic.stop();
  await lockVault();
};

const recordAndPlayFaceSound = (faceId: string, event: FaceSoundEvent) => {
  playFaceSound(faceId, event);
};

const {
  isConnected,
  myPeerId,
  sessions,
  currentSessionId,
  currentSessionName,
  currentCourseId,
  room,
  isHost,
  roomPhase,
  myRoomPlayer,
  localPlayer,
  remotePlayers,
  leaderboard,
  countdownRemainingMs,
  raceEndRemainingMs,
  raceElapsedMs,
  errorMessage,
  refreshSessions,
  refreshLeaderboard,
  createSession,
  joinSession,
  leaveSession,
  updateProfile,
  selectCourse,
  startRace,
  notifyPlayerLoaded,
  sendRaceProgress,
  notifyPlayerFinished,
  returnToLobby,
  sendTransform,
} = useMultiplayerSession();

const selectedSuitCombo = computed(() =>
  getSuitCombo(selectedAvatar.suitComboId),
);
const selectedFace = computed(() => getAvatarFace(selectedAvatar.faceId));
const previewCarData = computed<CarData>(() => {
  return carsById.value[selectedKartId.value] ?? createDefaultOfficeChairCar();
});

const { isTouchDevice, showTouchControls, toggleTouchControls } =
  useTouchControls();

const isTouchHudVisible = computed(() => {
  return showTouchControls.value && activeInputMode.value !== "gamepad";
});

// Touch / mouse horizontal drag on the 3D Showroom turntable
let showroomDragPointerId: number | null = null;
let showroomDragLastX = 0;

const onShowroomPointerDown = (e: PointerEvent) => {
  if ((e.target as HTMLElement | null)?.closest("button, input, a")) return;
  showroomDragPointerId = e.pointerId;
  showroomDragLastX = e.clientX;
};

const onShowroomPointerMove = (e: PointerEvent) => {
  if (e.pointerId !== showroomDragPointerId) return;
  const dx = e.clientX - showroomDragLastX;
  showroomDragLastX = e.clientX;
  addShowroomSwipeVelocity(dx * 0.012);
};

const onShowroomPointerUp = (e: PointerEvent) => {
  if (e.pointerId !== showroomDragPointerId) return;
  showroomDragPointerId = null;
};

const isInActiveRace = computed(() => {
  return (
    Boolean(currentSessionId.value) &&
    roomPhase.value === "racing" &&
    myRoomPlayer.value?.status !== "waiting"
  );
});

const desiredMusicMode = computed(() => {
  if (ceremonyResults.value) return "finish" as const;
  if (localRaceActive.value) {
    if (!localCanDrive.value) return "countdown" as const;
    return "race" as const;
  }
  if (!currentSessionId.value) return "menu" as const;
  if (roomPhase.value === "lobby") return "lobby" as const;
  if (isInActiveRace.value) {
    if (raceHud.value.finished) return "finish" as const;
    if ((countdownRemainingMs.value ?? 0) > 0) return "countdown" as const;
    return "race" as const;
  }
  return "lobby" as const;
});

watch(
  desiredMusicMode,
  (mode) => {
    gameMusic.setMode(mode);
  },
  { immediate: true },
);

onUnmounted(() => {
  clearLocalRaceTimers();
  gameMusic.stop();
});

const statPercent = (val: number, max: number) => {
  return Math.max(12, Math.min(100, Math.round((val / max) * 100)));
};

const switchHomeTab = (target: HomeTab) => {
  if (homeTab.value === target) return;
  const fromIdx = HOME_TABS.findIndex((t) => t.id === homeTab.value);
  const toIdx = HOME_TABS.findIndex((t) => t.id === target);
  lastTabDir.value = toIdx >= fromIdx ? 1 : -1;
  homeTab.value = target;
  playUiTab();
};

const cycleHomeTab = (delta: number) => {
  const idx = HOME_TABS.findIndex((t) => t.id === homeTab.value);
  const next = (idx + delta + HOME_TABS.length) % HOME_TABS.length;
  lastTabDir.value = delta >= 0 ? 1 : -1;
  homeTab.value = HOME_TABS[next]!.id;
  playUiTab();
  void nextTick(() => {
    const preferred = menuRootRef.value?.querySelector<HTMLElement>(
      '[data-gp-default="true"]',
    );
    preferred?.focus({ preventScroll: true });
  });
};

const { isGamepadConnected, gamepadName, activeInputMode } = useGamepadMenuNav({
  enabled: () =>
    !isInActiveRace.value &&
    !localRaceActive.value &&
    !ceremonyResults.value &&
    !showNameCheckIn.value,
  containerRef: menuRootRef,
  onMove: () => {
    playUiMove();
  },
  onPrevTab: () => {
    if (!currentSessionId.value) {
      cycleHomeTab(-1);
    } else if (roomPhase.value === "lobby") {
      leaderboardTab.value =
        leaderboardTab.value === "overall" ? "tracks" : "overall";
      playUiTab();
    }
  },
  onNextTab: () => {
    if (!currentSessionId.value) {
      cycleHomeTab(1);
    } else if (roomPhase.value === "lobby") {
      leaderboardTab.value =
        leaderboardTab.value === "overall" ? "tracks" : "overall";
      playUiTab();
    }
  },
  onBack: () => {
    if (!currentSessionId.value && homeTab.value !== "play") {
      lastTabDir.value = -1;
      homeTab.value = "play";
      playUiBack();
      return;
    }
    if (
      currentSessionId.value &&
      roomPhase.value === "lobby" &&
      showLobbyCustomizer.value
    ) {
      showLobbyCustomizer.value = false;
      playUiBack();
    }
  },
  onX: () => {
    if (!currentSessionId.value) {
      if (homeTab.value === "play") {
        playUiSelect();
        refreshSessions();
      } else if (homeTab.value === "records") {
        playUiSelect();
        refreshLeaderboard();
      } else if (homeTab.value === "garage") {
        recordAndPlayFaceSound(selectedAvatar.faceId, "select");
        animateSlam(driverPlateRef.value, -6);
      }
    } else if (roomPhase.value === "lobby") {
      playUiSelect();
      refreshLeaderboard();
    }
  },
  onY: () => {
    if (currentSessionId.value && roomPhase.value === "lobby") {
      showLobbyCustomizer.value = !showLobbyCustomizer.value;
      playUiTab();
    } else if (!currentSessionId.value) {
      switchHomeTab(homeTab.value === "garage" ? "play" : "garage");
    }
  },
  onStart: () => {
    if (currentSessionId.value && roomPhase.value === "lobby" && isHost.value) {
      handleHostStartRace();
    } else if (
      !currentSessionId.value &&
      homeTab.value === "play" &&
      isConnected.value
    ) {
      handleCreateSession();
    }
  },
});

// Trigger crisp staggered entrances when switching tabs or entering lobby
watch(homeTab, () => {
  void nextTick(() => {
    animateTabSweep(panelAnimRef.value, lastTabDir.value, 320);
    animateStaggerIn(panelAnimRef.value, "[data-anim-item]", {
      staggerMs: 36,
      distanceX: lastTabDir.value * 16,
      distanceY: 8,
    });
  });
});

watch([currentSessionId, roomPhase], ([sid, phase]) => {
  void nextTick(() => {
    if (!sid) {
      animateStaggerIn(menuRootRef.value, "[data-anim-item]", {
        staggerMs: 35,
        distanceX: 0,
        distanceY: 14,
      });
    } else if (phase === "lobby") {
      animateStaggerIn(lobbyMainRef.value, "[data-anim-item]", {
        staggerMs: 45,
        distanceX: 0,
        distanceY: 16,
      });
    }
  });
});

watch(showLobbyCustomizer, (open) => {
  if (open) {
    void nextTick(() => {
      animateTabSweep(lobbyDrawerRef.value, 1, 300);
    });
  }
});

const ensureCarLoaded = async (kartId: string): Promise<CarData> => {
  if (carsById.value[kartId]) {
    return carsById.value[kartId]!;
  }
  try {
    const res = await $fetch<{ car: CarData }>(`/api/cars/${kartId}`);
    if (res?.car) {
      carsById.value = { ...carsById.value, [kartId]: res.car };
      return res.car;
    }
  } catch {
    // Fallback to default kart if not found
  }
  const fallback = createDefaultOfficeChairCar();
  carsById.value = { ...carsById.value, [kartId]: fallback };
  return fallback;
};

const fetchAvailableCourses = async () => {
  try {
    const res = await $fetch<{ courses: CourseListSummary[] }>("/api/courses");
    availableCourses.value = res.courses;
    const firstCourse = res.courses[0];
    if (
      firstCourse &&
      !res.courses.some((c) => c.id === selectedCourseId.value)
    ) {
      selectedCourseId.value = firstCourse.id;
      leaderboardCourseFilter.value = firstCourse.id;
    }
  } catch {
    // Ignore error on initial load
  }
};

const fetchAvailableCars = async () => {
  try {
    const res = await $fetch<{ cars: CarListSummary[] }>("/api/cars");
    availableCars.value = res.cars;
    // Always fetch fresh server JSON (so office-chair.json overrides any initial default)
    await Promise.all(
      res.cars.map(async (c) => {
        try {
          const detail = await $fetch<{ car: CarData }>(`/api/cars/${c.id}`);
          if (detail?.car) {
            carsById.value = { ...carsById.value, [c.id]: detail.car };
          }
        } catch {
          await ensureCarLoaded(c.id);
        }
      }),
    );

    if (
      res.cars.length > 0 &&
      !res.cars.some((c) => c.id === selectedKartId.value)
    ) {
      const preferred =
        res.cars.find((c) => c.id === DEFAULT_KART_ID) ?? res.cars[0]!;
      selectedKartId.value = preferred.id;
    }
  } catch {
    availableCars.value = [
      {
        id: DEFAULT_KART_ID,
        name: "Office Chair",
        archetype: "office_chair",
      },
    ];
    selectedKartId.value = DEFAULT_KART_ID;
  }
};

const saveProfileToStorage = () => {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        playerName: playerName.value,
        nameConfirmed: hasConfirmedName.value,
        kartId: selectedKartId.value,
        avatar: { ...selectedAvatar },
      }),
    );
  } catch {
    // Ignore storage errors
  }
};

const triggerNameNudge = (targetInput?: HTMLInputElement | null) => {
  nameNudge.value = false;
  void nextTick(() => {
    nameNudge.value = true;
    targetInput?.focus();
    window.setTimeout(() => {
      nameNudge.value = false;
    }, 420);
  });
};

const pickRandomDriverName = (ev?: MouseEvent) => {
  const candidates = FUN_DRIVER_NAMES.filter(
    (n) => n.toLowerCase() !== playerName.value.trim().toLowerCase(),
  );
  const picked =
    candidates[Math.floor(Math.random() * candidates.length)] || "Turbo-Marius";
  playerName.value = picked;
  hasConfirmedName.value = true;
  playUiSelect();
  triggerMobileVibration(14);
  animatePop(ev?.currentTarget as Element | null, 1.18);
  animateSlam(driverPlateRef.value, -5, 280);
};

const confirmNameCheckIn = () => {
  const clean = playerName.value.trim();
  if (!clean) {
    playUiBack();
    triggerNameNudge(checkInInputRef.value);
    return;
  }
  playerName.value = clean;
  hasConfirmedName.value = true;
  showNameCheckIn.value = false;
  saveProfileToStorage();
  playUiSelect();
  recordAndPlayFaceSound(selectedAvatar.faceId, "select");
  addShowroomSwipeVelocity(0.36);
  animateSlam(driverPlateRef.value, -8, 360);
  animatePulseFlash(stageFlashRef.value, 480);
};

const triggerPartyTaunt = (ev?: MouseEvent) => {
  const events: FaceSoundEvent[] = ["select", "boost", "win"];
  const picked = events[Math.floor(Math.random() * events.length)]!;
  recordAndPlayFaceSound(selectedAvatar.faceId, picked);
  triggerMobileVibration(18);
  addShowroomSwipeVelocity(0.42);
  animatePop(ev?.currentTarget as Element | null, 1.16);
  animateSlam(driverPlateRef.value, -8, 340);
  animatePulseFlash(stageFlashRef.value, 420);
};

const randomizeLook = (ev?: MouseEvent) => {
  const face =
    AVATAR_FACES[Math.floor(Math.random() * AVATAR_FACES.length)] ??
    AVATAR_FACES[0]!;
  const suit =
    SUIT_COLOR_COMBOS[Math.floor(Math.random() * SUIT_COLOR_COMBOS.length)] ??
    SUIT_COLOR_COMBOS[0]!;
  selectedAvatar.faceId = face.id;
  selectedAvatar.suitComboId = suit.id;
  if (availableCars.value.length > 0) {
    const car =
      availableCars.value[
        Math.floor(Math.random() * availableCars.value.length)
      ]!;
    selectedKartId.value = car.id;
  }
  playUiSelect();
  recordAndPlayFaceSound(face.id, "select");
  addShowroomSwipeVelocity(0.5);
  animatePop(ev?.currentTarget as Element | null, 1.16);
  animateSlam(driverPlateRef.value, -8, 340);
  animateSlam(kartTitleRef.value, -5, 320);
  animatePulseFlash(stageFlashRef.value, 460);
};

onMounted(async () => {
  let storedName = "";
  let storedConfirmed = false;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (typeof parsed.playerName === "string" && parsed.playerName.trim()) {
        storedName = parsed.playerName.trim();
      }
      if (parsed.nameConfirmed === true) {
        storedConfirmed = true;
      }
      if (typeof parsed.kartId === "string" && parsed.kartId.trim()) {
        const storedKart = parsed.kartId.trim();
        selectedKartId.value =
          storedKart === "turbo-office-chair" ? DEFAULT_KART_ID : storedKart;
      }
      if (parsed.avatar) {
        const clean = sanitizeAvatarSelection(parsed.avatar);
        selectedAvatar.faceId = clean.faceId;
        selectedAvatar.suitComboId = clean.suitComboId;
      }
    }
  } catch {
    // Ignore storage parse error
  }

  const looksAutoGenerated = /^Racer-\d{3}$/i.test(storedName);
  if (storedName && (storedConfirmed || !looksAutoGenerated)) {
    playerName.value = storedName;
    hasConfirmedName.value = true;
    showNameCheckIn.value = false;
  } else {
    playerName.value = "";
    hasConfirmedName.value = false;
    showNameCheckIn.value = true;
  }

  void preloadAssets(
    [AVATAR_MODEL_URL],
    AVATAR_FACES.map((f) => f.texture),
  );
  await Promise.all([fetchAvailableCourses(), fetchAvailableCars()]);

  void nextTick(() => {
    if (showNameCheckIn.value) {
      checkInInputRef.value?.focus();
    }
    animateStaggerIn(menuRootRef.value, "[data-anim-item]", {
      staggerMs: 40,
      distanceX: 0,
      distanceY: 16,
    });
  });
});

watch(
  [
    playerName,
    selectedKartId,
    () => selectedAvatar.faceId,
    () => selectedAvatar.suitComboId,
  ],
  () => {
    saveProfileToStorage();
    if (currentSessionId.value && roomPhase.value !== "racing") {
      updateProfile({
        playerName: playerName.value.trim() || "Driver",
        kartId: selectedKartId.value,
        avatar: { ...selectedAvatar },
        color: selectedSuitCombo.value.suit1,
      });
    }
  },
);

const selectFace = (faceId: string, ev?: MouseEvent) => {
  selectedAvatar.faceId = faceId;
  playUiSelect();
  triggerMobileVibration(14);
  recordAndPlayFaceSound(faceId, "select");
  animatePop(ev?.currentTarget as Element | null, 1.18);
  animateSlam(driverPlateRef.value, -6, 320);
  animatePulseFlash(stageFlashRef.value, 420);
};

const selectSuitCombo = (comboId: string, ev?: MouseEvent) => {
  selectedAvatar.suitComboId = comboId;
  playUiSelect();
  triggerMobileVibration(12);
  animatePop(ev?.currentTarget as Element | null, 1.24);
  animatePulseFlash(stageFlashRef.value, 380);
};

const selectKart = (kartId: string, ev?: MouseEvent) => {
  selectedKartId.value = kartId;
  playUiSelect();
  triggerMobileVibration(16);
  animatePop(ev?.currentTarget as Element | null, 1.07);
  animateSlam(kartTitleRef.value, -4, 300);
  animatePulseFlash(stageFlashRef.value, 420);
};

// Keep host's course selection synced with room's selectedCourseId
watch(
  () => room.value?.selectedCourseId,
  (courseId) => {
    if (courseId) {
      selectedCourseId.value = courseId;
      leaderboardCourseFilter.value = courseId;
    }
  },
  { immediate: true },
);

// Launch epic animated player-face podium ceremony when fresh race results arrive
watch(
  () => room.value?.lastResults?.raceId,
  (raceId, prevRaceId) => {
    if (!raceId || raceId === prevRaceId || !room.value?.lastResults) return;
    const isFreshFinish =
      Date.now() - (room.value.lastResults.finishedAt || 0) < 20_000;
    if (isFreshFinish) {
      ceremonyResults.value = room.value.lastResults;
    }
  },
);

// Auto-dismiss victory ceremony if a new online race starts or the player leaves an online room
watch([isInActiveRace, currentSessionId], ([racing, sessionId], [, prevSessionId]) => {
  if (localRaceActive.value) return;
  if (racing || (prevSessionId && !sessionId)) {
    ceremonyResults.value = null;
  }
});

// Prepare course & all players' karts whenever a race starts
watch(
  [
    () => room.value?.phase,
    () => room.value?.race?.raceId,
    () => room.value?.race?.courseId,
    () => myRoomPlayer.value?.status,
  ],
  async ([phase, raceId, raceCourseId, myStatus]) => {
    if (phase !== "racing" || !raceId) {
      preparedRaceId.value = null;
      isPreparingRaceAssets.value = false;
      return;
    }

    if (preparedRaceId.value === raceId && loadedCourseData.value) {
      return;
    }

    const targetCourseId =
      raceCourseId || currentCourseId.value || "mario-circuit-prototype";
    isPreparingRaceAssets.value = true;

    try {
      let course: CourseData | null = null;
      try {
        const res = await $fetch<{ course: CourseData }>(
          `/api/courses/${targetCourseId}`,
        );
        course = res.course;
      } catch {
        course = createDefaultCourse();
      }

      const playerKartIds = new Set<string>([
        selectedKartId.value,
        ...(room.value?.players.map((p) => p.kartId) ?? []),
      ]);
      const loadedCars = await Promise.all(
        Array.from(playerKartIds).map((id) => ensureCarLoaded(id)),
      );

      const modelUrls: string[] = [AVATAR_MODEL_URL];
      for (const m of course.meshes) {
        if (m.file && m.file.trim()) modelUrls.push(m.file.trim());
      }
      for (const col of course.colliders) {
        if (col.type === "mesh" && col.file && col.file.trim()) {
          modelUrls.push(col.file.trim());
        }
      }
      for (const c of loadedCars) {
        for (const m of c.models) {
          if (m.file && m.file.trim()) modelUrls.push(m.file.trim());
        }
        for (const w of c.wheels) {
          if (w.file && w.file.trim()) modelUrls.push(w.file.trim());
        }
      }

      await preloadAssets(
        modelUrls,
        AVATAR_FACES.map((f) => f.texture),
        (done, total) => {
          assetLoadProgress.value = { done, total };
        },
      );

      loadedCourseData.value = course;
      preparedRaceId.value = raceId;
    } finally {
      isPreparingRaceAssets.value = false;
    }

    if (myStatus === "racing") {
      notifyPlayerLoaded();
    }
  },
  { immediate: true },
);

const handleCreateSession = () => {
  const cleanName = playerName.value.trim();
  if (!cleanName) {
    playUiBack();
    triggerNameNudge(nameInputRef.value);
    return;
  }
  hasConfirmedName.value = true;
  playUiSelect();
  createSession(
    newSessionName.value.trim() || `Grand Prix #${sessions.value.length + 1}`,
    cleanName,
    selectedSuitCombo.value.suit1,
    selectedCourseId.value,
    selectedKartId.value,
    { ...selectedAvatar },
  );
};

const handleJoinSession = (sessionId: string) => {
  const cleanName = playerName.value.trim();
  if (!cleanName) {
    playUiBack();
    triggerNameNudge(nameInputRef.value);
    return;
  }
  hasConfirmedName.value = true;
  playUiSelect();
  joinSession(
    sessionId,
    cleanName,
    selectedSuitCombo.value.suit1,
    selectedKartId.value,
    { ...selectedAvatar },
  );
};

const handleHostSelectCourse = (courseId: string, ev?: MouseEvent) => {
  selectedCourseId.value = courseId;
  leaderboardCourseFilter.value = courseId;
  playUiSelect();
  animatePop(ev?.currentTarget as Element | null, 1.05);
  if (isHost.value) {
    selectCourse(courseId);
  }
};

const handleHostStartRace = () => {
  if (!isHost.value) return;
  playUiSelect();
  startRace(selectedCourseId.value);
};

const handleLapProgress = (payload: {
  lap: number;
  checkpoint: number;
  bestLapMs: number | null;
}) => {
  sendRaceProgress(payload.lap, payload.checkpoint, payload.bestLapMs);
};

const handleRaceFinish = (payload: {
  timeMs: number;
  bestLapMs: number | null;
}) => {
  notifyPlayerFinished(payload.timeMs, payload.bestLapMs);
};

const canDriveNow = computed(() => {
  if (roomPhase.value !== "racing") return false;
  if (myRoomPlayer.value?.status !== "racing") return false;
  if (room.value?.race?.status !== "running") return false;
  if (countdownRemainingMs.value !== null && countdownRemainingMs.value > 0)
    return false;
  return true;
});

const countdownLabel = computed<string | null>(() => {
  if (roomPhase.value !== "racing") return null;
  if (room.value?.race?.status === "loading") {
    const total = room.value.race.participants.length;
    const ready = room.value.players.filter((p) => p.race?.loaded).length;
    return `GRID READY ${ready}/${total}`;
  }
  const rem = countdownRemainingMs.value;
  if (rem === null) return null;
  if (rem > 2700) return "3";
  if (rem > 1700) return "2";
  if (rem > 700) return "1";
  if (rem > -900) return "GO!";
  return null;
});

watch(countdownLabel, (val, prev) => {
  if (!val || val === prev) return;
  if (val === "3" || val === "2" || val === "1") {
    playCountdown(false);
  }
  void nextTick(() => {
    animateSlam(countdownElRef.value, -10, 340);
  });
});

watch(
  () => raceHud.value.statusBanner,
  (val, prev) => {
    if (!val || val === prev) return;
    void nextTick(() => {
      animateSlam(statusBannerElRef.value, -10, 300);
    });
  },
);

watch(
  () => raceHud.value.position,
  (val, prev) => {
    if (!val || val === prev) return;
    void nextTick(() => {
      animatePop(positionBadgeRef.value, 1.24, 320);
    });
  },
);

const courseNameById = (courseId?: string | null) => {
  if (!courseId) return "Mario Circuit Prototype";
  const found = availableCourses.value.find((c) => c.id === courseId);
  return found?.name || courseId;
};

const carNameById = (kartId?: string | null) => {
  if (!kartId) return "Office Chair";
  const found = availableCars.value.find((c) => c.id === kartId);
  return found?.name || carsById.value[kartId]?.meta.name || kartId;
};

const activeTrackLeaderboard = computed(() => {
  if (!leaderboard.value?.tracks) return null;
  return leaderboard.value.tracks[leaderboardCourseFilter.value] ?? null;
});

const waitingRacersStandings = computed(() => {
  if (!room.value) return [];
  return room.value.players
    .filter((p) => p.status === "racing")
    .sort((a, b) => {
      if (a.race?.finished && b.race?.finished) {
        return (a.race.finishTimeMs ?? 0) - (b.race.finishTimeMs ?? 0);
      }
      if (a.race?.finished) return -1;
      if (b.race?.finished) return 1;
      const lapDiff = (b.race?.lap ?? 1) - (a.race?.lap ?? 1);
      if (lapDiff !== 0) return lapDiff;
      return (b.race?.checkpoint ?? 0) - (a.race?.checkpoint ?? 0);
    });
});

const rankAccentClass = (rank: number) => {
  if (rank === 1) return "bg-[#ffd60a] text-[#090b1a] border border-[#04060f]";
  if (rank === 2) return "bg-[#00e5ff] text-[#090b1a] border border-[#04060f]";
  if (rank === 3) return "bg-[#ff2e63] text-white border border-[#04060f]";
  return "bg-[#1a2244] text-slate-200 border border-[#2b3663]";
};
</script>

<template>
  <div ref="menuRootRef" class="racing-bg min-h-screen text-white">
    <!-- =================================================================== -->
    <!-- 0. FIRST-TIME DRIVER CHECK-IN MODAL (Intuitive, Fast & Party-Fun!)  -->
    <!-- =================================================================== -->
    <Transition name="fade">
      <div
        v-if="showNameCheckIn && !currentSessionId"
        class="fixed inset-0 z-[70] flex items-center justify-center bg-[#060816]/86 p-4"
      >
        <form
          class="party-card-yellow relative w-full max-w-lg overflow-hidden"
          @submit.prevent="confirmNameCheckIn"
        >
          <div class="party-rainbow-bar h-2 w-full" />

          <div class="p-6 sm:p-7">
            <div class="flex items-start justify-between gap-3">
              <div>
                <span
                  class="inline-block -skew-x-10 bg-[#ff2e63] px-2.5 py-0.5 font-mono text-[10px] font-extrabold tracking-[0.22em] text-white uppercase shadow-[3px_3px_0_#04060f]"
                >
                  <span class="inline-block skew-x-10">DRIVER CHECK-IN</span>
                </span>
                <h2
                  class="font-display mt-2 text-4xl leading-none font-black tracking-wide text-white uppercase italic sm:text-5xl"
                >
                  WHO'S <span class="text-[#ffd60a]">DRIVING?</span>
                </h2>
                <p class="mt-1 text-xs font-semibold text-slate-300">
                  Pick your racer face and drop your callsign for the grid.
                </p>
              </div>
              <div
                class="size-16 shrink-0 -rotate-3 overflow-hidden border-3 border-[#ffd60a] bg-[#0b0e1f] shadow-[4px_4px_0_#ff2e63]"
              >
                <img
                  :src="selectedFace.thumbnail || selectedFace.texture"
                  :alt="selectedFace.name"
                  class="size-full object-cover"
                />
              </div>
            </div>

            <!-- Big Playful Face Picker Row -->
            <div class="mt-5">
              <div
                class="mb-2 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
              >
                <span>1. Pick Your Face</span>
                <span class="text-[#ffd60a]">{{ selectedFace.name }}</span>
              </div>
              <div class="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                <button
                  v-for="face in AVATAR_FACES"
                  :key="`checkin-face-${face.id}`"
                  type="button"
                  :aria-label="face.name"
                  class="roster-tile aspect-square cursor-pointer overflow-hidden border-2 bg-[#0c1024] p-0.5"
                  :class="
                    selectedAvatar.faceId === face.id
                      ? 'roster-tile-active border-[#ffd60a]'
                      : 'border-[#2b3663] opacity-85 hover:border-white hover:opacity-100'
                  "
                  @click="selectFace(face.id, $event)"
                >
                  <img
                    :src="face.thumbnail || face.texture"
                    :alt="face.name"
                    class="size-full object-cover"
                  />
                </button>
              </div>
            </div>

            <!-- Big Crystal-Clear Driver Name Input + Funny Dice Button -->
            <div class="mt-5" :class="{ 'name-nudge-shake': nameNudge }">
              <label
                for="checkin-driver-name"
                class="mb-2 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
              >
                <span>2. Enter Your Name</span>
                <span v-if="nameNudge" class="text-[#ff2e63]">
                  Type a name or roll the dice!
                </span>
              </label>

              <div class="flex items-stretch gap-2">
                <input
                  id="checkin-driver-name"
                  ref="checkInInputRef"
                  v-model="playerName"
                  type="text"
                  maxlength="24"
                  autocomplete="nickname"
                  placeholder="e.g. Marius, Turbo-Lisa..."
                  class="font-display min-w-0 flex-1 border-3 bg-[#090c1c] px-4 py-3 text-2xl font-black tracking-wide text-white uppercase placeholder-slate-500 shadow-[4px_4px_0_#04060f] transition focus:outline-none"
                  :class="
                    nameNudge
                      ? 'border-[#ff2e63]'
                      : 'border-[#2b3663] focus:border-[#ffd60a]'
                  "
                />
                <button
                  type="button"
                  title="Roll a funny random name"
                  class="btn-party-chip flex shrink-0 cursor-pointer items-center gap-1.5 px-3.5 text-xs font-extrabold tracking-wider text-[#00e5ff] uppercase"
                  @click="pickRandomDriverName($event)"
                >
                  <UIcon name="i-lucide-dices" class="size-5" />
                  <span class="hidden sm:inline">Random</span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              class="btn-arcade-cta font-display mt-6 flex w-full cursor-pointer items-center justify-center gap-2.5 px-5 py-3.5 text-3xl font-black tracking-wider uppercase italic"
            >
              <UIcon name="i-lucide-flag" class="size-6" />
              <span>Hit The Grid!</span>
            </button>
          </div>
        </form>
      </div>
    </Transition>

    <!-- =================================================================== -->
    <!-- 0B. ACTIVE LOCAL MULTIPLAYER (2-4P SPLITSCREEN) 3D RACE             -->
    <!-- =================================================================== -->
    <div
      v-if="localRaceActive"
      class="relative h-screen w-full overflow-hidden bg-[#0b0e1f]"
    >
      <div
        v-if="isPreparingRaceAssets || !loadedCourseData"
        class="flex h-full flex-col items-center justify-center gap-3 text-white"
      >
        <div class="party-rainbow-bar h-2 w-56" />
        <p
          class="font-display text-4xl font-black tracking-wider uppercase italic"
        >
          Loading {{ courseNameById(selectedCourseId) }}
        </p>
        <p class="font-mono text-xs font-extrabold text-[#00e5ff] uppercase">
          {{ localPlayers.length }}-Player Splitscreen
          <span v-if="assetLoadProgress.total > 0">
            &bull; {{ assetLoadProgress.done }}/{{ assetLoadProgress.total }}
            assets
          </span>
        </p>
      </div>

      <template v-else>
        <LocalSplitscreenHud
          :players="localPlayers"
          :huds="localHuds"
          :course-name="loadedCourseData.meta.name"
          :total-laps="Math.max(1, loadedCourseData.meta.laps || 3)"
          :split-layout2-p="localSplitLayout2P"
          :countdown-label="localCountdownLabel"
          :finish-countdown-ms="localFinishCountdownMs"
          :race-elapsed-ms="localRaceElapsedMs"
          @restart="restartLocalSplitscreenRace"
          @exit="exitLocalSplitscreenRace"
        />

        <ClientOnly>
          <TresCanvas :key="localRaceId" shadows window-size>
            <Suspense>
              <LocalSplitscreenPlaytest
                :course="loadedCourseData"
                :players="localPlayers"
                :cars-by-id="carsById"
                :can-drive="localCanDrive"
                :split-layout2-p="localSplitLayout2P"
                :race-id="localRaceId"
                @huds-update="localHuds = $event"
                @finish-countdown="localFinishCountdownMs = $event"
                @race-complete="handleLocalRaceComplete"
              />
            </Suspense>
          </TresCanvas>
        </ClientOnly>
      </template>
    </div>

    <!-- =================================================================== -->
    <!-- 1. MAIN MENU: Living 3D Showroom + Bold Neo-Arcade Party Dock       -->
    <!-- =================================================================== -->
    <div v-else-if="!currentSessionId" class="flex min-h-screen flex-col">
      <!-- Top Neo-Arcade Party Bar -->
      <header class="border-b-2 border-[#2b3663] bg-[#0e1228]">
        <div class="party-rainbow-bar h-1.5 w-full" />
        <div
          class="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-4 px-5 py-3"
        >
          <!-- Bold Super Marius Kart Logo -->
          <div class="flex items-center gap-3">
            <span
              class="checkered-bar inline-block h-8 w-3.5 -skew-x-12 border-2 border-[#04060f] shadow-[3px_3px_0_#04060f]"
            />
            <h1
              class="font-display flex items-center gap-1.5 text-3xl leading-none font-black tracking-wider text-white uppercase italic drop-shadow-[3px_3px_0_#04060f]"
            >
              <span>SUPER</span>
              <span class="text-[#ffd60a]">MARIUS</span>
              <span
                class="-skew-x-10 border-2 border-[#04060f] bg-[#ff2e63] px-2 py-0.5 text-2xl text-white shadow-[3px_3px_0_#04060f]"
              >
                <span class="inline-block skew-x-10">KART</span>
              </span>
            </h1>
          </div>

          <!-- Bold Color-Coded Primary Tabs (LB / RB on Xbox) -->
          <nav class="flex items-center gap-2">
            <span v-if="isGamepadConnected" class="gp-glyph gp-bumper mr-1"
              >LB</span
            >

            <button
              v-for="tab in HOME_TABS"
              :key="tab.id"
              type="button"
              data-gp-item
              class="font-display relative -skew-x-10 cursor-pointer border-2 px-5 py-1.5 text-lg font-black tracking-wider uppercase transition-all duration-150"
              :class="
                homeTab === tab.id
                  ? tab.id === 'play'
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[4px_4px_0_#04060f] -translate-y-0.5'
                    : tab.id === 'local'
                      ? 'border-[#04060f] bg-[#4ade80] text-[#090b1a] shadow-[4px_4px_0_#04060f] -translate-y-0.5'
                      : tab.id === 'garage'
                        ? 'border-[#04060f] bg-[#ff2e63] text-white shadow-[4px_4px_0_#04060f] -translate-y-0.5'
                        : 'border-[#04060f] bg-[#00e5ff] text-[#090b1a] shadow-[4px_4px_0_#04060f] -translate-y-0.5'
                  : 'border-[#2b3663] bg-[#161d3d] text-slate-200 shadow-[2px_2px_0_#04060f] hover:-translate-y-0.5 hover:border-white hover:text-white'
              "
              @click="switchHomeTab(tab.id)"
            >
              <span class="inline-block skew-x-10">{{ tab.label }}</span>
            </button>

            <span v-if="isGamepadConnected" class="gp-glyph gp-bumper ml-1"
              >RB</span
            >
          </nav>

          <!-- Tools, Audio & Live Status -->
          <div class="flex items-center gap-2">
            <button
              type="button"
              data-gp-item
              class="btn-party-chip cursor-pointer p-2 text-slate-200 hover:text-[#ffd60a]"
              title="Tresor schließen / UDE Campus Intro erneut ansehen"
              @click="handleLockVault"
            >
              <UIcon name="i-lucide-lock" class="size-4" />
            </button>
            <ClientOnly>
              <AudioSettingsPopover />
            </ClientOnly>

            <div
              v-if="isGamepadConnected"
              class="flex items-center gap-1.5 border-2 border-[#04060f] bg-emerald-400 px-2.5 py-1 text-xs font-extrabold text-[#090b1a] shadow-[3px_3px_0_#04060f]"
              :title="gamepadName"
            >
              <UIcon name="i-lucide-gamepad-2" class="size-3.5" />
              <span class="hidden sm:inline">{{ gamepadName }}</span>
            </div>

            <div
              class="flex items-center gap-1.5 border-2 px-2.5 py-1 text-xs font-extrabold uppercase shadow-[3px_3px_0_#04060f]"
              :class="
                isConnected
                  ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a]'
                  : 'border-[#04060f] bg-[#ff2e63] text-white'
              "
            >
              <span
                class="size-2 rounded-full"
                :class="
                  isConnected ? 'bg-[#090b1a]' : 'animate-pulse bg-[#ffd60a]'
                "
              />
              {{ isConnected ? "Online" : "Offline" }}
            </div>
          </div>
        </div>
      </header>

      <!-- Error Strip -->
      <div v-if="errorMessage" class="mx-auto mt-3 w-full max-w-[1480px] px-5">
        <div
          class="flex items-center gap-2 border-2 border-[#04060f] bg-[#ff2e63] px-4 py-2.5 text-sm font-extrabold text-white shadow-[4px_4px_0_#04060f]"
        >
          <UIcon
            name="i-lucide-alert-triangle"
            class="size-4 shrink-0 text-[#ffd60a]"
          />
          <span>{{ errorMessage }}</span>
        </div>
      </div>

      <!-- Main Stage -->
      <main
        class="mx-auto flex w-full max-w-[1480px] flex-1 flex-col px-5 py-4"
      >
        <!-- PLAY & GARAGE: Hero 3D Showroom Left + Dynamic Party Right Panel -->
        <div
          v-if="homeTab === 'play' || homeTab === 'garage'"
          class="grid flex-1 gap-5 lg:grid-cols-12"
        >
          <!-- LEFT: Living 3D Pit-Lane Showroom with Interactive Party Stage Controls -->
          <section
            data-anim-item
            class="party-card relative flex min-h-[430px] flex-col overflow-hidden bg-[#0c1022] lg:col-span-7 lg:min-h-[600px]"
          >
            <!-- Ambient suit-colored halo glow behind the 3D kart -->
            <div
              class="stage-glow-pulse pointer-events-none absolute inset-0 z-10 transition-colors duration-500"
              :style="{
                background: `radial-gradient(circle at 50% 42%, ${selectedSuitCombo.suit1}30 0%, transparent 58%)`,
              }"
            />

            <!-- Selection Impact Flash Overlay -->
            <div
              ref="stageFlashRef"
              class="pointer-events-none absolute inset-0 z-20 opacity-0"
              :style="{
                background: `radial-gradient(circle at 50% 46%, ${selectedSuitCombo.suit1}66 0%, transparent 68%)`,
              }"
            />

            <!-- 3D Viewport (supports finger swipe / mouse drag to spin kart) -->
            <div
              class="relative flex-1 touch-pan-y select-none"
              @pointerdown="onShowroomPointerDown"
              @pointermove="onShowroomPointerMove"
              @pointerup="onShowroomPointerUp"
              @pointercancel="onShowroomPointerUp"
            >
              <ClientOnly>
                <TresCanvas shadows>
                  <Suspense>
                    <KartPreview
                      :car="previewCarData"
                      :avatar="selectedAvatar"
                      :accent-color="selectedSuitCombo.suit1"
                      :secondary-color="selectedSuitCombo.suit2"
                      :preset="homeTab === 'garage' ? 'garage' : 'play'"
                    />
                  </Suspense>
                </TresCanvas>
              </ClientOnly>

              <!-- Top-left Bold Graphic Driver Splash Sticker -->
              <div
                ref="driverPlateRef"
                class="pointer-events-none absolute top-4 left-4 z-20 -skew-x-8 border-2 border-[#04060f] bg-[#131832] px-4 py-2 shadow-[5px_5px_0_#04060f] transition-colors duration-300"
                :style="{ borderLeftWidth: '8px', borderLeftColor: selectedSuitCombo.suit1 }"
              >
                <div class="skew-x-8 leading-none">
                  <div
                    class="font-display text-3xl font-black tracking-wide text-white uppercase italic"
                  >
                    {{ playerName.trim() || "YOUR NAME" }}
                  </div>
                  <div
                    class="mt-1 flex items-center gap-2 font-mono text-[11px] font-extrabold tracking-widest uppercase"
                  >
                    <span :style="{ color: selectedSuitCombo.suit1 }">{{
                      selectedFace.name
                    }}</span>
                    <span class="text-slate-500">//</span>
                    <span class="text-[#00e5ff]">{{
                      previewCarData.meta.name
                    }}</span>
                  </div>
                </div>
              </div>

              <!-- Top-right Interactive Party Stage Buttons (Taunt Voice & Randomize!) -->
              <div class="absolute top-4 right-4 z-20 flex items-center gap-2">
                <button
                  type="button"
                  data-gp-item
                  title="Play character voice taunt & spin kart!"
                  class="flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#ff2e63] px-3 py-1.5 font-display text-sm font-black tracking-wider text-white uppercase italic shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#ff4778] active:translate-y-0.5"
                  @click="triggerPartyTaunt($event)"
                >
                  <UIcon name="i-lucide-megaphone" class="size-4" />
                  <span>Taunt!</span>
                </button>
                <button
                  type="button"
                  data-gp-item
                  title="Randomize character, suit & kart!"
                  class="flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#00e5ff] px-3 py-1.5 font-display text-sm font-black tracking-wider text-[#090b1a] uppercase italic shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#4df0ff] active:translate-y-0.5"
                  @click="randomizeLook($event)"
                >
                  <UIcon name="i-lucide-shuffle" class="size-4" />
                  <span class="hidden sm:inline">Shuffle</span>
                </button>
              </div>

              <!-- ON-STAGE CHARACTER & SUIT QUICK DOCK -->
              <div
                v-if="homeTab === 'play'"
                class="absolute bottom-24 left-4 z-20 flex flex-col gap-2.5"
              >
                <div class="flex items-center gap-2.5">
                  <button
                    v-for="face in AVATAR_FACES"
                    :key="`dock-face-${face.id}`"
                    type="button"
                    data-gp-item
                    :aria-label="face.name"
                    class="roster-tile size-16 cursor-pointer overflow-hidden border-2 bg-[#131832] p-0.5"
                    :class="
                      selectedAvatar.faceId === face.id
                        ? 'roster-tile-active border-[#ffd60a]'
                        : 'border-[#2b3663] opacity-85 hover:border-white hover:opacity-100'
                    "
                    @click="selectFace(face.id, $event)"
                  >
                    <img
                      :src="face.thumbnail || face.texture"
                      :alt="face.name"
                      class="size-full object-cover"
                    />
                  </button>
                </div>

                <!-- Diagonal Suit Medallions -->
                <div
                  class="flex flex-wrap items-center gap-2 border-2 border-[#2b3663] bg-[#0e1228] px-2.5 py-2 shadow-[4px_4px_0_#04060f]"
                >
                  <button
                    v-for="combo in SUIT_COLOR_COMBOS"
                    :key="`dock-suit-${combo.id}`"
                    type="button"
                    data-gp-item
                    :aria-label="combo.name"
                    class="suit-chip size-7 cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
                    :class="
                      selectedAvatar.suitComboId === combo.id
                        ? 'suit-chip-active'
                        : 'opacity-85 hover:opacity-100'
                    "
                    @click="selectSuitCombo(combo.id, $event)"
                  >
                    <span
                      class="block size-full"
                      :style="{
                        background: `linear-gradient(135deg, ${combo.suit1} 50%, ${combo.suit2} 50%)`,
                      }"
                    />
                  </button>
                </div>
              </div>

              <!-- Bottom Kart Name & Telemetry Bar Overlay -->
              <div
                class="pointer-events-none absolute inset-x-0 bottom-0 z-20 border-t-2 border-[#2b3663] bg-[#0c1024]/95 px-5 py-3.5"
              >
                <div class="flex flex-wrap items-end justify-between gap-4">
                  <div ref="kartTitleRef">
                    <div
                      class="font-mono text-[10px] font-extrabold tracking-widest text-[#ffd60a] uppercase"
                    >
                      Active Ride
                    </div>
                    <h2
                      class="font-display text-4xl leading-none font-black tracking-wide text-white uppercase italic"
                    >
                      {{ previewCarData.meta.name }}
                    </h2>
                  </div>

                  <!-- Bold Tri-Color Stat Bars -->
                  <div class="grid w-full max-w-xs grid-cols-3 gap-3">
                    <div>
                      <div
                        class="mb-1 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-wider text-slate-300 uppercase"
                      >
                        <span>SPD</span>
                        <span class="font-mono-num text-[#ffd60a]">{{
                          previewCarData.meta.stats.maxSpeed
                        }}</span>
                      </div>
                      <div class="h-2 overflow-hidden border border-[#04060f] bg-[#1b2244]">
                        <div
                          class="h-full bg-[#ffd60a] transition-all duration-500 ease-out"
                          :style="{
                            width: `${statPercent(previewCarData.meta.stats.maxSpeed, 35)}%`,
                          }"
                        />
                      </div>
                    </div>

                    <div>
                      <div
                        class="mb-1 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-wider text-slate-300 uppercase"
                      >
                        <span>ACC</span>
                        <span class="font-mono-num text-[#ff2e63]">{{
                          previewCarData.meta.stats.acceleration
                        }}</span>
                      </div>
                      <div class="h-2 overflow-hidden border border-[#04060f] bg-[#1b2244]">
                        <div
                          class="h-full bg-[#ff2e63] transition-all duration-500 ease-out"
                          :style="{
                            width: `${statPercent(previewCarData.meta.stats.acceleration, 45)}%`,
                          }"
                        />
                      </div>
                    </div>

                    <div>
                      <div
                        class="mb-1 flex items-center justify-between font-mono text-[10px] font-extrabold tracking-wider text-slate-300 uppercase"
                      >
                        <span>GRP</span>
                        <span class="font-mono-num text-[#00e5ff]">{{
                          previewCarData.meta.stats.turnSpeed
                        }}</span>
                      </div>
                      <div class="h-2 overflow-hidden border border-[#04060f] bg-[#1b2244]">
                        <div
                          class="h-full bg-[#00e5ff] transition-all duration-500 ease-out"
                          :style="{
                            width: `${statPercent(previewCarData.meta.stats.turnSpeed, 4.2)}%`,
                          }"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- RIGHT PANEL (Animated sweep on tab switch) -->
          <div ref="panelAnimRef" class="flex flex-col gap-4 lg:col-span-5">
            <!-- PLAY TAB -->
            <template v-if="homeTab === 'play'">
              <!-- Intuitive Driver Pit-Pass Card (Crystal-clear Name Input + Dice + Quick Garage) -->
              <div
                data-anim-item
                class="party-card-yellow overflow-hidden"
                :class="{ 'name-nudge-shake': nameNudge }"
              >
                <div
                  class="flex items-center justify-between border-b-2 border-[#04060f] bg-[#ffd60a] px-3.5 py-1.5 text-[#090b1a]"
                >
                  <div class="flex items-center gap-1.5">
                    <UIcon name="i-lucide-id-card" class="size-4" />
                    <span
                      class="font-display text-sm font-black tracking-widest uppercase italic"
                    >
                      Your Driver Pass
                    </span>
                  </div>
                  <span
                    class="font-mono text-[10px] font-extrabold tracking-wider uppercase"
                  >
                    {{
                      nameNudge
                        ? "Enter a name first!"
                        : "Tap name to edit"
                    }}
                  </span>
                </div>

                <div class="flex items-center gap-3 p-3.5">
                  <button
                    type="button"
                    title="Click to play voice taunt!"
                    class="relative size-13 shrink-0 cursor-pointer overflow-hidden border-2 border-[#ffd60a] bg-[#0c1024] shadow-[3px_3px_0_#04060f] transition hover:scale-105 active:scale-95"
                    @click="triggerPartyTaunt($event)"
                  >
                    <img
                      :src="selectedFace.thumbnail || selectedFace.texture"
                      :alt="selectedFace.name"
                      class="size-full object-cover"
                    />
                  </button>

                  <div class="min-w-0 flex-1">
                    <div class="relative flex items-center">
                      <input
                        ref="nameInputRef"
                        v-model="playerName"
                        type="text"
                        maxlength="24"
                        autocomplete="nickname"
                        placeholder="Enter your driver name..."
                        class="font-display w-full border-2 bg-[#0b0e1f] py-1.5 pr-8 pl-3 text-2xl font-black tracking-wide text-white uppercase placeholder-slate-500 transition focus:outline-none"
                        :class="
                          nameNudge
                            ? 'border-[#ff2e63]'
                            : 'border-[#2b3663] focus:border-[#00e5ff]'
                        "
                        @input="hasConfirmedName = true"
                      />
                      <UIcon
                        name="i-lucide-pencil"
                        class="pointer-events-none absolute right-2.5 size-4 text-slate-400"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    data-gp-item
                    title="Roll a funny random name"
                    class="btn-party-chip flex size-11 shrink-0 cursor-pointer items-center justify-center text-[#00e5ff]"
                    @click="pickRandomDriverName($event)"
                  >
                    <UIcon name="i-lucide-dices" class="size-5" />
                  </button>

                  <button
                    type="button"
                    data-gp-item
                    class="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#ff2e63] px-3 text-xs font-black tracking-wider text-white uppercase shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#ff4778]"
                    @click="switchHomeTab('garage')"
                  >
                    <span v-if="isGamepadConnected" class="gp-glyph gp-face gp-y"
                      >Y</span
                    >
                    <UIcon v-else name="i-lucide-wrench" class="size-3.5" />
                    <span>Garage</span>
                  </button>
                </div>
              </div>

              <!-- Open Lobbies -->
              <div
                data-anim-item
                class="party-card-cyan flex flex-1 flex-col p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <div class="flex items-center gap-2">
                    <h2
                      class="font-display text-2xl font-black tracking-wider text-white uppercase italic"
                    >
                      Open Parties
                    </h2>
                    <span
                      class="font-mono-num border-2 border-[#04060f] bg-[#00e5ff] px-2 py-0.5 text-xs font-black text-[#090b1a] shadow-[2px_2px_0_#04060f]"
                    >
                      {{ sessions.length }}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-gp-item
                    class="btn-party-chip inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-xs font-extrabold uppercase"
                    @click="
                      playUiSelect();
                      refreshSessions();
                    "
                  >
                    <span
                      v-if="isGamepadConnected"
                      class="gp-glyph gp-face gp-x"
                      >X</span
                    >
                    <UIcon v-else name="i-lucide-refresh-cw" class="size-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>

                <div
                  v-if="sessions.length === 0"
                  class="party-subcard flex flex-1 flex-col items-center justify-center border-dashed py-7 text-center"
                >
                  <p
                    class="font-display text-2xl font-black tracking-wider text-slate-200 uppercase italic"
                  >
                    Grid Is Empty!
                  </p>
                  <p class="mt-0.5 text-xs font-medium text-slate-400">
                    Host a party below and get everyone on the track.
                  </p>
                </div>

                <div v-else class="max-h-56 space-y-2.5 overflow-y-auto pr-1">
                  <div
                    v-for="(session, idx) in sessions"
                    :key="session.id"
                    class="party-subcard flex items-center justify-between gap-3 px-3.5 py-2.5 shadow-[3px_3px_0_#04060f] transition duration-150 hover:-translate-y-0.5 hover:border-[#00e5ff]"
                  >
                    <div class="min-w-0">
                      <div class="flex items-center gap-2">
                        <span class="truncate text-sm font-extrabold text-white">{{
                          session.name
                        }}</span>
                        <span
                          class="shrink-0 border border-[#04060f] px-1.5 py-0.5 text-[10px] font-black tracking-wider uppercase"
                          :class="
                            session.phase === 'racing'
                              ? 'bg-[#ff2e63] text-white'
                              : 'bg-[#00e5ff] text-[#090b1a]'
                          "
                        >
                          {{ session.phase === "racing" ? "In Race" : "Lobby" }}
                        </span>
                      </div>
                      <div
                        class="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-300"
                      >
                        <!-- Stacked Live Player Face Avatars! -->
                        <div class="flex -space-x-1.5">
                          <img
                            v-for="p in session.players.slice(0, 5)"
                            :key="p.id"
                            :src="getAvatarFace(p.avatar?.faceId).texture"
                            :alt="p.name"
                            :title="p.name"
                            class="size-6 border-2 border-[#04060f] object-cover"
                          />
                        </div>
                        <span class="font-bold text-[#ffd60a]">{{
                          courseNameById(session.courseId)
                        }}</span>
                        <span class="text-slate-500">&middot;</span>
                        <span class="font-semibold"
                          >{{ session.players.length }}
                          {{
                            session.players.length === 1 ? "driver" : "drivers"
                          }}</span
                        >
                      </div>
                    </div>

                    <button
                      type="button"
                      data-gp-item
                      :data-gp-default="idx === 0 ? 'true' : undefined"
                      :disabled="!isConnected"
                      class="font-display shrink-0 cursor-pointer border-2 border-[#04060f] px-4 py-1.5 text-lg font-black tracking-wider uppercase italic shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40"
                      :class="
                        session.phase === 'racing'
                          ? 'bg-[#ff2e63] text-white hover:bg-[#ff4778]'
                          : 'bg-[#ffd60a] text-[#090b1a] hover:bg-[#ffe347]'
                      "
                      @click="handleJoinSession(session.id)"
                    >
                      {{ session.phase === "racing" ? "Watch" : "Join!" }}
                    </button>
                  </div>
                </div>
              </div>

              <!-- Host New Party -->
              <form
                data-anim-item
                class="party-card-magenta p-4"
                @submit.prevent="handleCreateSession"
              >
                <div class="mb-3 flex items-center justify-between">
                  <h2
                    class="font-display text-2xl font-black tracking-wider text-white uppercase italic"
                  >
                    Host Party
                  </h2>
                  <span
                    class="font-mono-num border border-[#04060f] bg-[#ff2e63] px-2 py-0.5 text-[10px] font-black text-white"
                  >
                    {{ availableCourses.length }} TRACKS
                  </span>
                </div>

                <div class="space-y-3">
                  <input
                    v-model="newSessionName"
                    type="text"
                    maxlength="32"
                    placeholder="Party room name"
                    class="w-full border-2 border-[#2b3663] bg-[#0b0e1f] px-3 py-2 text-sm font-bold text-white placeholder-slate-500 focus:border-[#ff2e63] focus:outline-none"
                  />

                  <!-- Track Selector Tiles -->
                  <div class="grid grid-cols-2 gap-2">
                    <button
                      v-for="c in availableCourses"
                      :key="c.id"
                      type="button"
                      data-gp-item
                      class="flex cursor-pointer items-center justify-between border-2 px-3 py-2 text-left transition duration-150"
                      :class="
                        selectedCourseId === c.id
                          ? 'border-[#04060f] bg-[#00539b] text-white shadow-[3px_3px_0_#ffd60a] -translate-y-0.5'
                          : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff] hover:text-white'
                      "
                      @click="handleHostSelectCourse(c.id, $event)"
                    >
                      <span class="truncate text-xs font-extrabold">{{
                        c.name
                      }}</span>
                      <span
                        class="font-mono-num ml-1.5 shrink-0 text-[10px] font-bold"
                        :class="
                          selectedCourseId === c.id
                            ? 'text-[#ffd60a]'
                            : 'text-slate-400'
                        "
                        >{{ c.laps }}L</span
                      >
                    </button>
                  </div>

                  <button
                    type="submit"
                    data-gp-item
                    :data-gp-default="
                      sessions.length === 0 ? 'true' : undefined
                    "
                    :disabled="!isConnected"
                    class="btn-arcade-cta font-display flex w-full cursor-pointer items-center justify-center gap-2 px-4 py-3 text-2xl font-black tracking-wider uppercase italic disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span v-if="isGamepadConnected" class="gp-glyph gp-bumper"
                      >START</span
                    >
                    <span>Create Party Lobby</span>
                  </button>

                  <!-- Quick Shortcut into 2-4P Local Splitscreen -->
                  <button
                    type="button"
                    data-gp-item
                    class="flex w-full cursor-pointer items-center justify-center gap-2 border-2 border-[#04060f] bg-[#4ade80] px-4 py-2 font-display text-lg font-black tracking-wider text-[#090b1a] uppercase italic shadow-[4px_4px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#6ee7a0]"
                    @click="switchHomeTab('local')"
                  >
                    <UIcon name="i-lucide-users" class="size-4" />
                    <span>Play Local Splitscreen (2-4 Players)</span>
                  </button>
                </div>
              </form>
            </template>

            <!-- GARAGE TAB: Big Character Roster + Suit Medallions + Karts -->
            <template v-else-if="homeTab === 'garage'">
              <!-- Character Roster -->
              <div data-anim-item class="party-card-magenta p-4">
                <div class="mb-3 flex items-center justify-between">
                  <span
                    class="font-display text-2xl font-black tracking-wider text-white uppercase italic"
                  >
                    Driver
                  </span>
                  <span
                    class="font-display border-2 border-[#04060f] bg-[#0b0e1f] px-2.5 py-0.5 text-lg font-black tracking-wider uppercase italic shadow-[2px_2px_0_#04060f]"
                    :style="{ color: selectedSuitCombo.suit1 }"
                  >
                    {{ selectedFace.name }}
                  </span>
                </div>

                <div class="grid grid-cols-3 gap-3">
                  <button
                    v-for="(face, idx) in AVATAR_FACES"
                    :key="face.id"
                    type="button"
                    data-gp-item
                    :data-gp-default="idx === 0 ? 'true' : undefined"
                    :aria-label="face.name"
                    class="roster-tile aspect-square cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-1"
                    :class="
                      selectedAvatar.faceId === face.id
                        ? 'roster-tile-active border-[#ffd60a]'
                        : 'border-[#2b3663] opacity-85 hover:border-white hover:opacity-100'
                    "
                    @click="selectFace(face.id, $event)"
                  >
                    <img
                      :src="face.thumbnail || face.texture"
                      :alt="face.name"
                      class="size-full object-cover"
                    />
                    <span
                      v-if="selectedAvatar.faceId === face.id"
                      class="pointer-events-none absolute top-1.5 right-1.5 border border-[#04060f] bg-[#ffd60a] px-1 font-mono text-[9px] font-black text-[#090b1a]"
                    >
                      OK
                    </span>
                  </button>
                </div>
              </div>

              <!-- Suit Color Medallions -->
              <div data-anim-item class="party-card-cyan p-4">
                <div class="mb-3 flex items-center justify-between">
                  <span
                    class="font-display text-2xl font-black tracking-wider text-white uppercase italic"
                  >
                    Racing Suit
                  </span>
                  <span class="inline-flex items-center gap-1.5">
                    <span
                      class="size-4 border-2 border-[#04060f]"
                      :style="{ backgroundColor: selectedSuitCombo.suit1 }"
                    />
                    <span
                      class="size-4 border-2 border-[#04060f]"
                      :style="{ backgroundColor: selectedSuitCombo.suit2 }"
                    />
                  </span>
                </div>

                <div class="grid grid-cols-6 gap-3 sm:grid-cols-8">
                  <button
                    v-for="combo in SUIT_COLOR_COMBOS"
                    :key="combo.id"
                    type="button"
                    data-gp-item
                    :aria-label="combo.name"
                    class="suit-chip aspect-square w-full cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
                    :class="
                      selectedAvatar.suitComboId === combo.id
                        ? 'suit-chip-active'
                        : 'opacity-85 hover:opacity-100'
                    "
                    @click="selectSuitCombo(combo.id, $event)"
                  >
                    <span
                      class="block size-full"
                      :style="{
                        background: `linear-gradient(135deg, ${combo.suit1} 50%, ${combo.suit2} 50%)`,
                      }"
                    />
                  </button>
                </div>
              </div>

              <!-- Kart Chassis Picker -->
              <div data-anim-item class="party-card-yellow flex-1 p-4">
                <div class="mb-3 flex items-center justify-between">
                  <span
                    class="font-display text-2xl font-black tracking-wider text-white uppercase italic"
                  >
                    Kart Chassis
                  </span>
                </div>
                <div class="grid grid-cols-2 gap-2.5">
                  <button
                    v-for="car in availableCars"
                    :key="car.id"
                    type="button"
                    data-gp-item
                    class="flex cursor-pointer flex-col items-start border-2 px-3.5 py-3 text-left transition duration-150"
                    :class="
                      selectedKartId === car.id
                        ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[4px_4px_0_#ff2e63] -translate-y-0.5'
                        : 'border-[#232d54] bg-[#0c1024] text-slate-200 hover:border-[#ffd60a]'
                    "
                    @click="selectKart(car.id, $event)"
                  >
                    <span
                      class="font-display text-xl leading-tight font-black tracking-wide uppercase italic"
                    >
                      {{ car.name }}
                    </span>
                    <div
                      v-if="carsById[car.id]"
                      class="mt-2 flex w-full gap-1.5"
                    >
                      <span
                        class="h-1.5 flex-1 overflow-hidden border border-[#04060f]"
                        :class="
                          selectedKartId === car.id
                            ? 'bg-[#090b1a]/25'
                            : 'bg-[#1b2244]'
                        "
                      >
                        <span
                          class="block h-full"
                          :class="
                            selectedKartId === car.id
                              ? 'bg-[#090b1a]'
                              : 'bg-[#ffd60a]'
                          "
                          :style="{
                            width: `${statPercent(carsById[car.id]!.meta.stats.maxSpeed, 35)}%`,
                          }"
                        />
                      </span>
                      <span
                        class="h-1.5 flex-1 overflow-hidden border border-[#04060f]"
                        :class="
                          selectedKartId === car.id
                            ? 'bg-[#090b1a]/25'
                            : 'bg-[#1b2244]'
                        "
                      >
                        <span
                          class="block h-full"
                          :class="
                            selectedKartId === car.id
                              ? 'bg-[#ff2e63]'
                              : 'bg-[#00e5ff]'
                          "
                          :style="{
                            width: `${statPercent(carsById[car.id]!.meta.stats.acceleration, 45)}%`,
                          }"
                        />
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            </template>
          </div>
        </div>

        <!-- LOCAL 2-4P TAB: Couch Splitscreen Setup & Cup Standings -->
        <section
          v-else-if="homeTab === 'local'"
          ref="panelAnimRef"
          class="flex flex-1 flex-col"
        >
          <LocalSplitscreenSetup
            :players="localPlayers"
            :available-courses="availableCourses"
            :available-cars="availableCars"
            :selected-course-id="selectedCourseId"
            :split-layout2-p="localSplitLayout2P"
            :cup-standings="localCupStandings"
            :last-race-exists="Boolean(lastLocalRaceResults)"
            @add-player="addLocalPlayer"
            @remove-player="removeLocalPlayer"
            @update-player="updateLocalPlayer"
            @roll-name="rollLocalPlayerName"
            @select-face="selectLocalPlayerFace"
            @select-course="handleHostSelectCourse($event)"
            @update:split-layout2-p="localSplitLayout2P = $event"
            @auto-assign-inputs="autoAssignLocalInputs"
            @start-race="startLocalSplitscreenRace"
            @replay-podium="ceremonyResults = lastLocalRaceResults"
            @reset-cup="
              localCupStandings = [];
              lastLocalRaceResults = null;
            "
          />
        </section>

        <!-- RECORDS TAB: Global Standings & Track Time Trials -->
        <section
          v-else
          ref="panelAnimRef"
          class="party-card-cyan flex-1 p-5"
        >
          <div
            data-anim-item
            class="mb-5 flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#2b3663] pb-4"
          >
            <div class="flex items-center gap-3">
              <h2
                class="font-display text-3xl font-black tracking-wider text-white uppercase italic"
              >
                Global Standings
              </h2>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  data-gp-item
                  data-gp-default="true"
                  class="cursor-pointer border-2 px-3 py-1 text-xs font-black tracking-wider uppercase transition"
                  :class="
                    leaderboardTab === 'overall'
                      ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                      : 'border-[#2b3663] bg-[#0c1024] text-slate-300 hover:border-white'
                  "
                  @click="
                    playUiTab();
                    leaderboardTab = 'overall';
                  "
                >
                  Championship
                </button>
                <button
                  type="button"
                  data-gp-item
                  class="cursor-pointer border-2 px-3 py-1 text-xs font-black tracking-wider uppercase transition"
                  :class="
                    leaderboardTab === 'tracks'
                      ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                      : 'border-[#2b3663] bg-[#0c1024] text-slate-300 hover:border-white'
                  "
                  @click="
                    playUiTab();
                    leaderboardTab = 'tracks';
                  "
                >
                  Track Records
                </button>
              </div>
            </div>

            <button
              type="button"
              data-gp-item
              class="btn-party-chip inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold uppercase"
              @click="
                playUiSelect();
                refreshLeaderboard();
              "
            >
              <span v-if="isGamepadConnected" class="gp-glyph gp-face gp-x"
                >X</span
              >
              <UIcon v-else name="i-lucide-refresh-cw" class="size-3.5" />
              <span>Refresh</span>
            </button>
          </div>

          <!-- Overall Points & Wins -->
          <div v-if="leaderboardTab === 'overall'">
            <div v-if="!leaderboard?.overall?.length" class="py-16 text-center">
              <p
                class="font-display text-2xl font-black tracking-wide text-slate-200 uppercase italic"
              >
                No Races Recorded Yet
              </p>
              <p class="mt-1 text-xs text-slate-400">
                Complete a race to claim the #1 spot.
              </p>
            </div>

            <div v-else class="overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead
                  class="border-b-2 border-[#2b3663] font-mono text-[11px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
                >
                  <tr>
                    <th class="py-2.5 pr-4">Pos</th>
                    <th class="py-2.5 pr-4">Driver</th>
                    <th class="py-2.5 pr-4">Pts</th>
                    <th class="py-2.5 pr-4">Wins</th>
                    <th class="py-2.5 pr-4">Podiums</th>
                    <th class="py-2.5">Races</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[#232d54]">
                  <tr
                    v-for="(row, idx) in leaderboard.overall"
                    :key="row.username"
                    data-anim-item
                    class="transition hover:bg-[#1a2246]"
                  >
                    <td class="py-3 pr-4">
                      <span
                        class="font-display inline-flex min-w-9 items-center justify-center px-2 py-0.5 text-base font-black"
                        :class="rankAccentClass(idx + 1)"
                      >
                        {{ ordinal(idx + 1) }}
                      </span>
                    </td>
                    <td class="py-3 pr-4 font-extrabold text-white">
                      <div class="flex items-center gap-2.5">
                        <img
                          :src="getAvatarFace(row.faceId).texture"
                          :alt="row.faceId"
                          class="size-8 border-2 border-[#04060f] object-cover"
                        />
                        <span>{{ row.username }}</span>
                      </div>
                    </td>
                    <td
                      class="font-mono-num py-3 pr-4 font-black text-[#ffd60a]"
                    >
                      {{ row.points }}
                    </td>
                    <td class="font-mono-num py-3 pr-4 font-bold text-white">
                      {{ row.wins }}
                    </td>
                    <td class="font-mono-num py-3 pr-4 text-slate-300">
                      {{ row.podiums }}
                    </td>
                    <td class="font-mono-num py-3 text-slate-400">
                      {{ row.races }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Per-Track Times -->
          <div v-else class="space-y-5">
            <div class="flex flex-wrap gap-2">
              <button
                v-for="c in availableCourses"
                :key="c.id"
                type="button"
                data-gp-item
                class="cursor-pointer border-2 px-3 py-1.5 text-xs font-extrabold transition"
                :class="
                  leaderboardCourseFilter === c.id
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff] hover:text-white'
                "
                @click="
                  playUiSelect();
                  leaderboardCourseFilter = c.id;
                "
              >
                {{ c.name }}
              </button>
            </div>

            <div
              v-if="
                !activeTrackLeaderboard ||
                (!activeTrackLeaderboard.bestTimes.length &&
                  !activeTrackLeaderboard.bestLaps.length)
              "
              class="py-12 text-center text-sm text-slate-400"
            >
              No time records on
              {{ courseNameById(leaderboardCourseFilter) }} yet.
            </div>

            <div v-else class="grid gap-6 md:grid-cols-2">
              <div>
                <h3
                  class="mb-3 font-mono text-[11px] font-extrabold tracking-widest text-[#ffd60a] uppercase"
                >
                  Fastest Race Times
                </h3>
                <div class="space-y-2">
                  <div
                    v-for="(entry, idx) in activeTrackLeaderboard.bestTimes"
                    :key="`race-${entry.username}`"
                    class="party-subcard flex items-center justify-between px-3 py-2 text-sm"
                  >
                    <div class="flex items-center gap-2.5">
                      <span
                        class="font-display inline-flex w-8 justify-center py-0.5 text-xs font-black"
                        :class="rankAccentClass(idx + 1)"
                      >
                        {{ ordinal(idx + 1) }}
                      </span>
                      <img
                        :src="getAvatarFace(entry.faceId).texture"
                        :alt="entry.faceId"
                        class="size-6 border border-[#04060f] object-cover"
                      />
                      <span class="font-bold text-white">{{
                        entry.username
                      }}</span>
                    </div>
                    <span class="font-mono-num font-black text-[#ffd60a]">
                      {{ formatRaceTime(entry.timeMs) }}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h3
                  class="mb-3 font-mono text-[11px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
                >
                  Fastest Single Laps
                </h3>
                <div class="space-y-2">
                  <div
                    v-for="(entry, idx) in activeTrackLeaderboard.bestLaps"
                    :key="`lap-${entry.username}`"
                    class="party-subcard flex items-center justify-between px-3 py-2 text-sm"
                  >
                    <div class="flex items-center gap-2.5">
                      <span
                        class="font-display inline-flex w-8 justify-center py-0.5 text-xs font-black"
                        :class="rankAccentClass(idx + 1)"
                      >
                        {{ ordinal(idx + 1) }}
                      </span>
                      <img
                        :src="getAvatarFace(entry.faceId).texture"
                        :alt="entry.faceId"
                        class="size-6 border border-[#04060f] object-cover"
                      />
                      <span class="font-bold text-white">{{
                        entry.username
                      }}</span>
                    </div>
                    <span class="font-mono-num font-black text-[#00e5ff]">
                      {{ formatRaceTime(entry.timeMs) }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <!-- Bottom Console Controls Bar -->
      <footer
        class="border-t-2 border-[#2b3663] bg-[#0e1228] px-5 py-2 text-xs text-slate-300"
      >
        <div
          class="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3"
        >
          <div
            v-if="isGamepadConnected"
            class="flex flex-wrap items-center gap-4"
          >
            <span class="inline-flex items-center gap-1.5">
              <span class="gp-glyph gp-face gp-a">A</span> Select
            </span>
            <span class="inline-flex items-center gap-1.5">
              <span class="gp-glyph gp-face gp-b">B</span> Back
            </span>
            <span class="inline-flex items-center gap-1.5">
              <span class="gp-glyph gp-bumper">LB</span>
              <span class="gp-glyph gp-bumper">RB</span> Tabs
            </span>
            <span class="inline-flex items-center gap-1.5">
              <span class="gp-glyph gp-face gp-y">Y</span> Garage
            </span>
            <span
              v-if="homeTab === 'play'"
              class="inline-flex items-center gap-1.5"
            >
              <span class="gp-glyph gp-bumper">START</span> Host Party
            </span>
          </div>

          <div
            v-else-if="isTouchDevice"
            class="flex items-center gap-3 text-slate-300"
          >
            <span>Swipe kart to spin</span>
            <span>&middot;</span>
            <span>Touch pedals &amp; haptics auto-enabled in race</span>
          </div>

          <div v-else class="flex items-center gap-3 text-slate-400">
            <span
              >Drive:
              <strong class="text-[#ffd60a]">WASD / Arrows</strong></span
            >
            <span>&middot;</span>
            <span>Drift: <strong class="text-[#00e5ff]">Space</strong></span>
            <span>&middot;</span>
            <span>Item: <strong class="text-[#ff2e63]">E / Shift</strong></span>
            <span>&middot;</span>
            <span>Xbox Controller &amp; Touch supported automatically</span>
          </div>

          <div class="font-mono-num text-[11px] font-bold text-[#00e5ff]">
            {{
              activeInputMode === "gamepad"
                ? "XBOX INPUT ACTIVE"
                : isTouchDevice
                  ? "TOUCH MODE READY"
                  : "KEYBOARD + MOUSE"
            }}
          </div>
        </div>
      </footer>
    </div>

    <!-- =================================================================== -->
    <!-- 2. PARTY LOBBY: Starting Grid, Host Track Select & Results          -->
    <!-- =================================================================== -->
    <div v-else-if="roomPhase === 'lobby'" class="flex min-h-screen flex-col">
      <header class="border-b-2 border-[#2b3663] bg-[#0e1228]">
        <div class="party-rainbow-bar h-1.5 w-full" />
        <div
          class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3"
        >
          <div class="flex items-center gap-3">
            <span
              class="-skew-x-10 border-2 border-[#04060f] bg-[#00e5ff] px-2.5 py-0.5 font-mono text-[11px] font-black tracking-widest text-[#090b1a] uppercase shadow-[3px_3px_0_#04060f]"
            >
              <span class="inline-block skew-x-10">Party Lobby</span>
            </span>
            <h1
              class="font-display text-3xl font-black tracking-wide text-white uppercase italic drop-shadow-[3px_3px_0_#04060f]"
            >
              {{ currentSessionName }}
            </h1>
          </div>

          <div class="flex items-center gap-2">
            <ClientOnly>
              <AudioSettingsPopover />
            </ClientOnly>
            <button
              type="button"
              data-gp-item
              class="inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#ff2e63] px-3.5 py-1.5 text-xs font-black tracking-wider text-white uppercase shadow-[3px_3px_0_#04060f] transition hover:-translate-y-0.5 hover:bg-[#ff4778]"
              @click="
                playUiTab();
                showLobbyCustomizer = !showLobbyCustomizer;
              "
            >
              <span v-if="isGamepadConnected" class="gp-glyph gp-face gp-y"
                >Y</span
              >
              <UIcon v-else name="i-lucide-wrench" class="size-3.5" />
              <span>{{ showLobbyCustomizer ? "Close Garage" : "Garage" }}</span>
            </button>

            <button
              type="button"
              data-gp-item
              class="btn-party-chip inline-flex cursor-pointer items-center gap-1.5 px-3.5 py-1.5 text-xs font-black tracking-wider text-slate-200 uppercase hover:border-[#ff2e63] hover:text-[#ff2e63]"
              @click="
                playUiBack();
                leaveSession();
              "
            >
              <span>Leave</span>
            </button>
          </div>
        </div>
      </header>

      <main
        ref="lobbyMainRef"
        class="mx-auto w-full max-w-6xl flex-1 space-y-5 px-5 py-5"
      >
        <!-- Quick Garage Drawer inside Lobby -->
        <section
          v-if="showLobbyCustomizer"
          ref="lobbyDrawerRef"
          class="party-card-magenta grid gap-5 p-4 md:grid-cols-12"
        >
          <div
            class="h-56 overflow-hidden border-2 border-[#2b3663] bg-[#0b0e1f] md:col-span-4"
          >
            <ClientOnly>
              <TresCanvas shadows>
                <Suspense>
                  <KartPreview
                    :car="previewCarData"
                    :avatar="selectedAvatar"
                    :accent-color="selectedSuitCombo.suit1"
                    :secondary-color="selectedSuitCombo.suit2"
                    preset="compact"
                  />
                </Suspense>
              </TresCanvas>
            </ClientOnly>
          </div>

          <div class="space-y-4 md:col-span-8">
            <div class="grid gap-3 sm:grid-cols-2">
              <div class="flex items-stretch gap-1.5">
                <input
                  v-model="playerName"
                  type="text"
                  maxlength="24"
                  placeholder="Driver Name"
                  class="font-display min-w-0 flex-1 border-2 border-[#2b3663] bg-[#0b0e1f] px-3 py-2 text-lg font-black tracking-wide text-white uppercase focus:border-[#ffd60a] focus:outline-none"
                />
                <button
                  type="button"
                  title="Roll random funny name"
                  class="btn-party-chip flex size-11 shrink-0 cursor-pointer items-center justify-center text-[#00e5ff]"
                  @click="pickRandomDriverName($event)"
                >
                  <UIcon name="i-lucide-dices" class="size-4" />
                </button>
              </div>

              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="car in availableCars"
                  :key="car.id"
                  type="button"
                  data-gp-item
                  class="cursor-pointer border-2 px-3 py-2 text-xs font-extrabold transition"
                  :class="
                    selectedKartId === car.id
                      ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[3px_3px_0_#04060f]'
                      : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-white hover:text-white'
                  "
                  @click="selectKart(car.id, $event)"
                >
                  {{ car.name }}
                </button>
              </div>
            </div>

            <!-- Face Tiles -->
            <div class="flex flex-wrap items-center gap-3">
              <button
                v-for="face in AVATAR_FACES"
                :key="face.id"
                type="button"
                data-gp-item
                :aria-label="face.name"
                class="roster-tile size-14 cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-0.5"
                :class="
                  selectedAvatar.faceId === face.id
                    ? 'roster-tile-active border-[#ffd60a]'
                    : 'border-[#2b3663] opacity-85 hover:opacity-100'
                "
                @click="selectFace(face.id, $event)"
              >
                <img
                  :src="face.thumbnail || face.texture"
                  :alt="face.name"
                  class="size-full object-cover"
                />
              </button>
            </div>

            <!-- Suit Medallions -->
            <div class="flex flex-wrap gap-2.5">
              <button
                v-for="combo in SUIT_COLOR_COMBOS"
                :key="combo.id"
                type="button"
                data-gp-item
                :aria-label="combo.name"
                class="suit-chip size-8 cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
                :class="
                  selectedAvatar.suitComboId === combo.id
                    ? 'suit-chip-active'
                    : 'opacity-85 hover:opacity-100'
                "
                @click="selectSuitCombo(combo.id, $event)"
              >
                <span
                  class="block size-full"
                  :style="{
                    background: `linear-gradient(135deg, ${combo.suit1} 50%, ${combo.suit2} 50%)`,
                  }"
                />
              </button>
            </div>
          </div>
        </section>

        <!-- Last Race Classification -->
        <section
          v-if="room?.lastResults"
          data-anim-item
          class="party-card-yellow overflow-hidden"
        >
          <div
            class="flex items-center justify-between border-b-2 border-[#04060f] bg-[#ffd60a] px-4 py-2.5 text-[#090b1a]"
          >
            <div class="flex items-center gap-2.5">
              <span class="checkered-bar inline-block h-4 w-4 border border-[#04060f]" />
              <h2
                class="font-display text-xl font-black tracking-wider uppercase italic"
              >
                Race Results &mdash; {{ room.lastResults.courseName }}
              </h2>
            </div>
            <div class="flex items-center gap-2.5">
              <button
                type="button"
                data-gp-item
                class="inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#04060f] bg-[#ff2e63] px-2.5 py-1 font-mono text-[11px] font-black tracking-wider text-white uppercase shadow-[2px_2px_0_#04060f] transition hover:-translate-y-0.5"
                title="Replay victory podium animation"
                @click="ceremonyResults = room.lastResults"
              >
                <UIcon name="i-lucide-trophy" class="size-3.5" />
                <span>Podium</span>
              </button>
              <span class="font-mono-num text-xs font-black">
                {{ room.lastResults.laps }} LAPS
              </span>
            </div>
          </div>

          <div class="overflow-x-auto px-4 py-2">
            <table class="w-full text-left text-sm">
              <thead
                class="border-b-2 border-[#2b3663] font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
              >
                <tr>
                  <th class="py-2 pr-3">Pos</th>
                  <th class="py-2 pr-3">Driver</th>
                  <th class="py-2 pr-3">Kart</th>
                  <th class="py-2 pr-3">Time</th>
                  <th class="py-2 pr-3">Best Lap</th>
                  <th class="py-2">Pts</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#232d54]">
                <tr
                  v-for="entry in room.lastResults.entries"
                  :key="entry.playerId"
                  :class="entry.playerId === myPeerId ? 'bg-[#ffd60a]/12' : ''"
                >
                  <td class="py-2.5 pr-3">
                    <span
                      class="font-display inline-flex w-9 justify-center py-0.5 text-sm font-black"
                      :class="rankAccentClass(entry.position)"
                    >
                      {{ ordinal(entry.position) }}
                    </span>
                  </td>
                  <td class="py-2.5 pr-3 font-extrabold text-white">
                    <div class="flex items-center gap-2">
                      <img
                        :src="getAvatarFace(entry.avatar.faceId).texture"
                        :alt="entry.avatar.faceId"
                        class="size-7 border-2 object-cover"
                        :style="{
                          borderColor: getSuitCombo(entry.avatar.suitComboId)
                            .suit1,
                        }"
                      />
                      <span>{{ entry.name }}</span>
                    </div>
                  </td>
                  <td class="py-2.5 pr-3 text-slate-300">
                    {{ carNameById(entry.kartId) }}
                  </td>
                  <td
                    class="font-mono-num py-2.5 pr-3 font-bold text-white"
                  >
                    {{ entry.finished ? formatRaceTime(entry.timeMs) : "DNF" }}
                  </td>
                  <td class="font-mono-num py-2.5 pr-3 text-slate-400">
                    {{ formatRaceTime(entry.bestLapMs) }}
                  </td>
                  <td class="font-mono-num py-2.5 font-black text-[#ffd60a]">
                    +{{ entry.points }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Starting Grid + Track Select -->
        <div class="grid gap-5 md:grid-cols-12">
          <!-- Roster -->
          <section
            data-anim-item
            class="party-card-cyan p-4 md:col-span-7"
          >
            <div class="mb-3 flex items-center justify-between">
              <h2
                class="font-display text-2xl font-black tracking-wider text-white uppercase italic"
              >
                Starting Grid
              </h2>
              <span
                class="font-mono-num border border-[#04060f] bg-[#00e5ff] px-2 py-0.5 text-xs font-black text-[#090b1a]"
              >
                {{ room?.players.length || 1 }} READY
              </span>
            </div>

            <div class="space-y-2.5">
              <div
                v-for="(p, idx) in room?.players || []"
                :key="p.id"
                class="flex items-center justify-between gap-3 border-2 px-3.5 py-2.5 transition duration-150"
                :class="
                  p.id === myPeerId
                    ? 'border-[#ffd60a] bg-[#1a2246] shadow-[4px_4px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024]'
                "
              >
                <div class="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    class="font-display w-7 text-center text-xl font-black italic"
                    :class="p.id === myPeerId ? 'text-[#ffd60a]' : 'text-slate-500'"
                  >
                    #{{ idx + 1 }}
                  </span>
                  <img
                    :src="getAvatarFace(p.avatar?.faceId).texture"
                    :alt="p.avatar?.faceId"
                    class="size-12 shrink-0 border-2 object-cover shadow-[2px_2px_0_#04060f]"
                    :style="{
                      borderColor: getSuitCombo(p.avatar?.suitComboId).suit1,
                    }"
                  />
                  <div class="min-w-0 flex-1">
                    <!-- Inline quick name editor for yourself right in the grid! -->
                    <div
                      v-if="p.id === myPeerId && editingLobbyName"
                      class="flex items-center gap-1.5"
                    >
                      <input
                        v-model="playerName"
                        type="text"
                        maxlength="24"
                        placeholder="Your name..."
                        class="font-display w-full max-w-[200px] border-2 border-[#00e5ff] bg-[#090c1c] px-2 py-0.5 text-lg font-black text-white uppercase focus:outline-none"
                        @keydown.enter.prevent="editingLobbyName = false"
                        @blur="editingLobbyName = false"
                      />
                      <button
                        type="button"
                        class="btn-party-chip flex size-8 shrink-0 cursor-pointer items-center justify-center text-[#00e5ff]"
                        @mousedown.prevent="pickRandomDriverName($event)"
                      >
                        <UIcon name="i-lucide-dices" class="size-4" />
                      </button>
                      <button
                        type="button"
                        class="cursor-pointer border-2 border-[#04060f] bg-[#ffd60a] px-2 py-1 text-[10px] font-black text-[#090b1a] uppercase"
                        @mousedown.prevent="editingLobbyName = false"
                      >
                        Done
                      </button>
                    </div>

                    <div v-else class="flex flex-wrap items-center gap-2">
                      <span class="truncate font-extrabold text-white">{{
                        p.name
                      }}</span>
                      <span
                        v-if="p.id === room?.hostId"
                        class="border border-[#04060f] bg-[#ffd60a] px-1.5 py-0.5 text-[10px] font-black tracking-wider text-[#090b1a] uppercase"
                      >
                        Host
                      </span>
                      <span
                        v-if="p.id === myPeerId"
                        class="border border-[#04060f] bg-[#00e5ff] px-1.5 py-0.5 text-[10px] font-black tracking-wider text-[#090b1a] uppercase"
                      >
                        You
                      </span>
                    </div>

                    <div
                      class="mt-0.5 flex items-center gap-2 text-xs text-slate-300"
                    >
                      <span class="font-semibold">{{
                        carNameById(p.kartId)
                      }}</span>
                      <span
                        class="inline-block size-3.5 rounded-full border-2 border-[#04060f]"
                        :style="{
                          background: `linear-gradient(135deg, ${getSuitCombo(p.avatar?.suitComboId).suit1} 50%, ${getSuitCombo(p.avatar?.suitComboId).suit2} 50%)`,
                        }"
                      />
                    </div>
                  </div>
                </div>

                <!-- Quick Edit Name + Voice Taunt for your own row -->
                <div
                  v-if="p.id === myPeerId"
                  class="flex shrink-0 items-center gap-1.5"
                >
                  <button
                    type="button"
                    title="Change your driver name"
                    class="btn-party-chip flex size-8 cursor-pointer items-center justify-center text-slate-200 hover:text-[#ffd60a]"
                    @click="editingLobbyName = !editingLobbyName"
                  >
                    <UIcon name="i-lucide-pencil" class="size-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Play voice taunt"
                    class="flex size-8 cursor-pointer items-center justify-center border-2 border-[#04060f] bg-[#ff2e63] text-white shadow-[2px_2px_0_#04060f] transition hover:-translate-y-0.5"
                    @click="triggerPartyTaunt($event)"
                  >
                    <UIcon name="i-lucide-megaphone" class="size-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </section>

          <!-- Track Select & Start -->
          <section
            data-anim-item
            class="party-card-yellow flex flex-col p-4 md:col-span-5"
          >
            <div class="mb-3 flex items-center justify-between">
              <h2
                class="font-display text-2xl font-black tracking-wider text-white uppercase italic"
              >
                Track
              </h2>
              <span
                class="font-mono text-[10px] font-extrabold tracking-wider text-[#ffd60a] uppercase"
              >
                {{ isHost ? "Host Picks" : "Waiting for Host" }}
              </span>
            </div>

            <div class="flex-1 space-y-2">
              <button
                v-for="c in availableCourses"
                :key="c.id"
                type="button"
                data-gp-item
                :disabled="!isHost"
                class="flex w-full items-center justify-between border-2 px-3.5 py-3 text-left transition duration-150"
                :class="[
                  (room?.selectedCourseId || selectedCourseId) === c.id
                    ? 'border-[#04060f] bg-[#00539b] text-white shadow-[4px_4px_0_#ffd60a]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300 hover:border-[#00e5ff]',
                  !isHost
                    ? 'cursor-default opacity-85'
                    : 'cursor-pointer hover:-translate-y-0.5',
                ]"
                @click="handleHostSelectCourse(c.id, $event)"
              >
                <div>
                  <div
                    class="font-display text-xl leading-tight font-black tracking-wide uppercase italic"
                  >
                    {{ c.name }}
                  </div>
                  <div class="font-mono-num text-[11px] font-bold text-[#ffd60a]">
                    {{ c.laps }} Laps
                  </div>
                </div>
                <UIcon
                  v-if="(room?.selectedCourseId || selectedCourseId) === c.id"
                  name="i-lucide-check-circle-2"
                  class="size-6 text-[#ffd60a]"
                />
              </button>
            </div>

            <div class="mt-4">
              <button
                v-if="isHost"
                type="button"
                data-gp-item
                data-gp-default="true"
                class="btn-arcade-cta font-display flex w-full cursor-pointer items-center justify-center gap-2 px-4 py-3 text-3xl font-black tracking-wider uppercase italic"
                @click="handleHostStartRace"
              >
                <span v-if="isGamepadConnected" class="gp-glyph gp-bumper"
                  >START</span
                >
                <span>Start Race!</span>
              </button>

              <div
                v-else
                class="party-subcard border-dashed px-4 py-3 text-center font-mono text-xs font-extrabold tracking-wide text-[#00e5ff] uppercase"
              >
                Waiting for host to launch race...
              </div>
            </div>
          </section>
        </div>

        <!-- Global Leaderboard inside Lobby -->
        <section data-anim-item class="party-card p-4">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2
              class="font-display text-2xl font-black tracking-wider text-white uppercase italic"
            >
              Overall Best
            </h2>

            <div class="flex items-center gap-1.5">
              <span v-if="isGamepadConnected" class="gp-glyph gp-bumper"
                >LB/RB</span
              >
              <button
                type="button"
                data-gp-item
                class="cursor-pointer border-2 px-2.5 py-1 text-xs font-black uppercase transition"
                :class="
                  leaderboardTab === 'overall'
                    ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a] shadow-[2px_2px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300'
                "
                @click="
                  playUiTab();
                  leaderboardTab = 'overall';
                "
              >
                Overall
              </button>
              <button
                type="button"
                data-gp-item
                class="cursor-pointer border-2 px-2.5 py-1 text-xs font-black uppercase transition"
                :class="
                  leaderboardTab === 'tracks'
                    ? 'border-[#04060f] bg-[#00e5ff] text-[#090b1a] shadow-[2px_2px_0_#04060f]'
                    : 'border-[#232d54] bg-[#0c1024] text-slate-300'
                "
                @click="
                  playUiTab();
                  leaderboardTab = 'tracks';
                "
              >
                {{ courseNameById(leaderboardCourseFilter) }}
              </button>
            </div>
          </div>

          <div v-if="leaderboardTab === 'overall'">
            <div
              v-if="!leaderboard?.overall?.length"
              class="py-5 text-center text-xs text-slate-400"
            >
              No global records yet.
            </div>
            <div v-else class="overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead
                  class="border-b-2 border-[#2b3663] font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
                >
                  <tr>
                    <th class="py-2 pr-3">Pos</th>
                    <th class="py-2 pr-3">Driver</th>
                    <th class="py-2 pr-3">Pts</th>
                    <th class="py-2 pr-3">Wins</th>
                    <th class="py-2 pr-3">Podiums</th>
                    <th class="py-2">Races</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[#232d54]">
                  <tr
                    v-for="(row, idx) in leaderboard.overall"
                    :key="row.username"
                  >
                    <td class="py-2 pr-3 font-black text-slate-200">
                      {{ ordinal(idx + 1) }}
                    </td>
                    <td class="py-2 pr-3 font-bold text-white">
                      <div class="flex items-center gap-2">
                        <img
                          :src="getAvatarFace(row.faceId).texture"
                          :alt="row.faceId"
                          class="size-6 border border-[#04060f] object-cover"
                        />
                        <span>{{ row.username }}</span>
                      </div>
                    </td>
                    <td
                      class="font-mono-num py-2 pr-3 font-black text-[#ffd60a]"
                    >
                      {{ row.points }}
                    </td>
                    <td class="font-mono-num py-2 pr-3 text-slate-200">
                      {{ row.wins }}
                    </td>
                    <td class="font-mono-num py-2 pr-3 text-slate-300">
                      {{ row.podiums }}
                    </td>
                    <td class="font-mono-num py-2 text-slate-400">
                      {{ row.races }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div v-else class="grid gap-4 md:grid-cols-2">
            <div>
              <h3
                class="mb-2 font-mono text-[10px] font-extrabold tracking-widest text-[#ffd60a] uppercase"
              >
                Best Race Times
              </h3>
              <div
                v-if="!activeTrackLeaderboard?.bestTimes?.length"
                class="text-xs text-slate-400"
              >
                No race records yet.
              </div>
              <div v-else class="space-y-1.5">
                <div
                  v-for="(entry, idx) in activeTrackLeaderboard.bestTimes"
                  :key="`lobby-race-${entry.username}`"
                  class="party-subcard flex items-center justify-between px-3 py-1.5 text-sm"
                >
                  <span class="font-bold text-white"
                    >{{ ordinal(idx + 1) }} &middot; {{ entry.username }}</span
                  >
                  <span class="font-mono-num font-black text-[#ffd60a]">{{
                    formatRaceTime(entry.timeMs)
                  }}</span>
                </div>
              </div>
            </div>

            <div>
              <h3
                class="mb-2 font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
              >
                Best Lap Times
              </h3>
              <div
                v-if="!activeTrackLeaderboard?.bestLaps?.length"
                class="text-xs text-slate-400"
              >
                No lap records yet.
              </div>
              <div v-else class="space-y-1.5">
                <div
                  v-for="(entry, idx) in activeTrackLeaderboard.bestLaps"
                  :key="`lobby-lap-${entry.username}`"
                  class="party-subcard flex items-center justify-between px-3 py-1.5 text-sm"
                >
                  <span class="font-bold text-white"
                    >{{ ordinal(idx + 1) }} &middot; {{ entry.username }}</span
                  >
                  <span class="font-mono-num font-black text-[#00e5ff]">{{
                    formatRaceTime(entry.timeMs)
                  }}</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <!-- Lobby Console Hint Bar -->
      <footer
        v-if="isGamepadConnected"
        class="border-t-2 border-[#2b3663] bg-[#0e1228] px-5 py-2 text-xs text-slate-300"
      >
        <div class="mx-auto flex max-w-6xl flex-wrap items-center gap-4">
          <span class="inline-flex items-center gap-1.5">
            <span class="gp-glyph gp-face gp-a">A</span> Select
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="gp-glyph gp-face gp-y">Y</span>
            {{ showLobbyCustomizer ? "Close Garage" : "Garage" }}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="gp-glyph gp-bumper">LB</span>
            <span class="gp-glyph gp-bumper">RB</span> Standings Tab
          </span>
          <span v-if="isHost" class="inline-flex items-center gap-1.5">
            <span class="gp-glyph gp-bumper">START</span> Start Race
          </span>
        </div>
      </footer>
    </div>

    <!-- =================================================================== -->
    <!-- 3. WAITING ROOM: Joined While Race Is Running                       -->
    <!-- =================================================================== -->
    <div
      v-else-if="roomPhase === 'racing' && myRoomPlayer?.status === 'waiting'"
      class="flex min-h-screen flex-col items-center justify-center px-5 py-10"
    >
      <div class="party-card-yellow w-full max-w-4xl overflow-hidden">
        <div class="party-rainbow-bar h-2 w-full" />

        <div class="border-b-2 border-[#2b3663] px-6 py-5 text-center">
          <span
            class="inline-block border-2 border-[#04060f] bg-[#ff2e63] px-2.5 py-0.5 font-mono text-[11px] font-black tracking-widest text-white uppercase shadow-[3px_3px_0_#04060f]"
          >
            Race In Progress
          </span>
          <h1
            class="font-display mt-2 text-4xl font-black tracking-wide text-white uppercase italic"
          >
            Next Round Starting Soon
          </h1>
          <p class="mt-1 text-sm font-semibold text-[#00e5ff]">
            {{ currentSessionName }} &middot;
            {{ room?.race?.courseName || courseNameById(currentCourseId) }}
          </p>
        </div>

        <div class="grid gap-6 p-6 md:grid-cols-2">
          <!-- Live Standings -->
          <div class="space-y-2.5">
            <h2
              class="font-mono text-[11px] font-extrabold tracking-widest text-[#ffd60a] uppercase"
            >
              Live Order ({{ room?.race?.laps || 3 }} Laps)
            </h2>
            <div
              v-for="(racer, idx) in waitingRacersStandings"
              :key="racer.id"
              class="party-subcard flex items-center justify-between px-3 py-2 text-sm"
            >
              <div class="flex items-center gap-2.5">
                <span
                  class="font-display w-7 text-base font-black text-[#ffd60a]"
                  >{{ ordinal(idx + 1) }}</span
                >
                <img
                  :src="getAvatarFace(racer.avatar.faceId).texture"
                  :alt="racer.avatar.faceId"
                  class="size-6 border border-[#04060f] object-cover"
                />
                <span class="font-bold text-white">{{ racer.name }}</span>
              </div>
              <span class="font-mono-num text-xs font-bold text-[#00e5ff]">
                {{
                  racer.race?.finished
                    ? formatRaceTime(racer.race.finishTimeMs)
                    : `LAP ${racer.race?.lap || 1}/${room?.race?.laps || 3}`
                }}
              </span>
            </div>
          </div>

          <!-- Next-Round Kart Preview + Suit/Face Pickers -->
          <div class="space-y-3">
            <div
              class="h-48 overflow-hidden border-2 border-[#2b3663] bg-[#0b0e1f]"
            >
              <ClientOnly>
                <TresCanvas shadows>
                  <Suspense>
                    <KartPreview
                      :car="previewCarData"
                      :avatar="selectedAvatar"
                      :accent-color="selectedSuitCombo.suit1"
                      :secondary-color="selectedSuitCombo.suit2"
                      preset="compact"
                    />
                  </Suspense>
                </TresCanvas>
              </ClientOnly>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button
                v-for="face in AVATAR_FACES"
                :key="`wait-face-${face.id}`"
                type="button"
                data-gp-item
                :aria-label="face.name"
                class="roster-tile size-11 cursor-pointer overflow-hidden border-2 bg-[#0b0e1f] p-0.5"
                :class="
                  selectedAvatar.faceId === face.id
                    ? 'roster-tile-active border-[#ffd60a]'
                    : 'border-[#2b3663] opacity-85'
                "
                @click="selectFace(face.id, $event)"
              >
                <img
                  :src="face.thumbnail || face.texture"
                  :alt="face.name"
                  class="size-full object-cover"
                />
              </button>
            </div>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="combo in SUIT_COLOR_COMBOS"
                :key="combo.id"
                type="button"
                data-gp-item
                :aria-label="combo.name"
                class="suit-chip size-7 cursor-pointer overflow-hidden rounded-full border-2 border-[#04060f]"
                :class="
                  selectedAvatar.suitComboId === combo.id
                    ? 'suit-chip-active'
                    : 'opacity-85'
                "
                @click="selectSuitCombo(combo.id, $event)"
              >
                <span
                  class="block size-full"
                  :style="{
                    background: `linear-gradient(135deg, ${combo.suit1} 50%, ${combo.suit2} 50%)`,
                  }"
                />
              </button>
            </div>
          </div>
        </div>

        <div
          class="flex justify-end border-t-2 border-[#2b3663] bg-[#0e1228] px-6 py-3"
        >
          <button
            type="button"
            data-gp-item
            data-gp-default="true"
            class="cursor-pointer border-2 border-[#04060f] bg-[#ff2e63] px-4 py-1.5 text-xs font-black tracking-wider text-white uppercase shadow-[3px_3px_0_#04060f] hover:bg-[#ff4778]"
            @click="
              playUiBack();
              leaveSession();
            "
          >
            Leave Party
          </button>
        </div>
      </div>
    </div>

    <!-- =================================================================== -->
    <!-- 4. ACTIVE 3D RACE SCENE + BROADCAST HUD                             -->
    <!-- =================================================================== -->
    <div v-else class="relative h-screen w-full overflow-hidden bg-[#0e1015]">
      <!-- Track Loading Screen -->
      <div
        v-if="isPreparingRaceAssets || !loadedCourseData"
        class="flex h-full flex-col items-center justify-center gap-3 text-white"
      >
        <div class="checkered-accent h-2 w-48 rounded-xs" />
        <p
          class="font-display text-3xl font-extrabold tracking-wider uppercase italic"
        >
          Loading
          {{ room?.race?.courseName || courseNameById(currentCourseId) }}
        </p>
        <p
          v-if="assetLoadProgress.total > 0"
          class="font-mono-num text-xs text-stone-400"
        >
          {{ assetLoadProgress.done }} / {{ assetLoadProgress.total }} assets
        </p>
      </div>

      <template v-else>
        <!-- Radial Speedlines, Boost Vignette, Impact Flash & Drift Gauge -->
        <RaceJuiceOverlay
          :speed-ratio="raceHud.speedRatio"
          :boost-active="raceHud.boostActive"
          :boost-intensity="raceHud.boostIntensity"
          :impact-flash="raceHud.impactFlash"
          :drift-dir="raceHud.driftDir"
          :drift-tier="raceHud.driftTier"
          :drift-charge="raceHud.driftCharge"
          :touch-active="isTouchHudVisible"
        />

        <!-- Auto-Activated Mobile Multi-Touch Controls Overlay -->
        <TouchControlsOverlay
          v-if="isTouchHudVisible"
          :held-item="raceHud.heldItem"
          :drift-tier="raceHud.driftTier"
          :boost-active="raceHud.boostActive"
        />

        <!-- Top-Left: Bold Neo-Arcade Session Strip -->
        <div
          class="fixed top-3 left-3 z-40 flex items-center gap-2 border-2 border-[#2b3663] bg-[#0e1228]/95 px-3 py-1.5 shadow-[4px_4px_0_#04060f] sm:top-4 sm:left-4 sm:gap-3 sm:px-3.5 sm:py-2"
        >
          <div class="min-w-0">
            <div
              class="max-w-32 truncate font-mono text-[10px] font-black tracking-widest text-[#ffd60a] uppercase sm:max-w-none"
            >
              {{ room?.race?.courseName || loadedCourseData.meta.name }}
            </div>
            <div
              class="hidden truncate text-xs font-bold text-white sm:block"
            >
              {{ currentSessionName }}
            </div>
          </div>

          <div
            class="flex items-center gap-1.5 border-l-2 border-[#2b3663] pl-2.5 sm:pl-3"
          >
            <button
              type="button"
              class="cursor-pointer border-2 px-2 py-1 transition"
              :class="
                showTouchControls
                  ? 'border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
                  : 'border-[#2b3663] bg-[#161d3d] text-slate-200 hover:border-[#00e5ff]'
              "
              :title="
                showTouchControls
                  ? 'Hide touch controls'
                  : 'Show touch controls'
              "
              @click="toggleTouchControls"
            >
              <UIcon name="i-lucide-smartphone" class="size-3.5" />
            </button>
            <ClientOnly>
              <AudioSettingsPopover compact />
            </ClientOnly>
            <button
              v-if="isHost"
              type="button"
              class="cursor-pointer border-2 border-[#04060f] bg-[#ffd60a] px-2.5 py-1 text-[11px] font-black tracking-wider text-[#090b1a] uppercase hover:bg-[#ffe347]"
              title="End race and return party to lobby"
              @click="returnToLobby"
            >
              Lobby
            </button>
            <button
              type="button"
              class="cursor-pointer border-2 border-[#04060f] bg-[#ff2e63] px-2 py-1 text-[11px] font-black text-white uppercase hover:bg-[#ff4778]"
              @click="leaveSession"
            >
              Exit
            </button>
          </div>
        </div>

        <!-- Race End Warning -->
        <div
          v-if="raceEndRemainingMs !== null && raceEndRemainingMs > 0"
          class="pointer-events-none fixed top-16 left-4 z-40 border-2 border-[#04060f] bg-[#ff2e63] px-3 py-1 font-mono text-xs font-black tracking-wider text-white uppercase shadow-[4px_4px_0_#04060f]"
        >
          Finishing in {{ Math.ceil(raceEndRemainingMs / 1000) }}s
        </div>

        <!-- Top-Right: Bold Position / Lap / Clock Telemetry -->
        <div
          class="pointer-events-none fixed top-4 right-4 z-40 flex items-stretch overflow-hidden border-2 border-[#04060f] bg-[#0e1228] shadow-[5px_5px_0_#04060f]"
        >
          <div
            ref="positionBadgeRef"
            class="flex flex-col items-center justify-center border-r-2 border-[#04060f] bg-[#ffd60a] px-4 py-2 text-[#090b1a]"
          >
            <span class="font-display text-3xl leading-none font-black italic">
              {{ ordinal(raceHud.position || 1) }}
            </span>
            <span class="font-mono-num text-[10px] font-black opacity-85">
              OF {{ raceHud.totalRacers || 1 }}
            </span>
          </div>

          <div class="flex items-center gap-5 px-4 py-2">
            <div>
              <span
                class="block font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
                >Lap</span
              >
              <span
                class="font-display text-2xl leading-none font-black text-white"
              >
                {{ raceHud.lap
                }}<span class="text-slate-500">/{{ raceHud.totalLaps }}</span>
              </span>
            </div>

            <div class="h-7 w-0.5 bg-[#2b3663]" />

            <div>
              <span
                class="block font-mono text-[10px] font-extrabold tracking-widest text-[#00e5ff] uppercase"
                >Time</span
              >
              <span
                class="font-mono-num text-lg leading-none font-black text-white"
              >
                {{ formatRaceTime(raceElapsedMs) }}
              </span>
            </div>
          </div>
        </div>

        <!-- Bottom-Left: Subtle Controls Reminder (hidden when touch controls are shown) -->
        <div
          v-if="!isTouchHudVisible"
          class="pointer-events-none fixed bottom-4 left-4 z-40 hidden border-2 border-[#2b3663] bg-[#0e1228]/90 px-3 py-1.5 text-[11px] text-slate-300 shadow-[4px_4px_0_#04060f] sm:flex sm:items-center sm:gap-3"
        >
          <template v-if="activeInputMode === 'gamepad' || isGamepadConnected">
            <span><strong class="text-[#ffd60a]">RT / A</strong> Gas</span>
            <span><strong class="text-white">LT / B</strong> Brake</span>
            <span><strong class="text-[#00e5ff]">RB</strong> Drift</span>
            <span><strong class="text-[#ff2e63]">LB / X</strong> Item</span>
          </template>
          <template v-else>
            <span><strong class="text-[#ffd60a]">WASD</strong> Drive</span>
            <span><strong class="text-[#00e5ff]">Space</strong> Drift</span>
            <span><strong class="text-[#ff2e63]">E / Shift</strong> Item</span>
          </template>
        </div>

        <!-- Speedometer + Held Item Slot -->
        <div
          class="pointer-events-none fixed z-40 flex items-end gap-3"
          :class="
            isTouchHudVisible
              ? 'top-20 right-3 sm:top-22 sm:right-4'
              : 'right-4 bottom-4'
          "
        >
          <!-- Item Slot -->
          <div
            v-if="!isTouchHudVisible"
            class="flex flex-col items-center border-2 px-3.5 py-2 shadow-[4px_4px_0_#04060f] transition"
            :class="
              raceHud.heldItem
                ? 'border-[#04060f] bg-[#ff2e63] text-white'
                : 'border-[#2b3663] bg-[#0e1228]/92 text-slate-400'
            "
          >
            <span class="font-mono text-[9px] font-black tracking-widest uppercase">
              Item ({{
                activeInputMode === "gamepad" || isGamepadConnected
                  ? "LB / X"
                  : "E / Shift"
              }})
            </span>
            <span
              class="font-display mt-0.5 text-lg leading-tight font-black uppercase italic"
            >
              {{ raceHud.heldItem || "Empty" }}
            </span>
          </div>

          <!-- Speedometer -->
          <div
            class="border-2 px-3.5 py-1.5 text-right shadow-[4px_4px_0_#04060f] transition-transform duration-100 sm:min-w-28 sm:px-4 sm:py-2"
            :class="
              raceHud.boostActive
                ? 'scale-105 border-[#04060f] bg-[#ffd60a] text-[#090b1a]'
                : 'border-[#2b3663] bg-[#0e1228]/95 text-white'
            "
          >
            <div
              class="font-display text-3xl leading-none font-black italic transition-colors sm:text-4xl"
            >
              {{ raceHud.speedKmh }}
            </div>
            <div
              class="mt-0.5 font-mono text-[10px] font-black tracking-widest uppercase"
              :class="raceHud.boostActive ? 'text-[#090b1a]' : 'text-[#00e5ff]'"
            >
              KM/H
            </div>
            <div
              class="mt-1 h-1.5 w-full overflow-hidden border border-[#04060f] bg-[#1a2244] sm:mt-1.5"
            >
              <div
                class="h-full transition-all duration-75"
                :class="raceHud.boostActive ? 'bg-[#ff2e63]' : 'bg-[#00e5ff]'"
                :style="{
                  width: `${Math.min(100, Math.round((raceHud.speedKmh / 120) * 100))}%`,
                }"
              />
            </div>
          </div>
        </div>

        <!-- 3 - 2 - 1 - GO! Countdown Overlay -->
        <div
          v-if="countdownLabel"
          class="pointer-events-none fixed inset-0 z-50 flex items-center justify-center"
        >
          <div
            ref="countdownElRef"
            class="font-display -skew-x-10 border-4 border-[#04060f] bg-[#ffd60a] px-14 py-5 text-center font-black tracking-wider text-[#090b1a] uppercase italic shadow-[10px_10px_0_#ff2e63]"
            :class="countdownLabel.length <= 3 ? 'text-8xl' : 'text-3xl'"
          >
            <span class="inline-block skew-x-10">{{ countdownLabel }}</span>
          </div>
        </div>

        <!-- Status Banner (Checkpoints, Boosts, Finish) -->
        <div
          v-if="raceHud.statusBanner && !countdownLabel"
          class="pointer-events-none fixed top-24 left-1/2 z-40 -translate-x-1/2"
        >
          <div
            ref="statusBannerElRef"
            class="font-display -skew-x-10 border-2 border-[#04060f] bg-[#00e5ff] px-6 py-1.5 text-xl font-black tracking-wider text-[#090b1a] uppercase italic shadow-[5px_5px_0_#04060f]"
          >
            <span class="inline-block skew-x-10">{{
              raceHud.statusBanner
            }}</span>
          </div>
        </div>

        <!-- 3D Track + Karts Canvas -->
        <ClientOnly>
          <TresCanvas
            :key="`race-${room?.race?.raceId || currentCourseId}`"
            shadows
            window-size
          >
            <Suspense>
              <CourseEditorCoursePlaytest
                :course="loadedCourseData"
                :local-player="localPlayer"
                :remote-players="remotePlayers"
                :local-car="previewCarData"
                :cars-by-id="carsById"
                :can-drive="canDriveNow"
                is-multiplayer-race
                @sync-transform="sendTransform"
                @hud-update="raceHud = $event"
                @lap-progress="handleLapProgress"
                @race-finish="handleRaceFinish"
                @face-sound="
                  recordAndPlayFaceSound($event.faceId, $event.event)
                "
              />
            </Suspense>
          </TresCanvas>
        </ClientOnly>
      </template>
    </div>

    <!-- =================================================================== -->
    <!-- 5. EPIC POST-RACE PLAYER-FACE PODIUM VICTORY CEREMONY OVERLAY       -->
    <!-- =================================================================== -->
    <ClientOnly>
      <Transition name="fade">
        <VictoryCeremonyOverlay
          v-if="ceremonyResults"
          :key="ceremonyResults.raceId"
          :results="ceremonyResults"
          :my-peer-id="localRaceActive ? (localPlayers[0]?.id ?? null) : myPeerId"
          :car-name-by-id="carNameById"
          @close="handleCeremonyClose"
        />
      </Transition>
    </ClientOnly>
  </div>
</template>
