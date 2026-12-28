# Paneldesk

[Türkçe](README.tr.md)

> Unofficial project. Not affiliated with or endorsed by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic.

All your Claude Code sessions in one window, each with its state: a virtual office where every session is a pixel desk cat.

![Paneldesk](docs/screenshot.png)

## Requirements

- [Claude Code](https://claude.com/claude-code), installed and signed in (developed with 2.1.358)
- Node.js 24
- macOS (tested on Apple Silicon). Windows support is experimental: the terminal view is untested there. Linux is not supported.

## Install from source

```
git clone https://github.com/hhyalcin/paneldesk.git
cd paneldesk
npm ci
npx install-electron
npm start
```

`npm test` runs the unit tests. `npm run dist` packages the app into `release/`. There are no prebuilt downloads yet.

## Features

- **Office view:** working sessions sit at desks, sessions waiting for you stand at your desk, idle ones rest in the lounge. Click a cat to open its terminal.
- **Status bubbles:** what Claude is doing or asking.
- **New pair:** an "Idea" session that plans and a "Build" session that implements. Both use your quota.
- **Outside sessions:** attach to `claude --bg` sessions, or move a session from another terminal here.
- **Plain terminal** in any project folder.
- **Appearance:** themes, fonts, cursor and project colors.
- **Shortcuts:** `Cmd J` opens the longest-waiting session, `Cmd B` collapses the sidebar, `Cmd +/-/0` change text size (on Windows: `Ctrl Shift J`, `Ctrl Shift B`, `Ctrl +/-/0`).

The interface is Turkish when the system language is Turkish, otherwise English.

## Privacy and security

- The app window makes no internet requests and there is no telemetry. Claude Code itself talks to Anthropic as usual.
- Bubbles come from hooks added per session with `--settings`; your settings files are not changed. They post to a random port on `127.0.0.1`, with a separate key per session that is never written to disk.
- Bubbles do not read command text, file contents or full paths from tool input. Lines Claude writes itself are shown, so anything in them is visible on screen.
- The session list (folders and titles) is stored locally in the app's data folder.

## License

[MIT](LICENSE). Third-party notices: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
