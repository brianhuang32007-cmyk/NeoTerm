<p align="center">
  <img src="assets/icon.png" width="128" alt="NeoTerm icon">
</p>

<h1 align="center">NeoTerm</h1>

<p align="center"><b>Tired of ugly terminals? Use this.</b></p>

<p align="center">
  A terminal for macOS with a glowing neon window, glassy tabs and a clean prompt.<br>
  It's still the shell you already use, inside a window you'll want to look at.
</p>

<p align="center">
  <img src="assets/screenshot.png" alt="NeoTerm: a rounded dark window with a purple-to-cyan glowing edge, a glass tab labelled neoterm, and a zsh prompt reading brian@berkeley ~/neoterm main %">
</p>

## What you get

- **A window that glows.** NeoTerm's window is rounded with a purple-to-cyan neon edge, and its dark background is lit softly from the corners. The glow fades when the window isn't in focus. In full screen you get just the terminal.
- **A prompt you can read.** It shows `you@host`, the folder and the git branch, and the `%` turns red when a command fails. NeoTerm only replaces the stock zsh prompt; if you've set up your own, it leaves that alone.
- **16 themes.** Neon is the default. The others are Lantern, Daybreak, Moss, Rosewood, Graphite, Phosphor, Tokyo Night, Catppuccin Mocha, Dracula, Nord, Gruvbox Dark, One Dark, Solarized Dark and Light, and GitHub Light. Point at a theme to try it on, or build your own from any of them. The glow and tabs pick up the theme's colors.
- **Tabs and split panes.** You can drag tabs to reorder them, or pull one out of the row into its own window, running programs, history and split panes included. You can also rename them and give them colors. You can split panes right or down, zoom into one pane, and type into every pane at once.
- **It knows what your shell is doing.** Each command gets a green or red mark for its result, and you can jump between commands. Tabs are titled after the folder or the running program, and NeoTerm notifies you when a long command finishes.
- **Ask Claude about your files.** The search button, or <kbd>⌘⇧A</kbd>, opens a chat about the folder you're in, answered by your [Claude Code](https://claude.com/claude-code) CLI. It can read and search the folder but not run commands or change anything, and follow-up questions keep the conversation going.
- **Tab settings.** The icon on each tab opens its settings: a name, notes on what the tab is for, and a GitHub repo that a plain `git push` in that tab goes to.
- **Command palette and search.** <kbd>⌘⇧P</kbd> finds any action or theme, and <kbd>⌘F</kbd> searches the scrollback.
- **Good type.** Commit Mono, JetBrains Mono and IBM Plex Mono are bundled, and any font you've installed works too. Text renders on the GPU.

## Install

You'll need macOS, [Node.js](https://nodejs.org) 20 or newer and git.

```bash
git clone https://github.com/brianhuang32007-cmyk/NeoTerm.git
cd NeoTerm
npm install
npm run dist
```

That builds `dist/mac-arm64/NeoTerm.app` and a `.dmg` installer. Drag the app into **Applications**. To run it straight from the source instead:

```bash
npm start
```

> The build is signed only for your own Mac, not by Apple. An app you built yourself opens normally. If you copy it to another Mac and macOS refuses to open it, right-click the app and choose **Open**.

## Shortcuts

| | |
|---|---|
| New tab / window | <kbd>⌘T</kbd> / <kbd>⌘N</kbd> |
| Split right / down | <kbd>⌘D</kbd> / <kbd>⌘⇧D</kbd> |
| Zoom the current pane | <kbd>⌘⇧↩</kbd> |
| Move between panes | <kbd>⌘⌥</kbd> + arrow keys |
| Close pane / tab | <kbd>⌘W</kbd> / <kbd>⌘⌥W</kbd> |
| Go to tab 1–9 | <kbd>⌘1</kbd> … <kbd>⌘9</kbd> (hold <kbd>⌘</kbd> to see the numbers) |
| Ask Claude about this folder | <kbd>⌘⇧A</kbd> |
| Command palette | <kbd>⌘⇧P</kbd> |
| Change theme | <kbd>⌘⇧T</kbd> |
| Find | <kbd>⌘F</kbd> |
| Jump to previous / next command | <kbd>⌘↑</kbd> / <kbd>⌘↓</kbd> |
| Clear | <kbd>⌘K</kbd> |
| Text size | <kbd>⌘=</kbd> / <kbd>⌘-</kbd> / <kbd>⌘0</kbd> |
| Settings | <kbd>⌘,</kbd> |

You can change any of these in **Settings → Shortcuts**.

## Make it yours

Open **Settings** (<kbd>⌘,</kbd>) to change:

- the theme, and colors of your own
- the font, its size, the line height and the cursor style
- the glowing edge, which you can turn off for a plain window
- see-through windows and padding
- your shell and its start folder

Settings are saved to `~/.config/neoterm/config.json`, and changes you make to that file by hand show up right away.

## Develop

NeoTerm is an [Electron](https://www.electronjs.org) app, built with [xterm.js](https://xtermjs.org) and [node-pty](https://github.com/microsoft/node-pty).

```
src/main/       window, menus, settings file, shell processes, zsh integration
src/renderer/   tabs, panes, palette, settings panel, styles
src/shared/     themes and default settings
scripts/        smoke test and icon generator
```

| | |
|---|---|
| `npm start` | run from source |
| `npm test` | start the real app in a hidden window and drive it end to end |
| `npm run icon` | redraw `assets/icon.png` |
| `npm run dist` | build the `.app` and `.dmg` |

## License

[MIT](LICENSE). Use it, change it, share it.
