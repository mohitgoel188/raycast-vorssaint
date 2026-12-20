# Phase 2: `vorssaint://` links

**Status: on hold, waiting on upstream.** This branch (`phase2-links`) already speaks the link
interface. It switches on by itself once a Vorssaint release supports links, and until then it
changes nothing. We are not opening our own upstream PR; see "Why we wait" below.

## Dependencies

| Dependency | What it is | Status (2026-12-20) |
|---|---|---|
| **vorssaint/vorssaint-utils [#3807](https://github.com/vorssaint/vorssaint-utils/pull/3807)** | Adds `vorssaint://run/<Command Bar row id>[?v=<n>]`, which runs a Command Bar row through the same path as its shortcut | Open, labelled `ready to merge`; its last commit addressed the maintainer's review points |
| **A Vorssaint release containing #3807** | The installed app must declare the `vorssaint` scheme in `CFBundleURLTypes` | Not released; 3.4.6 has only `vorssaint-new-file` |
| **Command Bar installed** in Vorssaint's Features hub | #3807's rule: with the Command Bar uninstalled, every link beeps and runs nothing. Its window and shortcut can stay off | User setting; the extension offers to install it |
| **Row ids from Vorssaint's source** | Stable ids in `Sources/Vorssaint/Services/CommandBar/CommandBarCatalog.swift`, read by `npm run catalog` | Parsed from `main` (109 rows); recheck when #3807 merges |

Related upstream threads: [#514](https://github.com/vorssaint/vorssaint-utils/issues/514) (deep
links), [#4795](https://github.com/vorssaint/vorssaint-utils/issues/4795) (Raycast integration).
Competing link PRs: [#1393](https://github.com/vorssaint/vorssaint-utils/pull/1393) (stalled,
superseded by #3807) and [#4855](https://github.com/vorssaint/vorssaint-utils/pull/4855) (a
narrower fixed route list, unreviewed). If #4855 lands instead of #3807, the URL shape differs and
`src/lib/links.ts` needs a new mapping.

## Why we wait

- Three link PRs are already open. A fourth would compete with #3807, which the maintainer has
  marked ready, and would go against `CONTRIBUTING.md` ("search existing issues and PRs and
  discuss the direction in an issue").
- The extension does not need anything beyond #3807. Keystrokes keep working meanwhile.

## What this branch does

- **Catalog:** `scripts/catalog-parser.ts#parseLinkRows` reads every Command Bar row id with the
  feature check that gates it (`if AppFeature.x.isAvailable` and, inside feature loops,
  `if feature == .x`) and any `numericRange`. The layout template expands to one row per
  `WindowLayoutAction`; other interpolated ids are skipped.
- **Detection** (`src/lib/system.ts#vorssaintDeclaresScheme`, `src/lib/resolve.ts#linksUsable`):
  links are used only when the installed app declares the scheme **and** the Command Bar is
  installed. Otherwise everything stays on keystrokes, exactly as on `main`.
- **With links:**
  - actions whose shortcut is switched off or unassigned become ready, including the 24 window
    layouts that ship without a shortcut;
  - link-only rows appear: keep awake for 15 min to 8 h, Set Volume and Set Brightness (0–100,
    with a number prompt), dark mode, empty Trash, eject, Wi-Fi, scroll and mouse toggles;
  - Quicklinks can carry a number: `action.volume?v=40`.
- **Never offered:** power rows (sleep, restart, shut down), feedback, restart-app, open-URL,
  settings, and the context rows (`selection.*`, `answer.*`, `math.*`, `color.*`, `date.*`).
- **Safety:** row ids are validated (`linkUrl`), `v` is clamped to the row's range, and links are
  opened with `open -g`.

## When #3807 ships

1. `npm run catalog` against the release's source. Check the row count and spot-check gates.
2. `npm test`, `npm run build`.
3. Test on a Mac with the release and the Command Bar installed:
   - `action.screenOCR` and `action.layout.leftHalf` (front window);
   - `action.layout.topThird` (no shortcut assigned);
   - `action.keepAwake.60` (check `pmset -g assertions`);
   - `action.volume?v=30`;
   - with the Command Bar uninstalled, the extension must fall back to keystrokes.
4. Merge `phase2-links` into `main`, then submit the Store update.

## Known upstream issue to raise when testing

The Vorssaint **Developer** build keeps the `vorssaint` scheme. Once a release ships it, a Mac with
both apps installed sends links to whichever one LaunchServices picks. Suggest that Developer
builds register `vorssaint-dev://`.

## Still out of reach, even with #3807

- **Per-app volume** (#418) and **Dynamic Island pages and actions** such as Pomodoro: there are no
  Command Bar rows for them yet, so links cannot reach them. These need their own upstream issue
  discussion after #3807 merges.
- **Reading state back** (#580): a link is one-way. That needs a CLI or Shortcuts actions
  ([#2476](https://github.com/vorssaint/vorssaint-utils/issues/2476)).

## Pending non-code item

Permission for the Vorssaint **name and icon**: [TRADEMARKS.md](https://github.com/vorssaint/vorssaint-utils/blob/main/TRADEMARKS.md)
requires the maintainer's explicit permission. An email draft for hello@vorssaint.com was
prepared; it has not been sent.
