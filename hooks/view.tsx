// What the capsule and the pane look like, from plain data: nothing here calls the engine.
// `ui.Svg` is there on every surface but the terminal, which gets text gauges in its place.
import type { Elements, RenderChildren } from 'claude-code'

import type { DayStat, Glide, Limit, ModelStat, Release, Speed, Teammate, Usage } from '../types'
import { barSvg, BUTTON, BUTTON_SVG, dayHeight, daySvg, dotSvg, fit, ringSvg, sparkSvg, sparkText } from './draw'
import {
  bar,
  burn,
  cacheColor,
  clockTime,
  colorFor,
  hitPct,
  k,
  NAMES,
  resetsLabel,
  ring,
  SHORT,
  shortModel,
  speedColor,
  ttftColor,
  until,
  used,
  WINDOW_MS,
} from './format'
import { elapsed } from './team'
import { UPDATE_COMMANDS } from './update'

type Table = Elements['desktop']
export type Ui = Pick<Table, 'Box' | 'Text' | 'Button'> & { Svg?: Table['Svg'] }
type Tokens = { input: number; cacheRead: number; cacheWrite: number }

const short = (n: number) => k(n).replace('.0', '')
const STILL: Glide = { from: 0, to: 0, opened: 0 }
// Percent of a limit's window that has gone by: where the fill would be at an even pace.
export const evenPace = (l: Limit, now: number) => {
  const len = WINDOW_MS[l.kind]
  if (!len || !l.resetsAt) return undefined
  const gone = Math.round((1 - (Date.parse(l.resetsAt) - now) / len) * 100)
  return gone >= 0 && gone <= 100 ? gone : undefined
}

export type CapsuleData = {
  now: number
  u: Usage
  s: Speed
  glides: Record<string, Glide>
  isWorking: boolean // this chat
  subs: number // running subagents
  frame: string // the terminal's spinner
  release: Release
  room: number
}
export const BUTTON_COLS = 9

// state │ speed │ first token │ context │ 5h and its reset │ 7d and its reset, as many as fit.
export const capsule = ({ Box, Text, Svg }: Ui, d: CapsuleData) => {
  const { u, s, now } = d
  type Part = { cols: number; rank: number; node: RenderChildren }
  const parts: Part[] = []
  const gauge = (id: string, label: string, pct: number, rank: number, isWarned = false) => {
    const color = colorFor(pct)
    const name = isWarned ? `⚠ ${label}` : label
    const text = `${Math.round(pct)}%`
    parts.push({
      cols: name.length + text.length + 3,
      rank,
      node: Svg ? (
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Svg
            source={ringSvg((d.glides[id] ?? STILL).from, Math.round(pct), color, 16)}
            alt={`${label} ${text}`}
            width={16}
            height={16}
          />
          <Text>
            <Text dimColor={!isWarned} color={isWarned ? color : undefined}>
              {name}{' '}
            </Text>
            <Text color={color} weight="semibold" tabular>
              {text}
            </Text>
          </Text>
        </Box>
      ) : (
        <Text>
          <Text color={color}>{ring(pct)} </Text>
          <Text dimColor={!isWarned} color={isWarned ? color : undefined}>
            {name}{' '}
          </Text>
          <Text color={color} bold>
            {text}
          </Text>
        </Text>
      ),
    })
  }

  const isLive = d.isWorking || d.subs > 0
  const state = `${d.isWorking ? '1 active' : 'idle'}${d.subs ? ` · ${d.subs} sub` : ''}`
  parts.push({
    cols: state.length + 2,
    rank: 0,
    node: Svg ? (
      <Box flexDirection="row" alignItems="center" gap={1}>
        <Svg source={dotSvg(isLive)} alt={isLive ? 'Working' : 'Idle'} width={10} height={10} />
        <Text dimColor={!isLive}>{state}</Text>
      </Box>
    ) : isLive ? (
      <Text color="green" bold>
        {d.frame} {state}
      </Text>
    ) : (
      <Text dimColor>○ {state}</Text>
    ),
  })
  // Always there, "–" until a reply is timed, so the slot doesn't vanish after a reload.
  const tps = s.lastTps === undefined ? '–' : `${Math.round(s.lastTps)}`
  parts.push({
    cols: tps.length + 4,
    rank: 4,
    node: (
      <Text>
        <Text color={s.lastTps === undefined ? undefined : speedColor(s.lastTps)} weight="semibold" tabular>
          {tps}
        </Text>
        <Text dimColor> t/s</Text>
      </Text>
    ),
  })
  if (s.lastTtftMs !== undefined) {
    const t = `${(s.lastTtftMs / 1000).toFixed(1)}s`
    parts.push({
      cols: t.length + 6,
      rank: 7,
      node: (
        <Text>
          <Text dimColor>first </Text>
          <Text color={ttftColor(s.lastTtftMs)} tabular>
            {t}
          </Text>
        </Text>
      ),
    })
  }
  // usage-pulse's "⚠ Context" at 90%+: compaction is close.
  if (u.contextPercent !== undefined) gauge('context', 'ctx', u.contextPercent, 2, u.contextPercent >= 90)
  for (const l of u.limits) {
    const label = SHORT[l.kind]
    if (!label) continue
    gauge(l.kind, label, l.percentUsed, l.kind === 'five_hour' ? 0 : 3)
    if (!l.resetsAt) continue
    const left = until(l.resetsAt, now)
    parts.push({ cols: left.length + 2, rank: l.kind === 'five_hour' ? 6 : 8, node: <Text dimColor>↻ {left}</Text> })
    if (l.kind !== 'five_hour') continue // the warning is a clock time, no use for a day later in the week
    const outAt = burn(l.percentUsed, l.resetsAt, l.kind, now)?.outAt
    if (outAt) {
      const at = clockTime(outAt)
      parts.push({
        cols: at.length + 6,
        rank: 1,
        node: (
          <Text color="red" bold>
            ⚠ out {at}
          </Text>
        ),
      })
    }
  }
  if (d.release.latest && d.release.phase !== 'done') {
    parts.push({ cols: d.release.latest.length + 2, rank: 5, node: <Text color="suggestion">↑ {d.release.latest}</Text> })
  }

  const shown = fit(parts, d.room - BUTTON_COLS, Svg ? 2 : 3)
  if (Svg) {
    return (
      <Box flexDirection="row" alignItems="center" gap={2}>
        {shown.map(p => (
          <Box flexShrink={0}>{p.node}</Box>
        ))}
      </Box>
    )
  }
  return <Text>{shown.flatMap((p, i) => (i ? [<Text dimColor> │ </Text>, p.node] : [p.node])) as RenderChildren[]}</Text>
}

