<p align="center">
  <img src="assets/social-preview.png" alt="context-bar: a context window usage bar for Claude Code, with token warnings at 120k and 150k and a one-click /compact prompt" width="840">
</p>

<p align="center">
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-d97757?style=flat-square">
  <img alt="Version 0.2.0" src="https://img.shields.io/badge/version-0.2.0-3a3833?style=flat-square">
  <img alt="Works in desktop and terminal" src="https://img.shields.io/badge/works%20in-desktop%20%7C%20terminal-3a3833?style=flat-square">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-3a3833?style=flat-square"></a>
</p>

# context-bar

**See how full your Claude Code context window is, before it fills up.**

context-bar is a Claude Code plugin (a mod for the desktop app and the terminal) that adds a thin context usage bar above the prompt. It shows live token usage against your context window, warns you when the context grows past a threshold, and has a Compact button that writes a focused `/compact` prompt for you.

<img width="568" height="115" alt="context-bar in Claude Code: progress bar with token count and Compact button above the prompt" src="https://github.com/user-attachments/assets/df6fe8eb-3e12-474c-83c8-7b23afbc4a5f" />

## Features

- **Live token counter.** The bar shows tokens used / context window size, so you always know how close you are to the context limit.
- **Threshold warnings.** The bar changes color as the context grows:

  ![below 120k: grey](https://img.shields.io/badge/below%20120k-ok-8a877d?style=flat-square)
  ![from 120k: yellow](https://img.shields.io/badge/from%20120k-getting%20full-e3b341?style=flat-square)
  ![from 150k: red](https://img.shields.io/badge/from%20150k-compact%20soon-e5534b?style=flat-square)

- **Auto-compact aware.** The bar scale is `CLAUDE_CODE_AUTO_COMPACT_WINDOW` if set, otherwise the model's context window.
- **One-click `/compact` prompt.** The Compact button asks Haiku to draft a one-line `Keep: ...; Drop: ...` focus, then fills the prompt with `/compact <focus>`. You review it and send it. If Haiku fails, you get a plain `/compact`.
- **Minimal data to Haiku.** Haiku gets no tools, no MCP and no history, only a clipped excerpt of recent messages.
- **Stays out of the way.** A chevron toggles two states, and the choice persists across sessions:
  - Collapsed: a 4px bar only, for less visual clutter.
  - Expanded: the progress bar with tokens / window, plus the Compact button.

## Install

Type at the prompt of a terminal session:

```
/plugin install context-bar --marketplace Kapoff/context-bar
```

Then press `y` to add the marketplace and pick a scope.

## Settings

Open Settings > Plugins > Context bar in the desktop app. Empty text and number fields use the default.

| Setting | Default | What it does |
| --- | --- | --- |
| Inject text into compaction | on | Appends the text below to every compaction: the Compact button, `/compact`, auto-compaction and other plugins. |
| Injected text | an ultracave reminder | The text appended to the compact prompt. |
| Auto-compact after review or passing tests | off | After a finished review or a passing test run, compacts once the turn ends, with the same focus drafting as the Compact button. |
| Auto-compaction model | `claude-haiku-5-5` | Model that drafts the focus for auto-compaction. |
| Yellow / Red / DEFCON level | 120000 / 150000 / 200000 | Token counts at which the bar changes level. |
| Show the bar in every chat | on | Off: the bar shows only in sessions where you ran `/context-bar`. |

Two commands override a setting for the current session only:

- `/context-bar` shows or hides the bar.
- `/context-bar-auto` turns auto-compaction on or off.

## Install from a folder

```
claude plugin marketplace add <path-to-this-folder>
claude plugin install context-bar@context-bar
```

Run `/reload-plugins` after editing the folder.

## FAQ

**Does the Compact button send my conversation anywhere?**
It sends a clipped excerpt of recent messages to Haiku through Claude Code, with no tools, no MCP and no history. Nothing is sent until you press the button, and nothing runs until you send the drafted prompt.



## License

[MIT](LICENSE)
