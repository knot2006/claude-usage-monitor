import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import type { On } from 'claude-code'

import { barSvg, dotSvg, fit, ringSvg, sparkSvg, sparkText } from './draw'
import type { Host } from './format'
import {
  bar,
  burn,
  cacheColor,
  colorFor,
  dayKey,
  detectFormat,
  hit,
  lastDays,
  niceCeil,
  parseWindowsIntl,
  posixLocale,
  resetsLabel,
  speedColor,
  timeStr,
  ttftColor,
  until,
  usableLocale,
  used,
} from './format'
import { untrackedWeekly, weeklyStep } from './register'
import { elapsed, follow } from './team'
import { isNewer, versionIn } from './update'
import { evenPace } from './view'

const PANE = {
  plugin: 'usage-monitor',
  component: 'Pane',
  requestId: 'usage-monitor',
  props: {
    title: 'Usage',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('helpers', () => {
  expect(bar(50, 10)).toBe('█████░░░░░')
  expect(bar(150, 4)).toBe('████')
  expect(until(new Date(2 * 3600e3 + 5 * 60e3).toISOString(), 0)).toBe('2h 5m')
  expect(until(new Date(26 * 3600e3).toISOString(), 0)).toBe('1d 2h')
  expect(used(11.4)).toBe('11% used')
  const t0 = Date.UTC(2026, 0, 5, 12)
  const in2h30 = new Date(t0 + 2.5 * 3600e3).toISOString() // 5h window opened 2.5h ago
  expect(burn(50, in2h30, 'five_hour', t0)).toEqual({ perHour: 20, outAt: undefined }) // lasts exactly to reset
  expect(burn(60, in2h30, 'five_hour', t0)?.outAt).toBe(t0 + (40 / 24) * 3600e3) // 24%/h, 40% left
  expect(burn(5, new Date(t0 + 4.95 * 3600e3).toISOString(), 'five_hour', t0)).toBeUndefined() // 3 min in
  // usage-pulse thresholds
  expect([colorFor(49.9), colorFor(50), colorFor(79.9), colorFor(80)]).toEqual(['green', 'yellow', 'yellow', 'red'])
  expect([cacheColor(70), cacheColor(69.9), cacheColor(40), cacheColor(39.9)]).toEqual(['green', 'yellow', 'yellow', 'red'])
  expect([niceCeil(7600), niceCeil(200), niceCeil(1000), niceCeil(0)]).toEqual([10000, 200, 1000, 1])
  expect(hit([{ input: 10, cacheRead: 90, cacheWrite: 0 }])).toBe('90.0%')
  expect(hit([])).toBeUndefined()
  expect([speedColor(80), speedColor(45), speedColor(12)]).toEqual(['green', 'yellow', 'red'])
  expect([ttftColor(900), ttftColor(3000), ttftColor(8000)]).toEqual(['green', 'yellow', 'red'])
  const reg = '\r\nHKEY_CURRENT_USER\\Control Panel\\International\r\n    LocaleName    REG_SZ    pl-PL\r\n    sShortTime    REG_SZ    HH:mm\r\n'
  expect(parseWindowsIntl(reg)).toEqual({ locale: 'pl-PL', hour12: false, hour2: true })
  expect(parseWindowsIntl('    sShortTime    REG_SZ    h:mm tt')).toEqual({ locale: undefined, hour12: true, hour2: false })
  expect(posixLocale('pl_PL.UTF-8')).toBe('pl-PL') // Linux
  expect(posixLocale('pl_PL@rg=plzzzz')).toBe('pl-PL') // macOS AppleLocale with a region override
  expect(posixLocale('de_DE@euro')).toBe('de-DE')
  expect(posixLocale('C.UTF-8')).toBeUndefined()
  expect(posixLocale('POSIX')).toBeUndefined()
  expect(posixLocale(undefined)).toBeUndefined()
  expect(usableLocale('en-US')).toBe('en-US')
  expect(usableLocale('not a tag!')).toBeUndefined() // Intl would throw
  expect(usableLocale(undefined)).toBeUndefined()
  const at1450 = new Date(2026, 0, 5, 14, 50).getTime()
  expect(timeStr(at1450, { hour12: false })).toBe('14:50')
  expect(timeStr(at1450, { hour12: true })).toMatch(/^2:50\s?PM$/)
  const at0750 = new Date(2026, 0, 5, 7, 50).getTime()
  expect(timeStr(at0750, { hour12: false, hour2: true })).toBe('07:50') // Windows "HH:mm"
  // Weekly window opened Fri Jan 2; Sat 1.5% and Mon 0.5% tracked, Dec 30 is from the previous window.
  const resets = new Date(2026, 0, 9, 7, 0).toISOString()
  const tracked = { '2025-12-30': 9, '2026-01-03': 1.5, '2026-01-05': 0.5 }
  expect(untrackedWeekly(4, resets, tracked)).toBe(2)
  expect(untrackedWeekly(1, resets, tracked)).toBe(0) // never negative
  expect(untrackedWeekly(4, resets, {})).toBe(4) // nothing tracked yet: all of it
  const r1 = '2026-01-09T07:00:00Z'
  const r2 = '2026-01-16T07:00:00Z'
  expect(weeklyStep(undefined, 7, r1)).toEqual({ last: { pct: 7, resetsAt: r1 }, delta: 0 }) // baseline
  expect(weeklyStep({ pct: 4, resetsAt: r1 }, 7.5, r1)).toEqual({ last: { pct: 7.5, resetsAt: r1 }, delta: 3.5 })
  expect(weeklyStep({ pct: 7, resetsAt: r1 }, 6, r1)).toBeUndefined() // an idle session's old reading
  expect(weeklyStep({ pct: 60, resetsAt: r1 }, 2, r2)).toEqual({ last: { pct: 2, resetsAt: r2 }, delta: 2 }) // new window
  expect(weeklyStep({ pct: 2, resetsAt: r2 }, 60, r1)).toBeUndefined() // last week's reading
  expect(weeklyStep({ pct: 40, resetsAt: r1 }, 41)).toBeUndefined() // no reset time: window unknown
  expect(weeklyStep({ pct: 40, resetsAt: r1 }, 41, '2026-01-09T07:00:01Z')?.delta).toBe(1) // jitter, same window
  // The clocks go back on Oct 25 in Europe and Nov 1 in the US: each day once, whatever the time zone.
  for (const [month, date] of [[9, 25], [10, 1]] as const) {
    const late = new Date(2026, month, date, 23, 30).getTime()
    const want = [6, 5, 4, 3, 2, 1, 0].map(back => new Date(2026, month, date - back).getDate())
    expect(lastDays(late, 7).map(at => new Date(at).getDate())).toEqual(want)
    expect(new Set(lastDays(late, 7).map(dayKey)).size).toBe(7)
  }
  expect(dayKey(new Date(2026, 0, 5, 23, 59).getTime())).toBe('2026-01-05')
  const noon = new Date(2026, 0, 5, 12, 0).getTime()
  expect(resetsLabel(new Date(2026, 0, 5, 12, 50).toISOString(), noon)).toMatch(/^Resets at 12:50/)
  expect(resetsLabel(new Date(2026, 0, 9, 7, 0).toISOString(), noon)).toMatch(/^Resets \S+ 7:00/)
})

// The system date/time format on each OS, through fake hosts (the commands and env the mod reads).
const host = (os: string, cmds: Record<string, string> = {}, vars: Record<string, string> = {}): Host => ({
  os,
  run: async argv => cmds[argv.join(' ')], // unknown command or unset key: undefined, as a non-zero exit
  env: { LC_ALL: vars.LC_ALL, LC_TIME: vars.LC_TIME, LANG: vars.LANG },
})
const REG = 'reg query HKCU\\Control Panel\\International'

test('format: Windows reads regional settings', async () => {
  const out = '    LocaleName    REG_SZ    en-GB\r\n    sShortTime    REG_SZ    HH:mm\r\n'
  expect(await detectFormat(host('Windows_NT', { [REG]: out }))).toEqual({ locale: 'en-GB', hour12: false, hour2: true })
})

test('format: Windows with no answer from reg falls back to the environment', async () => {
  expect(await detectFormat(host('Windows_NT', {}, { LANG: 'en_GB.UTF-8' }))).toEqual({ locale: 'en-GB', hour12: undefined })
})

test('format: macOS reads AppleLocale and the 24-hour switch', async () => {
  const mac = host('Darwin', {
    'defaults read -g AppleLocale': 'en_GB@rg=plzzzz',
    'defaults read -g AppleICUForce24HourTime': '1',
  })
  expect(await detectFormat(mac)).toEqual({ locale: 'en-GB', hour12: false })
})

test('format: macOS 12-hour switch', async () => {
  const mac = host('Darwin', { 'defaults read -g AppleLocale': 'en_GB', 'defaults read -g AppleICUForce12HourTime': '1' })
  expect(await detectFormat(mac)).toEqual({ locale: 'en-GB', hour12: true })
})

test('format: macOS falls back to LANG when defaults has nothing', async () => {
  expect(await detectFormat(host('Darwin', {}, { LANG: 'en_GB.UTF-8' }))).toEqual({ locale: 'en-GB', hour12: undefined })
})

test('format: Linux reads LC_TIME before LANG', async () => {
  const linux = host('Linux', {}, { LC_TIME: 'en_GB.UTF-8', LANG: 'en_US.UTF-8' })
  expect(await detectFormat(linux)).toEqual({ locale: 'en-GB', hour12: undefined })
})

test('format: Linux LC_ALL wins over LC_TIME', async () => {
  const linux = host('Linux', {}, { LC_ALL: 'en_US.UTF-8', LC_TIME: 'en_GB.UTF-8' })
  expect(await detectFormat(linux)).toEqual({ locale: 'en-US', hour12: undefined })
})

test('format: Linux with LANG=C keeps the runtime default', async () => {
  expect(await detectFormat(host('Linux', {}, { LANG: 'C.UTF-8' }))).toEqual({ locale: undefined, hour12: undefined })
})

const WEEK_END = '1970-01-04T12:00:00Z' // the clock below starts at 0

test('the pane shows limits and context on every surface', async ($, on) => {
  on('command.register', () => ({ value: { command: 'usage-monitor' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  let clock = 0
  on('clock.now', () => ({ value: (clock += 1000) })) // each read is 1s later
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { window: 200000, tokens: 50000, percent: 25 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 42, resetsAt: '2099-01-01T00:00:00Z' },
        { kind: 'seven_day', percentUsed: 7, resetsAt: WEEK_END },
      ],
      cost: { usd: 1.5 },
    },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // Weekly was 4% before this session; the inflated days an earlier version stored are not shown.
  mock.store(on, { 'weekly-2': { last: { pct: 4, resetsAt: WEEK_END }, byDay: {} }, weekly: { '1970-01-01': 90 } })
  on('clock.every', () => ({ value: undefined }) as never)
  on('agent.list', () => ({ value: [] }))
  let isOpen = true
  const pane = { id: 'usage-monitor', title: 'Usage', isShown: true, isFocused: false, isPlaced: true }
  on('ui.panes', () => ({ value: isOpen ? [pane] : [] }))
  on('ui.close', () => {
    isOpen = false
    return { value: undefined }
  })

  on('turn.step', async function* (_, e) {
    yield { kind: 'text', index: 0, text: 'hi' } as never
    const usage = { model: e.model, input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 90, cache_creation_input_tokens: 0 }
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage } as never
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for await (const _ of $.turn.step({ turnId: 't', index: 0, model: 'claude-opus-5-5', messageCount: 1 })) void _
  for await (const _ of $.turn.step({ turnId: 't', index: 1, model: 'claude-haiku-5-5', messageCount: 1, agentId: 'a' })) void _

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const text = async (match: RegExp) => (await ui.find({ type: 'Text', text: match }))?.text
    expect(await text(/^5-hour/)).toBe('5-hour limit')
    expect(await text(/^Weekly · /)).toBe('Weekly · all models')
    expect(await text(/^42%/)).toBe(surface === 'terminal' ? '42% used' : '42%')
    expect(await text(/^Resets/)).toMatch(/^Resets /)
    expect(await text(/of 200k$/)).toBe('50k of 200k')
    expect(await text(/^25% full/)).toBe('25% full')
    expect(await text(/API prices/)).toBe('About $1.50 at API prices')
    expect(await text(/^Cache hit/)).toBe('Cache hit 90.0%')
    expect(await text(/^opus-5-5$/)).toBe('opus-5-5')
    expect(await text(/^1 req/)).toBe('1 req · 50%')
    expect(await text(/^Last 7 days/)).toBe('Last 7 days')
    expect(await text(/^Today$/)).toBe('Today')
    // weekly went 4% -> 7% today; the 4% from before is on no day
    expect(await text(/^Before tracking/)).toBe('Before tracking: 4% this week, day unknown')
    // opus + haiku, 100 each
    if (surface === 'terminal') expect(await text(/200 out/)).toBe('██████░░░░ 3% · 200 out')
    else expect(await text(/^3%$/)).toBe('3%')
    const drawings = await ui.findAll({ type: 'Svg' })
    expect(drawings.length > 0).toBe(surface !== 'terminal')
    await ui.unmount()
  }

  // Details open and close, and hold the long figures.
  const full = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await full.find({ type: 'Text', text: /^Input: / })).toBeUndefined()
  await full.press({ key: 'details' })
  expect((await full.find({ type: 'Text', text: /^Input: / }))?.text).toBe('Input: cache read 90 · written 0 · uncached 10')
  expect((await full.find({ type: 'Text', text: /^opus-5-5: in/ }))?.text).toContain('in 100 · out 100 · cache 90.0%')
  await full.press({ key: 'details' })
  expect(await full.find({ type: 'Text', text: /^Input: / })).toBeUndefined()
  await full.unmount()

  const band = (surface: 'terminal' | 'desktop', isWorking: boolean, bodyColumns: number) =>
    $.ui.mount({
      plugin: 'usage-monitor',
      surface,
      component: 'AbovePrompt',
      props: { hasSurvey: false, isCollapsed: false, isWorking, maxRows: 4, bodyColumns },
    } as never)
  const textOf = async (surface: 'terminal' | 'desktop', isWorking: boolean, bodyColumns: number) => {
    const ui = await band(surface, isWorking, bodyColumns)
    const text = (await ui.find({ key: 'capsule' }))?.text ?? ''
    await ui.unmount()
    return text
  }
  const wide = await textOf('terminal', false, 140)
  expect(wide).toContain('○ idle')
  // 100 output tokens over the whole request (2-3 clock reads of 1s), not over the visible tail.
  const tps = Number(/(\d+) t\/s/.exec(wide)?.[1])
  expect(tps >= 25 && tps <= 50).toBe(true)
  expect(wide).toContain('first 1.0s')
  expect(wide).toContain('◑ 5h 42%')
  expect(wide).toMatch(/◔ 7d 7% │ ↻ 3d 1[12]h/)
  expect(wide).toContain('◔ ctx 25%')
  expect(await textOf('terminal', true, 140)).toMatch(/[◐◓◑◒] 1 active/)
  // Less room: the least needed goes first, and what is left fits.
  const narrow = await textOf('terminal', false, 60)
  expect(narrow).toContain('5h 42%')
  expect(narrow).toContain('ctx 25%')
  expect(narrow.includes('first')).toBe(false)
  expect([...narrow].length <= 60).toBe(true)
  const desk = await textOf('desktop', false, 140)
  expect(desk).toContain('5h 42%')

  const live = await band('desktop', true, 140)
  expect((await live.find({ type: 'Svg' }))?.props).toMatchObject({ alt: 'Working' })
  // A drawing in a framed button comes out far too tall for the bar: it has to be plain, and no taller than a line.
  const bar = JSON.stringify(await live.drawn())
  expect(/"height":1\b[^[]*"children":\[\{"type":"Button"/.test(bar)).toBe(true) // and in a slot of one line
  const button = bar.match(/\{"type":"Button".*/)?.[0] ?? ''
  expect(button).toContain('"label":"Usage"')
  expect(button).toContain('"plain":true')
  expect(Number(/"height":(\d+)/.exec(button)?.[1]) <= 24).toBe(true)
  await live.press({ key: 'usage' })
  expect(isOpen).toBe(false)
  await live.unmount()

  for (const [surface, text] of [['desktop', '5h 42% used'], ['terminal', '5h ███░░░░░ 42% used']] as const) {
    const mini = await $.ui.mount({ ...PANE, surface, props: { ...PANE.props, placement: 'widget' } })
    expect((await mini.find({ type: 'Text', text: /^5h/ }))?.text).toBe(text)
    await mini.unmount()
  }
})

test('drawings: the same figures give the same drawing, and motion only where one changed', () => {
  expect(ringSvg(20, 42, 'green', 96, 55)).toBe(ringSvg(20, 42, 'green', 96, 55))
  expect(ringSvg(20, 42, 'green', 96)).toContain('@keyframes')
  expect(ringSvg(42, 42, 'green', 96).includes('@keyframes')).toBe(false)
  expect(barSvg(10, 10, 'blue', 8).includes('@keyframes')).toBe(false)
  expect(dotSvg(false).includes('@keyframes')).toBe(false)
  // Whatever moves is still for a person who asked for reduced motion.
  for (const moving of [ringSvg(1, 2, 'red', 16), barSvg(1, 2, 'red', 8, 90), sparkSvg([1, 2]) ?? '', dotSvg(true)]) {
    expect(moving).toContain('prefers-reduced-motion')
  }
  expect(ringSvg(0, 250, 'red', 96)).toBe(ringSvg(0, 100, 'red', 96)) // a spend limit can pass 100
  expect(ringSvg(0, 0, 'green', 96).includes('class="f"')).toBe(false) // no dot for an empty ring
  expect(sparkSvg([70])).toBeUndefined()
  expect(sparkText([10, 80])).toBe('▁█')
  const parts = [{ cols: 10, rank: 0 }, { cols: 10, rank: 2 }, { cols: 10, rank: 1 }]
  expect(fit(parts, 36, 3)).toEqual(parts)
  expect(fit(parts, 35, 3).map(p => p.rank)).toEqual([0, 1])
  expect(fit(parts, 1, 3).map(p => p.rank)).toEqual([0]) // the first need stays, whatever the room
})

test('even pace: how much of the window has gone', () => {
  const now = Date.parse('2026-01-05T12:00:00Z')
  expect(evenPace({ kind: 'five_hour', percentUsed: 1, resetsAt: '2026-01-05T14:30:00Z' }, now)).toBe(50)
  expect(evenPace({ kind: 'five_hour', percentUsed: 1, resetsAt: '2026-01-05T11:00:00Z' }, now)).toBeUndefined() // over
  expect(evenPace({ kind: 'spend_limit', percentUsed: 1, resetsAt: '2026-01-05T14:30:00Z' }, now)).toBeUndefined()
})

test('subagents are followed while they run and a moment after', () => {
  const a = { id: 'a', description: 'Find callers', type: 'Explore', status: 'running', model: 'claude-haiku-5-5', startTime: 1000, tokenCount: 20_000, contextWindowSize: 200_000 }
  const one = follow([], [a], 5000)
  expect(one).toMatchObject([{ task: 'Find callers', state: 'running', pct: 10, from: 0, seenAt: 5000 }])
  const two = follow(one, [{ ...a, tokenCount: 60_000 }], 10_000)
  expect(two).toMatchObject([{ pct: 30, from: 10 }])
  expect(follow(two, [{ ...a, tokenCount: 60_000 }], 15_000)).toMatchObject([{ pct: 30, from: 10 }]) // unchanged: same bar
  const ended = follow(two, [{ ...a, status: 'completed', tokenCount: 60_000 }], 15_000)
  expect(ended).toMatchObject([{ state: 'done', seenAt: 15_000 }])
  const later = follow(ended, [{ ...a, status: 'completed' }], 30_000)
  expect(later).toMatchObject([{ state: 'done', seenAt: 15_000 }])
  expect(follow(later, [{ ...a, status: 'completed' }], 35_000)).toEqual([])
  expect(follow([], [{ ...a, status: 'completed' }], 5000)).toEqual([]) // ended before we looked
  expect(follow(one, [{ ...a, status: 'failed' }], 6000)).toMatchObject([{ state: 'failed' }])
  expect([elapsed(9000), elapsed(95_000), elapsed(3_720_000)]).toEqual(['9s', '1m 35s', '1h 2m'])
})

test('versions: read strictly, compared by number', () => {
  expect(versionIn('{"version":"0.10.2"}')).toBe('0.10.2')
  for (const bad of ['404: Not Found', '{}', 'null', '{"version":2}', '{"version":"1.0.0; rm -rf"}']) {
    expect(versionIn(bad)).toBeUndefined()
  }
  expect([isNewer('0.10.0', '0.9.9'), isNewer('0.1.2', '0.1.2'), isNewer('0.1.1', '0.1.2')]).toEqual([true, false, false])
})

// Several sessions on one $.store: one plugin instance stands in for them, each session.start storing
// the reading that session holds. `rival` runs once, between a read and its write, as another session.
const sessions = (on: On, stored: Record<string, unknown>) => {
  const db = new Map(Object.entries(stored).map(([key, value]) => [key, { value, version: 1 }]))
  const clock = mock.clock(on, { now: new Date(2026, 0, 5, 12).getTime() })
  const world = {
    clock,
    limits: [] as { kind: string; percentUsed: number; resetsAt?: string }[],
    rival: undefined as (() => void) | undefined,
    isLocked: false,
    context: { window: 200000, tokens: 1, percent: 1 },
    compactAt: undefined as number | undefined,
    agents: [] as unknown[],
    surfaces: ['desktop'] as string[],
    fetched: [] as string[],
    published: '0.0.1' as string | undefined, // undefined: offline
    ran: [] as string[],
    updatePrints: undefined as string | undefined, // undefined: there is no `claude` to run
    get: (key: string) => db.get(key)?.value,
    put: (key: string, value: unknown) => void db.set(key, { value, version: (db.get(key)?.version ?? 0) + 1 }),
  }
  on('command.register', () => ({ value: { command: 'usage-monitor' } }))
  on('ui.status', () => ({ value: undefined }))
  on('agent.list', () => ({ value: world.agents }) as never)
  on('fs.read', () => ({ value: '{"version":"0.2.0"}' }) as never)
  on('http.fetch', (_, e) => {
    world.fetched.push(e.url)
    if (!world.published) return { deny: 'offline' }
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ version: world.published }) } } as never
  })
  on('process.run', (_, e) => {
    if (e.argv[0] !== 'claude' || world.updatePrints === undefined) return { deny: 'no such program' }
    world.ran.push(e.argv.join(' '))
    return { value: { exitCode: 0, stdout: world.updatePrints, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: world.surfaces }) as never)
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.usage', (_, e) => {
    const breakdown = e.breakdown && world.compactAt ? { rawMaxTokens: world.compactAt, autoCompactThreshold: world.compactAt - 33_000 } : undefined
    return { value: { startedAt: 0, context: { ...world.context, breakdown }, rateLimits: world.limits } } as never
  })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('store.get', (_, e) => {
    const { value, version } = db.get(e.key) ?? { value: undefined, version: 0 }
    const rival = world.rival
    world.rival = undefined
    rival?.()
    return e.isVersioned ? { value, version } : { value }
  })
  on('store.set', (_, e) => {
    if (world.isLocked) return { deny: 'locked' }
    const version = db.get(e.key)?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    world.put(e.key, e.value)
    return { value: { isSet: true, version: version + 1 } }
  })
  on('turn.step', async function* (_, e) {
    yield { kind: 'text', index: 0, text: 'hi' } as never
    const usage = { model: e.model, input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 90, cache_creation_input_tokens: 0 }
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage } as never
  })
  return world
}
const START = { cwd: '/', surface: null, isInteractive: false } as const // as the desktop app starts one
const END = { reason: 'prompt_input_exit', sessionId: 's', resume: { id: 's' } } as never
const R1 = '2026-01-09T07:00:00Z'
const R2 = '2026-01-16T07:00:00Z'
const week = (percentUsed: number, resetsAt?: string) => [{ kind: 'seven_day', percentUsed, resetsAt }]

test('an idle session does not make the active one count a rise again', async ($, on) => {
  const world = sessions(on, { 'weekly-2': { last: { pct: 5, resetsAt: R1 }, byDay: {} } })
  for (let i = 0; i < 20; i++) {
    for (const limits of [week(7, R1), week(5, R1), week(5)]) {
      world.limits = limits
      await $.session.start(START)
    }
  }
  expect(world.get('weekly-2')).toEqual({ last: { pct: 7, resetsAt: R1 }, byDay: { '2026-01-05': 2 } })
})

test('a session still on last week\'s window does not recount the new one', async ($, on) => {
  const world = sessions(on, { 'weekly-2': { last: { pct: 60, resetsAt: R1 }, byDay: {} } })
  for (let i = 0; i < 5; i++) {
    for (const limits of [week(2, R2), week(60, R1)]) {
      world.limits = limits
      await $.session.start(START)
    }
  }
  expect(world.get('weekly-2')).toEqual({ last: { pct: 2, resetsAt: R2 }, byDay: { '2026-01-05': 2 } })
})

test('two sessions seeing the same rise at once count it once', async ($, on) => {
  const world = sessions(on, { 'weekly-2': { last: { pct: 5, resetsAt: R1 }, byDay: {} } })
  world.limits = week(7, R1)
  world.rival = () => world.put('weekly-2', { last: { pct: 7, resetsAt: R1 }, byDay: { '2026-01-05': 2 } })
  await $.session.start(START)
  expect(world.get('weekly-2')).toEqual({ last: { pct: 7, resetsAt: R1 }, byDay: { '2026-01-05': 2 } })
})

const step = async ($: Parameters<TestBody>[0]) => {
  for await (const _ of $.turn.step({ turnId: 't', index: 0, model: 'claude-opus-5-5', messageCount: 1 })) void _
}
const one = { requests: 1, input: 10, output: 100, cacheRead: 90, cacheWrite: 0 }

test('session end saves the tokens, keeping what another session wrote meanwhile', async ($, on) => {
  const world = sessions(on, {})
  await step($)
  world.rival = () => world.put('days', { '2026-01-05': { 'claude-opus-5-5': one, 'claude-haiku-5-5': one } })
  await $.session.end(END)
  expect(world.get('days')).toEqual({
    '2026-01-05': {
      'claude-opus-5-5': { requests: 2, input: 20, output: 200, cacheRead: 180, cacheWrite: 0 },
      'claude-haiku-5-5': one,
    },
  })
})

test('tokens that could not be saved are saved by the next flush', async ($, on) => {
  const world = sessions(on, {})
  await step($)
  world.isLocked = true
  await $.session.end(END)
  expect(world.get('days')).toBeUndefined()
  world.isLocked = false
  await $.session.end(END)
  expect(world.get('days')).toEqual({ '2026-01-05': { 'claude-opus-5-5': one } })
})

test('context fills the auto-compact window, not the model one', async ($, on) => {
  const world = sessions(on, {})
  world.context = { window: 1_000_000, tokens: 116_000, percent: 12 }
  world.compactAt = 400_000
  await $.session.start(START)
  const texts = async () => {
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const found = [await pane.find({ type: 'Text', text: / of \S+k$| of \S+M$/ }), await pane.find({ type: 'Text', text: /% full/ })]
    await pane.unmount()
    return found.map(t => t?.text)
  }
  expect(await texts()).toEqual(['116k of 400k', '29% full · compacts at 367k'])
  // The compact window is turned off mid-session: the next reply's measurement picks that up.
  world.compactAt = 1_000_000
  await $.session.measure({ context: world.context, rateLimits: [], changed: ['context'] })
  expect(await texts()).toEqual(['116k of 1M', '12% full · compacts at 967k'])
  // No breakdown to read: the model's window, as before.
  world.compactAt = undefined
  await $.session.measure({ context: world.context, rateLimits: [], changed: ['context'] })
  expect(await texts()).toEqual(['116k of 1M', '12% full'])
})

test('the 15 s refresh redraws the very same gauges, and a change moves only what changed', async ($, on) => {
  const world = sessions(on, {})
  world.limits = [{ kind: 'five_hour', percentUsed: 42, resetsAt: '2099-01-01T00:00:00Z' }, ...week(10, '2099-01-01T00:00:00Z')]
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const drawings = async () => (await ui.findAll({ type: 'Svg' })).map(x => (x.props as { source: string }).source)
  const first = await drawings()
  await world.clock.advance(15_000)
  expect(await drawings()).toEqual(first)
  world.limits = [{ kind: 'five_hour', percentUsed: 50, resetsAt: '2099-01-01T00:00:00Z' }, ...week(10, '2099-01-01T00:00:00Z')]
  await world.clock.advance(15_000)
  const third = await drawings()
  expect(third.length).toBe(first.length)
  expect(third.filter((x, i) => x !== first[i]).length).toBe(1)
  await ui.unmount()
})

test('running subagents show in the pane and count in the capsule', async ($, on) => {
  const world = sessions(on, {})
  await $.session.start(START)
  world.agents = [
    { id: 'a', description: 'Find the callers', type: 'Explore', status: 'running', taskStatus: 'running', model: 'claude-haiku-5-5', startTime: world.clock.now() - 33_000, tokenCount: 41_000, contextWindowSize: 200_000, cost: { usd: 0.12 } },
  ]
  await world.clock.advance(5_000)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const text = async (match: RegExp) => (await ui.find({ type: 'Text', text: match }))?.text
    expect(await text(/running$/)).toBe('1 running')
    expect(await text(/^Find/)).toBe('Find the callers')
    expect(await text(/^38s/)).toBe('38s')
    expect(await text(/^Explore/)).toBe('Explore, haiku-5-5')
    expect(await text(/^41k/)).toBe('41k tokens · $0.12')
    await ui.unmount()
    for (const [isWorking, count] of [[true, '1 active · 1 sub'], [false, 'idle · 1 sub']] as const) {
      const props = { hasSurvey: false, isCollapsed: false, isWorking, maxRows: 4, bodyColumns: 140 }
      const band = await $.ui.mount({ plugin: 'usage-monitor', surface, component: 'AbovePrompt', props } as never)
      expect((await band.find({ key: 'capsule' }))?.text).toContain(count)
      if (surface === 'desktop') expect((await band.find({ type: 'Svg' }))?.props).toMatchObject({ alt: 'Working' })
      await band.unmount()
    }
  }
  world.agents = [{ ...(world.agents[0] as object), status: 'completed', taskStatus: 'completed' }]
  await world.clock.advance(5_000)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^Done$/ }))?.text).toBe('Done')
  await world.clock.advance(20_000)
  expect(await ui.find({ type: 'Text', text: /^Subagents$/ })).toBeUndefined()
  await ui.unmount()
})

