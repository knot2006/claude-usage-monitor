import { atom, read, update } from 'claude-code'
import type {
  EngineInterface,
  Register,
  RenderChildren,
  SessionContextUsage,
  SessionCost,
  SessionRateLimit,
} from 'claude-code'

import type { Days, DayStat, ModelStat, Speed, Usage } from '../types'

const PANE = 'usage-monitor'
const usage = atom({ plugin: 'usage-monitor', key: 'usage' } as const, null, { shape: 'usage-1' })
const ZERO: Speed = { outTokens: 0, timedOut: 0, streamMs: 0, input: 0, cacheRead: 0, cacheWrite: 0 }
const speed = atom({ plugin: 'usage-monitor', key: 'speed' } as const, ZERO, { shape: 'speed-2' })
const models = atom({ plugin: 'usage-monitor', key: 'models' } as const, {} as Record<string, ModelStat>, {
  shape: 'models-2', // -2: drops the inflated speeds the -1 timing stored
})
const tick = atom({ plugin: 'usage-monitor', key: 'tick' } as const, 0)
const agents = atom({ plugin: 'usage-monitor', key: 'agents' } as const, 0)
const REFRESH_MS = 15_000
// Capsule flair: a spinner frame bumped while a reply streams, and colors graded by how good a
// number is. Speed: Opus streams ~60-100 t/s, so under 30 is slow. First token: over 5 s is slow.
const spin = atom({ plugin: 'usage-monitor', key: 'spin' } as const, 0)
const SPIN = '◐◓◑◒'
const SPIN_MS = 300
export const speedColor = (tps: number) => (tps >= 60 ? 'green' : tps >= 30 ? 'yellow' : 'red')
export const ttftColor = (ms: number) => (ms < 2000 ? 'green' : ms < 5000 ? 'yellow' : 'red')
const WINDOW_MS: Record<string, number> = { five_hour: 5 * 3600e3, seven_day: 7 * 86400e3 }

// Pace over the current window so far: % used / hours since the window opened (resetsAt - length).
// shortcut: window average, not recent pace; a burst after a quiet start reads low. Upgrade: keep samples.
export const burn = (pct: number, resetsAt: string, kind: string, now: number) => {
  const len = WINDOW_MS[kind]
  if (!len) return undefined
  const end = Date.parse(resetsAt)
  const elapsed = now - (end - len)
  if (elapsed < 10 * 60e3 || pct <= 0) return undefined // too early to call a pace
  const perHour = pct / (elapsed / 3600e3)
  const outAt = now + ((100 - pct) / perHour) * 3600e3
  return { perHour, outAt: outAt < end ? outAt : undefined }
}
// The system's date/time format. The mod runtime defaults to en-US, so session.start reads the OS
// setting:
//   Windows  regional settings: LocaleName, and sShortTime for 12/24 h
//   macOS    `defaults read -g AppleLocale` (apps started from the Dock often have no LANG),
//            AppleICUForce24HourTime / AppleICUForce12HourTime for the 12/24 h switch
//   Linux    LC_ALL / LC_TIME / LANG
// Each step that fails falls through to the environment, then to the runtime default.
type Fmt = { locale?: string; hour12?: boolean; hour2?: boolean } // hour2: leading zero (Windows "HH")
let fmt: Fmt = {}
export const parseWindowsIntl = (regOut: string): Fmt => {
  const val = (name: string) => new RegExp(`^\\s*${name}\\s+REG_SZ\\s+(.+?)\\s*$`, 'm').exec(regOut)?.[1]
  const short = val('sShortTime')
  return {
    locale: val('LocaleName'),
    hour12: short ? !/H/.test(short) : undefined,
    hour2: short ? /HH|hh/.test(short) : undefined,
  }
}
// "pl_PL.UTF-8", "de_DE@euro", macOS "pl_PL@rg=plzzzz" -> "pl-PL"; "C" / "POSIX" mean no locale.
export const posixLocale = (v?: string) => {
  const tag = v?.trim().split(/[.@]/)[0]?.replace(/_/g, '-')
  return tag && tag !== 'C' && tag !== 'POSIX' ? tag : undefined
}
// A tag this runtime can format with, or undefined (an invalid tag makes Intl throw).
export const usableLocale = (tag?: string) => {
  try {
    return tag && Intl.DateTimeFormat.supportedLocalesOf([tag]).length ? tag : undefined
  } catch {
    return undefined
  }
}
// The OS calls detectFormat needs, as plain functions so tests can fake each OS.
export type Host = {
  os: string // `uname` sysname: Windows_NT, Darwin, Linux
  run: (argv: string[]) => Promise<string | undefined> // stdout on exit 0, else undefined
  env: { LC_ALL?: string; LC_TIME?: string; LANG?: string }
}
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
export const detectFormat = async ({ os, run, env }: Host): Promise<Fmt> => {
  let found: Fmt = {}
  if (os.startsWith('Windows')) {
    found = parseWindowsIntl((await run(['reg', 'query', 'HKCU\\Control Panel\\International'])) ?? '')
  } else if (os === 'Darwin') {
    const force24 = await run(['defaults', 'read', '-g', 'AppleICUForce24HourTime'])
    const force12 = await run(['defaults', 'read', '-g', 'AppleICUForce12HourTime'])
    found = {
      locale: posixLocale(await run(['defaults', 'read', '-g', 'AppleLocale'])),
      hour12: force24 === '1' ? false : force12 === '1' ? true : undefined,
    }
  }
  if (!usableLocale(found.locale)) {
    found.locale = posixLocale(env.LC_ALL || env.LC_TIME || env.LANG)
  }
  // Keep a locale only if this runtime has data for it; hour12 alone still applies.
  return { locale: usableLocale(found.locale), hour12: found.hour12, hour2: found.hour2 }
}
export const timeStr = (ms: number, f: Fmt = fmt) =>
  new Date(ms).toLocaleTimeString(f.locale, {
    hour: f.hour2 ? '2-digit' : 'numeric',
    minute: '2-digit',
    hour12: f.hour12,
  })
