// The subagent rows: `$.agent.list()` followed over time, so one that ends stays a moment as done.
import type { Teammate } from '../types'

export const KEEP_MS = 20_000 // how long an ended one stays
type Listed = {
  id: string
  description: string
  type: string
  status: string
  model?: string
  startTime: number
  tokenCount: number
  contextWindowSize?: number
  cost?: { usd: number }
}
const isLive = (status: string) => status === 'running' || status === 'pending' || status === 'waiting'

export const follow = (prev: Teammate[], list: Listed[], now: number): Teammate[] => {
  const next: Teammate[] = []
  for (const a of list) {
    const was = prev.find(p => p.id === a.id)
    const live = isLive(a.status)
    // One that had ended before we first saw it is history, not news.
    if (!live && !was) continue
    const pct = a.contextWindowSize ? Math.min(100, Math.round((a.tokenCount / a.contextWindowSize) * 100)) : 0
    const state = live ? 'running' : a.status === 'failed' ? 'failed' : a.status === 'killed' ? 'stopped' : 'done'
    next.push({
      id: a.id,
      task: a.description,
      type: a.type,
      model: a.model,
      startedAt: a.startTime,
      seenAt: live ? now : was!.state === 'running' ? now : was!.seenAt,
      state,
      tokens: a.tokenCount,
      pct,
      from: !was ? 0 : was.pct === pct ? was.from : was.pct,
      usd: a.cost?.usd,
    })
  }
  return next.filter(t => t.state === 'running' || now - t.seenAt < KEEP_MS).sort((a, b) => a.startedAt - b.startedAt)
}

export const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : m ? `${m}m ${s % 60}s` : `${s}s`
}
