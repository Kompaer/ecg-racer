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
import {
  DEFAULT_KART_ID,
  createDefaultOfficeChairCar,
} from "~/types/car";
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

type HomeTab = "play" | "garage" | "records";

const HOME_TABS: Array<{ id: HomeTab; label: string }> = [
  { id: "play", label: "Play" },
  { id: "garage", label: "Garage" },
  { id: "records", label: "Records" },
];

const STORAGE_KEY = "mk_player_profile_v1";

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

const homeTab = ref<HomeTab>("play");
const lastTabDir = ref<-1 | 1>(1);
const playerName = ref("");
const selectedKartId = ref(DEFAULT_KART_ID);
const selectedAvatar = reactive<AvatarSelection>({
  faceId: DEFAULT_AVATAR.faceId,
  suitComboId: DEFAULT_AVATAR.suitComboId,
});

const newSessionName = ref("Friday Grand Prix");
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
const {
  playCountdown,
  playUiMove,
  playUiSelect,
  playUiTab,
  playUiBack,
} = useRaceAudio();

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
  enabled: () => !isInActiveRace.value && !ceremonyResults.value,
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
        kartId: selectedKartId.value,
        avatar: { ...selectedAvatar },
      }),
    );
  } catch {
    // Ignore storage errors
  }
};

