// The update notice: which version is out, asked of GitHub at most once a day for all sessions together.
export const LATEST_URL =
  'https://raw.githubusercontent.com/knot2006/claude-usage-monitor/main/.claude-plugin/plugin.json'
export const DAY_MS = 86400e3
export const UPDATE_COMMANDS = [
  ['claude', 'plugin', 'marketplace', 'update', 'claude-usage-monitor'],
  ['claude', 'plugin', 'update', 'usage-monitor@claude-usage-monitor'],
] as const

// The version a plugin.json names, or undefined. Only plain x.y.z: the text comes off the network and is shown.
export const versionIn = (text: string): string | undefined => {
  try {
    const v = (JSON.parse(text) as { version?: unknown } | null)?.version
    return typeof v === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v) ? v : undefined
  } catch {
    return undefined
  }
}
export const isNewer = (a: string, b: string) => {
  const [x, y] = [a, b].map(v => v.split('.').map(Number)) as [number[], number[]]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}
