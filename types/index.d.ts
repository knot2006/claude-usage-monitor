export type Limit = { kind: string; percentUsed: number; resetsAt?: string }
export type Usage = {
  limits: Limit[]
  contextPercent?: number
  contextTokens?: number
  window: number // what the context fills: the auto-compact window, or the model's where that is all of it
  modelWindow: number
  compactAt?: number // tokens at which auto-compact runs; absent when it is off
  usd?: number
}
// Per-request speed and session token totals, main loop only.
export type Speed = {
  lastTps?: number
  lastTtftMs?: number
  outTokens: number
  timedOut: number // output tokens of the requests counted in streamMs
  streamMs: number
  input: number
  cacheRead: number
  cacheWrite: number
}

// Every request this session, subagents included, keyed by the model that answered.
export type ModelStat = {
  requests: number
  input: number
  output: number
  timedOut: number
  cacheRead: number
  cacheWrite: number
  streamMs: number
}

// One day of history in $.store ('days'), keyed by local date then model.
export type DayStat = { requests: number; input: number; output: number; cacheRead: number; cacheWrite: number }
export type Days = Record<string, Record<string, DayStat>>

// What a gauge showed before and shows now, in whole percent. `opened`: where the pane's own gauge
// starts from, 0 when the pane has just been opened.
export type Glide = { from: number; to: number; opened: number }

// A subagent as its row shows it. `seenAt`: last seen running, or when it was first seen ended.
export type Teammate = {
  id: string
  task: string
  type: string
  model?: string
  startedAt: number
  seenAt: number
  state: 'running' | 'done' | 'failed' | 'stopped'
  tokens: number
  pct: number
  from: number // percent before the last change
  usd?: number
}

// `mine`: the version running; `latest`: the one out, when newer. `failed`: the button's update did not take.
export type Release = { mine?: string; latest?: string; phase: 'idle' | 'running' | 'done' | 'failed' }

declare module 'claude-code' {
  interface PluginState {
    'usage-monitor': {
      usage: Shaped<Usage | null>
      speed: Shaped<Speed>
      models: Shaped<Record<string, ModelStat>>
      tick: number // bumped by the refresh timer so countdowns redraw
      spin: number // spinner frame of the capsule's active dot, bumped while a reply streams
      team: Shaped<Teammate[]> // subagents running now or just ended
      glides: Shaped<Record<string, Glide>> // by limit kind, and 'context'
      speeds: Shaped<number[]> // tokens per second of the last replies, oldest first
      isDetailed: boolean // the pane's Details are open
      release: Shaped<Release>
      pending: Shaped<Record<string, DayStat>> // requests not yet saved to the 7-day history
    }
  }
}
