# Vorssaint for Raycast

Run [Vorssaint](https://github.com/vorssaint/vorssaint-utils)'s tools from Raycast.

> **Requires Vorssaint.** This is an add-on: it drives the Vorssaint menu bar app (free, macOS 14+,
> Apple silicon) and follows its Features hub. Install Vorssaint first: `brew install --cask vorssaint`.
>
> This is a community extension. It is not made or endorsed by Vorssaint. Raycast shows
only the actions your installed Vorssaint features offer.

Vorssaint has no automation API yet, so this extension reads Vorssaint's preferences to learn
which features are installed and which shortcuts are live. It then types the shortcut Vorssaint
listens for. Phase 2 switches to `vorssaint://run/<id>` links, which need no shortcuts. It depends on
Vorssaint [PR #3807](https://github.com/vorssaint/vorssaint-utils/pull/3807) shipping in a release
and on the Command Bar being installed, and turns on by itself when both are true. Details and
status: [docs/PHASE2-URL-SCHEME.md](docs/PHASE2-URL-SCHEME.md).

## Commands

| Command | What it does |
|---|---|
| Search Vorssaint Actions | Every action of your installed features, grouped. Actions still needing setup in Vorssaint sit in their own section |
| Vorssaint Window Layout | The same list, filtered to window layouts |
| Manage Vorssaint Features | Install or uninstall a Vorssaint feature (Vorssaint restarts) |
| Search Scratchpad | Search, copy or paste Scratchpad pads (read-only) |
| Uninstall Application | Pick an app to see it with all its leftovers; ↵ uninstalls everything listed, ⌘↵ keeps or includes an item. While the app runs, ↵ on the warning force-quits it (⌘↵ quits normally). Finder Trash, so Put Back works |
| Cleaner | Caches, logs, developer junk and 30+ day-old screenshots; Vorssaint's policy decides what starts checked |
| App Updates | Homebrew, App Store (with `mas`) and Sparkle feeds of apps neither manages |
| Homebrew | Search, install, upgrade and uninstall formulae and casks |
| Port Manager | TCP listeners; stop or force-quit them when Kill Process is installed |
| Quick Toggles | Dark mode, hidden files, desktop icons, mic mute, empty Trash, eject, lock, display off, screen saver |
| Quit Apps | Quit one app, all, or all but one (Finder, Raycast and Vorssaint are kept) |
| System Monitor | Live CPU, memory, disk, battery and top processes, per installed monitor feature |
| Run Vorssaint Action | Runs an action by id. Every list item's *Create Quicklink* points here |
| Capture Screen, Copy Text from Screen, Toggle Keep Awake, … | 18 single-purpose commands you can give their own Raycast hotkey or alias |

Each action has one of three states:

- **ready**: Vorssaint has the shortcut registered. *Run* fires it.
- **shortcut off**: the feature is installed but a switch keeps the shortcut off. *Turn on
  Shortcut* flips the switch and restarts Vorssaint, because Vorssaint only reads its settings
  at launch.
- **unassigned**: no key combination is set. Assign one in Vorssaint.

Actions of uninstalled features never appear. A dedicated command for one offers to install the
feature.

Vorssaint's panel-only features (Uninstaller, Cleaner, App Updates, Homebrew, Port Manager, Quick
Toggles, Quit Apps, System Monitor) have no shortcut to type, so they are rebuilt natively in Raycast.
Each one follows the same rule: it works only while its feature is installed in Vorssaint, and
otherwise offers to install it. Keep-awake timers and set-volume and set-brightness values arrive
with phase 2's links. Per-app volume needs Vorssaint's own audio taps and has no link row yet.

Toggle Keep Awake reports whether keep-awake ended up on or off. It reads Vorssaint's power
assertion (`pmset -g assertions`) to find out.

## Setup

```sh
npm install
npm run dev        # imports the extension into Raycast; Ctrl-C when it says ready
```

On the first run, Raycast asks to control **System Events**. That access is how the shortcut
reaches Vorssaint.

If window actions hit the wrong window, raise **Focus Delay** in the extension preferences. It is
how long the extension waits after Raycast closes before typing.

## When Vorssaint updates

The action catalog (shortcut roles, preference keys, defaults and gates) is generated from
Vorssaint's Swift source, not hand-copied:

```sh
npm run catalog                   # shallow-clones the repo into .cache/
npm run catalog -- ../vorssaint-utils   # or use a local checkout
npm test                          # includes a full parse of the cloned source
```

The action list shows a warning when the installed Vorssaint version differs from the one the
catalog was built from.

## Permissions

| Raycast asks for | Used by |
|---|---|
| Automation → System Events | Typing Vorssaint's shortcuts, Lock Screen, listing running apps |
| Automation → Finder | Moving items to the Trash (Uninstall, Cleaner), Empty Trash, Eject |
| Full Disk Access (optional) | Letting Uninstall search protected Library folders; without it they are listed as "Not Searched" |

Nothing leaves your Mac apart from App Updates, which fetches the update feeds that installed apps
publish in their Info.plist (`SUFeedURL`, HTTPS only).

## Development

```sh
npm test           # vitest, pure logic only (no Raycast runtime needed)
npm run coverage   # 80 % thresholds on src/lib + the catalog parser
npm run lint
npm run build
```

Layout:

- `scripts/`: the catalog generator and its Swift parsers.
- `src/lib/`: pure logic (`shortcut`, `resolve`, `presentation`, `scratchpad`), plus the
  side-effect modules `system` and `actions`.
- `src/`: one file per Raycast command.
