// Pure helpers: numbers, colors, dates and the system's date/time format.

export const WINDOW_MS: Record<string, number> = { five_hour: 5 * 3600e3, seven_day: 7 * 86400e3 }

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
export const speedColor = (tps: number) => (tps >= 60 ? 'green' : tps >= 30 ? 'yellow' : 'red')
export const ttftColor = (ms: number) => (ms < 2000 ? 'green' : ms < 5000 ? 'yellow' : 'red')

// The system's date/time format. The mod runtime defaults to en-US, so session.start reads the OS
// setting:
//   Windows  regional settings: LocaleName, and sShortTime for 12/24 h
//   macOS    `defaults read -g AppleLocale` (apps started from the Dock often have no LANG),
//            AppleICUForce24HourTime / AppleICUForce12HourTime for the 12/24 h switch
//   Linux    LC_ALL / LC_TIME / LANG
// Each step that fails falls through to the environment, then to the runtime default.
export type Fmt = { locale?: string; hour12?: boolean; hour2?: boolean } // hour2: leading zero (Windows "HH")
let fmt: Fmt = {}
export const setFormat = (f: Fmt) => void (fmt = f)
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
export const clockTime = (ms: number) => timeStr(ms)

export const dayKey = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// Noon of the last n local days, oldest first. Calendar steps, not 24 h ones: the day the clocks go
// back is 25 h long, so stepping by hours listed it twice.
export const lastDays = (now: number, n: number) => {
  const d = new Date(now)
  return Array.from({ length: n }, (_, i) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate() - (n - 1 - i), 12).getTime(),
  )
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

export const shortModel = (id: string) => id.replace(/^claude-/, '').replace(/-\d{8}$/, '')

// Names as Claude's own "Plan usage limits" popover writes them.
export const NAMES: Record<string, string> = {
  five_hour: '5-hour limit',
  seven_day: 'Weekly · all models',
  spend_limit: 'Spend limit',
}
export const SHORT: Record<string, string> = { five_hour: '5h', seven_day: '7d' }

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
export const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : `${n}`)

// A ring that fills in quarters, like the agy capsule's gauges; any use shows the first quarter.
export const ring = (pct: number) => '○◔◑◕●'[Math.min(4, Math.ceil((Math.max(0, pct) / 100) * 4))]