// Shows or hides the pane. `plain`, with the outline in the drawing: around a drawing the desktop's own
// button frame adds padding that is far too tall for the bar. VS Code and the phones show the label.
export const usageButton = ({ Button, Svg }: Ui, onPress: () => unknown) =>
  Svg ? (
    <Button key="usage" label="Usage" plain onPress={onPress}>
      <Svg source={BUTTON_SVG} alt="Usage" width={BUTTON.width} height={BUTTON.height} />
    </Button>
  ) : (
    <Button key="usage" label="Usage" onPress={onPress}>
      ▂▅▇
    </Button>
  )

// The minimized pane: one glanceable line per limit, no buttons (clicks may not reach it).
export const widget = ({ Box, Text, Svg }: Ui, u: Usage, glides: Record<string, Glide>) => (
  <Box flexDirection="column">
    {u.limits.length === 0 && <Text dimColor>Usage: waiting…</Text>}
    {u.limits.map(l => {
      const label = SHORT[l.kind] ?? l.kind
      const color = colorFor(l.percentUsed)
      return Svg ? (
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Svg
            source={ringSvg((glides[l.kind] ?? STILL).from, Math.round(l.percentUsed), color, 16)}
            alt={`${label} ${used(l.percentUsed)}`}
            width={16}
            height={16}
          />
          <Text>
            {label} {used(l.percentUsed)}
          </Text>
        </Box>
      ) : (
        <Text color={color}>
          {label} {bar(l.percentUsed, 8)} {used(l.percentUsed)}
        </Text>
      )
    })}
  </Box>
)

export type Day = { key: string; label: string; pct: number; out: number; hit?: number }
export type PaneData = {
  now: number
  columns: number
  u: Usage
  s: Speed
  glides: Record<string, Glide>
  speeds: number[]
  team: Teammate[]
  models: [string, ModelStat][]
  days: Day[]
  scale: number
  untracked: number
  week: [string, DayStat][]
  release: Release
  isDetailed: boolean
}
export type PaneActions = { toggleDetails: () => unknown; update: () => unknown }

