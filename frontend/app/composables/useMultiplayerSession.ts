import { ref, shallowRef, computed, onMounted, onUnmounted } from 'vue'
import { DEFAULT_AVATAR, getSuitCombo, sanitizeAvatarSelection } from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'
import type {
  LeaderboardResponse,
  LobbyChatMessage,
  LobbyTauntPayload,
  PlayerStatus,
  RaceProgress,
  RoomPhase,
  RoomPlayerInfo,
  RoomSnapshot,
  SpectatorReactionPayload
} from '~/types/race'
import type { ItemId, RaceFeedEvent, RaceSpeedClass, TrackHazardEntry } from '~/types/items'
import type {
  ChaosRuleId,
  GameModeId,
  KlausuraufsichtEventId,
  KlausuraufsichtTriggerPayload,
  MmsKlausurState
} from '~/types/gameModes'
import type {
  AnyMinigameState,
  MinigameImpulseEvent,
  MinigamePlayerAction
} from '~/minigames/types'
import type { RaceResults } from '~/types/race'

export interface IncomingItemEffect {
  kind: 'overhead_projector' | 'klausuren' | 'rammbock_knockback' | 'eduroam_lag'
  attackerId: string
  attackerName: string
  targetId?: string
  caption?: string
  seed?: number
  durationSec?: number
  impulse?: [number, number, number]
}

export interface IncomingVrTeleportSwap {
  beamId: string
  actorId: string
  targetId: string
  actorNewState: CarTransformState
  targetNewState: CarTransformState
  actorNewLap: number
  actorNewCheckpoint: number
  targetNewLap: number
  targetNewCheckpoint: number
  fromPos: [number, number, number]
  toPos: [number, number, number]
}

export interface CarTransformState {
  x: number
  y: number
  z: number
  qx: number
  qy: number
  qz: number
  qw: number
  vx: number
  vy: number
  vz: number
  angY: number
  steer?: number
  shieldActive?: boolean
  timestamp?: number
}

export interface RoomPlayer {
  id: string
  ownerPeerId?: string
  isBot?: boolean
  name: string
  color: string
  kartId: string
  avatar: AvatarSelection
  status: PlayerStatus
  state: CarTransformState
  joinedAt: number
  race?: RaceProgress | null
}

export interface RemotePlayerEntry {
  id: string
  ownerPeerId?: string
  isBot?: boolean
  name: string
  color: string
  kartId: string
  avatar: AvatarSelection
  status: PlayerStatus
  race: RaceProgress | null
  state: CarTransformState
  lastReceivedAt: number
}

export interface SessionSummary {
  id: string
  name: string
  hostId?: string
  phase?: RoomPhase
  setupOpen?: boolean
  courseId?: string
  speedClass?: RaceSpeedClass
  mirrored?: boolean
  createdAt: number
  playerCount: number
  players: Array<{
    id: string
    name: string
    color: string
    kartId?: string
    avatar?: AvatarSelection
    status?: PlayerStatus
  }>
}

