import { atom, read, update } from 'claude-code'
import type {
  EngineInterface,
  Register,
  SessionContextUsage,
  SessionCost,
  SessionRateLimit,
} from 'claude-code'

import type { Days, DayStat, Glide, ModelStat, Release, Speed, Teammate, Usage } from '../types'
import type { Host } from './format'
import { dayKey, detectFormat, hitPct, lastDays, niceCeil, setFormat, weekday } from './format'
import { follow } from './team'
import { DAY_MS, isNewer, LATEST_URL, UPDATE_COMMANDS, versionIn } from './update'
import type { Ui } from './view'
import { capsule, pane, usageButton, widget } from './view'

const PANE = 'usage-monitor'
const usage = atom({ plugin: 'usage-monitor', key: 'usage' } as const, null, { shape: 'usage-2' })
const ZERO: Speed = { outTokens: 0, timedOut: 0, streamMs: 0, input: 0, cacheRead: 0, cacheWrite: 0 }
const speed = atom({ plugin: 'usage-monitor', key: 'speed' } as const, ZERO, { shape: 'speed-2' })
const models = atom({ plugin: 'usage-monitor', key: 'models' } as const, {} as Record<string, ModelStat>, {
  shape: 'models-2', // -2: drops the inflated speeds the -1 timing stored
})
const tick = atom({ plugin: 'usage-monitor', key: 'tick' } as const, 0)
const team = atom({ plugin: 'usage-monitor', key: 'team' } as const, [] as Teammate[], { shape: 'team-1' })
const glides = atom({ plugin: 'usage-monitor', key: 'glides' } as const, {} as Record<string, Glide>, { shape: 'glides-1' })
const speeds = atom({ plugin: 'usage-monitor', key: 'speeds' } as const, [] as number[], { shape: 'speeds-1' })
const isDetailed = atom({ plugin: 'usage-monitor', key: 'isDetailed' } as const, false)
const release = atom({ plugin: 'usage-monitor', key: 'release' } as const, { phase: 'idle' } as Release, { shape: 'release-1' })
const REFRESH_MS = 15_000
const HOUR_MS = 3600e3
const TEAM_MS = 5_000 // the engine reads a subagent's tokens about this often
// The terminal's spinner, a frame bumped while a reply streams. Elsewhere the dot animates by itself.
const spin = atom({ plugin: 'usage-monitor', key: 'spin' } as const, 0)
const SPIN = '◐◓◑◒'
const SPIN_MS = 300
const hostOf = async ($: EngineInterface): Promise<Host> => ({
  os: (await $.session.machine()).sysname,
  run: async argv => {
    try {
      const r = await $.process.run(argv, { timeoutMs: 5000 })
      return r.exitCode === 0 ? r.stdout.trim() : undefined
    } catch {
      return undefined
    }
  },
  // $.env.get takes literal names only, so the three are read up front.
  env: { LC_ALL: await $.env.get('LC_ALL'), LC_TIME: await $.env.get('LC_TIME'), LANG: await $.env.get('LANG') },
})

// Read-modify-write on a $.store key that other sessions write too: the write lands only if nobody
// wrote since the read, else read again. `fn` returns the new value, or undefined to leave it.
const change = async <T,>($: EngineInterface, key: string, fn: (cur: T | undefined) => T | undefined | Promise<T | undefined>) => {
  for (let tries = 0; tries < 10; tries++) {
    const { value, version } = await $.store.get(key, { isVersioned: true })
    const next = await fn(value as T | undefined)
    if (next === undefined) return
    if ((await $.store.set(key, next, { ifVersion: version })).isSet) return
  }
  throw new Error(`store key ${key} is busy`)
}
const keep30 = <T,>(byDay: Record<string, T>) => Object.fromEntries(Object.entries(byDay).sort().slice(-30)) as Record<string, T>
// Requests not yet written to $.store, kept in $.state so a reload doesn't lose them (a module
// variable did); flushed by the timer and at session end.
const pending = atom({ plugin: 'usage-monitor', key: 'pending' } as const, {} as Record<string, DayStat>, {
  shape: 'pending-1',
})
const merge = (a: Record<string, DayStat>, b: Record<string, DayStat>) => {
  const out = { ...a }
  for (const [m, d] of Object.entries(b)) out[m] = add(out[m], d)
  return out
}
const flush = async ($: EngineInterface, now: number) => {
  let batch: Record<string, DayStat> = {}
  await update($, pending, cur => ((batch = cur), {}))
  if (!Object.keys(batch).length) return
  const key = dayKey(now)
  try {
    await change<Days>($, 'days', days => keep30({ ...days, [key]: merge(days?.[key] ?? {}, batch) }))
  } catch (err) {
    await update($, pending, cur => merge(cur, batch)) // not saved: back in line for the next flush
    throw err
  }
}

