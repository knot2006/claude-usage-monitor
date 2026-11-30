import { expect, test } from 'claude-code/testing'

import type { Host } from './register'
import {
  bar,
  burn,
  cacheColor,
  colorFor,
  dayKey,
  detectFormat,
  hit,
  niceCeil,
  paceArrow,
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
  // 5h window half gone (resets in 2.5h): 50% used is on track; 58% ahead; 75% far ahead; 40% behind; 20% far behind
  const half = new Date(t0 + 2.5 * 3600e3).toISOString()
  expect(paceArrow(50, half, 'five_hour', t0)?.arrow).toBe('→')
  expect(paceArrow(58, half, 'five_hour', t0)?.arrow).toBe('↑')
  expect(paceArrow(75, half, 'five_hour', t0)?.arrow).toBe('⇈')
  expect(paceArrow(40, half, 'five_hour', t0)?.arrow).toBe('↓')
  expect(paceArrow(20, half, 'five_hour', t0)?.arrow).toBe('⇊')
  expect(paceArrow(20, half, 'spend_limit', t0)).toBeUndefined()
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
  expect(weeklyStep(undefined, 7, 'r1')).toBe(0) // first sighting: no baseline, count nothing
  expect(weeklyStep({ pct: 4, resetsAt: 'r1' }, 7.5, 'r1')).toBe(3.5)
  expect(weeklyStep({ pct: 7, resetsAt: 'r1' }, 6, 'r1')).toBe(0) // never negative
  expect(weeklyStep({ pct: 60, resetsAt: 'r1' }, 2, 'r2')).toBe(2) // new window: all of it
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
        { kind: 'seven_day', percentUsed: 7 },
      ],
      cost: { usd: 1.5 },
    },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const saved: Record<string, unknown> = { weeklyLast: { pct: 4 } } // weekly was 4% before this session
  on('store.get', (_, e) => ({ value: saved[e.key] }))
  on('store.set', (_, e) => ((saved[e.key] = e.value), { value: undefined }))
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
  await band.press({ key: 'usage' })
  expect(isOpen).toBe(false)
  await band.unmount()

  const widget = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, placement: 'widget' } })
  expect((await widget.find({ type: 'Text', text: /^5h/ }))?.text).toBe('5h ███░░░░░ 42% used')
  await widget.unmount()
})