test('update notice: asked once a day for all sessions, and the button updates', async ($, on) => {
  const world = sessions(on, {})
  world.published = '0.3.0'
  world.updatePrints = 'updated from 0.2.0 to 0.3.0'
  await $.session.start(START)
  await world.clock.settle()
  await $.session.start(START) // another session, the same day
  await world.clock.settle()
  expect(world.fetched).toEqual(['https://raw.githubusercontent.com/knot2006/claude-usage-monitor/main/.claude-plugin/plugin.json'])
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const text = async (match: RegExp) => (await ui.find({ type: 'Text', text: match }))?.text
  expect(await text(/is available/)).toBe('Version 0.3.0 is available')
  expect(await text(/^You have/)).toBe('You have 0.2.0')
  await ui.press({ key: 'update' })
  expect(world.ran).toEqual(['claude plugin marketplace update claude-usage-monitor', 'claude plugin update usage-monitor@claude-usage-monitor'])
  expect(await text(/^Updated/)).toBe('Updated to 0.3.0')
  expect(await ui.find({ key: 'update' })).toBeUndefined()
  await ui.unmount()
  world.put('release', { at: world.clock.now() - 86400e3, latest: '0.3.0' }) // the last look was a day ago
  await $.session.start(START)
  await world.clock.settle()
  expect(world.fetched.length).toBe(2)
})

