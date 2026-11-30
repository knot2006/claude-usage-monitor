import { expect, test } from 'claude-code/testing'

import { bar, burn, dayKey, hit, niceCeil, resetsLabel, until, used, weeklyStep } from './register'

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
  expect([niceCeil(7600), niceCeil(200), niceCeil(1000), niceCeil(0)]).toEqual([10000, 200, 1000, 1])
  expect(hit([{ input: 10, cacheRead: 90, cacheWrite: 0 }])).toBe('90.0%')
  expect(hit([])).toBeUndefined()
  expect(weeklyStep(undefined, 7, 'r1')).toBe(0) // first sighting: no baseline, count nothing
  expect(weeklyStep({ pct: 4, resetsAt: 'r1' }, 7.5, 'r1')).toBe(3.5)
  expect(weeklyStep({ pct: 7, resetsAt: 'r1' }, 6, 'r1')).toBe(0) // never negative
  expect(weeklyStep({ pct: 60, resetsAt: 'r1' }, 2, 'r2')).toBe(2) // new window: all of it
  expect(dayKey(new Date(2026, 0, 5, 23, 59).getTime())).toBe('2026-01-05')
  const noon = new Date(2026, 0, 5, 12, 0).getTime()
  expect(resetsLabel(new Date(2026, 0, 5, 12, 50).toISOString(), noon)).toMatch(/^Resets at 12:50/)
  expect(resetsLabel(new Date(2026, 0, 9, 7, 0).toISOString(), noon)).toMatch(/^Resets \S+ 7:00/)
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
  const capsule = (await band.find({ type: 'Button' }))?.text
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
  const tps = Number(/│ (\d+) t\/s │ 1\.0s/.exec(capsule ?? '')?.[1])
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
  expect((await busy.find({ type: 'Button' }))?.text).toContain('● 1 active')
  await busy.unmount()
  await band.press({ key: 'usage' })
  expect(isOpen).toBe(false)
  await band.unmount()

  const widget = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, placement: 'widget' } })
  expect((await widget.find({ type: 'Text', text: /^5h/ }))?.text).toBe('5h ███░░░░░ 42% used')
  await widget.unmount()
})
