# usage-monitor

A Claude Code mod that shows your plan usage and session stats.

![The capsule above the prompt: status, speed, context, 5-hour and weekly limits, and the chart button](docs/capsule.png)

<img src="docs/pane.png" width="440" alt="The Usage pane: limit rings, context bar, speed line, 7-day chart and share per model">

- **Capsule above the prompt**: working/idle, last reply's tokens/sec and time to first token, context fill, 5-hour and weekly limit used, each with a reset countdown. In a narrow window the less important parts drop out first. The chart button at the far right shows or hides the pane.
- **Usage pane** (starts as a small widget in the desktop app): a ring per limit, with a mark showing how much of its window has passed; the context window, with a mark where auto-compact runs; a line of recent reply speeds; subagents; the last 7 days; share of output per model; cache hit and an API-price cost estimate. **Details** opens the long figures: burn rates, session tokens, per-model tokens, cache and speed, and the plugin's version.
- `/usage-monitor` shows or hides the pane.
- **Subagents**: what each one is doing, its type, model, running time, tokens, estimated cost and context fill. One that ends shows as done for 20 seconds.
- **Pace**: average burn rate of each limit window so far; the capsule warns `⚠ out 3:40 PM` when you'd run out before the reset.
- **Last 7 days**: how much of the weekly limit was used each day (each rise of the 7-day figure counts toward the day it was seen); in the desktop app, point at a day for its output tokens and cache hit. Kept across sessions (30 days stored).
- **Active count**: `1 active · 2 sub` is this chat working with two subagents running; `idle · 2 sub` is the subagents still going after its reply ended.
- **Animation**: gauges move from the old figure to the new one when it changes, and hold still otherwise. Your system's reduced-motion setting turns this off. The terminal has no graphics, so it gets text gauges.
- **Update notice**: a banner in the pane when a newer version is out, with an Update button that runs `claude plugin update` (restart Claude Code afterwards).
- **Context fill** is measured against the size Claude Code auto-compacts at (e.g. 400k), not the model's full window (1M), when the two differ.
- Refreshes every 15 s on its own, on top of updating after each reply and request.

**Color coding** follows the default theme of [usage-pulse](https://github.com/NoobyGains/usage-pulse) (the scheme only; no code from it): usage, limits and context are green under 50%, yellow from 50%, red from 80%, with the empty part of bars dim; cache hit is green from 70%, yellow from 40%, red below; context shows ⚠ from 90%.

Limit figures come from Claude Code itself (subscription plans only); no login or token is needed.

**Network**: one request a day for all sessions together (tried again after an hour if it fails): this repository's public `plugin.json` on GitHub, to see whether a newer version is out. It carries nothing about you or your usage, though GitHub sees your IP address as with any download. Turn off **Check for updates** in the plugin's options and nothing is fetched.

Speed is output tokens over the whole request, so it includes the wait for the first token. Session figures count from the start of the session; the 7-day history is kept by the mod across sessions.

## Install

At the prompt of a terminal session:

```
/plugin install usage-monitor --marketplace knot2006/claude-usage-monitor
```

From a shell:

```
claude plugin install usage-monitor --marketplace knot2006/claude-usage-monitor
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `knot2006/claude-usage-monitor`, then Add plugin.