onMounted(async () => {
  playerName.value = `Racer-${Math.floor(100 + Math.random() * 900)}`;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (typeof parsed.playerName === "string" && parsed.playerName.trim()) {
        playerName.value = parsed.playerName.trim();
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

  void preloadAssets(
    [AVATAR_MODEL_URL],
    AVATAR_FACES.map((f) => f.texture),
  );
  await Promise.all([fetchAvailableCourses(), fetchAvailableCars()]);

  void nextTick(() => {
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

// Auto-dismiss victory ceremony if a new race starts or the player leaves the room
watch(
  [isInActiveRace, currentSessionId],
  ([racing, sessionId]) => {
    if (racing || !sessionId) {
      ceremonyResults.value = null;
    }
  },
);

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
  playUiSelect();
  createSession(
    newSessionName.value.trim() || `Grand Prix #${sessions.value.length + 1}`,
    playerName.value.trim() || "Driver",
    selectedSuitCombo.value.suit1,
    selectedCourseId.value,
    selectedKartId.value,
    { ...selectedAvatar },
  );
};

const handleJoinSession = (sessionId: string) => {
  playUiSelect();
  joinSession(
    sessionId,
    playerName.value.trim() || "Driver",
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
  if (rank === 1) return "bg-[#f5b700] text-zinc-950";
  if (rank === 2) return "bg-stone-300 text-zinc-950";
  if (rank === 3) return "bg-amber-700 text-white";
  return "bg-white/8 text-stone-300";
};
</script>

<template>
  <div ref="menuRootRef" class="racing-bg min-h-screen text-stone-100">
    <!-- =================================================================== -->
    <!-- 1. MAIN MENU: Living 3D Showroom + Icon-First Character/Color Dock  -->
    <!-- =================================================================== -->
    <div v-if="!currentSessionId" class="flex min-h-screen flex-col">
      <!-- Top Motorsport Bar -->
      <header class="border-b border-white/10 bg-[#11141b]/95 backdrop-blur">
        <div class="checkered-accent h-1.5 w-full opacity-95" />
        <div
          class="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-4 px-5 py-2.5"
        >
          <!-- Brand -->
          <div class="flex items-center gap-3">
            <span
              class="checkered-bar inline-block h-7 w-3 -skew-x-12 rounded-xs border border-white/20"
            />
            <h1
              class="font-display text-3xl leading-none font-extrabold tracking-wider text-white uppercase italic"
            >
              SUPER MASUCH <span class="text-[#f5b700]">KART</span>
            </h1>
          </div>

          <!-- Primary Tabs (LB / RB on Xbox) -->
          <nav class="flex items-center gap-1.5">
            <span v-if="isGamepadConnected" class="gp-glyph gp-bumper mr-1"
              >LB</span
            >

            <button
              v-for="tab in HOME_TABS"
              :key="tab.id"
              type="button"
              data-gp-item
              class="font-display relative -skew-x-10 cursor-pointer border px-5 py-1.5 text-lg font-extrabold tracking-wider uppercase transition-all duration-200 hover:-translate-y-0.5"
              :class="
                homeTab === tab.id
                  ? 'border-[#f5b700] bg-[#f5b700] text-zinc-950 shadow-[0_0_20px_rgba(245,183,0,0.35)]'
                  : 'border-white/10 bg-white/4 text-stone-300 hover:border-white/25 hover:bg-white/10 hover:text-white'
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
              class="cursor-pointer rounded border border-white/10 bg-white/4 p-1.5 text-stone-300 transition hover:border-amber-400/50 hover:text-amber-300"
              title="Tresor schließen / Türchen-7-Intro erneut ansehen"
              @click="handleLockVault"
            >
              <UIcon name="i-lucide-lock" class="size-4" />
            </button>
            <ClientOnly>
              <AudioSettingsPopover />
            </ClientOnly>
            <NuxtLink
              to="/editor"
              data-gp-item
              class="rounded border border-white/10 bg-white/4 px-3 py-1.5 text-xs font-semibold tracking-wide text-stone-300 uppercase transition hover:border-white/25 hover:text-white"
            >
              Tracks
            </NuxtLink>
            <NuxtLink
              to="/car-editor"
              data-gp-item
              class="rounded border border-white/10 bg-white/4 px-3 py-1.5 text-xs font-semibold tracking-wide text-stone-300 uppercase transition hover:border-white/25 hover:text-white"
            >
              Karts
            </NuxtLink>

            <div
              v-if="isGamepadConnected"
              class="flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1.5 text-xs font-semibold text-emerald-300"
              :title="gamepadName"
            >
              <UIcon name="i-lucide-gamepad-2" class="size-3.5" />
              <span class="hidden sm:inline">{{ gamepadName }}</span>
            </div>

            <div
              class="flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold uppercase"
              :class="
                isConnected
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              "
            >
              <span
                class="size-2 rounded-full"
                :class="
                  isConnected
                    ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                    : 'animate-pulse bg-amber-400'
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
          class="flex items-center gap-2 rounded border border-red-500/40 bg-red-950/60 px-4 py-2.5 text-sm font-medium text-red-200"
        >
          <UIcon
            name="i-lucide-alert-triangle"
            class="size-4 shrink-0 text-red-400"
          />
          <span>{{ errorMessage }}</span>
        </div>
      </div>

      <!-- Main Stage -->
      <main
        class="mx-auto flex w-full max-w-[1480px] flex-1 flex-col px-5 py-4"
      >
        <!-- PLAY & GARAGE: Hero 3D Showroom Left + Dynamic Right Panel -->
        <div
          v-if="homeTab === 'play' || homeTab === 'garage'"
          class="grid flex-1 gap-5 lg:grid-cols-12"
        >
          <!-- LEFT: Living 3D Pit-Lane Showroom with On-Stage Icon Dock -->
          <section
            data-anim-item
            class="relative flex min-h-[430px] flex-col overflow-hidden rounded-lg border border-white/12 bg-[#0f1116] shadow-2xl lg:col-span-7 lg:min-h-[600px]"
          >
            <!-- Ambient suit-colored halo glow behind the 3D kart -->
            <div
              class="stage-glow-pulse pointer-events-none absolute inset-0 z-10 transition-colors duration-500"
              :style="{
                background: `radial-gradient(circle at 50% 42%, ${selectedSuitCombo.suit1}26 0%, transparent 58%)`,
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

              <!-- Top-left Stylized Driver Splash Plate (animates on character swap!) -->
              <div
                ref="driverPlateRef"
                class="pointer-events-none absolute top-4 left-4 z-20 -skew-x-6 border-l-4 bg-[#0b0d12]/85 px-4 py-2 backdrop-blur-sm transition-colors duration-300"
                :style="{ borderColor: selectedSuitCombo.suit1 }"
              >
                <div class="skew-x-6 leading-none">
                  <div
                    class="font-display text-3xl font-black tracking-wide text-white uppercase italic"
                  >
                    {{ playerName || "Driver" }}
                  </div>
                  <div
                    class="mt-0.5 flex items-center gap-2 text-xs font-bold tracking-widest uppercase"
                  >
                    <span :style="{ color: selectedSuitCombo.suit1 }">{{
                      selectedFace.name
                    }}</span>
                    <span class="text-stone-600">/</span>
                    <span class="text-stone-400">{{
                      previewCarData.meta.name
                    }}</span>
                  </div>
                </div>
              </div>

              <!-- Top-right Turntable Hint -->
              <div
                v-if="isGamepadConnected"
                class="pointer-events-none absolute top-4 right-4 z-20 flex items-center gap-1.5 rounded border border-white/10 bg-[#0b0d12]/80 px-2.5 py-1 text-[11px] font-medium text-stone-300 backdrop-blur-sm"
              >
                <span class="gp-glyph gp-bumper">RS</span>
                <span>Spin</span>
              </div>

              <!-- ON-STAGE ICON-ONLY CHARACTER & SUIT QUICK DOCK (makes character/color super present!) -->
              <div
                v-if="homeTab === 'play'"
                class="absolute bottom-24 left-4 z-20 flex flex-col gap-2.5"
              >
                <!-- Big Icon-Only Character Portraits -->
                <div class="flex items-center gap-2.5">
                  <button
                    v-for="face in AVATAR_FACES"
                    :key="`dock-face-${face.id}`"
                    type="button"
                    data-gp-item
                    :aria-label="face.name"
                    class="roster-tile size-16 cursor-pointer overflow-hidden rounded-md border-2 bg-[#12151e] p-0.5"
                    :class="
                      selectedAvatar.faceId === face.id
                        ? 'roster-tile-active border-[#f5b700]'
                        : 'border-white/20 opacity-80 hover:border-white/60 hover:opacity-100'
                    "
                    @click="selectFace(face.id, $event)"
                  >
                    <img
                      :src="face.thumbnail || face.texture"
                      :alt="face.name"
                      class="size-full rounded-xs object-cover"
                    />
                  </button>
                </div>

                <!-- Icon-Only Diagonal Suit Medallions -->
                <div
                  class="flex flex-wrap items-center gap-2 rounded-md border border-white/10 bg-[#0b0d12]/78 px-2.5 py-2 backdrop-blur-sm"
                >
                  <button
                    v-for="combo in SUIT_COLOR_COMBOS"
                    :key="`dock-suit-${combo.id}`"
                    type="button"
                    data-gp-item
                    :aria-label="combo.name"
                    class="suit-chip size-7 cursor-pointer overflow-hidden rounded-full border border-white/25"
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
                class="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[#090b0f] via-[#090b0f]/92 to-transparent px-5 pt-10 pb-4"
              >
                <div class="flex flex-wrap items-end justify-between gap-4">
                  <div ref="kartTitleRef">
                    <h2
                      class="font-display text-4xl leading-none font-black tracking-wide text-white uppercase italic"
                    >
                      {{ previewCarData.meta.name }}
                    </h2>
                  </div>

                  <!-- Animated Stat Bars -->
                  <div class="grid w-full max-w-xs grid-cols-3 gap-3">
                    <div>
                      <div
                        class="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wider text-stone-400 uppercase"
                      >
                        <span>SPD</span>
                        <span class="font-mono-num text-stone-100">{{
                          previewCarData.meta.stats.maxSpeed
                        }}</span>
                      </div>
                      <div class="h-1.5 overflow-hidden rounded-xs bg-white/12">
                        <div
                          class="h-full bg-[#f5b700] transition-all duration-500 ease-out"
                          :style="{
                            width: `${statPercent(previewCarData.meta.stats.maxSpeed, 35)}%`,
                          }"
                        />
                      </div>
                    </div>

                    <div>
                      <div
                        class="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wider text-stone-400 uppercase"
                      >
                        <span>ACC</span>
                        <span class="font-mono-num text-stone-100">{{
                          previewCarData.meta.stats.acceleration
                        }}</span>
                      </div>
                      <div class="h-1.5 overflow-hidden rounded-xs bg-white/12">
                        <div
                          class="h-full bg-emerald-400 transition-all duration-500 ease-out"
                          :style="{
                            width: `${statPercent(previewCarData.meta.stats.acceleration, 45)}%`,
                          }"
                        />
                      </div>
                    </div>

                    <div>
                      <div
                        class="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wider text-stone-400 uppercase"
                      >
                        <span>GRP</span>
                        <span class="font-mono-num text-stone-100">{{
                          previewCarData.meta.stats.turnSpeed
                        }}</span>
                      </div>
                      <div class="h-1.5 overflow-hidden rounded-xs bg-white/12">
                        <div
                          class="h-full bg-sky-400 transition-all duration-500 ease-out"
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
              <!-- Driver Name Tag Strip -->
              <div
                data-anim-item
                class="flex items-center gap-3 rounded-lg border border-white/10 bg-[#141720]/95 p-3.5"
              >
                <div
                  class="relative size-11 shrink-0 overflow-hidden rounded-md border-2 border-[#f5b700]"
                >
                  <img
                    :src="selectedFace.thumbnail || selectedFace.texture"
                    :alt="selectedFace.name"
                    class="size-full object-cover"
                  />
                </div>
                <input
                  v-model="playerName"
                  type="text"
                  maxlength="24"
                  placeholder="Driver Name"
                  class="font-display min-w-0 flex-1 rounded border border-white/12 bg-[#0d0f15] px-3 py-1.5 text-xl font-bold tracking-wide text-white uppercase placeholder-stone-500 focus:border-[#f5b700] focus:outline-none"
                />
                <button
                  type="button"
                  data-gp-item
                  class="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded border border-[#f5b700]/40 bg-[#f5b700]/12 px-3 py-2 text-xs font-extrabold tracking-wider text-[#f5b700] uppercase transition hover:bg-[#f5b700]/22"
                  @click="switchHomeTab('garage')"
                >
                  <span v-if="isGamepadConnected" class="gp-glyph gp-face gp-y"
                    >Y</span
                  >
                  <span>Garage</span>
                </button>
              </div>

              <!-- Open Lobbies -->
              <div
                data-anim-item
                class="flex flex-1 flex-col rounded-lg border border-white/10 bg-[#141720]/95 p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <div class="flex items-center gap-2">
                    <h2
                      class="font-display text-xl font-extrabold tracking-wider text-white uppercase italic"
                    >
                      Open Lobbies
                    </h2>
                    <span
                      class="font-mono-num rounded bg-white/10 px-2 py-0.5 text-xs font-bold text-stone-300"
                    >
                      {{ sessions.length }}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-gp-item
                    class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-white/10 bg-white/4 px-2.5 py-1 text-xs font-semibold text-stone-300 transition hover:border-white/25 hover:text-white"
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
                  class="flex flex-1 flex-col items-center justify-center rounded border border-dashed border-white/10 bg-[#0f1219] py-7 text-center"
                >
                  <p
                    class="font-display text-xl font-bold tracking-wider text-stone-300 uppercase"
                  >
                    No Active Lobbies
                  </p>
                  <p class="mt-0.5 text-xs text-stone-500">
                    Host a party below to start racing.
                  </p>
                </div>

                <div v-else class="max-h-56 space-y-2 overflow-y-auto pr-1">
                  <div
                    v-for="(session, idx) in sessions"
                    :key="session.id"
                    class="flex items-center justify-between gap-3 rounded border border-white/10 bg-[#0f1219] px-3.5 py-2.5 transition duration-200 hover:-translate-y-0.5 hover:border-[#f5b700]/40"
                  >
                    <div class="min-w-0">
                      <div class="flex items-center gap-2">
                        <span class="truncate text-sm font-bold text-white">{{
                          session.name
                        }}</span>
                        <span
                          class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider uppercase"
                          :class="
                            session.phase === 'racing'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-emerald-500/20 text-emerald-300'
                          "
                        >
                          {{ session.phase === "racing" ? "In Race" : "Lobby" }}
                        </span>
                      </div>
                      <div
                        class="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-stone-400"
                      >
                        <span class="font-medium text-stone-300">{{
                          courseNameById(session.courseId)
                        }}</span>
                        <span>&middot;</span>
                        <span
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
                      class="font-display shrink-0 cursor-pointer rounded px-4 py-1.5 text-base font-extrabold tracking-wider uppercase transition hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                      :class="
                        session.phase === 'racing'
                          ? 'bg-amber-400 text-zinc-950 hover:bg-amber-300'
                          : 'bg-[#f5b700] text-zinc-950 hover:bg-[#ffc629]'
                      "
                      @click="handleJoinSession(session.id)"
                    >
                      {{ session.phase === "racing" ? "Wait" : "Join" }}
                    </button>
                  </div>
                </div>
              </div>

              <!-- Host New Party -->
              <form
                data-anim-item
                class="rounded-lg border border-white/10 bg-[#141720]/95 p-4"
                @submit.prevent="handleCreateSession"
              >
                <div class="mb-3 flex items-center justify-between">
                  <h2
                    class="font-display text-xl font-extrabold tracking-wider text-white uppercase italic"
                  >
                    Host Party
                  </h2>
                  <span
                    class="font-mono-num text-[11px] font-semibold text-stone-500"
                  >
                    {{ availableCourses.length }} TRACKS
                  </span>
                </div>

                <div class="space-y-3">
                  <input
                    v-model="newSessionName"
                    type="text"
                    maxlength="32"
                    placeholder="Room name"
                    class="w-full rounded border border-white/12 bg-[#0d0f15] px-3 py-2 text-sm font-semibold text-white placeholder-stone-500 focus:border-[#f5b700] focus:outline-none"
                  />

                  <!-- Track Selector Pills -->
                  <div class="grid grid-cols-2 gap-1.5">
                    <button
                      v-for="c in availableCourses"
                      :key="c.id"
                      type="button"
                      data-gp-item
                      class="flex cursor-pointer items-center justify-between rounded border px-3 py-2 text-left transition duration-150 hover:-translate-y-0.5"
                      :class="
                        selectedCourseId === c.id
                          ? 'border-[#f5b700] bg-[#f5b700]/15 text-white'
                          : 'border-white/10 bg-[#0f1219] text-stone-400 hover:border-white/25 hover:text-stone-200'
                      "
                      @click="handleHostSelectCourse(c.id, $event)"
                    >
                      <span class="truncate text-xs font-bold">{{
                        c.name
                      }}</span>
                      <span
                        class="font-mono-num ml-1.5 shrink-0 text-[10px] text-stone-400"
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
                    class="btn-arcade-cta font-display flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-[#f5b700] px-4 py-3 text-2xl font-black tracking-wider text-zinc-950 uppercase italic disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span v-if="isGamepadConnected" class="gp-glyph gp-bumper"
                      >START</span
                    >
                    <span>Create Party Lobby</span>
                  </button>
                </div>
              </form>
            </template>

            <!-- GARAGE TAB: Big Icon-Only Character Roster + Chunky Suit Medallions + Karts -->
            <template v-else-if="homeTab === 'garage'">
              <!-- Icon-Only Character Roster -->
              <div
                data-anim-item
                class="rounded-lg border border-white/10 bg-[#141720]/95 p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <span
                    class="font-display text-xl font-extrabold tracking-wider text-white uppercase italic"
                  >
                    Driver
                  </span>
                  <span
                    class="font-display text-lg font-black tracking-wider uppercase italic"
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
                    class="roster-tile aspect-square cursor-pointer overflow-hidden rounded-lg border-2 bg-[#0d0f15] p-1"
                    :class="
                      selectedAvatar.faceId === face.id
                        ? 'roster-tile-active border-[#f5b700]'
                        : 'border-white/15 opacity-80 hover:border-white/50 hover:opacity-100'
                    "
                    @click="selectFace(face.id, $event)"
                  >
                    <img
                      :src="face.thumbnail || face.texture"
                      :alt="face.name"
                      class="size-full rounded-sm object-cover"
                    />
                    <!-- Corner selection brackets -->
                    <span
                      v-if="selectedAvatar.faceId === face.id"
                      class="pointer-events-none absolute top-1.5 right-1.5 size-3 rounded-full bg-[#f5b700] shadow-[0_0_10px_#f5b700]"
                    />
                  </button>
                </div>
              </div>

              <!-- Icon-Only Suit Color Medallions -->
              <div
                data-anim-item
                class="rounded-lg border border-white/10 bg-[#141720]/95 p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <span
                    class="font-display text-xl font-extrabold tracking-wider text-white uppercase italic"
                  >
                    Suit
                  </span>
                  <span class="inline-flex items-center gap-1.5">
                    <span
                      class="size-3 rounded-full border border-white/30"
                      :style="{ backgroundColor: selectedSuitCombo.suit1 }"
                    />
                    <span
                      class="size-3 rounded-full border border-white/30"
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
                    class="suit-chip aspect-square w-full cursor-pointer overflow-hidden rounded-full border-2 border-white/20"
                    :class="
                      selectedAvatar.suitComboId === combo.id
                        ? 'suit-chip-active border-[#f5b700]'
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
              <div
                data-anim-item
                class="flex-1 rounded-lg border border-white/10 bg-[#141720]/95 p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <span
                    class="font-display text-xl font-extrabold tracking-wider text-white uppercase italic"
                  >
                    Kart
                  </span>
                </div>
                <div class="grid grid-cols-2 gap-2.5">
                  <button
                    v-for="car in availableCars"
                    :key="car.id"
                    type="button"
                    data-gp-item
                    class="flex cursor-pointer flex-col items-start rounded-md border-2 px-3.5 py-3 text-left transition duration-200 hover:-translate-y-0.5"
                    :class="
                      selectedKartId === car.id
                        ? 'border-[#f5b700] bg-[#f5b700]/14 text-white shadow-[0_0_18px_rgba(245,183,0,0.2)]'
                        : 'border-white/10 bg-[#0f1219] text-stone-300 hover:border-white/30'
                    "
                    @click="selectKart(car.id, $event)"
                  >
                    <span
                      class="font-display text-xl leading-tight font-extrabold tracking-wide uppercase italic"
                    >
                      {{ car.name }}
                    </span>
                    <div
                      v-if="carsById[car.id]"
                      class="mt-2 flex w-full gap-1.5"
                    >
                      <span
                        class="h-1 flex-1 overflow-hidden rounded-xs bg-white/10"
                      >
                        <span
                          class="block h-full bg-[#f5b700]"
                          :style="{
                            width: `${statPercent(carsById[car.id]!.meta.stats.maxSpeed, 35)}%`,
                          }"
                        />
                      </span>
                      <span
                        class="h-1 flex-1 overflow-hidden rounded-xs bg-white/10"
                      >
                        <span
                          class="block h-full bg-emerald-400"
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

        <!-- RECORDS TAB: Global Standings & Track Time Trials -->
        <section
          v-else
          ref="panelAnimRef"
          class="flex-1 rounded-lg border border-white/10 bg-[#141720]/95 p-5"
        >
          <div
            data-anim-item
            class="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4"
          >
            <div class="flex items-center gap-3">
              <h2
                class="font-display text-2xl font-extrabold tracking-wider text-white uppercase italic"
              >
                Global Standings
              </h2>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  data-gp-item
                  data-gp-default="true"
                  class="cursor-pointer rounded px-3 py-1 text-xs font-bold tracking-wider uppercase transition"
                  :class="
                    leaderboardTab === 'overall'
                      ? 'bg-[#f5b700] text-zinc-950'
                      : 'bg-white/6 text-stone-300 hover:bg-white/12'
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
                  class="cursor-pointer rounded px-3 py-1 text-xs font-bold tracking-wider uppercase transition"
                  :class="
                    leaderboardTab === 'tracks'
                      ? 'bg-[#f5b700] text-zinc-950'
                      : 'bg-white/6 text-stone-300 hover:bg-white/12'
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
              class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-white/10 bg-white/4 px-3 py-1.5 text-xs font-semibold text-stone-300 hover:border-white/25 hover:text-white"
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
                class="font-display text-xl font-bold tracking-wide text-stone-300 uppercase"
              >
                No Races Recorded Yet
              </p>
              <p class="mt-1 text-xs text-stone-500">
                Complete a race to post your first global rank.
              </p>
            </div>

            <div v-else class="overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead
                  class="border-b border-white/10 text-[11px] font-bold tracking-widest text-stone-400 uppercase"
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
                <tbody class="divide-y divide-white/6">
                  <tr
                    v-for="(row, idx) in leaderboard.overall"
                    :key="row.username"
                    data-anim-item
                    class="transition hover:bg-white/4"
                  >
                    <td class="py-3 pr-4">
                      <span
                        class="font-display inline-flex min-w-9 items-center justify-center rounded px-2 py-0.5 text-base font-extrabold"
                        :class="rankAccentClass(idx + 1)"
                      >
                        {{ ordinal(idx + 1) }}
                      </span>
                    </td>
                    <td class="py-3 pr-4 font-bold text-white">
                      <div class="flex items-center gap-2.5">
                        <img
                          :src="getAvatarFace(row.faceId).texture"
                          :alt="row.faceId"
                          class="size-8 rounded-md border border-white/15 object-cover"
                        />
                        <span>{{ row.username }}</span>
                      </div>
                    </td>
                    <td
                      class="font-mono-num py-3 pr-4 font-bold text-[#f5b700]"
                    >
                      {{ row.points }}
                    </td>
                    <td class="font-mono-num py-3 pr-4 text-stone-200">
                      {{ row.wins }}
                    </td>
                    <td class="font-mono-num py-3 pr-4 text-stone-300">
                      {{ row.podiums }}
                    </td>
                    <td class="font-mono-num py-3 text-stone-400">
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
                class="cursor-pointer rounded border px-3 py-1.5 text-xs font-bold transition"
                :class="
                  leaderboardCourseFilter === c.id
                    ? 'border-[#f5b700] bg-[#f5b700]/15 text-white'
                    : 'border-white/10 bg-[#0f1219] text-stone-400 hover:border-white/25 hover:text-stone-200'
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
              class="py-12 text-center text-sm text-stone-500"
            >
              No time records on
              {{ courseNameById(leaderboardCourseFilter) }} yet.
            </div>

            <div v-else class="grid gap-6 md:grid-cols-2">
              <div>
                <h3
                  class="mb-3 text-[11px] font-bold tracking-widest text-stone-400 uppercase"
                >
                  Fastest Race Times
                </h3>
                <div class="space-y-1.5">
                  <div
                    v-for="(entry, idx) in activeTrackLeaderboard.bestTimes"
                    :key="`race-${entry.username}`"
                    class="flex items-center justify-between rounded border border-white/8 bg-[#0f1219] px-3 py-2 text-sm"
                  >
                    <div class="flex items-center gap-2.5">
                      <span
                        class="font-display inline-flex w-8 justify-center rounded py-0.5 text-xs font-extrabold"
                        :class="rankAccentClass(idx + 1)"
                      >
                        {{ ordinal(idx + 1) }}
                      </span>
                      <img
                        :src="getAvatarFace(entry.faceId).texture"
                        :alt="entry.faceId"
                        class="size-6 rounded-sm object-cover"
                      />
                      <span class="font-semibold text-white">{{
                        entry.username
                      }}</span>
                    </div>
                    <span class="font-mono-num font-bold text-[#f5b700]">
                      {{ formatRaceTime(entry.timeMs) }}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h3
                  class="mb-3 text-[11px] font-bold tracking-widest text-stone-400 uppercase"
                >
                  Fastest Single Laps
                </h3>
                <div class="space-y-1.5">
                  <div
                    v-for="(entry, idx) in activeTrackLeaderboard.bestLaps"
                    :key="`lap-${entry.username}`"
                    class="flex items-center justify-between rounded border border-white/8 bg-[#0f1219] px-3 py-2 text-sm"
                  >
                    <div class="flex items-center gap-2.5">
                      <span
                        class="font-display inline-flex w-8 justify-center rounded py-0.5 text-xs font-extrabold"
                        :class="rankAccentClass(idx + 1)"
                      >
                        {{ ordinal(idx + 1) }}
                      </span>
                      <img
                        :src="getAvatarFace(entry.faceId).texture"
                        :alt="entry.faceId"
                        class="size-6 rounded-sm object-cover"
                      />
                      <span class="font-semibold text-white">{{
                        entry.username
                      }}</span>
                    </div>
                    <span class="font-mono-num font-bold text-emerald-400">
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
        class="border-t border-white/8 bg-[#101218]/90 px-5 py-2 text-xs text-stone-400"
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
            class="flex items-center gap-3 text-stone-400"
          >
            <span>Swipe kart to spin</span>
            <span>&middot;</span>
            <span>Touch pedals &amp; haptics auto-enabled in race</span>
          </div>

          <div v-else class="flex items-center gap-3 text-stone-500">
            <span
              >Drive:
              <strong class="text-stone-300">WASD / Arrows</strong></span
            >
            <span>&middot;</span>
            <span>Drift: <strong class="text-stone-300">Space</strong></span>
            <span>&middot;</span>
            <span>Item: <strong class="text-stone-300">E / Shift</strong></span>
            <span>&middot;</span>
            <span>Xbox Controller &amp; Touch supported automatically</span>
          </div>

          <div class="font-mono-num text-[11px] text-stone-500">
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
      <header class="border-b border-white/10 bg-[#11141b]/95 backdrop-blur">
        <div class="checkered-accent h-1.5 w-full opacity-95" />
        <div
          class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3"
        >
          <div class="flex items-center gap-3">
            <span
              class="rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold tracking-widest text-emerald-300 uppercase"
            >
              Lobby
            </span>
            <h1
              class="font-display text-3xl font-extrabold tracking-wide text-white uppercase italic"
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
              class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-white/15 bg-white/6 px-3.5 py-1.5 text-xs font-bold tracking-wider text-stone-200 uppercase transition hover:border-[#f5b700] hover:text-white"
              @click="
                playUiTab();
                showLobbyCustomizer = !showLobbyCustomizer;
              "
            >
              <span v-if="isGamepadConnected" class="gp-glyph gp-face gp-y"
                >Y</span
              >
              <span>{{ showLobbyCustomizer ? "Close Garage" : "Garage" }}</span>
            </button>

            <button
              type="button"
              data-gp-item
              class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-red-500/35 bg-red-500/12 px-3.5 py-1.5 text-xs font-bold tracking-wider text-red-300 uppercase transition hover:bg-red-500/20"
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
        <!-- Quick Garage Drawer inside Lobby (Icon-Only Character & Color Pickers!) -->
        <section
          v-if="showLobbyCustomizer"
          ref="lobbyDrawerRef"
          class="grid gap-5 rounded-lg border border-[#f5b700]/40 bg-[#141720] p-4 md:grid-cols-12"
        >
          <div
            class="h-56 overflow-hidden rounded border border-white/10 bg-[#0f1116] md:col-span-4"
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
              <input
                v-model="playerName"
                type="text"
                maxlength="24"
                placeholder="Driver Name"
                class="font-display w-full rounded border border-white/15 bg-[#0d0f15] px-3 py-2 text-lg font-bold tracking-wide text-white uppercase focus:border-[#f5b700] focus:outline-none"
              />

              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="car in availableCars"
                  :key="car.id"
                  type="button"
                  data-gp-item
                  class="cursor-pointer rounded border px-3 py-2 text-xs font-bold transition"
                  :class="
                    selectedKartId === car.id
                      ? 'border-[#f5b700] bg-[#f5b700]/15 text-white'
                      : 'border-white/10 bg-[#0f1219] text-stone-400 hover:text-white'
                  "
                  @click="selectKart(car.id, $event)"
                >
                  {{ car.name }}
                </button>
              </div>
            </div>

            <!-- Icon-only Face Tiles -->
            <div class="flex flex-wrap items-center gap-3">
              <button
                v-for="face in AVATAR_FACES"
                :key="face.id"
                type="button"
                data-gp-item
                :aria-label="face.name"
                class="roster-tile size-14 cursor-pointer overflow-hidden rounded-md border-2 bg-[#0d0f15] p-0.5"
                :class="
                  selectedAvatar.faceId === face.id
                    ? 'roster-tile-active border-[#f5b700]'
                    : 'border-white/15 opacity-80 hover:opacity-100'
                "
                @click="selectFace(face.id, $event)"
              >
                <img
                  :src="face.thumbnail || face.texture"
                  :alt="face.name"
                  class="size-full rounded-xs object-cover"
                />
              </button>
            </div>

            <!-- Icon-only Suit Medallions -->
            <div class="flex flex-wrap gap-2.5">
              <button
                v-for="combo in SUIT_COLOR_COMBOS"
                :key="combo.id"
                type="button"
                data-gp-item
                :aria-label="combo.name"
                class="suit-chip size-8 cursor-pointer overflow-hidden rounded-full border-2 border-white/20"
                :class="
                  selectedAvatar.suitComboId === combo.id
                    ? 'suit-chip-active border-[#f5b700]'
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
          class="overflow-hidden rounded-lg border border-[#f5b700]/40 bg-[#141720]"
        >
          <div
            class="flex items-center justify-between border-b border-white/10 bg-[#191d28] px-4 py-3"
          >
            <div class="flex items-center gap-2.5">
              <span class="checkered-bar inline-block h-4 w-4 rounded-xs" />
              <h2
                class="font-display text-xl font-extrabold tracking-wider text-white uppercase italic"
              >
                Race Results &mdash; {{ room.lastResults.courseName }}
              </h2>
            </div>
            <div class="flex items-center gap-2.5">
              <button
                type="button"
                data-gp-item
                class="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#f5b700]/45 bg-[#f5b700]/14 px-2.5 py-1 font-mono text-[11px] font-bold tracking-wider text-[#f5b700] uppercase transition hover:bg-[#f5b700]/24"
                title="Replay victory podium animation"
                @click="ceremonyResults = room.lastResults"
              >
                <UIcon name="i-lucide-trophy" class="size-3.5" />
                <span>Podium</span>
              </button>
              <span class="font-mono-num text-xs font-bold text-[#f5b700]">
                {{ room.lastResults.laps }} LAPS
              </span>
            </div>
          </div>

          <div class="overflow-x-auto px-4 py-2">
            <table class="w-full text-left text-sm">
              <thead
                class="border-b border-white/10 text-[10px] font-bold tracking-widest text-stone-400 uppercase"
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
              <tbody class="divide-y divide-white/6">
                <tr
                  v-for="entry in room.lastResults.entries"
                  :key="entry.playerId"
                  :class="entry.playerId === myPeerId ? 'bg-[#f5b700]/10' : ''"
                >
                  <td class="py-2.5 pr-3">
                    <span
                      class="font-display inline-flex w-9 justify-center rounded py-0.5 text-sm font-extrabold"
                      :class="rankAccentClass(entry.position)"
                    >
                      {{ ordinal(entry.position) }}
                    </span>
                  </td>
                  <td class="py-2.5 pr-3 font-bold text-white">
                    <div class="flex items-center gap-2">
                      <img
                        :src="getAvatarFace(entry.avatar.faceId).texture"
                        :alt="entry.avatar.faceId"
                        class="size-7 rounded-sm border-2 object-cover"
                        :style="{
                          borderColor: getSuitCombo(entry.avatar.suitComboId)
                            .suit1,
                        }"
                      />
                      <span>{{ entry.name }}</span>
                    </div>
                  </td>
                  <td class="py-2.5 pr-3 text-stone-400">
                    {{ carNameById(entry.kartId) }}
                  </td>
                  <td
                    class="font-mono-num py-2.5 pr-3 font-semibold text-white"
                  >
                    {{ entry.finished ? formatRaceTime(entry.timeMs) : "DNF" }}
                  </td>
                  <td class="font-mono-num py-2.5 pr-3 text-stone-400">
                    {{ formatRaceTime(entry.bestLapMs) }}
                  </td>
                  <td class="font-mono-num py-2.5 font-bold text-[#f5b700]">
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
            class="rounded-lg border border-white/10 bg-[#141720] p-4 md:col-span-7"
          >
            <div class="mb-3 flex items-center justify-between">
              <h2
                class="font-display text-xl font-extrabold tracking-wider text-white uppercase italic"
              >
                Starting Grid
              </h2>
              <span class="font-mono-num text-xs font-bold text-stone-400">
                {{ room?.players.length || 1 }} READY
              </span>
            </div>

            <div class="space-y-2">
              <div
                v-for="(p, idx) in room?.players || []"
                :key="p.id"
                class="flex items-center justify-between gap-3 rounded border px-3.5 py-2.5 transition duration-200"
                :class="
                  p.id === myPeerId
                    ? 'border-[#f5b700]/45 bg-[#f5b700]/8'
                    : 'border-white/8 bg-[#0f1219]'
                "
              >
                <div class="flex items-center gap-3">
                  <span
                    class="font-display w-6 text-center text-lg font-extrabold text-stone-500"
                  >
                    {{ idx + 1 }}
                  </span>
                  <img
                    :src="getAvatarFace(p.avatar?.faceId).texture"
                    :alt="p.avatar?.faceId"
                    class="size-11 rounded-md border-2 object-cover"
                    :style="{
                      borderColor: getSuitCombo(p.avatar?.suitComboId).suit1,
                    }"
                  />
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="font-bold text-white">{{ p.name }}</span>
                      <span
                        v-if="p.id === room?.hostId"
                        class="rounded bg-[#f5b700] px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-zinc-950 uppercase"
                      >
                        Host
                      </span>
                      <span
                        v-if="p.id === myPeerId"
                        class="rounded bg-white/12 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-stone-200 uppercase"
                      >
                        You
                      </span>
                    </div>
                    <div
                      class="mt-0.5 flex items-center gap-2 text-xs text-stone-400"
                    >
                      <span class="text-stone-300">{{
                        carNameById(p.kartId)
                      }}</span>
                      <span
                        class="inline-block size-3.5 rounded-full border border-white/25"
                        :style="{
                          background: `linear-gradient(135deg, ${getSuitCombo(p.avatar?.suitComboId).suit1} 50%, ${getSuitCombo(p.avatar?.suitComboId).suit2} 50%)`,
                        }"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- Track Select & Start -->
          <section
            data-anim-item
            class="flex flex-col rounded-lg border border-white/10 bg-[#141720] p-4 md:col-span-5"
          >
            <div class="mb-3 flex items-center justify-between">
              <h2
                class="font-display text-xl font-extrabold tracking-wider text-white uppercase italic"
              >
                Track
              </h2>
              <span
                class="text-[11px] font-bold tracking-wider text-stone-400 uppercase"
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
                class="flex w-full items-center justify-between rounded border px-3.5 py-3 text-left transition duration-150"
                :class="[
                  (room?.selectedCourseId || selectedCourseId) === c.id
                    ? 'border-[#f5b700] bg-[#f5b700]/14 text-white'
                    : 'border-white/10 bg-[#0f1219] text-stone-300 hover:border-white/25',
                  !isHost
                    ? 'cursor-default opacity-85'
                    : 'cursor-pointer hover:-translate-y-0.5',
                ]"
                @click="handleHostSelectCourse(c.id, $event)"
              >
                <div>
                  <div
                    class="font-display text-lg leading-tight font-bold tracking-wide uppercase"
                  >
                    {{ c.name }}
                  </div>
                  <div class="font-mono-num text-[11px] text-stone-400">
                    {{ c.laps }} Laps
                  </div>
                </div>
                <UIcon
                  v-if="(room?.selectedCourseId || selectedCourseId) === c.id"
                  name="i-lucide-check-circle-2"
                  class="size-5 text-[#f5b700]"
                />
              </button>
            </div>

            <div class="mt-4">
              <button
                v-if="isHost"
                type="button"
                data-gp-item
                data-gp-default="true"
                class="btn-arcade-cta font-display flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-[#f5b700] px-4 py-3 text-2xl font-black tracking-wider text-zinc-950 uppercase italic"
                @click="handleHostStartRace"
              >
                <span v-if="isGamepadConnected" class="gp-glyph gp-bumper"
                  >START</span
                >
                <span>Start Race</span>
              </button>

              <div
                v-else
                class="rounded border border-dashed border-white/15 bg-[#0f1219] px-4 py-3 text-center text-xs font-semibold tracking-wide text-stone-400 uppercase"
              >
                Waiting for host to launch race...
              </div>
            </div>
          </section>
        </div>

        <!-- Global Leaderboard inside Lobby -->
        <section
          data-anim-item
          class="rounded-lg border border-white/10 bg-[#141720] p-4"
        >
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2
              class="font-display text-xl font-extrabold tracking-wider text-white uppercase italic"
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
                class="cursor-pointer rounded px-2.5 py-1 text-xs font-bold uppercase transition"
                :class="
                  leaderboardTab === 'overall'
                    ? 'bg-[#f5b700] text-zinc-950'
                    : 'bg-white/6 text-stone-300'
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
                class="cursor-pointer rounded px-2.5 py-1 text-xs font-bold uppercase transition"
                :class="
                  leaderboardTab === 'tracks'
                    ? 'bg-[#f5b700] text-zinc-950'
                    : 'bg-white/6 text-stone-300'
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
              class="py-5 text-center text-xs text-stone-500"
            >
              No global records yet.
            </div>
            <div v-else class="overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead
                  class="border-b border-white/10 text-[10px] font-bold tracking-widest text-stone-400 uppercase"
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
                <tbody class="divide-y divide-white/6">
                  <tr
                    v-for="(row, idx) in leaderboard.overall"
                    :key="row.username"
                  >
                    <td class="py-2 pr-3 font-bold text-stone-300">
                      {{ ordinal(idx + 1) }}
                    </td>
                    <td class="py-2 pr-3 font-semibold text-white">
                      <div class="flex items-center gap-2">
                        <img
                          :src="getAvatarFace(row.faceId).texture"
                          :alt="row.faceId"
                          class="size-6 rounded-sm object-cover"
                        />
                        <span>{{ row.username }}</span>
                      </div>
                    </td>
                    <td
                      class="font-mono-num py-2 pr-3 font-bold text-[#f5b700]"
                    >
                      {{ row.points }}
                    </td>
                    <td class="font-mono-num py-2 pr-3 text-stone-300">
                      {{ row.wins }}
                    </td>
                    <td class="font-mono-num py-2 pr-3 text-stone-400">
                      {{ row.podiums }}
                    </td>
                    <td class="font-mono-num py-2 text-stone-400">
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
                class="mb-2 text-[10px] font-bold tracking-widest text-stone-400 uppercase"
              >
                Best Race Times
              </h3>
              <div
                v-if="!activeTrackLeaderboard?.bestTimes?.length"
                class="text-xs text-stone-500"
              >
                No race records yet.
              </div>
              <div v-else class="space-y-1.5">
                <div
                  v-for="(entry, idx) in activeTrackLeaderboard.bestTimes"
                  :key="`lobby-race-${entry.username}`"
                  class="flex items-center justify-between rounded bg-[#0f1219] px-3 py-1.5 text-sm"
                >
                  <span class="font-semibold text-white"
                    >{{ ordinal(idx + 1) }} &middot; {{ entry.username }}</span
                  >
                  <span class="font-mono-num font-bold text-[#f5b700]">{{
                    formatRaceTime(entry.timeMs)
                  }}</span>
                </div>
              </div>
            </div>

            <div>
              <h3
                class="mb-2 text-[10px] font-bold tracking-widest text-stone-400 uppercase"
              >
                Best Lap Times
              </h3>
              <div
                v-if="!activeTrackLeaderboard?.bestLaps?.length"
                class="text-xs text-stone-500"
              >
                No lap records yet.
              </div>
              <div v-else class="space-y-1.5">
                <div
                  v-for="(entry, idx) in activeTrackLeaderboard.bestLaps"
                  :key="`lobby-lap-${entry.username}`"
                  class="flex items-center justify-between rounded bg-[#0f1219] px-3 py-1.5 text-sm"
                >
                  <span class="font-semibold text-white"
                    >{{ ordinal(idx + 1) }} &middot; {{ entry.username }}</span
                  >
                  <span class="font-mono-num font-bold text-emerald-400">{{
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
        class="border-t border-white/8 bg-[#101218]/90 px-5 py-2 text-xs text-stone-400"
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
      <div
        class="w-full max-w-4xl overflow-hidden rounded-lg border border-[#f5b700]/40 bg-[#141720]"
      >
        <div class="checkered-accent h-1.5 w-full" />

        <div class="border-b border-white/10 px-6 py-5 text-center">
          <span
            class="inline-block rounded bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-bold tracking-widest text-amber-300 uppercase"
          >
            Race In Progress
          </span>
          <h1
            class="font-display mt-2 text-4xl font-extrabold tracking-wide text-white uppercase italic"
          >
            Next Round Starting Soon
          </h1>
          <p class="mt-1 text-sm text-stone-400">
            {{ currentSessionName }} &middot;
            {{ room?.race?.courseName || courseNameById(currentCourseId) }}
          </p>
        </div>

        <div class="grid gap-6 p-6 md:grid-cols-2">
          <!-- Live Standings -->
          <div class="space-y-2.5">
            <h2
              class="text-[11px] font-bold tracking-widest text-stone-400 uppercase"
            >
              Live Order ({{ room?.race?.laps || 3 }} Laps)
            </h2>
            <div
              v-for="(racer, idx) in waitingRacersStandings"
              :key="racer.id"
              class="flex items-center justify-between rounded border border-white/8 bg-[#0f1219] px-3 py-2 text-sm"
            >
              <div class="flex items-center gap-2.5">
                <span
                  class="font-display w-7 text-base font-extrabold text-[#f5b700]"
                  >{{ ordinal(idx + 1) }}</span
                >
                <img
                  :src="getAvatarFace(racer.avatar.faceId).texture"
                  :alt="racer.avatar.faceId"
                  class="size-6 rounded-sm object-cover"
                />
                <span class="font-semibold text-white">{{ racer.name }}</span>
              </div>
              <span class="font-mono-num text-xs font-bold text-stone-300">
                {{
                  racer.race?.finished
                    ? formatRaceTime(racer.race.finishTimeMs)
                    : `LAP ${racer.race?.lap || 1}/${room?.race?.laps || 3}`
                }}
              </span>
            </div>
          </div>

          <!-- Next-Round Kart Preview + Icon-only Suit/Face Pickers -->
          <div class="space-y-3">
            <div
              class="h-48 overflow-hidden rounded border border-white/10 bg-[#0f1116]"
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
                class="roster-tile size-11 cursor-pointer overflow-hidden rounded border-2 bg-[#0d0f15] p-0.5"
                :class="
                  selectedAvatar.faceId === face.id
                    ? 'roster-tile-active border-[#f5b700]'
                    : 'border-white/15 opacity-80'
                "
                @click="selectFace(face.id, $event)"
              >
                <img
                  :src="face.thumbnail || face.texture"
                  :alt="face.name"
                  class="size-full rounded-xs object-cover"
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
                class="suit-chip size-7 cursor-pointer overflow-hidden rounded-full border-2 border-white/20"
                :class="
                  selectedAvatar.suitComboId === combo.id
                    ? 'suit-chip-active border-[#f5b700]'
                    : 'opacity-80'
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
          class="flex justify-end border-t border-white/10 bg-[#101218] px-6 py-3"
        >
          <button
            type="button"
            data-gp-item
            data-gp-default="true"
            class="cursor-pointer rounded border border-red-500/35 bg-red-500/12 px-4 py-1.5 text-xs font-bold tracking-wider text-red-300 uppercase hover:bg-red-500/20"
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

        <!-- Top-Left: Session Strip -->
        <div
          class="fixed top-3 left-3 z-40 flex items-center gap-2 rounded border border-white/12 bg-[#0e1015]/85 px-3 py-1.5 backdrop-blur-sm sm:top-4 sm:left-4 sm:gap-3 sm:px-3.5 sm:py-2"
        >
          <div class="min-w-0">
            <div
              class="max-w-32 truncate text-[10px] font-bold tracking-widest text-[#f5b700] uppercase sm:max-w-none"
            >
              {{ room?.race?.courseName || loadedCourseData.meta.name }}
            </div>
            <div
              class="hidden truncate text-xs font-semibold text-stone-200 sm:block"
            >
              {{ currentSessionName }}
            </div>
          </div>

          <div
            class="flex items-center gap-1.5 border-l border-white/10 pl-2.5 sm:pl-3"
          >
            <button
              type="button"
              class="cursor-pointer rounded px-2 py-1 transition"
              :class="
                showTouchControls
                  ? 'bg-[#f5b700]/25 text-[#f5b700]'
                  : 'bg-white/8 text-stone-300 hover:bg-white/16'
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
              class="cursor-pointer rounded bg-[#f5b700]/18 px-2.5 py-1 text-[11px] font-bold tracking-wider text-[#f5b700] uppercase hover:bg-[#f5b700]/30"
              title="End race and return party to lobby"
              @click="returnToLobby"
            >
              Lobby
            </button>
            <button
              type="button"
              class="cursor-pointer rounded bg-red-500/18 px-2 py-1 text-[11px] font-bold text-red-300 uppercase hover:bg-red-500/30"
              @click="leaveSession"
            >
              Exit
            </button>
          </div>
        </div>

        <!-- Race End Warning -->
        <div
          v-if="raceEndRemainingMs !== null && raceEndRemainingMs > 0"
          class="pointer-events-none fixed top-16 left-4 z-40 rounded border border-amber-400/50 bg-amber-500/20 px-3 py-1 text-xs font-extrabold tracking-wider text-amber-300 uppercase backdrop-blur-sm"
        >
          Finishing in {{ Math.ceil(raceEndRemainingMs / 1000) }}s
        </div>

        <!-- Top-Right: Position / Lap / Clock Telemetry -->
        <div
          class="pointer-events-none fixed top-4 right-4 z-40 flex items-stretch overflow-hidden rounded border border-white/15 bg-[#0e1015]/88 backdrop-blur-sm"
        >
          <div
            ref="positionBadgeRef"
            class="flex flex-col items-center justify-center bg-[#f5b700] px-4 py-2 text-zinc-950"
          >
            <span class="font-display text-3xl leading-none font-black italic">
              {{ ordinal(raceHud.position || 1) }}
            </span>
            <span class="font-mono-num text-[10px] font-bold opacity-80">
              OF {{ raceHud.totalRacers || 1 }}
            </span>
          </div>

          <div class="flex items-center gap-5 px-4 py-2">
            <div>
              <span
                class="block text-[10px] font-bold tracking-widest text-stone-400 uppercase"
                >Lap</span
              >
              <span
                class="font-display text-2xl leading-none font-extrabold text-white"
              >
                {{ raceHud.lap
                }}<span class="text-stone-500">/{{ raceHud.totalLaps }}</span>
              </span>
            </div>

            <div class="h-7 w-px bg-white/12" />

            <div>
              <span
                class="block text-[10px] font-bold tracking-widest text-stone-400 uppercase"
                >Time</span
              >
              <span
                class="font-mono-num text-lg leading-none font-bold text-white"
              >
                {{ formatRaceTime(raceElapsedMs) }}
              </span>
            </div>
          </div>
        </div>

        <!-- Bottom-Left: Subtle Controls Reminder (hidden when touch controls are shown) -->
        <div
          v-if="!isTouchHudVisible"
          class="pointer-events-none fixed bottom-4 left-4 z-40 hidden rounded border border-white/10 bg-[#0e1015]/75 px-3 py-1.5 text-[11px] text-stone-300 backdrop-blur-sm sm:flex sm:items-center sm:gap-3"
        >
          <template v-if="activeInputMode === 'gamepad' || isGamepadConnected">
            <span><strong class="text-white">RT / A</strong> Gas</span>
            <span><strong class="text-white">LT / B</strong> Brake</span>
            <span><strong class="text-sky-300">RB</strong> Drift</span>
            <span><strong class="text-[#f5b700]">LB / X</strong> Item</span>
          </template>
          <template v-else>
            <span><strong class="text-white">WASD</strong> Drive</span>
            <span><strong class="text-sky-300">Space</strong> Drift</span>
            <span><strong class="text-[#f5b700]">E / Shift</strong> Item</span>
          </template>
        </div>

        <!-- Speedometer + Held Item Slot (shifts up neatly under telemetry on mobile touch screens) -->
        <div
          class="pointer-events-none fixed z-40 flex items-end gap-3"
          :class="
            isTouchHudVisible
              ? 'top-20 right-3 sm:top-22 sm:right-4'
              : 'right-4 bottom-4'
          "
        >
          <!-- Item Slot (hidden here on touch since the interactive BOOST button shows item state) -->
          <div
            v-if="!isTouchHudVisible"
            class="flex flex-col items-center rounded border px-3.5 py-2 backdrop-blur-sm transition"
            :class="
              raceHud.heldItem
                ? 'border-[#f5b700] bg-[#f5b700]/20 text-white'
                : 'border-white/12 bg-[#0e1015]/80 text-stone-400'
            "
          >
            <span class="text-[9px] font-bold tracking-widest uppercase">
              Item ({{
                activeInputMode === "gamepad" || isGamepadConnected
                  ? "LB / X"
                  : "E / Shift"
              }})
            </span>
            <span
              class="font-display mt-0.5 text-lg leading-tight font-extrabold uppercase"
            >
              {{ raceHud.heldItem || "Empty" }}
            </span>
          </div>

          <!-- Speedometer -->
          <div
            class="rounded border px-3.5 py-1.5 text-right backdrop-blur-sm transition-transform duration-100 sm:min-w-28 sm:px-4 sm:py-2"
            :class="
              raceHud.boostActive
                ? 'scale-105 border-[#f5b700] bg-[#f5b700]/18'
                : 'border-white/15 bg-[#0e1015]/88'
            "
          >
            <div
              class="font-display text-3xl leading-none font-black italic transition-colors sm:text-4xl"
              :class="raceHud.boostActive ? 'text-[#f5b700]' : 'text-white'"
            >
              {{ raceHud.speedKmh }}
            </div>
            <div
              class="mt-0.5 text-[10px] font-bold tracking-widest text-stone-400 uppercase"
            >
              KM/H
            </div>
            <div
              class="mt-1 h-1 w-full overflow-hidden rounded-xs bg-white/10 sm:mt-1.5"
            >
              <div
                class="h-full transition-all duration-75"
                :class="raceHud.boostActive ? 'bg-[#f5b700]' : 'bg-emerald-400'"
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
            class="font-display -skew-x-10 border-y-4 border-[#f5b700] bg-[#0e1015]/85 px-14 py-5 text-center font-black tracking-wider uppercase italic shadow-2xl backdrop-blur-sm"
            :class="
              countdownLabel.length <= 3
                ? 'text-8xl text-[#f5b700]'
                : 'text-3xl text-white'
            "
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
            class="font-display -skew-x-10 rounded-xs border border-[#f5b700] bg-[#0e1015]/90 px-6 py-1.5 text-xl font-extrabold tracking-wider text-[#f5b700] uppercase italic shadow-xl"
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
          :my-peer-id="myPeerId"
          :car-name-by-id="carNameById"
          @close="ceremonyResults = null"
        />
      </Transition>
    </ClientOnly>
  </div>
</template>