export const weekday = (ms: number, f: Fmt = fmt) => new Date(ms).toLocaleDateString(f.locale, { weekday: 'short' })
const clockTime = (ms: number) => timeStr(ms)

export const dayKey = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// Requests not yet written to $.store, kept in $.state so a reload doesn't lose them (a module
// variable did); flushed by the timer so writes are serial in this session.
// shortcut: two sessions flushing at once can drop one's batch; upgrade with a per-session key.
const pending = atom({ plugin: 'usage-monitor', key: 'pending' } as const, {} as Record<string, DayStat>, {
  shape: 'pending-1',
})
const flush = async ($: EngineInterface, now: number) => {
  let batch: Record<string, DayStat> = {}
  await update($, pending, cur => ((batch = cur), {}))
  if (!Object.keys(batch).length) return
  const key = dayKey(now)
  const days = ((await $.store.get('days')) ?? {}) as Days
  const day = (days[key] ??= {})
  for (const [m, b] of Object.entries(batch)) day[m] = add(day[m], b)
  for (const k of Object.keys(days).sort().slice(0, -30)) delete days[k] // keep 30 days
  await $.store.set('days', days)
}

export const niceCeil = (n: number) => {
  if (n <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(n))
  return ([1, 2, 5, 10].find(f => f * p >= n) ?? 10) * p
}
// Cache hit over token buckets, one decimal; undefined with no input.
export const hitPct = (rows: { input: number; cacheRead: number; cacheWrite: number }[]) => {
  const all = rows.reduce((n, r) => n + r.input + r.cacheRead + r.cacheWrite, 0)
  const read = rows.reduce((n, r) => n + r.cacheRead, 0)
  return all ? (read / all) * 100 : undefined
}
export const hit = (rows: { input: number; cacheRead: number; cacheWrite: number }[]) => {
  const p = hitPct(rows)
  return p === undefined ? undefined : `${p.toFixed(1)}%`
}

