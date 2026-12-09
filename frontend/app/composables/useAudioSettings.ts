import { ref, computed } from "vue";
import { useAchievements } from "~/composables/useAchievements";

const STORAGE_KEY = "mk_audio_settings_v2";
const LEGACY_MUTE_KEY = "mk_race_audio_muted_v1";

export type SoundtrackSelection =
  | "auto"
  | "grand-prix"
  | "winter-drift"
  | "neon-office"
  | "rainbow-warp"
  | "boss-overdrive";

interface PersistedAudioSettings {
  musicEnabled: boolean;
  musicVolume: number;
  sfxEnabled: boolean;
  sfxVolume: number;
  soundtrack?: SoundtrackSelection;
}

const VALID_TRACKS = new Set<SoundtrackSelection>([
  "auto",
  "grand-prix",
  "winter-drift",
  "neon-office",
  "rainbow-warp",
  "boss-overdrive",
]);

const DEFAULT_MUSIC_VOLUME = 0.3;
const musicEnabled = ref(true);
const musicVolume = ref(DEFAULT_MUSIC_VOLUME);
const sfxEnabled = ref(true);
const sfxVolume = ref(1);
const selectedSoundtrack = ref<SoundtrackSelection>("auto");

let loaded = false;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0.7;
  return Math.max(0, Math.min(1, v));
}

function loadSettings() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedAudioSettings>;
      if (typeof parsed.musicEnabled === "boolean")
        musicEnabled.value = parsed.musicEnabled;
      if (typeof parsed.musicVolume === "number")
        musicVolume.value = clamp01(parsed.musicVolume);
      if (typeof parsed.sfxEnabled === "boolean")
        sfxEnabled.value = parsed.sfxEnabled;
      if (typeof parsed.sfxVolume === "number")
        sfxVolume.value = clamp01(parsed.sfxVolume);
      if (parsed.soundtrack && VALID_TRACKS.has(parsed.soundtrack)) {
        selectedSoundtrack.value = parsed.soundtrack;
      }
      return;
    }
    // Respect legacy mute preference on first upgrade
    if (localStorage.getItem(LEGACY_MUTE_KEY) === "1") {
      musicEnabled.value = false;
      sfxEnabled.value = false;
    }
  } catch {
    // Ignore storage errors
  }
}

function persistSettings() {
  if (typeof window === "undefined") return;
  try {
    const payload: PersistedAudioSettings = {
      musicEnabled: musicEnabled.value,
      musicVolume: musicVolume.value,
      sfxEnabled: sfxEnabled.value,
      sfxVolume: sfxVolume.value,
      soundtrack: selectedSoundtrack.value,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

loadSettings();

const effectiveMusicGain = computed(() =>
  musicEnabled.value ? musicVolume.value : 0,
);
const effectiveSfxGain = computed(() =>
  sfxEnabled.value ? sfxVolume.value : 0,
);
const isAllMuted = computed(
  () => effectiveMusicGain.value <= 0.001 && effectiveSfxGain.value <= 0.001,
);

export function useAudioSettings() {
  loadSettings();

  const setMusicEnabled = (enabled: boolean) => {
    musicEnabled.value = enabled;
    if (enabled && musicVolume.value <= 0.01) {
      musicVolume.value = DEFAULT_MUSIC_VOLUME;
    }
    persistSettings();
  };

  const toggleMusic = () => {
    setMusicEnabled(!musicEnabled.value);
  };

  const setMusicVolume = (val: number) => {
    const next = clamp01(val);
    musicVolume.value = next;
    if (next > 0.01 && !musicEnabled.value) {
      musicEnabled.value = true;
    } else if (next <= 0.005 && musicEnabled.value) {
      musicEnabled.value = false;
    }
    persistSettings();
  };

  const setSfxEnabled = (enabled: boolean) => {
    sfxEnabled.value = enabled;
    if (enabled && sfxVolume.value <= 0.01) {
      sfxVolume.value = 0.8;
    }
    persistSettings();
  };

  const toggleSfx = () => {
    setSfxEnabled(!sfxEnabled.value);
  };

  const setSfxVolume = (val: number) => {
    const next = clamp01(val);
    sfxVolume.value = next;
    if (next > 0.01 && !sfxEnabled.value) {
      sfxEnabled.value = true;
    } else if (next <= 0.005 && sfxEnabled.value) {
      sfxEnabled.value = false;
    }
    persistSettings();
  };

  const toggleAllMute = () => {
    if (isAllMuted.value) {
      setMusicEnabled(true);
      setSfxEnabled(true);
    } else {
      musicEnabled.value = false;
      sfxEnabled.value = false;
      persistSettings();
    }
  };

  const setSelectedSoundtrack = (track: SoundtrackSelection) => {
    if (!VALID_TRACKS.has(track)) return;
    const changed = selectedSoundtrack.value !== track;
    selectedSoundtrack.value = track;
    persistSettings();
    if (changed && typeof window !== "undefined") {
      void useAchievements().recordEvent({ type: "music_changed" });
    }
  };

  return {
    musicEnabled,
    musicVolume,
    sfxEnabled,
    sfxVolume,
    selectedSoundtrack,
    effectiveMusicGain,
    effectiveSfxGain,
    isAllMuted,
    setMusicEnabled,
    toggleMusic,
    setMusicVolume,
    setSfxEnabled,
    toggleSfx,
    setSfxVolume,
    setSelectedSoundtrack,
    toggleAllMute,
  };
}
