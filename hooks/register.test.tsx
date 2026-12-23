import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import type { On } from 'claude-code'

import type { Host } from './register'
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
  untrackedWeekly,
  usableLocale,
  used,
  weeklyStep,
} from './register'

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
    expect((await ui.find({ type: 'Text', text: /5-hour/ }))?.text).toBe('5-hour limit')
    expect((await ui.find({ type: 'Text', text: /Weekly/ }))?.text).toBe('Weekly · all models')
    expect((await ui.find({ type: 'Text', text: /^42% used/ }))?.text).toBe('42% used')
    expect((await ui.find({ type: 'Text', text: /^Resets/ }))?.text).toMatch(/^Resets .+\(in /)
    expect((await ui.find({ type: 'Text', text: /^Context/ }))?.text).toBe('Context: 25%')
    expect((await ui.find({ type: 'Text', text: /Cost/ }))?.text).toBe('Cost (API-price estimate): $1.50')
    expect((await ui.find({ type: 'Text', text: /^opus-5-5/ }))?.text).toContain('1 req')
    expect((await ui.find({ type: 'Text', text: /^haiku-5-5/ }))?.text).toContain('1 req')
    expect((await ui.find({ type: 'Text', text: /cache 90\.0%/ }))?.text).toContain('in 100 · out 100')
    await ui.unmount()
  }

  const band = await $.ui.mount({
    plugin: 'usage-monitor',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 4, bodyColumns: 80 },
  } as never)
  const capsule = (await band.find({ key: 'capsule' }))?.text
  expect(capsule).toContain('○ idle')
  const full = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await full.find({ type: 'Text', text: /^Cache hit/ }))?.text).toBe('Cache hit: 90.0%')
  expect((await full.find({ type: 'Text', text: /read 90/ }))?.text).toContain('read 90 · written 0 · uncached 10')
  expect((await full.find({ type: 'Text', text: /^Last 7 days/ }))?.text).toBe('Last 7 days')
  expect((await full.find({ type: 'Text', text: /^Today$/ }))?.text).toBe('Today')
  // opus + haiku, 100 each: 200 on a 200 scale, 180 of 200 input read from cache
  // weekly went 4% -> 7%: 3% today on a 5% bar; plus today's tokens and cache
  expect((await full.find({ type: 'Text', text: /^█+░* 3%/ }))?.text).toBe('██████░░░░ 3% · 200 out · cache 90.0%')
  expect((await full.find({ type: 'Text', text: /^Sun|^Mon|^Tue|^Wed|^Thu|^Fri|^Sat/ }))?.text).toMatch(/^\w{3}$/)
  expect((await full.find({ type: 'Text', text: /^░{10} –$/ }))?.text).toBe('░░░░░░░░░░ –')
  expect((await full.find({ type: 'Text', text: /opus-5-5: / }))?.text).toContain('opus-5-5: 1 req · in 100 · out 100')
  await full.unmount()
  // 100 output tokens over the whole request (2-3 clock reads of 1s), not over the visible tail.
  expect(capsule).toContain('⏱ 1.0s')
  const tps = Number(/⚡(\d+) t\/s/.exec(capsule ?? '')?.[1])
  expect(tps >= 25 && tps <= 50).toBe(true)
  expect(capsule).toContain('◑ 5h 42%')
  expect(capsule).toContain('◔ 7d 7%')
  expect(capsule).toContain('◔ ctx 25%')
  const busy = await $.ui.mount({
    plugin: 'usage-monitor',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 4, bodyColumns: 80 },
  } as never)
  expect((await busy.find({ key: 'capsule' }))?.text).toMatch(/[◐◓◑◒] 1 active/) // spinner frame while working
  await busy.unmount()
  expect((await band.find({ key: 'usage' }))?.text).toBe('📊 Usage →')
  await band.press({ key: 'usage' })
  expect(isOpen).toBe(false)
  await band.unmount()

  const widget = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, placement: 'widget' } })
  expect((await widget.find({ type: 'Text', text: /^5h/ }))?.text).toBe('5h ███░░░░░ 42% used')
  await widget.unmount()
})

// Several sessions on one $.store: one plugin instance stands in for them, each session.start storing
// the reading that session holds. `rival` runs once, between a read and its write, as another session.
const sessions = (on: On, stored: Record<string, unknown>) => {
  const at = new Date(2026, 0, 5, 12).getTime()
  const db = new Map(Object.entries(stored).map(([key, value]) => [key, { value, version: 1 }]))
  const world = {
    limits: [] as { kind: string; percentUsed: number; resetsAt?: string }[],
    rival: undefined as (() => void) | undefined,
    isLocked: false,
    context: { window: 200000, tokens: 1, percent: 1 },
    compactAt: undefined as number | undefined,
    get: (key: string) => db.get(key)?.value,
    put: (key: string, value: unknown) => void db.set(key, { value, version: (db.get(key)?.version ?? 0) + 1 }),
  }
  on('command.register', () => ({ value: { command: 'usage-monitor' } }))
  on('ui.status', () => ({ value: undefined }))
  on('clock.now', () => ({ value: at }))
  on('clock.every', () => ({ value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.usage', (_, e) => {
    const breakdown = e.breakdown && world.compactAt ? { rawMaxTokens: world.compactAt } : undefined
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
const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const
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
    const found = [await pane.find({ type: 'Text', text: /^Context/ }), await pane.find({ type: 'Text', text: / tokens$/ })]
    await pane.unmount()
    return found.map(t => t?.text)
  }
  expect(await texts()).toEqual(['Context: 29%', '116.0k / 400.0k tokens'])
  // The compact window is turned off mid-session: the next reply's measurement picks that up.
  world.compactAt = 1_000_000
  await $.session.measure({ context: world.context, rateLimits: [], changed: ['context'] })
  expect(await texts()).toEqual(['Context: 12%', '116.0k / 1.0M tokens'])
  // No breakdown to read: the model's window, as before.
  world.compactAt = undefined
  await $.session.measure({ context: world.context, rateLimits: [], changed: ['context'] })
  expect(await texts()).toEqual(['Context: 12%', '116.0k / 1.0M tokens'])
})