test('update notice: where the button cannot update, the commands are shown', async ($, on) => {
  const world = sessions(on, {})
  world.published = '0.3.0'
  await $.session.start(START)
  await world.clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'update' })
  expect((await ui.find({ type: 'Text', text: /^claude plugin update/ }))?.text).toBe('claude plugin update usage-monitor@claude-usage-monitor')
  await ui.unmount()
})

test('update notice: nothing newer, no notice; switched off, no request', async ($, on) => {
  const world = sessions(on, {})
  await $.session.start(START)
  await world.clock.settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ key: 'update' })).toBeUndefined()
  await ui.press({ key: 'details' })
  expect((await ui.find({ type: 'Text', text: /^Plugin version/ }))?.text).toBe('Plugin version 0.2.0')
  await ui.unmount()
  expect(world.fetched.length).toBe(1)
})

test('update notice: off', { options: { checkForUpdates: false } }, async ($, on) => {
  const world = sessions(on, { release: { at: 0, latest: '9.9.9' } })
  await $.session.start(START)
  await world.clock.settle()
  expect(world.fetched).toEqual([])
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ key: 'update' })).toBeUndefined()
  await ui.press({ key: 'details' })
  expect((await ui.find({ type: 'Text', text: /^Plugin version/ }))?.text).toBe('Plugin version 0.2.0')
  await ui.unmount()
})

test('update notice: a failed look is tried again after an hour, and a -p run does not look', async ($, on) => {
  const world = sessions(on, {})
  world.published = undefined
  world.surfaces = []
  await $.session.start(START)
  await world.clock.settle()
  expect(world.fetched.length).toBe(0)
  world.surfaces = ['desktop'] // the app joins after the start
  await $.session.attach({ clientId: 'c', surface: 'desktop' } as never)
  await world.clock.settle()
  await $.session.start(START)
  await world.clock.settle()
  expect(world.fetched.length).toBe(1)
  world.published = '0.3.0'
  await world.clock.advance(3600e3)
  expect(world.fetched.length).toBe(2)
  expect(world.get('release')).toMatchObject({ latest: '0.3.0' })
})
