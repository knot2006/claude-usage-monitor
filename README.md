# usage-monitor

A Claude Code mod that shows your plan usage and session stats, inspired by the Antigravity usage monitor.

- **Capsule above the prompt**: working/idle, last reply's tokens/sec and time to first token, context fill, 5-hour and weekly limit used with a reset countdown. Click it to show or hide the pane.
- **Usage pane** (starts as a small widget in the desktop app): limits laid out like Claude's "Plan usage limits" popover, context window, speed, a per-model breakdown (requests, tokens, cache hit, speed; subagents included) and session tokens with cache read/write split and an API-price cost estimate.
- `/usage-monitor` shows or hides the pane.

Limit figures come from Claude Code itself (subscription plans only); nothing is fetched and no login or token is needed. Speed is output tokens over the whole request, so it includes the wait for the first token. Figures count from the start of the session; there is no history across sessions.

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

This repository is private: installing needs read access on GitHub and a git credential for github.com on your machine (an SSH key, or `gh auth login` then `gh auth setup-git`).