const add = (a: DayStat | undefined, b: DayStat): DayStat => ({
  requests: (a?.requests ?? 0) + b.requests,
  input: (a?.input ?? 0) + b.input,
  output: (a?.output ?? 0) + b.output,
  cacheRead: (a?.cacheRead ?? 0) + b.cacheRead,
  cacheWrite: (a?.cacheWrite ?? 0) + b.cacheWrite,
})

const refresh = async ($: EngineInterface) => {
  await store($, await $.session.usage())
  const running = (await $.agent.list()).filter(a => a.taskStatus === 'running').length
  await update($, agents, () => running)
  await flush($, await $.clock.now())
  await update($, tick, n => n + 1)
}

const shortModel = (id: string) => id.replace(/^claude-/, '').replace(/-\d{8}$/, '')

// Names as Claude's own "Plan usage limits" popover writes them.
const NAMES: Record<string, string> = {
  five_hour: '5-hour limit',
  seven_day: 'Weekly · all models',
  spend_limit: 'Spend limit',
}
const SHORT: Record<string, string> = { five_hour: '5h', seven_day: '7d' }

export const bar = (pct: number, width = 20) => {
  const full = Math.round((Math.min(100, Math.max(0, pct)) / 100) * width)
  return '█'.repeat(full) + '░'.repeat(width - full)
}