const add = (a: DayStat | undefined, b: DayStat): DayStat => ({
  requests: (a?.requests ?? 0) + b.requests,
  input: (a?.input ?? 0) + b.input,
  output: (a?.output ?? 0) + b.output,
  cacheRead: (a?.cacheRead ?? 0) + b.cacheRead,
  cacheWrite: (a?.cacheWrite ?? 0) + b.cacheWrite,
})

const refresh = async ($: EngineInterface) => {
  await store($, await $.session.usage(), false)
  await flush($, await $.clock.now())
  await update($, tick, n => n + 1)
}

const followTeam = async ($: EngineInterface) => {
  const list = await $.agent.list()
  const prev = await read($, team)
  if (!prev.length && !list.some(a => a.status !== 'completed')) return
  const next = follow(prev, list, await $.clock.now())
  if (JSON.stringify(next) !== JSON.stringify(prev)) await update($, team, () => next)
}

const ownVersion = async ($: EngineInterface) => versionIn(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`))

// Whether a newer version is out. All sessions share one question a day: whoever claims the 'release' key
// asks GitHub, for the public plugin.json and with nothing about the person in the request. The claim
// itself lasts an hour; only an answer settles the day, so a session that ends mid-question or is
// offline doesn't use it up.
type Asked = { at: number; latest?: string }
const checkRelease = async ($: EngineInterface) => {
  if (!(await $.session.surfaces()).length) return // a `-p` run shows no notice
  const mine = await ownVersion($)
  if (!mine) return
  const now = await $.clock.now()
  let isMyTurn = false
  await change<Asked>($, 'release', cur => {
    isMyTurn = !cur || now - cur.at >= DAY_MS
    return isMyTurn ? { ...cur, at: now - DAY_MS + HOUR_MS } : undefined
  })
  if (isMyTurn) {
    const r = await $.http.fetch(LATEST_URL, { timeoutMs: 10_000 }).catch(() => undefined)
    const latest = r?.ok ? versionIn(r.text) : undefined
    if (latest) await change<Asked>($, 'release', () => ({ at: now, latest }))
  }
  const latest = ((await $.store.get('release')) as Asked | undefined)?.latest
  const next = latest && isNewer(latest, mine) ? latest : undefined
  await update($, release, r => (r.mine === mine && r.latest === next ? r : { mine, latest: next, phase: 'idle' as const }))
}

// The Update button: Claude Code's own update commands. The new version runs from the next start.
const runUpdate = async ($: EngineInterface) => {
  const { latest } = await read($, release)
  if (!latest) return
  await update($, release, r => ({ ...r, phase: 'running' as const }))
  let isDone = false
  try {
    for (const argv of UPDATE_COMMANDS) {
      const r = await $.process.run(argv, { timeoutMs: 120_000 })
      if (r.exitCode !== 0) break
      isDone = `${r.stdout}${r.stderr}`.includes(latest) // the second one names the version it is at now
    }
  } catch {
    isDone = false // no `claude` on the PATH: the pane shows the commands
  }
  await update($, release, r => ({ ...r, phase: isDone ? ('done' as const) : ('failed' as const) }))
}

type Figures = { context: SessionContextUsage; rateLimits: SessionRateLimit[]; cost?: SessionCost }

// The window the conversation is compacted at, which auto-compact can set well under the model's own
// (400k of 1M). `context.window` is always the model's; only the breakdown has the other. 'summary'
// estimates it locally and sends nothing.
const compactWindow = async ($: EngineInterface) => {
  try {
    const b = (await $.session.usage({ breakdown: 'summary' })).context.breakdown
    return b?.rawMaxTokens ? { window: b.rawMaxTokens, compactAt: b.autoCompactThreshold } : undefined
  } catch {
    return undefined
  }
}

// Gauges play from what they showed to what they show; the same figure again leaves them be.
const glide = (cur: Record<string, Glide>, now: Record<string, number>) => {
  const next = { ...cur }
  let isMoved = false
  for (const [id, pct] of Object.entries(now)) {
    const to = Math.round(pct)
    const was = cur[id]
    if (was?.to === to) continue
    isMoved = true
    next[id] = { from: was?.to ?? 0, to, opened: was?.to ?? 0 }
  }
  return isMoved ? next : cur
}

// `isMeasured`: the context moved, so read the compaction window again. The 15 s timer keeps the last
// one: a breakdown goes over the whole conversation, too much work for an idle tick.
const store = async ($: EngineInterface, { context, rateLimits, cost }: Figures, isMeasured: boolean) => {
  const prev = await read($, usage)
  const { window, compactAt } =
    prev && !isMeasured && prev.modelWindow === context.window
      ? prev
      : ((await compactWindow($)) ?? { window: context.window, compactAt: undefined })
  const u: Usage = {
    limits: rateLimits.map(({ kind, percentUsed, resetsAt }) => ({ kind, percentUsed, resetsAt })),
    contextPercent: context.tokens === undefined ? context.percent : Math.min(100, (context.tokens / window) * 100),
    contextTokens: context.tokens,
    window,
    modelWindow: context.window,
    compactAt,
    usd: cost?.usd,
  }
  await update($, usage, () => u)
  const shown = Object.fromEntries(u.limits.map(l => [l.kind, l.percentUsed]))
  if (u.contextPercent !== undefined) shown.context = u.contextPercent
  await update($, glides, cur => glide(cur, shown))
  const week = u.limits.find(l => l.kind === 'seven_day')
  if (week) await recordWeekly($, week.percentUsed, week.resetsAt)
}

// Weekly-limit % used per local day: each rise of the 7-day figure is added to the day it was seen.
// Usage made while no session ran the mod (claude.ai chats share the weekly limit) lands on the day
// the mod next sees it. The last reading is in $.store so sessions don't count the same rise twice.
// It is a high-water mark: an idle session keeps reporting the figure of its own last reply, so an
// older reading must never lower it, or the next fresh one counts the same rise again.
type WeeklyLast = { pct: number; resetsAt: string }
// Both in one key, so a rise and the reading it came from are saved together. 'weekly-2': the days
// under the old 'weekly' key were inflated by that double counting, so they are not read.
const WEEKLY = 'weekly-2'
type Weekly = { last: WeeklyLast; byDay: Record<string, number> }
const SAME_WINDOW_MS = 3600e3 // reset times this close are one window, reported with jitter
// The new high-water mark and the rise to count, or undefined for a reading with nothing new.
export const weeklyStep = (last: WeeklyLast | undefined, pct: number, resetsAt?: string) => {
  if (!resetsAt || Number.isNaN(Date.parse(resetsAt))) return undefined // can't tell which window it is
  if (!last) return { last: { pct, resetsAt }, delta: 0 } // first sighting: a baseline, count nothing
  const later = Date.parse(resetsAt) - Date.parse(last.resetsAt)
  if (later > SAME_WINDOW_MS) return { last: { pct, resetsAt }, delta: pct } // new window: all of it
  if (later < -SAME_WINDOW_MS || pct <= last.pct) return undefined // earlier window, or an old reading
  return { last: { pct, resetsAt: last.resetsAt }, delta: pct - last.pct }
}
// Weekly % not yet put on a day: the figure now, less the days tracked since this window opened.
export const untrackedWeekly = (pct: number, resetsAt: string, byDay: Record<string, number>) => {
  const opened = dayKey(Date.parse(resetsAt) - 7 * 86400e3)
  const tracked = Object.entries(byDay).reduce((n, [day, v]) => (day >= opened ? n + v : n), 0)
  return Math.max(0, Math.round((pct - tracked) * 10) / 10)
}
const recordWeekly = async ($: EngineInterface, pct: number, resetsAt?: string) => {
  await change<Weekly>($, WEEKLY, async cur => {
    const step = weeklyStep(cur?.last, pct, resetsAt)
    if (!step) return undefined
    const key = dayKey(await $.clock.now())
    const byDay = { ...cur?.byDay }
    if (step.delta > 0) byDay[key] = Math.round(((byDay[key] ?? 0) + step.delta) * 10) / 10
    return { last: step.last, byDay: keep30(byDay) }
  })
}

const toggle = async ($: EngineInterface) => {
  if ((await $.ui.panes()).some(p => p.id === PANE)) {
    await $.ui.close({ id: PANE })
    return false
  }
  // Opened by hand, so the pane's gauges fill from empty.
  await update($, glides, cur => Object.fromEntries(Object.entries(cur).map(([id, g]) => [id, { ...g, opened: 0 }])))
  await $.ui.open({ id: PANE, title: 'Usage' })
  return true
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'usage-monitor', description: 'Show or hide the usage pane' })
    $.ui.status(undefined) // clear the plain-text line an earlier version pinned
    // The pane stays closed until asked for: the Usage button or /usage-monitor opens it.
    await store($, await $.session.usage(), true)
    // Not awaited: a slow `reg` must not hold up the session; times redraw once it answers.
    void hostOf($)
      .then(detectFormat)
      .then(async f => (setFormat(f), await update($, tick, n => n + 1)))
      .catch(() => {})
    const isAsking = options.checkForUpdates !== false
    if (!isAsking) {
      const mine = await ownVersion($).catch(() => undefined)
      await update($, release, () => ({ mine, phase: 'idle' as const }))
    } else void checkRelease($).catch(() => {})
    $.clock.every(REFRESH_MS, () => void refresh($).catch(() => {}))
    $.clock.every(TEAM_MS, () => void followTeam($).catch(() => {}))
    // The question itself goes out once a day; this is for a session that stays open longer.
    if (isAsking) $.clock.every(HOUR_MS, () => void checkRelease($).catch(() => {}))
    return next(e)
  })

  // The desktop app, VS Code and phones join after session.start, which sees no surface yet.
  on('session.attach', async ($, e, next) => {
    const joined = await next(e)
    if (options.checkForUpdates !== false) void checkRelease($).catch(() => {})
    return joined
  })

  // Save what the last timer tick hasn't; a failed save must not hold up the exit.
  on('session.end', async ($, e, next) => {
    await flush($, await $.clock.now()).catch(() => {})
    return next(e)
  })

  on('command.run', { command: 'usage-monitor' }, async $ => ({
    text: (await toggle($)) ? 'Usage pane shown.' : 'Usage pane hidden.',
  }))

  // The capsule above the prompt, then a Usage Button that toggles the pane. Not one Button around it
  // all: the desktop draws a button's children in one color.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const u = await read($, usage)
    if (!u || e.props.hasSurvey) return next(e)
    // By surface, not by whether the table has it: the terminal refuses the drawing, not the lookup.
    const ui: Ui = e.surface === 'terminal' ? { ...$.ui.resolve(e), Svg: undefined } : $.ui.resolve(e)
    const { Box } = ui
    await read($, tick)
    const drawn = capsule(ui, {
      now: await $.clock.now(),
      u,
      s: await read($, speed),
      glides: await read($, glides),
      isWorking: e.props.isWorking,
      subs: (await read($, team)).filter(t => t.state === 'running').length,
      // Read on the terminal alone: elsewhere it would redraw the capsule three times a second for nothing.
      frame: e.surface === 'terminal' ? (SPIN[(await read($, spin)) % SPIN.length] ?? '●') : '●',
      release: await read($, release),
      room: e.props.bodyColumns,
    })
    return (
      <Box key="capsule" flexDirection="row" alignItems="center" justifyContent="space-between" width="100%" gap={2}>
        {drawn}
        {/* A slot one line high, the button centered over it: whatever its height, the bar stays as low as its text. */}
        <Box flexShrink={0} height={1} alignItems="center">
          {usageButton(ui, () => toggle($))}
        </Box>
      </Box>
    )
  })

  on('session.measure', async ($, e, next) => {
    await store($, e, e.changed.includes('context'))
    return next(e)
  })

  // Time each model request: first chunk = TTFT; speed = output tokens over the whole request.
  // Not first-chunk-to-end: output_tokens includes thinking that streams before any chunk we
  // see, which made short visible tails read as 30,000 t/s.
  // Per-model totals count every request; the Speed section is the main loop only.
  on('turn.step', async function* ($, e, next) {
    const start = await $.clock.now()
    let first: number | undefined
    const stream = next(e)
    let spun = 0
    for await (const chunk of stream) {
      const t = await $.clock.now()
      if (first === undefined) first = t
      // Main loop only, at most every SPIN_MS: subagents streaming in parallel would spin it wildly.
      if (!e.agentId && t - spun >= SPIN_MS) {
        spun = t
        void update($, spin, n => n + 1)
      }
      yield chunk
    }
    const r = await stream.result
    const u = r.usage
    if (u && first !== undefined) {
      const total = (await $.clock.now()) - start
      // Too short or too small to time honestly: count the tokens, not the time.
      const ms = total >= 500 && u.output_tokens >= 20 ? total : 0
      const one: DayStat = {
        requests: 1,
        input: u.input_tokens,
        output: u.output_tokens,
        cacheRead: u.cache_read_input_tokens,
        cacheWrite: u.cache_creation_input_tokens,
      }
      await update($, pending, cur => ({ ...cur, [u.model]: add(cur[u.model], one) }))
      await update($, models, all => {
        const m = all[u.model] ?? { requests: 0, input: 0, output: 0, timedOut: 0, cacheRead: 0, cacheWrite: 0, streamMs: 0 }
        return {
          ...all,
          [u.model]: {
            requests: m.requests + 1,
            input: m.input + u.input_tokens,
            output: m.output + u.output_tokens,
            timedOut: m.timedOut + (ms > 0 ? u.output_tokens : 0),
            cacheRead: m.cacheRead + u.cache_read_input_tokens,
            cacheWrite: m.cacheWrite + u.cache_creation_input_tokens,
            streamMs: m.streamMs + ms,
          },
        }
      })
      if (e.agentId) return r
      if (ms > 0) await update($, speeds, list => [...list, Math.round((u.output_tokens * 1000) / ms)].slice(-24))
      await update($, speed, s => ({
        lastTps: ms > 0 ? (u.output_tokens * 1000) / ms : s.lastTps,
        timedOut: s.timedOut + (ms > 0 ? u.output_tokens : 0),
        lastTtftMs: first - start,
        outTokens: s.outTokens + u.output_tokens,
        streamMs: s.streamMs + ms,
        input: s.input + u.input_tokens,
        cacheRead: s.cacheRead + u.cache_read_input_tokens,
        cacheWrite: s.cacheWrite + u.cache_creation_input_tokens,
      }))
    }
    return r
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui: Ui = e.surface === 'terminal' ? { ...$.ui.resolve(e), Svg: undefined } : $.ui.resolve(e)
    const { Text } = ui
    const u = await read($, usage)
    await read($, tick)
    if (!u) return <Text dimColor>Waiting for the first reply…</Text>
    const moves = await read($, glides)
    if (e.props.placement === 'widget') return widget(ui, u, moves)

    // History: 7 local days from $.store plus what this session hasn't flushed yet.
    const now = await $.clock.now()
    const stored = ((await $.store.get('days')) ?? {}) as Days
    const weekly = ((await $.store.get(WEEKLY)) as Weekly | undefined)?.byDay ?? {}
    const unsaved = await read($, pending)
    const last7 = lastDays(now, 7).map((at, i) => {
      const key = dayKey(at)
      const rows = merge(stored[key] ?? {}, i === 6 ? unsaved : {})
      return { key, at, rows, pct: weekly[key] ?? 0 }
    })
    // This week's figure not yet assigned to a day: used before the mod first saw it, or while no
    // session ran it. Derived, so nothing extra is stored and it goes away at the weekly reset.
    const sevenDay = u.limits.find(l => l.kind === 'seven_day')
    const byOutput = <T extends { output: number }>(all: Record<string, T>) =>
      Object.entries(all).sort(([, a], [, b]) => b.output - a.output)

    return pane(
      ui,
      {
        now,
        columns: e.props.bodyColumns,
        u,
        s: await read($, speed),
        glides: moves,
        speeds: await read($, speeds),
        team: await read($, team),
        models: byOutput(await read($, models)),
        days: last7.map(({ key, at, rows, pct }, i) => ({
          key,
          label: i === 6 ? 'Today' : weekday(at),
          pct,
          out: Object.values(rows).reduce((n, r) => n + r.output, 0),
          hit: hitPct(Object.values(rows)),
        })),
        // The next round number (1, 2, 5 × 10ⁿ) above the busiest day, so today's bar fills up through
        // the day instead of always being the tallest.
        scale: niceCeil(Math.max(...last7.map(x => x.pct))),
        untracked: sevenDay?.resetsAt ? untrackedWeekly(sevenDay.percentUsed, sevenDay.resetsAt, weekly) : 0,
        week: byOutput(last7.reduce<Record<string, DayStat>>((w, { rows }) => merge(w, rows), {})),
        release: await read($, release),
        isDetailed: await read($, isDetailed),
      },
      { toggleDetails: () => update($, isDetailed, is => !is), update: () => runUpdate($) },
    )
  })
}
