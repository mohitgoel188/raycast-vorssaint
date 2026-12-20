# Phase 2 — a `vorssaint://` action URL scheme upstream

Phase 1 drives Vorssaint by typing the global shortcuts it registers. That works
today, but it has limits a real automation entry point removes:

| Phase 1 limit | Why | With a URL scheme |
|---|---|---|
| Actions need a shortcut assigned *and* switched on | Most Vorssaint shortcuts ship off; 24 window actions ship unassigned | `open vorssaint://run/screenOCR` works with no shortcut at all |
| Changing a switch restarts Vorssaint | It reads preferences at launch and ignores outside writes | No preference change needed |
| Scratchpad is read-only | Vorssaint holds the document in memory and autosaves over outside edits | `vorssaint://scratchpad/append?text=…` goes through the app |
| A focus delay is needed | Raycast must hand focus back before the keystroke lands | URL handling doesn't depend on key focus (window actions still target the front window) |
| Synthetic keys can clash with keyboard remappers (Karabiner) | They pass through the HID pipeline | No keys involved |

## Where it plugs in (Vorssaint source, commit a22446a)

- `Sources/Vorssaint/App/AppDelegate.swift` — `application(_:open:)` currently
  hands every URL to `FinderNewFileService.handleOpenURLs`. Route URLs whose
  scheme is `vorssaint` to a new `URLActionRouter` and leave the rest alone.
- `Resources/Info.plist` — add `vorssaint` to `CFBundleURLSchemes` next to
  `vorssaint-new-file`.
- `Sources/Vorssaint/Core/GlobalShortcut.swift` — `GlobalShortcutRole` is
  already the catalogue of shortcut-driven actions. Give each role a
  `perform()` that calls the same closure its hotkey handler calls (e.g.
  `HotkeyManager.onActivate` for keep awake), so the hotkey and the URL share
  one code path.
- `Sources/Vorssaint/Services/WindowLayout/WindowLayoutSupport.swift` —
  `WindowLayoutAction` maps the same way: `vorssaint://window/leftHalf`.

## Proposed routes

```
vorssaint://run/<GlobalShortcutRole>          e.g. run/screenOCR, run/keepAwake
vorssaint://window/<WindowLayoutAction>       e.g. window/leftThird
vorssaint://keep-awake?state=on|off|toggle&minutes=60
vorssaint://scratchpad/append?pad=<name>&text=<text>
```

Rules worth proposing with it, so the maintainer can accept it:

1. A route runs only when its feature is installed (`AppFeature.isAvailable`)
   — the same check the hotkey path makes. A shortcut switch being off does
   **not** block a URL; that switch is about the key combination.
2. Off by default behind a Settings toggle ("Allow other apps to run actions"),
   because any local process can open a URL.
3. Nothing destructive by URL in the first version (no Quit All, no Cleaner).

## Extension changes once it ships

`src/lib/actions.ts#fire` switches from `keystrokeScript` to
`open("vorssaint://run/<id>")` when `installedVersion()` is at least the first
release with the scheme, falling back to keystrokes for older versions.
`ResolvedAction.status` then only needs "feature installed", and the
"Needs Setup" section and the restart-to-enable flow go away.
