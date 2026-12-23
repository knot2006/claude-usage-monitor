// The pane's and capsule's drawings as SVG text, for the surfaces that have `Svg` (all but the terminal).
//
// Each one plays from the value it showed before to the value now, once, as it is first drawn. All it
// depends on is its arguments, so a redraw with nothing new gives the very same text and the surface has
// nothing to play again: the 15 s refresh must not restart anything. The plain markup is the finished
// drawing, which is also what a person who asked for reduced motion gets.
//
// Colors are fixed mid tones that read on light and dark alike: a drawing can't see the app's theme.
const HEX: Record<string, string> = { green: '#3fa566', yellow: '#d6952a', red: '#e0524d', blue: '#4a8fe0', gray: '#8a8a8a' }
const TRACK = 'rgba(128,128,128,.25)'
const EASE = 'cubic-bezier(.2,.8,.2,1)'
const clamp = (n: number) => Math.min(100, Math.max(0, n))
const r2 = (n: number) => Math.round(n * 100) / 100

const svg = (w: number, h: number, box: string, css: string, body: string, stretch = false) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box}"${stretch ? ' preserveAspectRatio="none"' : ''}>` +
  (css ? `<style>${css}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>` : '') +
  `${body}</svg>`

// A ring filled to `to` percent. `mark`: where the fill would be at an even pace (percent of the window gone).
export const ringSvg = (from: number, to: number, color: string, size: number, mark?: number) => {
  const stroke = size > 40 ? 8 : 3
  const c = size / 2
  const r = c - stroke / 2 - (size > 40 ? 3 : 0) // room for the mark to stick out
  const len = 2 * Math.PI * r
  const off = (pct: number) => r2(len * (1 - clamp(pct) / 100))
  const circle = (more: string) => `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke-width="${stroke}" ${more}/>`
  const angle = ((mark ?? 0) / 100) * 2 * Math.PI - Math.PI / 2
  const at = (d: number) => `${r2(c + d * Math.cos(angle))},${r2(c + d * Math.sin(angle))}`
  return svg(
    size,
    size,
    `0 0 ${size} ${size}`,
    from === to ? '' : `.f{animation:f .9s ${EASE}}@keyframes f{from{stroke-dashoffset:${off(from)}}}`,
    circle(`stroke="${TRACK}"`) +
      (to > 0
        ? circle(
            `class="f" stroke="${HEX[color]}" stroke-linecap="${size > 40 ? 'round' : 'butt'}" stroke-dasharray="${r2(len)}" stroke-dashoffset="${off(to)}" transform="rotate(-90 ${c} ${c})"`,
          )
        : '') +
      (mark === undefined
        ? ''
        : `<path d="M${at(r - stroke / 2 - 2)}L${at(r + stroke / 2 + 2)}" stroke="${HEX.gray}" stroke-width="2"/>`),
  )
}

// A bar as wide as its slot. `mark`: a tick across it, in percent (where auto-compact runs).
export const barSvg = (from: number, to: number, color: string, height: number, mark?: number) => {
  const y = mark === undefined ? 0 : 3
  const rect = (more: string) => `<rect y="${y}" height="${height}" rx="${height / 2.6}" ry="${height / 2}" ${more}/>`
  const w = (pct: number) => r2(clamp(pct) * 10)
  return svg(
    1000,
    height + 2 * y,
    `0 0 1000 ${height + 2 * y}`,
    from === to ? '' : `.f{animation:f .9s ${EASE}}@keyframes f{from{width:${w(from)}px}}`,
    rect(`width="1000" fill="${TRACK}"`) +
      (to > 0 ? rect(`class="f" width="${w(to)}" fill="${HEX[color]}"`) : '') +
      (mark === undefined ? '' : `<rect x="${w(mark) - 3}" width="6" height="${height + 6}" fill="${HEX.gray}"/>`),
    true,
  )
}

// Speeds of the last replies, oldest first; a new one slides in from the right.
export const sparkSvg = (values: number[]) => {
  if (values.length < 2) return undefined
  const top = Math.max(...values) * 1.1 || 1
  const step = 1000 / (values.length - 1)
  const line = values.map((v, i) => `${r2(i * step)},${r2(42 - (v / top) * 40)}`).join(' ')
  return svg(
    1000,
    44,
    '0 0 1000 44',
    `.f{animation:f .7s ${EASE}}@keyframes f{from{transform:translateX(${r2(step)}px)}}`,
    `<g class="f"><polygon points="0,44 ${line} 1000,44" fill="${HEX.blue}" fill-opacity=".14"/>` +
      `<polyline points="${line}" fill="none" stroke="${HEX.blue}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></g>`,
    true,
  )
}

// One day of the 7-day chart, as tall as its figure (`dayHeight`), growing from the bottom; later days start a little after earlier ones.
export const dayHeight = (pct: number, scale: number) => (pct > 0 ? Math.max(3, Math.round(Math.min(1, pct / scale) * 52)) : 2)
export const daySvg = (pct: number, scale: number, isToday: boolean, index: number) => {
  const h = dayHeight(pct, scale)
  return svg(
    22,
    h,
    `0 0 22 ${h}`,
    `.f{transform-origin:0 ${h}px;animation:f .6s ${EASE} ${index * 50}ms backwards}@keyframes f{from{transform:scaleY(0)}}`,
    `<rect class="f" width="22" height="${h}" rx="${Math.min(3, h / 2)}" fill="${isToday ? HEX.blue : pct > 0 ? HEX.gray : TRACK}"/>`,
  )
}

// The state dot: beats while something runs, still otherwise.
export const dotSvg = (isLive: boolean) =>
  svg(
    10,
    10,
    '0 0 10 10',
    isLive ? '.f{transform-origin:5px 5px;animation:f 1.2s ease-in-out infinite}@keyframes f{50%{transform:scale(.55)}}' : '',
    `<circle class="f" cx="5" cy="5" r="4" fill="${isLive ? HEX.green : HEX.gray}"/>`,
  )

// The Usage button whole, outline and all: three bars, the last in the accent color.
export const BUTTON = { width: 36, height: 22 }
export const BUTTON_SVG = svg(
  BUTTON.width,
  BUTTON.height,
  `0 0 ${BUTTON.width} ${BUTTON.height}`,
  '',
  `<rect x=".5" y=".5" width="35" height="21" rx="6" fill="${TRACK}" fill-opacity=".4" stroke="${HEX.gray}" stroke-opacity=".55"/>` +
    `<rect x="11.5" y="11" width="3" height="6" rx="1" fill="${HEX.gray}"/><rect x="16.5" y="8" width="3" height="9" rx="1" fill="${HEX.gray}"/>` +
    `<rect x="21.5" y="5" width="3" height="12" rx="1" fill="${HEX.blue}"/>`,
)

// The terminal's speed line, in block characters.
export const sparkText = (values: number[]) => {
  const top = Math.max(...values, 1)
  return values.map(v => '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor((v / top) * 7.99))]).join('')
}

// Which capsule parts fit in `room` cells: the highest rank goes first, rank 0 always stays.
export const fit = <T extends { cols: number; rank: number }>(parts: T[], room: number, gap: number): T[] => {
  const kept = [...parts]
  const width = () => kept.reduce((n, p) => n + p.cols, 0) + gap * Math.max(0, kept.length - 1)
  while (width() > room) {
    const rank = Math.max(...kept.map(p => p.rank))
    if (rank <= 0) break
    kept.splice(kept.map(p => p.rank).lastIndexOf(rank), 1)
  }
  return kept
}
