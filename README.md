# usage-monitor

A Claude Code mod that shows your plan usage and session stats.

<img width="993" height="160" alt="image" src="https://github.com/user-attachments/assets/6bad1422-2201-4b06-9ae8-a56634c50e77" />


- **Capsule above the prompt**: working/idle, last reply's tokens/sec and time to first token, context fill, 5-hour and weekly limit used with a reset countdown. Click it to show or hide the pane.
- **Usage pane** (starts as a small widget in the desktop app): limits laid out like Claude's "Plan usage limits" popover, context window, speed, a per-model breakdown (requests, tokens, cache hit, speed; subagents included) and session tokens with cache read/write split and an API-price cost estimate.
- `/usage-monitor` shows or hides the pane.
- **Pace**: average burn rate of each limit window so far; the capsule warns `⚠ out 3:40 PM` when you'd run out before the reset.
- **Last 7 days**: a bar per day of how much of the weekly limit was used that day (each rise of the 7-day figure counts toward the day it was seen), with that day's output tokens and cache hit, plus per-model totals for the week; kept across sessions (30 days stored).
- **Active count**: `● N active` counts this chat while it works plus running subagents.
- **Context fill** is measured against the size Claude Code auto-compacts at (e.g. 400k), not the model's full window (1M), when the two differ.
- Refreshes every 15 s on its own, on top of updating after each reply and request.

**Color coding** follows the default theme of [usage-pulse](https://github.com/NoobyGains/usage-pulse) (the scheme only; no code from it): usage, limits and context are green under 50%, yellow from 50%, red from 80%, with the empty part of bars dim; cache hit is green from 70%, yellow from 40%, red below; context shows ⚠ from 90%.

Limit figures come from Claude Code itself (subscription plans only); nothing is fetched and no login or token is needed. Speed is output tokens over the whole request, so it includes the wait for the first token. Session figures count from the start of the session; the 7-day history is kept by the mod across sessions.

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