export const pane = ({ Box, Text, Button, Svg }: Ui, d: PaneData, act: PaneActions) => {
  const { u, s, now } = d
  const wide = Math.max(10, Math.min(40, d.columns))
  const glideOf = (id: string, pct: number): Glide => {
    const g = d.glides[id]
    return g && g.to === Math.round(pct) ? g : { from: Math.round(pct), to: Math.round(pct), opened: Math.round(pct) }
  }
  const head = (title: string, side?: RenderChildren) => (
    <Box flexDirection="row" justifyContent="space-between" gap={2}>
      <Text weight="semibold">{title}</Text>
      {side}
    </Box>
  )
  const note = (children: RenderChildren) => (
    <Text dimColor size="caption">
      {children}
    </Text>
  )
  const cacheTag = (rows: Tokens[]) => {
    const p = hitPct(rows)
    return p === undefined ? <Text dimColor>–</Text> : <Text color={cacheColor(p)}>{p.toFixed(1)}%</Text>
  }
  const line = (from: number, to: number, color: string, height: number, alt: string, mark?: number) =>
    Svg ? (
      <Svg
        source={barSvg(from, to, color, height, mark)}
        alt={alt}
        height={height + (mark === undefined ? 0 : 6)}
      />
    ) : (
      <Text color={color === 'blue' ? 'suggestion' : color}>{bar(to, wide)}</Text>
    )

  const release = () => {
    const { mine, latest, phase } = d.release
    if (!latest) return null
    const [title, sub] =
      phase === 'done'
        ? [`Updated to ${latest}`, 'Restart Claude Code to use it']
        : phase === 'running'
          ? [`Updating to ${latest}…`, 'This takes a few seconds']
          : phase === 'failed'
            ? ["Couldn't update from here", 'Run these in a terminal, then restart Claude Code:']
            : [`Version ${latest} is available`, `You have ${mine}`]
    return (
      <Box flexDirection="column" borderStyle="round" borderColor="suggestion" paddingX={1}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap={2}>
          <Box flexDirection="column" flexShrink={1}>
            <Text color="suggestion" weight="semibold">
              {title}
            </Text>
            {note(sub)}
          </Box>
          {phase === 'idle' && (
            <Button key="update" variant="primary" onPress={act.update}>
              Update
            </Button>
          )}
        </Box>
        {phase === 'failed' && UPDATE_COMMANDS.map(argv => <Text mono>{argv.join(' ')}</Text>)}
      </Box>
    )
  }

  const limits = () => {
    if (!u.limits.length) {
      return <Text dimColor>No limit figures yet: they arrive with the next reply (subscription plans only).</Text>
    }
    return (
      <Box flexDirection={Svg ? 'row' : 'column'} gap={1}>
        {u.limits.map(l => {
          const pct = Math.round(l.percentUsed)
          const color = colorFor(l.percentUsed)
          const name = NAMES[l.kind] ?? l.kind
          const isSoon = l.resetsAt && Date.parse(l.resetsAt) - now < 86400e3
          const resets = l.resetsAt && (isSoon ? `Resets in ${until(l.resetsAt, now)}` : resetsLabel(l.resetsAt, now))
          const outAt = l.resetsAt ? burn(l.percentUsed, l.resetsAt, l.kind, now)?.outAt : undefined
          const out = outAt ? (
            <Text color="red" size="caption">
              Runs out ~{clockTime(outAt)}
            </Text>
          ) : null
          if (!Svg) {
            return (
              <Box flexDirection="column">
                {head(name, <Text color={color}>{used(l.percentUsed)}</Text>)}
                <Text color={color}>{bar(l.percentUsed, wide)}</Text>
                {resets && note(resets)}
                {out}
              </Box>
            )
          }
          return (
            <Box flexDirection="column" alignItems="center" width={`${Math.floor(98 / u.limits.length)}%`}>
              <Box>
                <Svg
                  source={ringSvg(glideOf(l.kind, pct).opened, pct, color, 96, evenPace(l, now))}
                  alt={`${name}: ${used(l.percentUsed)}`}
                  width={96}
                  height={96}
                />
                <Box position="absolute" top={0} left={0} right={0} bottom={0} alignItems="center" justifyContent="center">
                  <Text size="heading" weight="semibold" tabular>
                    {pct}%
                  </Text>
                </Box>
              </Box>
              <Text weight="medium">{name}</Text>
              {resets && note(resets)}
              {out}
            </Box>
          )
        })}
      </Box>
    )
  }

  const context = () => {
    const pct = u.contextPercent
    const mark = u.compactAt ? Math.round((u.compactAt / u.window) * 100) : undefined
    return (
      <Box flexDirection="column">
        {head('Context', <Text dimColor>{pct === undefined ? '–' : `${short(u.contextTokens ?? 0)} of ${short(u.window)}`}</Text>)}
        {pct !== undefined &&
          line(glideOf('context', pct).opened, Math.round(pct), colorFor(pct), 8, `Context ${Math.round(pct)}% full`, mark)}
        {note(
          `${pct === undefined ? '' : `${Math.round(pct)}% full`}${pct !== undefined && u.compactAt ? ' · ' : ''}${u.compactAt ? `compacts at ${short(u.compactAt)}` : ''}`,
        )}
      </Box>
    )
  }

  const pace = () => {
    const spark = Svg ? sparkSvg(d.speeds) : undefined
    return (
      <Box flexDirection="column">
        {head(
          'Speed',
          <Text dimColor>
            {s.lastTps === undefined ? '–' : `${Math.round(s.lastTps)} t/s`}
            {s.lastTtftMs === undefined ? '' : ` · first token ${(s.lastTtftMs / 1000).toFixed(1)}s`}
          </Text>,
        )}
        {Svg && spark ? <Svg source={spark} alt={`Speed of the last ${d.speeds.length} replies`} height={44} /> : null}
        {!Svg && d.speeds.length > 1 && <Text color="suggestion">{sparkText(d.speeds.slice(-wide))}</Text>}
      </Box>
    )
  }

  const team = () => {
    if (!d.team.length) return null
    const shown = d.team.slice(-6)
    const END = { done: 'Done', failed: 'Failed', stopped: 'Stopped' }
    return (
      <Box flexDirection="column" gap={Svg ? 'sm' : 0}>
        {head('Subagents', <Text dimColor>{d.team.filter(t => t.state === 'running').length} running</Text>)}
        {shown.map(t => {
          const isLive = t.state === 'running'
          const cost = t.usd ? ` · $${t.usd.toFixed(2)}` : ''
          return (
            <Box key={`agent-${t.id}`} flexDirection="column">
              <Box flexDirection="row" justifyContent="space-between" gap={2}>
                <Box flexDirection="row" alignItems="center" gap={1} flexShrink={1}>
                  {Svg ? (
                    <Svg source={dotSvg(isLive)} alt={isLive ? 'Running' : END[t.state as keyof typeof END]} width={10} height={10} />
                  ) : (
                    <Text color={isLive ? 'green' : undefined} dimColor={!isLive}>
                      ●
                    </Text>
                  )}
                  <Text wrap="truncate-end">{t.task}</Text>
                </Box>
                <Box flexShrink={0}>
                  {t.state === 'running' ? (
                    <Text dimColor tabular>
                      {elapsed(t.seenAt - t.startedAt)}
                    </Text>
                  ) : (
                    <Text dimColor={t.state !== 'failed'} color={t.state === 'failed' ? 'red' : undefined}>
                      {END[t.state]}
                    </Text>
                  )}
                </Box>
              </Box>
              <Box flexDirection="row" justifyContent="space-between" gap={2}>
                {note(`${t.type}${t.model ? `, ${shortModel(t.model)}` : ''}`)}
                {note(`${short(t.tokens)} tokens${cost}`)}
              </Box>
              {Svg && line(t.from, t.pct, 'blue', 4, `Context ${t.pct}% full`)}
            </Box>
          )
        })}
        {d.team.length > shown.length && note(`and ${d.team.length - shown.length} more`)}
      </Box>
    )
  }

  const history = () => {
    if (!d.untracked && !d.days.some(x => x.out || x.pct)) return null
    const about = (x: Day) =>
      `${x.label}: ${x.pct}%${x.out ? ` · ${short(x.out)} out` : ''}${x.hit === undefined ? '' : ` · cache ${x.hit.toFixed(1)}%`}`
    return (
      <Box flexDirection="column">
        {head(
          'Last 7 days',
          // The day under the pointer, in the header's free side: showing it moves nothing.
          Svg ? (
            <Box flexDirection="row">
              {d.days.map((x, i) => (
                <Box display="none" hover={{ scope: `day-${i}`, display: 'flex' }}>
                  {note(about(x))}
                </Box>
              ))}
            </Box>
          ) : undefined,
        )}
        {note('Weekly limit used per day')}
        {Svg ? (
          <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" marginTop={1}>
            {d.days.map((x, i) => (
              <Box flexDirection="column" alignItems="center" width="14%" hover={{ scope: `day-${i}` }}>
                {note(x.pct ? `${x.pct}%` : '–')}
                <Svg source={daySvg(x.pct, d.scale, i === 6, i)} alt={about(x)} width={22} height={dayHeight(x.pct, d.scale)} />
                {note(x.label)}
              </Box>
            ))}
          </Box>
        ) : (
          d.days.map(x => (
            <Box flexDirection="row">
              <Box width={7}>
                <Text dimColor>{x.label}</Text>
              </Box>
              <Text>
                <Text color="green">{bar(x.pct ? Math.max(10, (x.pct / d.scale) * 100) : 0, 10)}</Text>
                <Text dimColor>
                  {' '}
                  {x.pct ? `${x.pct}%` : '–'}
                  {x.out ? ` · ${short(x.out)} out` : ''}
                </Text>
              </Text>
            </Box>
          ))
        )}
        {d.untracked > 0 && note(`Before tracking: ${d.untracked}% this week, day unknown`)}
      </Box>
    )
  }

  const byModel = () => {
    if (!d.models.length) return null
    const all = d.models.reduce((n, [, m]) => n + m.output, 0) || 1
    return (
      <Box flexDirection="column" gap={Svg ? 'xs' : 0}>
        {head('By model', note('share of output'))}
        {d.models.map(([id, m]) => {
          const share = Math.round((m.output / all) * 100)
          return (
            <Box flexDirection="column">
              <Box flexDirection="row" justifyContent="space-between" gap={2}>
                <Text>{shortModel(id)}</Text>
                {note(`${m.requests} req · ${share}%`)}
              </Box>
              {Svg && line(share, share, 'blue', 4, `${share}% of output`)}
            </Box>
          )
        })}
      </Box>
    )
  }

  const details = () => {
    const avg = s.streamMs > 0 ? `${((s.timedOut * 1000) / s.streamMs).toFixed(1)} t/s` : '–'
    return (
      <Box flexDirection="column">
        {u.limits.map(l => {
          const p = l.resetsAt ? burn(l.percentUsed, l.resetsAt, l.kind, now) : undefined
          return (
            p && note(`${SHORT[l.kind] ?? l.kind} pace ${p.perHour.toFixed(1)}%/h · ${p.outAt ? 'runs out early' : 'lasts until reset'}`)
          )
        })}
        {note(`Average speed ${avg}`)}
        {note(`Session: in ${k(s.input + s.cacheRead + s.cacheWrite)} · out ${k(s.outTokens)}`)}
        {note(`Input: cache read ${k(s.cacheRead)} · written ${k(s.cacheWrite)} · uncached ${k(s.input)}`)}
        {d.models.map(([id, m]) =>
          note([
            `${shortModel(id)}: in ${k(m.input + m.cacheRead + m.cacheWrite)} · out ${k(m.output)} · cache `,
            cacheTag([m]),
            ` · ${m.streamMs > 0 ? `${((m.timedOut * 1000) / m.streamMs).toFixed(0)} t/s` : '–'}`,
          ]),
        )}
        {d.week.length > 0 && <Text weight="medium">This week</Text>}
        {d.week.map(([id, m]) =>
          note([
            `${shortModel(id)}: ${m.requests} req · in ${k(m.input + m.cacheRead + m.cacheWrite)} · out ${k(m.output)} · cache `,
            cacheTag([m]),
          ]),
        )}
        {d.release.mine && note(`Plugin version ${d.release.mine}`)}
      </Box>
    )
  }

  return (
    <Box flexDirection="column" gap={1}>
      {release()}
      {limits()}
      {context()}
      {pace()}
      {team()}
      {history()}
      {byModel()}
      <Box flexDirection="row" justifyContent="space-between" gap={2}>
        {/* One decimal: a long chat re-reads nearly all of it from cache, and rounding said 100%. */}
        <Text>
          <Text dimColor>Cache hit </Text>
          {cacheTag([s])}
        </Text>
        {u.usd !== undefined && <Text dimColor>About ${u.usd.toFixed(2)} at API prices</Text>}
      </Box>
      {d.isDetailed && details()}
      <Button key="details" onPress={act.toggleDetails}>
        {d.isDetailed ? 'Hide details' : 'Details'}
      </Button>
    </Box>
  )
}