export const until = (iso: string | undefined, now: number) => {
  if (!iso) return ''
  const mins = Math.max(0, Math.round((Date.parse(iso) - now) / 60000))
  const d = Math.floor(mins / 1440)
  const h = Math.floor((mins % 1440) / 60)
  const m = mins % 60
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`
}

// Limits show what is used, as Claude's own popover does.
export const used = (pct: number) => `${Math.round(pct)}% used`

// "Resets at 12:50 PM" today, "Resets Fri 7:00 AM" another day: the popover's wording, local time.
export const resetsLabel = (iso: string, now: number, f: Fmt = fmt) => {
  const at = Date.parse(iso)
  const time = timeStr(at, f)
  const isToday = new Date(at).toDateString() === new Date(now).toDateString()
  return isToday ? `Resets at ${time}` : `Resets ${weekday(at, f)} ${time}`
}
// Color coding after usage-pulse's default theme (github.com/NoobyGains/usage-pulse; scheme only,
// no code taken): usage green < 50, yellow < 80, red from 80; empty bar parts dim.
export const colorFor = (pct: number) => (pct >= 80 ? 'red' : pct >= 50 ? 'yellow' : 'green')
// Cache hit is the other way round, high is good: green from 70, yellow from 40, red below.
export const cacheColor = (pct: number) => (pct >= 70 ? 'green' : pct >= 40 ? 'yellow' : 'red')
// Pace arrow: % used against the share of the window gone by. Ahead by 20+ points ⇈, 5+ ↑,
// behind by 20+ ⇊, 5+ ↓, else → (on track).
export const paceArrow = (pct: number, resetsAt: string, kind: string, now: number) => {
  const len = WINDOW_MS[kind]
  if (!len) return undefined
  const elapsedPct = ((now - (Date.parse(resetsAt) - len)) / len) * 100
  const diff = pct - Math.min(100, Math.max(0, elapsedPct))
  if (diff > 20) return { arrow: '⇈', color: '#ff5555' } // bright red
  if (diff > 5) return { arrow: '↑', color: 'yellow' }
  if (diff < -20) return { arrow: '⇊', color: '#55ff55' } // bright green
  if (diff < -5) return { arrow: '↓', color: 'green' }
  return { arrow: '→', color: undefined } // on track: dim
}
const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : `${n}`)

type Figures = { context: SessionContextUsage; rateLimits: SessionRateLimit[]; cost?: SessionCost }

const store = async ($: EngineInterface, { context, rateLimits, cost }: Figures) => {
  const u: Usage = {
    limits: rateLimits.map(({ kind, percentUsed, resetsAt }) => ({ kind, percentUsed, resetsAt })),
    contextPercent: context.percent,
    contextTokens: context.tokens,
    window: context.window,
    usd: cost?.usd,
  }
  await update($, usage, () => u)
  const week = u.limits.find(l => l.kind === 'seven_day')
  if (week) await recordWeekly($, week.percentUsed, week.resetsAt)
}

// Weekly-limit % used per local day: each rise of the 7-day figure is added to the day it was seen.
// Usage made while no session ran the mod (claude.ai chats share the weekly limit) lands on the day
// the mod next sees it. The last reading is in $.store so sessions don't count the same rise twice.
type WeeklyLast = { pct: number; resetsAt?: string }
export const weeklyStep = (last: WeeklyLast | undefined, pct: number, resetsAt?: string) =>
  !last ? 0 : last.resetsAt !== resetsAt ? pct : Math.max(0, pct - last.pct) // new window: all of it
// Weekly % not yet put on a day: the figure now, less the days tracked since this window opened.
export const untrackedWeekly = (pct: number, resetsAt: string, byDay: Record<string, number>) => {
  const opened = dayKey(Date.parse(resetsAt) - 7 * 86400e3)
  const tracked = Object.entries(byDay).reduce((n, [day, v]) => (day >= opened ? n + v : n), 0)
  return Math.max(0, Math.round((pct - tracked) * 10) / 10)
}
const recordWeekly = async ($: EngineInterface, pct: number, resetsAt?: string) => {
  const last = (await $.store.get('weeklyLast')) as WeeklyLast | undefined
  if (last && last.pct === pct && last.resetsAt === resetsAt) return
  const delta = weeklyStep(last, pct, resetsAt)
  await $.store.set('weeklyLast', { pct, resetsAt })
  if (delta <= 0) return
  const byDay = ((await $.store.get('weekly')) ?? {}) as Record<string, number>
  const key = dayKey(await $.clock.now())
  byDay[key] = Math.round(((byDay[key] ?? 0) + delta) * 10) / 10
  for (const k of Object.keys(byDay).sort().slice(0, -30)) delete byDay[k]
  await $.store.set('weekly', byDay)
}

// A ring that fills in quarters, like the agy capsule's gauges; any use shows the first quarter.
export const ring = (pct: number) => '○◔◑◕●'[Math.min(4, Math.ceil((Math.max(0, pct) / 100) * 4))]

const toggle = async ($: EngineInterface) => {
  if ((await $.ui.panes()).some(p => p.id === PANE)) {
    await $.ui.close({ id: PANE })
    return false
  }
  await $.ui.open({ id: PANE, title: 'Usage' })
  return true
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'usage-monitor', description: 'Show or hide the usage pane' })
    $.ui.status(undefined) // clear the plain-text line an earlier version pinned
    void $.ui.open({ id: PANE, title: 'Usage', placement: 'widget' })
    await store($, await $.session.usage())
    // Not awaited: a slow `reg` must not hold up the session; times redraw once it answers.
    void hostOf($)
      .then(detectFormat)
      .then(async f => ((fmt = f), await update($, tick, n => n + 1)))
      .catch(() => {})
    // agy polls every 6.5s idle; 15s is enough for countdowns, pace and the active count.
    $.clock.every(REFRESH_MS, () => void refresh($).catch(() => {}))
    return next(e)
  })

  on('command.run', { command: 'usage-monitor' }, async $ => ({
    text: (await toggle($)) ? 'Usage pane shown.' : 'Usage pane hidden.',
  }))

  // agy-style capsule above the prompt: state │ speed │ first token │ context │ 5h │ 7d │ ⋮
  // Colored text with a ⋮ Button that toggles the pane. Not one Button around it all: the desktop
  // draws a button's children in one color, which lost every color code (and the status line
  // takes plain text only).
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const u = await read($, usage)
    if (!u || e.props.hasSurvey) return next(e)
    const s = await read($, speed)
    const { Box, Button, Text } = $.ui.resolve(e)
    await read($, tick)
    const now = await $.clock.now()
    const sep = <Text dimColor>  │  </Text>
    // agy's "● N active": this chat while it works, plus running subagents. The dot spins while
    // text streams (turn.step bumps `spin`), so a live reply is visible at a glance.
    const active = (e.props.isWorking ? 1 : 0) + (await read($, agents))
    const frame = SPIN[(await read($, spin)) % SPIN.length]
    const parts: RenderChildren[] = [
      active ? (
        <Text color="green" bold>
          {frame} {active} active
        </Text>
      ) : (
        <Text dimColor>○ idle</Text>
      ),
    ]
    // Always drawn, "–" until a reply is timed, so the slot doesn't vanish after a reload.
    parts.push(
      sep,
      <Text color="yellow">⚡</Text>,
      s.lastTps === undefined ? (
        <Text dimColor>–</Text>
      ) : (
        <Text color={speedColor(s.lastTps)} bold>
          {Math.round(s.lastTps)}
        </Text>
      ),
      <Text dimColor> t/s</Text>,
      sep,
      <Text dimColor>⏱ </Text>,
      s.lastTtftMs === undefined ? (
        <Text dimColor>–</Text>
      ) : (
        <Text color={ttftColor(s.lastTtftMs)} bold>
          {(s.lastTtftMs / 1000).toFixed(1)}s
        </Text>
      ),
    )
    if (u.contextPercent !== undefined) {
      const c = u.contextPercent
      parts.push(
        sep,
        <Text color={colorFor(c)}>{ring(c)} </Text>,
        // usage-pulse's "⚠ Context" at 90%+: compaction is close.
        c >= 90 ? <Text color={colorFor(c)}>⚠ ctx </Text> : <Text dimColor>ctx </Text>,
        <Text color={colorFor(c)} bold>
          {Math.round(c)}%
        </Text>,
      )
    }
    for (const l of u.limits.filter(l => SHORT[l.kind])) {
      const arrow = l.resetsAt ? paceArrow(l.percentUsed, l.resetsAt, l.kind, now) : undefined
      parts.push(
        sep,
        <Text color={colorFor(l.percentUsed)}>{ring(l.percentUsed)} </Text>,
        <Text dimColor>{SHORT[l.kind]} </Text>,
        <Text color={colorFor(l.percentUsed)} bold>
          {Math.round(l.percentUsed)}%
        </Text>,
      )
      if (arrow) {
        parts.push(
          arrow.color ? <Text color={arrow.color}> {arrow.arrow}</Text> : <Text dimColor> {arrow.arrow}</Text>,
        )
      }
      if (l.resetsAt && l.kind === 'five_hour') {
        parts.push(<Text dimColor> ↻ {until(l.resetsAt, now)}</Text>)
        const pace = burn(l.percentUsed, l.resetsAt, l.kind, now)
        if (pace?.outAt) {
          parts.push(
            <Text color="red" bold>
              {'  '}⚠ out {clockTime(pace.outAt)}
            </Text>,
          )
        }
      }
    }
    return (
      <Box key="capsule" flexDirection="row" alignItems="center">
        <Text>{parts}</Text>
        <Text> </Text>
        {/* No `label`: the desktop app would draw it in place of the ⋮. */}
        <Button key="usage" plain dimColor onPress={() => toggle($)}>
          ⋮
        </Button>
      </Box>
    )
  })

  on('session.measure', async ($, e, next) => {
    await store($, e)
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
    const { Box, Text } = $.ui.resolve(e)
    const u = await read($, usage)
    const s = await read($, speed)
    await read($, tick)
    const now = await $.clock.now()

    if (!u) return <Text dimColor>Waiting for the first reply…</Text>

    // Minimized widget: one glanceable line per limit, no buttons (clicks may not reach it).
    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column">
          {u.limits.length === 0 && <Text dimColor>Usage: waiting…</Text>}
          {u.limits.map(l => (
            <Text color={colorFor(l.percentUsed)}>
              {SHORT[l.kind] ?? l.kind} {bar(l.percentUsed, 8)} {used(l.percentUsed)}
            </Text>
          ))}
        </Box>
      )
    }

    const pace = (pct: number, resetsAt: string, kind: string) => {
      const p = burn(pct, resetsAt, kind, now)
      if (!p) return null
      const a = paceArrow(pct, resetsAt, kind, now)
      const mark = a && (a.color ? <Text color={a.color}>{a.arrow} </Text> : <Text dimColor>{a.arrow} </Text>)
      return p.outAt ? (
        <Text>
          {mark}
          <Text color="red">
            Pace {p.perHour.toFixed(1)}%/h · runs out ~{clockTime(p.outAt)}
          </Text>
        </Text>
      ) : (
        <Text>
          {mark}
          <Text dimColor>Pace {p.perHour.toFixed(1)}%/h · lasts until reset</Text>
        </Text>
      )
    }
    // Cache hit colored the usage-pulse way (high is good).
    const cacheTag = (rows: { input: number; cacheRead: number; cacheWrite: number }[]) => {
      const p = hitPct(rows)
      return p === undefined ? <Text dimColor>–</Text> : <Text color={cacheColor(p)}>{p.toFixed(1)}%</Text>
    }

    // History: 7 local days from $.store plus what this session hasn't flushed yet.
    const days = ((await $.store.get('days')) ?? {}) as Days
    const weekly = ((await $.store.get('weekly')) ?? {}) as Record<string, number>
    const unsaved = await read($, pending)
    const keys = Array.from({ length: 7 }, (_, i) => dayKey(now - (6 - i) * 86400e3))
    const last7 = keys.map(key => {
      const day = { ...(days[key] ?? {}) }
      if (key === keys[6]) for (const [m, b] of Object.entries(unsaved)) day[m] = add(day[m], b)
      return { key, day, out: Object.values(day).reduce((n, d) => n + d.output, 0), pct: weekly[key] ?? 0 }
    })
    // Scale to the next round number (1, 2, 5 × 10ⁿ) above the busiest day, so today's bar fills up
    // through the day instead of always being the full-width maximum.
    // This week's figure not yet assigned to a day: used before the mod first saw it, or while no
    // session ran it. Derived, so nothing extra is stored and it goes away at the weekly reset.
    const sevenDay = u.limits.find(l => l.kind === 'seven_day')
    const untracked = sevenDay?.resetsAt ? untrackedWeekly(sevenDay.percentUsed, sevenDay.resetsAt, weekly) : 0
    const scale = niceCeil(Math.max(untracked, ...last7.map(d => d.pct)))
    const week: Record<string, DayStat> = {}
    for (const { day } of last7) for (const [m, d] of Object.entries(day)) week[m] = add(week[m], d)
    const weekModels = Object.entries(week).sort(([, a], [, b]) => b.output - a.output)

    const byModel = Object.entries(await read($, models)).sort(([, a], [, b]) => b.output - a.output)
    const allIn = s.input + s.cacheRead + s.cacheWrite
    const avgTps = s.streamMs > 0 ? (s.timedOut * 1000) / s.streamMs : undefined

    return (
      <Box flexDirection="column">
        {u.limits.length === 0 && (
          <Text dimColor>No limit figures yet: they arrive with the next reply (subscription plans only).</Text>
        )}
        {u.limits.map(l => (
          <Box flexDirection="column" marginBottom={1}>
            <Text bold>{NAMES[l.kind] ?? l.kind}</Text>
            {l.resetsAt && (
              <Text dimColor>
                {resetsLabel(l.resetsAt, now)} (in {until(l.resetsAt, now)})
              </Text>
            )}
            <Text color={colorFor(l.percentUsed)}>{bar(l.percentUsed)}</Text>
            <Text>{used(l.percentUsed)}</Text>
            {l.resetsAt && pace(l.percentUsed, l.resetsAt, l.kind)}
          </Box>
        ))}

        <Box flexDirection="column" marginBottom={1}>
          <Text bold>Context: {u.contextPercent === undefined ? '–' : `${Math.round(u.contextPercent)}%`}</Text>
          {u.contextPercent !== undefined && (
            <Text color={colorFor(u.contextPercent)}>{bar(u.contextPercent)}</Text>
          )}
          <Text dimColor>
            {k(u.contextTokens ?? 0)} / {k(u.window)} tokens
          </Text>
        </Box>

        <Box flexDirection="column" marginBottom={1}>
          <Text bold>Speed</Text>
          <Text dimColor>
            Last: {s.lastTps === undefined ? '–' : `${s.lastTps.toFixed(1)} tok/s`}
            {s.lastTtftMs === undefined ? '' : ` · first token ${(s.lastTtftMs / 1000).toFixed(1)}s`}
          </Text>
          <Text dimColor>Session avg: {avgTps === undefined ? '–' : `${avgTps.toFixed(1)} tok/s`}</Text>
        </Box>

        {byModel.length > 0 && (
          <Box flexDirection="column" marginBottom={1}>
            <Text bold>By model</Text>
            {byModel.map(([id, m]) => {
              const mIn = m.input + m.cacheRead + m.cacheWrite
              const tps = m.streamMs > 0 ? `${((m.timedOut * 1000) / m.streamMs).toFixed(0)} tok/s` : '–'
              return (
                <Box flexDirection="column">
                  <Text>
                    {shortModel(id)} <Text dimColor>· {m.requests} req</Text>
                  </Text>
                  <Text dimColor>
                    {'  '}in {k(mIn)} · out {k(m.output)} · cache {cacheTag([m])} ·{' '}
                    {tps}
                  </Text>
                </Box>
              )
            })}
          </Box>
        )}

        <Box flexDirection="column" marginBottom={1}>
          <Text bold>Session tokens</Text>
          <Text dimColor>
            In {k(allIn)} · out {k(s.outTokens)}
          </Text>
          {/* One decimal: a long chat re-reads nearly all of it from cache, and rounding said 100%. */}
          <Text dimColor>Cache hit: {cacheTag([s])}</Text>
          <Text dimColor>
            {'  '}read {k(s.cacheRead)} · written {k(s.cacheWrite)} · uncached {k(s.input)}
          </Text>
          {u.usd !== undefined && <Text dimColor>Cost (API-price estimate): ${u.usd.toFixed(2)}</Text>}
        </Box>

        {(untracked > 0 || last7.some(d => d.out || d.pct)) && (
          <Box flexDirection="column">
            <Text bold>Last 7 days</Text>
            <Text dimColor>Weekly limit used per day (bar = {scale}% of the week)</Text>
            {untracked > 0 && (
              <Text>
                <Text dimColor>Before tracking </Text>
                <Text color="green">{'█'.repeat(Math.max(1, Math.round((untracked / scale) * 10)))}</Text>
                <Text dimColor>
                  {'░'.repeat(10 - Math.max(1, Math.round((untracked / scale) * 10)))} {untracked}% · this week, day unknown
                </Text>
              </Text>
            )}
            {last7.map((d, i) => {
              // Fixed-width label column: the desktop draws a proportional font, so spaces don't align.
              const full = d.pct ? Math.max(1, Math.round((d.pct / scale) * 10)) : 0
              return (
                <Box flexDirection="row">
                  <Box width={7}>
                    <Text dimColor>
                      {i === 6 ? 'Today' : weekday(now - (6 - i) * 86400e3)}
                    </Text>
                  </Box>
                  <Text>
                    <Text color="green">{'█'.repeat(full)}</Text>
                    <Text dimColor>{'░'.repeat(10 - full)}</Text>
                    {d.pct ? ` ${d.pct}%` : <Text dimColor> –</Text>}
                    {d.out > 0 && <Text dimColor> · {k(d.out)} out</Text>}
                    {hitPct(Object.values(d.day)) !== undefined && <Text dimColor> · cache {cacheTag(Object.values(d.day))}</Text>}
                  </Text>
                </Box>
              )
            })}
            <Text dimColor>Week by model:</Text>
            {weekModels.map(([id, m]) => (
              <Text dimColor>
                {'  '}
                {shortModel(id)}: {m.requests} req · in {k(m.input + m.cacheRead + m.cacheWrite)} · out {k(m.output)} · cache{' '}
                {cacheTag([m])}
              </Text>
            ))}
          </Box>
        )}
      </Box>
    )
  })
}
