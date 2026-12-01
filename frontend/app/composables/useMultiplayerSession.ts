import { ref, shallowRef, computed, onMounted, onUnmounted } from 'vue'
import { DEFAULT_AVATAR, getSuitCombo, sanitizeAvatarSelection } from '~/types/avatar'
import type { AvatarSelection } from '~/types/avatar'
import type {
  LeaderboardResponse,
  PlayerStatus,
  RaceProgress,
  RoomPhase,
  RoomPlayerInfo,
  RoomSnapshot
} from '~/types/race'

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
  timestamp?: number
}

export interface RoomPlayer {
  id: string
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
  courseId?: string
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

  const isHost = computed(() => Boolean(room.value && room.value.hostId === myPeerId.value))
  const roomPhase = computed<RoomPhase>(() => room.value?.phase ?? 'lobby')
  const myRoomPlayer = computed<RoomPlayerInfo | null>(() => {
    if (!room.value) return null
    return room.value.players.find(p => p.id === myPeerId.value) ?? null
  })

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
      if (info.id === myPeerId.value) continue
      const existing = remotePlayers.value.find(r => r.id === info.id)
      nextRemotes.push({
        id: info.id,
        name: info.name,
        color: info.color,
        kartId: info.kartId || 'turbo-office-chair',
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
    if (player.id === myPeerId.value) return
    const existing = remotePlayers.value.find(p => p.id === player.id)
    if (existing) {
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
          name: player.name,
          color: player.color,
          kartId: player.kartId || 'turbo-office-chair',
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

        const roomPlayers = Array.isArray(msg.players) ? (msg.players as RoomPlayer[]) : []
        remotePlayers.value = roomPlayers
          .filter(p => p.id !== myPeerId.value)
          .map(p => ({
            id: p.id,
            name: p.name,
            color: p.color,
            kartId: p.kartId || 'turbo-office-chair',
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

      if (type === 'room_state' && msg.room) {
        syncPlayersFromRoom(msg.room as RoomSnapshot)
        return
      }

      if (type === 'race_started') {
        if (Array.isArray(msg.players)) {
          const allPlayers = msg.players as RoomPlayer[]
          const me = allPlayers.find(p => p.id === myPeerId.value)
          if (me) {
            localPlayer.value = me
          }
          for (const p of allPlayers) {
            if (p.id !== myPeerId.value) {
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

      if (type === 'peer_moved' && msg.id && msg.payload) {
        const peerId = String(msg.id)
        if (peerId === myPeerId.value) return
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
              kartId: 'turbo-office-chair',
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
    kartId = 'turbo-office-chair',
    avatar: AvatarSelection = DEFAULT_AVATAR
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
          avatar
        }
      })
    )
  }

  const joinSession = (
    sessionId: string,
    playerName: string,
    color: string,
    kartId = 'turbo-office-chair',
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
    goTargetPerfMs.value = null
    endTargetPerfMs.value = null
    countdownRemainingMs.value = null
    raceEndRemainingMs.value = null
    raceElapsedMs.value = 0
  }

  const updateProfile = (profile: {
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

  const sendRaceProgress = (lap: number, checkpoint: number, bestLapMs?: number | null) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'race_progress',
          payload: { lap, checkpoint, bestLapMs: bestLapMs ?? null }
        })
      )
    }
  }

  const notifyPlayerFinished = (timeMs: number, bestLapMs?: number | null) => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(
        JSON.stringify({
          type: 'player_finished',
          payload: { timeMs, bestLapMs: bestLapMs ?? null }
        })
      )
    }
  }

  const returnToLobby = () => {
    if (ws?.readyState === WebSocket.OPEN && currentSessionId.value) {
      ws.send(JSON.stringify({ type: 'return_to_lobby' }))
    }
  }

  const sendTransform = (payload: Omit<CarTransformState, 'timestamp'>) => {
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
    sendTransform
  }
}