export const useMultiplayerSession = () => {
  const isConnected = ref(false)
  const myPeerId = ref('')
  const sessions = ref<SessionSummary[]>([])
  const currentSessionId = ref<string | null>(null)
  const currentSessionName = ref('')
  const currentCourseId = ref('mario-circuit-prototype')
  const room = ref<RoomSnapshot | null>(null)
  const localPlayer = shallowRef<RoomPlayer | null>(null)
  const remotePlayers = ref<RemotePlayerEntry[]>([])
  const chatMessages = ref<LobbyChatMessage[]>([])
  const initialHazards = ref<TrackHazardEntry[]>([])
  const leaderboard = ref<LeaderboardResponse | null>(null)
  const errorMessage = ref<string | null>(null)

  // Local high-resolution anchors derived from server relative timestamps
  const goTargetPerfMs = ref<number | null>(null)
  const endTargetPerfMs = ref<number | null>(null)
  const countdownRemainingMs = ref<number | null>(null)
  const raceEndRemainingMs = ref<number | null>(null)
  const raceElapsedMs = ref(0)

  let ws: WebSocket | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let clockTimer: ReturnType<typeof setInterval> | null = null
  let isUnmounted = false

  const itemEffectListeners = new Set<(effect: IncomingItemEffect) => void>()
  const vrSwapListeners = new Set<(swap: IncomingVrTeleportSwap) => void>()
  const raceEventListeners = new Set<(ev: RaceFeedEvent) => void>()
  const hazardSpawnListeners = new Set<(hazard: TrackHazardEntry) => void>()
  const hazardRemoveListeners = new Set<(hazardId: string) => void>()
  const spectatorReactionListeners = new Set<(reaction: SpectatorReactionPayload) => void>()
  const klausuraufsichtListeners = new Set<(ev: KlausuraufsichtTriggerPayload) => void>()
  const lobbyTauntListeners = new Set<(taunt: LobbyTauntPayload) => void>()
  const minigameActionListeners = new Set<(action: MinigamePlayerAction) => void>()
  const minigameImpulseListeners = new Set<(impulse: MinigameImpulseEvent) => void>()

  const onItemEffect = (cb: (effect: IncomingItemEffect) => void) => {
    itemEffectListeners.add(cb)
    return () => {
      itemEffectListeners.delete(cb)
    }
  }

  const onVrTeleportSwap = (cb: (swap: IncomingVrTeleportSwap) => void) => {
    vrSwapListeners.add(cb)
    return () => {
      vrSwapListeners.delete(cb)
    }
  }

  const onRaceEvent = (cb: (ev: RaceFeedEvent) => void) => {
    raceEventListeners.add(cb)
    return () => {
      raceEventListeners.delete(cb)
    }
  }

  const onHazardSpawned = (cb: (hazard: TrackHazardEntry) => void) => {
    hazardSpawnListeners.add(cb)
    return () => {
      hazardSpawnListeners.delete(cb)
    }
  }

  const onHazardRemoved = (cb: (hazardId: string) => void) => {
    hazardRemoveListeners.add(cb)
    return () => {
      hazardRemoveListeners.delete(cb)
    }
  }

  const onSpectatorReaction = (cb: (reaction: SpectatorReactionPayload) => void) => {
    spectatorReactionListeners.add(cb)
    return () => {
      spectatorReactionListeners.delete(cb)
    }
  }

  const onKlausuraufsichtEvent = (cb: (ev: KlausuraufsichtTriggerPayload) => void) => {
    klausuraufsichtListeners.add(cb)
    return () => {
      klausuraufsichtListeners.delete(cb)
    }
  }

  const onLobbyTaunt = (cb: (taunt: LobbyTauntPayload) => void) => {
    lobbyTauntListeners.add(cb)
    return () => {
      lobbyTauntListeners.delete(cb)
    }
  }

  const onMinigameAction = (cb: (action: MinigamePlayerAction) => void) => {
    minigameActionListeners.add(cb)
    return () => {
      minigameActionListeners.delete(cb)
    }
  }

  const onMinigameImpulse = (cb: (impulse: MinigameImpulseEvent) => void) => {
    minigameImpulseListeners.add(cb)
    return () => {
      minigameImpulseListeners.delete(cb)
    }
  }

  const isHost = computed(() => Boolean(room.value && room.value.hostId === myPeerId.value))
  const roomPhase = computed<RoomPhase>(() => room.value?.phase ?? 'lobby')
  const myRoomPlayer = computed<RoomPlayerInfo | null>(() => {
    if (!room.value) return null
    return room.value.players.find(p => p.id === myPeerId.value) ?? null
  })
  const localOwnedPlayers = computed<RoomPlayerInfo[]>(() => {
    if (!room.value || !myPeerId.value) return []
    return room.value.players.filter(p => !p.isBot && (p.ownerPeerId || p.id) === myPeerId.value)
  })
  const hostControlledBots = computed<RoomPlayerInfo[]>(() => {
    if (!room.value || !myPeerId.value) return []
    return room.value.players.filter(p => Boolean(p.isBot) && p.ownerPeerId === myPeerId.value)
  })

  const isOwnedByMe = (p: { id: string, ownerPeerId?: string }) => {
    return p.id === myPeerId.value || (Boolean(p.ownerPeerId) && p.ownerPeerId === myPeerId.value)
  }

  const syncTimersFromSnapshot = (snap: RoomSnapshot | null) => {
    if (!snap?.race) {
      goTargetPerfMs.value = null
      endTargetPerfMs.value = null
      countdownRemainingMs.value = null
      raceEndRemainingMs.value = null
      raceElapsedMs.value = 0
      return
    }
    const now = performance.now()
    if (typeof snap.race.startsInMs === 'number') {
      goTargetPerfMs.value = now + snap.race.startsInMs
      countdownRemainingMs.value = snap.race.startsInMs
    } else {
      goTargetPerfMs.value = null
      countdownRemainingMs.value = null
      raceElapsedMs.value = 0
    }

    if (typeof snap.race.endsInMs === 'number') {
      endTargetPerfMs.value = now + snap.race.endsInMs
      raceEndRemainingMs.value = snap.race.endsInMs
    } else {
      endTargetPerfMs.value = null
      raceEndRemainingMs.value = null
    }
  }

  const syncPlayersFromRoom = (snap: RoomSnapshot) => {
    room.value = snap
    currentSessionId.value = snap.id
    currentSessionName.value = snap.name
    if (snap.race?.courseId) {
      currentCourseId.value = snap.race.courseId
    } else if (snap.selectedCourseId) {
      currentCourseId.value = snap.selectedCourseId
    }

    syncTimersFromSnapshot(snap)

    const meInfo = snap.players.find(p => p.id === myPeerId.value)
    if (meInfo && localPlayer.value) {
      localPlayer.value = {
        ...localPlayer.value,
        name: meInfo.name,
        color: meInfo.color,
        kartId: meInfo.kartId,
        avatar: meInfo.avatar,
        status: meInfo.status,
        race: meInfo.race
      }
    }

    // Sync metadata on remote players while preserving their latest physics state
    const nextRemotes: RemotePlayerEntry[] = []
    for (const info of snap.players) {
      if (isOwnedByMe(info)) continue
      const existing = remotePlayers.value.find(r => r.id === info.id)
      nextRemotes.push({
        id: info.id,
        ownerPeerId: info.ownerPeerId,
        name: info.name,
        color: info.color,
        kartId: info.kartId || 'office-chair',
        avatar: sanitizeAvatarSelection(info.avatar),
        status: info.status,
        race: info.race ? { ...info.race } : null,
        state: existing?.state ?? {
          x: 27,
          y: 1.5,
          z: 8 + (info.race?.gridIndex ?? 0) * 4,
          qx: 0,
          qy: 0,
          qz: 0,
          qw: 1,
          vx: 0,
          vy: 0,
          vz: 0,
          angY: 0,
          steer: 0
        },
        lastReceivedAt: existing?.lastReceivedAt ?? performance.now()
      })
    }
    remotePlayers.value = nextRemotes
  }

  const upsertRemotePlayer = (player: RoomPlayer) => {
    if (isOwnedByMe(player)) return
    const existing = remotePlayers.value.find(p => p.id === player.id)
    if (existing) {
      existing.ownerPeerId = player.ownerPeerId ?? existing.ownerPeerId
      existing.name = player.name
      existing.color = player.color
      existing.kartId = player.kartId || existing.kartId
      existing.avatar = sanitizeAvatarSelection(player.avatar ?? existing.avatar)
      existing.status = player.status || existing.status
      existing.race = player.race ?? existing.race
      Object.assign(existing.state, player.state)
      existing.lastReceivedAt = performance.now()
    } else {
      remotePlayers.value = [
        ...remotePlayers.value,
        {
          id: player.id,
          ownerPeerId: player.ownerPeerId,
          name: player.name,
          color: player.color,
          kartId: player.kartId || 'office-chair',
          avatar: sanitizeAvatarSelection(player.avatar),
          status: player.status || 'lobby',
          race: player.race ?? null,
          state: { ...player.state },
          lastReceivedAt: performance.now()
        }
      ]
    }
  }

  const removeRemotePlayer = (id: string) => {
    remotePlayers.value = remotePlayers.value.filter(p => p.id !== id)
  }

  const refreshLeaderboard = async () => {
    try {
      const data = await $fetch<LeaderboardResponse>('/api/leaderboard')
      leaderboard.value = data
    } catch {
      // Ignore fetch errors
    }
  }

  const connect = () => {
    if (isUnmounted || typeof window === 'undefined') return
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    ws = new WebSocket(`${protocol}//${window.location.host}/_ws`)

    ws.addEventListener('open', () => {
      isConnected.value = true
      errorMessage.value = null
      ws?.send(JSON.stringify({ type: 'list_sessions' }))
    })

    ws.addEventListener('message', (event) => {
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>
      } catch {
        return
      }

      const type = msg.type as string | undefined
      if (!type) return

      if (type === 'welcome') {
        myPeerId.value = String(msg.id || '')
        if (Array.isArray(msg.sessions)) {
          sessions.value = msg.sessions as SessionSummary[]
        }
        if (msg.leaderboard && typeof msg.leaderboard === 'object') {
          leaderboard.value = msg.leaderboard as LeaderboardResponse
        }
        return
      }

      if (type === 'sessions_list') {
        if (Array.isArray(msg.sessions)) {
          sessions.value = msg.sessions as SessionSummary[]
        }
        return
      }

      if (type === 'leaderboard_updated' && msg.leaderboard) {
        leaderboard.value = msg.leaderboard as LeaderboardResponse
        return
      }

      if (type === 'session_error') {
        errorMessage.value = String(msg.message || 'Unable to join session.')
        return
      }

      if (type === 'joined_session') {
        errorMessage.value = null
        myPeerId.value = String(msg.playerId || myPeerId.value)
        currentSessionId.value = String(msg.sessionId || '')
        currentSessionName.value = String(msg.sessionName || 'Party Room')
        currentCourseId.value = String(msg.courseId || 'mario-circuit-prototype')
        localPlayer.value = (msg.player as RoomPlayer) || null
        chatMessages.value = Array.isArray(msg.chatMessages) ? (msg.chatMessages as LobbyChatMessage[]) : []
        initialHazards.value = Array.isArray(msg.hazards) ? (msg.hazards as TrackHazardEntry[]) : []

        const roomPlayers = Array.isArray(msg.players) ? (msg.players as RoomPlayer[]) : []
        remotePlayers.value = roomPlayers
          .filter(p => !isOwnedByMe(p))
          .map(p => ({
            id: p.id,
            ownerPeerId: p.ownerPeerId,
            name: p.name,
            color: p.color,
            kartId: p.kartId || 'office-chair',
            avatar: sanitizeAvatarSelection(p.avatar),
            status: p.status || 'lobby',
            race: p.race ?? null,
            state: { ...p.state },
            lastReceivedAt: performance.now()
          }))

        if (msg.room && typeof msg.room === 'object') {
          syncPlayersFromRoom(msg.room as RoomSnapshot)
        }
        return
      }

      if (type === 'chat_message' && msg.message && typeof msg.message === 'object') {
        const cm = msg.message as LobbyChatMessage
        if (!chatMessages.value.some(m => m.id === cm.id)) {
          chatMessages.value = [...chatMessages.value.slice(-59), cm]
        }
        return
      }

      if (type === 'spectator_reaction' && msg.reaction && typeof msg.reaction === 'object') {
        const reaction = msg.reaction as SpectatorReactionPayload
        for (const cb of spectatorReactionListeners) cb(reaction)
        return
      }

      if (type === 'klausuraufsicht_event' && msg.event && typeof msg.event === 'object') {
        const ev = msg.event as KlausuraufsichtTriggerPayload
        for (const cb of klausuraufsichtListeners) cb(ev)
        return
      }

      if (type === 'player_joined') {
        if (msg.player) {
          upsertRemotePlayer(msg.player as RoomPlayer)
        }
        if (msg.room && typeof msg.room === 'object') {
          syncPlayersFromRoom(msg.room as RoomSnapshot)
        }
        return
      }

      if (type === 'player_left') {
        if (msg.id) {
          removeRemotePlayer(String(msg.id))
        }
        if (msg.room && typeof msg.room === 'object') {
          syncPlayersFromRoom(msg.room as RoomSnapshot)
        }
        return
      }

      if (type === 'mms_state' && msg.mmsState && typeof msg.mmsState === 'object') {
        if (room.value?.race) {
          room.value.race.mmsState = msg.mmsState as MmsKlausurState
        }
        return
      }

      if (type === 'room_state' && msg.room) {
        syncPlayersFromRoom(msg.room as RoomSnapshot)
        return
      }

      if (type === 'race_started') {
        initialHazards.value = []
        if (Array.isArray(msg.players)) {
          const allPlayers = msg.players as RoomPlayer[]
          const me = allPlayers.find(p => p.id === myPeerId.value)
          if (me) {
            localPlayer.value = me
          }
          for (const p of allPlayers) {
            if (!isOwnedByMe(p)) {
              upsertRemotePlayer(p)
            }
          }
        }
        if (msg.room && typeof msg.room === 'object') {
          syncPlayersFromRoom(msg.room as RoomSnapshot)
        }
        return
      }

      if (type === 'race_countdown') {
        if (msg.room && typeof msg.room === 'object') {
          syncPlayersFromRoom(msg.room as RoomSnapshot)
        }
        if (typeof msg.startsInMs === 'number') {
          goTargetPerfMs.value = performance.now() + msg.startsInMs
          countdownRemainingMs.value = msg.startsInMs
        }
        return
      }

      if (type === 'race_finished') {
        if (msg.leaderboard && typeof msg.leaderboard === 'object') {
          leaderboard.value = msg.leaderboard as LeaderboardResponse
        }
        if (msg.room && typeof msg.room === 'object') {
          syncPlayersFromRoom(msg.room as RoomSnapshot)
        }
        return
      }

      if (type === 'item_effect') {
        const eff = msg as unknown as IncomingItemEffect
        for (const cb of itemEffectListeners) cb(eff)
        return
      }

      if (type === 'vr_teleport_swap') {
        const swap = msg as unknown as IncomingVrTeleportSwap
        for (const cb of vrSwapListeners) cb(swap)
        return
      }

      if (type === 'race_event' && msg.event && typeof msg.event === 'object') {
        const ev = msg.event as RaceFeedEvent
        for (const cb of raceEventListeners) cb(ev)
        return
      }

      if (type === 'hazard_spawned' && msg.hazard && typeof msg.hazard === 'object') {
        const hazard = msg.hazard as TrackHazardEntry
        for (const cb of hazardSpawnListeners) cb(hazard)
        return
      }

      if (type === 'hazard_removed' && typeof msg.hazardId === 'string') {
        for (const cb of hazardRemoveListeners) cb(msg.hazardId)
        return
      }

      if (type === 'lobby_taunt' && msg.taunt && typeof msg.taunt === 'object') {
        const taunt = msg.taunt as LobbyTauntPayload
        for (const cb of lobbyTauntListeners) cb(taunt)
        return
      }

      if (type === 'minigame_state' && msg.minigameState && typeof msg.minigameState === 'object') {
        if (room.value?.race) {
          room.value = {
            ...room.value,
            race: {
              ...room.value.race,
              minigameState: msg.minigameState as AnyMinigameState
            }
          }
        }
        return
      }

      if (type === 'minigame_action' && msg.action && typeof msg.action === 'object') {
        const action = msg.action as MinigamePlayerAction
        for (const cb of minigameActionListeners) cb(action)
        return
      }

      if (type === 'minigame_impulse' && msg.impulse && typeof msg.impulse === 'object') {
        const impulse = msg.impulse as MinigameImpulseEvent
        for (const cb of minigameImpulseListeners) cb(impulse)
        return
      }

      if (type === 'peer_moved' && msg.id && msg.payload) {
        const peerId = String(msg.id)
        if (peerId === myPeerId.value || peerId.startsWith(`${myPeerId.value}:`)) return
        const target = remotePlayers.value.find(p => p.id === peerId)
        const payload = msg.payload as CarTransformState
        if (target) {
          Object.assign(target.state, payload)
          target.lastReceivedAt = performance.now()
        } else {
          remotePlayers.value = [
            ...remotePlayers.value,
            {
              id: peerId,
              name: `Racer-${peerId.slice(0, 4)}`,
              color: '#3b82f6',
              kartId: 'office-chair',
              avatar: { ...DEFAULT_AVATAR },
              status: 'racing',
              race: null,
              state: { ...payload },
              lastReceivedAt: performance.now()
            }
          ]
        }
      }
    })

    ws.addEventListener('close', () => {
      isConnected.value = false
      if (!isUnmounted) {
        reconnectTimer = setTimeout(connect, 1500)
      }
    })
  }

  const refreshSessions = () => {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'list_sessions' }))
    }
  }

  const createSession = (
    sessionName: string,
    playerName: string,
    color: string,
    courseId = 'mario-circuit-prototype',
    kartId = 'office-chair',
    avatar: AvatarSelection = DEFAULT_AVATAR,
    speedClass: RaceSpeedClass = '100cc',
    mirrored = false,
    gameMode: GameModeId = 'grand_prix'
  ) => {
    if (ws?.readyState !== WebSocket.OPEN) {
      errorMessage.value = 'Connecting to server, please try again in a moment.'
      return
    }
    const suitColor = getSuitCombo(avatar.suitComboId).suit1 || color
    ws.send(
      JSON.stringify({
        type: 'create_session',
        payload: {
          sessionName,
          playerName,
          color: suitColor,
          courseId,
          kartId,
          avatar,
          speedClass,
          mirrored,
          gameMode
        }
      })
    )
  }

  const joinSession = (
    sessionId: string,
    playerName: string,
    color: string,
    kartId = 'office-chair',
    avatar: AvatarSelection = DEFAULT_AVATAR
  ) => {
    if (ws?.readyState !== WebSocket.OPEN) {
      errorMessage.value = 'Connecting to server, please try again in a moment.'
      return
    }
    const suitColor = getSuitCombo(avatar.suitComboId).suit1 || color
    ws.send(
      JSON.stringify({
        type: 'join_session',
        payload: {
          sessionId,
          playerName,
          color: suitColor,
          kartId,
          avatar
        }
      })
    )
  }

  const leaveSession = () => {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'leave_session' }))
    }
    currentSessionId.value = null
    currentSessionName.value = ''
    currentCourseId.value = 'mario-circuit-prototype'
    room.value = null
    localPlayer.value = null
    remotePlayers.value = []
    chatMessages.value = []
    initialHazards.value = []
    goTargetPerfMs.value = null
    endTargetPerfMs.value = null
    countdownRemainingMs.value = null
    raceEndRemainingMs.value = null
    raceElapsedMs.value = 0
  }

  const addLocalGuest = (guest: {
    playerName: string
    kartId: string
    avatar: AvatarSelection
    color?: string
  }) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'add_local_guest',
          payload: guest
        })
      )
    }
  }

  const removeLocalGuest = (playerId: string) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'remove_local_guest',
          payload: { playerId }
        })
      )
    }
  }

  const setLobbySetup = (open: boolean) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(JSON.stringify({ type: 'set_lobby_setup', payload: { open } }))
    }
  }

  const removeBot = (botId: string) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'remove_bot',
          payload: { botId }
        })
      )
    }
  }

  const sendChatMessage = (text: string) => {
    const clean = text.trim()
    if (!clean) return
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'send_chat',
          payload: { text: clean }
        })
      )
    }
  }

  const sendLobbyTaunt = (soundEvent: 'select' | 'boost' | 'win' = 'select', playerId?: string) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'lobby_taunt',
          payload: { soundEvent, ...(playerId ? { playerId } : {}) }
        })
      )
    }
  }

  const sendSpectatorReaction = (payload: {
    emoji: string
    label: string
    targetName?: string
  }) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'spectator_reaction',
          payload
        })
      )
    }
  }

  const updateProfile = (profile: {
    playerId?: string
    playerName?: string
    kartId?: string
    avatar?: AvatarSelection
    color?: string
  }) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'update_profile',
          payload: profile
        })
      )
    }
  }

  const selectCourse = (courseId: string) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'select_course',
          payload: { courseId }
        })
      )
    }
  }

  const selectRaceSettings = (settings: {
    speedClass?: RaceSpeedClass
    mirrored?: boolean
    gameMode?: GameModeId
    chaosRules?: ChaosRuleId[]
    botCount?: number
  }) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'select_race_settings',
          payload: settings
        })
      )
    }
  }

  const voteKlausuraufsicht = (pollId: string, eventId: KlausuraufsichtEventId) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'vote_klausuraufsicht',
          payload: { pollId, eventId }
        })
      )
    }
  }

  const sendMmsTagPass = (fromId: string, toId: string) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'mms_tag_pass',
          payload: { fromId, toId }
        })
      )
    }
  }

  const sendMinigameStateSync = (state: AnyMinigameState) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(JSON.stringify({ type: 'minigame_state_sync', payload: { state } }))
    }
  }

  const sendMinigameAction = (action: MinigamePlayerAction) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(JSON.stringify({ type: 'minigame_action', payload: { action } }))
    }
  }

  const sendMinigameImpulse = (impulse: MinigameImpulseEvent) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(JSON.stringify({ type: 'minigame_impulse', payload: { impulse } }))
    }
  }

  const sendMinigameFinish = (results: RaceResults) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(JSON.stringify({ type: 'minigame_finish', payload: { results } }))
    }
  }

  const sendUseItem = (payload: {
    playerId?: string
    item: ItemId
    targetId?: string
    isSelfFirst?: boolean
    pos?: [number, number, number]
    rotY?: number
    hazardId?: string
  }) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'use_item',
          payload
        })
      )
    }
  }

  const sendHazardHit = (hazardId: string) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'hazard_hit',
          payload: { hazardId }
        })
      )
    }
  }

  const sendRammbockHit = (payload: {
    playerId?: string
    targetId: string
    impulseX: number
    impulseY: number
    impulseZ: number
  }) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'rammbock_hit',
          payload
        })
      )
    }
  }

  const sendRaceEvent = (ev: Omit<RaceFeedEvent, 'createdAt'>) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'race_event',
          payload: ev
        })
      )
    }
  }

  const startRace = (courseId?: string) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'start_race',
          payload: courseId ? { courseId } : {}
        })
      )
    }
  }

  const notifyPlayerLoaded = () => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(JSON.stringify({ type: 'player_loaded' }))
    }
  }

  const sendRaceProgress = (
    lap: number,
    checkpoint: number,
    bestLapMs?: number | null,
    playerId?: string
  ) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'race_progress',
          payload: { lap, checkpoint, bestLapMs: bestLapMs ?? null, ...(playerId ? { playerId } : {}) }
        })
      )
    }
  }

  const notifyPlayerFinished = (
    timeMs: number,
    bestLapMs?: number | null,
    playerId?: string
  ) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'player_finished',
          payload: { timeMs, bestLapMs: bestLapMs ?? null, ...(playerId ? { playerId } : {}) }
        })
      )
    }
  }

  const returnToLobby = () => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(JSON.stringify({ type: 'return_to_lobby' }))
    }
  }

  const sendTransform = (payload: Omit<CarTransformState, 'timestamp'> & { playerId?: string }) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'transform_sync',
          payload
        })
      )
    }
  }

  onMounted(() => {
    connect()
    refreshLeaderboard()
    clockTimer = setInterval(() => {
      const now = performance.now()
      if (goTargetPerfMs.value !== null) {
        const rem = goTargetPerfMs.value - now
        countdownRemainingMs.value = rem
        raceElapsedMs.value = rem < 0 ? Math.round(-rem) : 0
      } else {
        countdownRemainingMs.value = null
        raceElapsedMs.value = 0
      }

      if (endTargetPerfMs.value !== null) {
        raceEndRemainingMs.value = Math.max(0, Math.round(endTargetPerfMs.value - now))
      } else {
        raceEndRemainingMs.value = null
      }
    }, 50)
  })

  onUnmounted(() => {
    isUnmounted = true
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
    }
    if (clockTimer) {
      clearInterval(clockTimer)
    }
    ws?.close()
  })

  return {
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
    localOwnedPlayers,
    hostControlledBots,
    localPlayer,
    remotePlayers,
    chatMessages,
    initialHazards,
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
    addLocalGuest,
    removeLocalGuest,
    removeBot,
    setLobbySetup,
    sendChatMessage,
    sendLobbyTaunt,
    sendSpectatorReaction,
    voteKlausuraufsicht,
    sendMmsTagPass,
    sendMinigameStateSync,
    sendMinigameAction,
    sendMinigameImpulse,
    sendMinigameFinish,
    updateProfile,
    selectCourse,
    selectRaceSettings,
    startRace,
    notifyPlayerLoaded,
    sendRaceProgress,
    notifyPlayerFinished,
    returnToLobby,
    sendTransform,
    sendUseItem,
    sendRammbockHit,
    sendRaceEvent,
    sendHazardHit,
    onItemEffect,
    onVrTeleportSwap,
    onRaceEvent,
    onHazardSpawned,
    onHazardRemoved,
    onSpectatorReaction,
    onKlausuraufsichtEvent,
    onLobbyTaunt,
    onMinigameAction,
    onMinigameImpulse
  }
}
