export type Limit = { kind: string; percentUsed: number; resetsAt?: string }
export type Usage = {
  limits: Limit[]
  contextPercent?: number
  contextTokens?: number
  window: number // what the context fills: the auto-compact window, or the model's where that is all of it
  modelWindow: number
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

declare module 'claude-code' {
  interface PluginState {
    'usage-monitor': {
      usage: Shaped<Usage | null>
      speed: Shaped<Speed>
      models: Shaped<Record<string, ModelStat>>
      tick: number // bumped by the refresh timer so countdowns redraw
      spin: number // spinner frame of the capsule's active dot, bumped while a reply streams
      agents: number // subagents running now
      pending: Shaped<Record<string, DayStat>> // requests not yet saved to the 7-day history
    }
  }
}
