[![Patreon](https://c5.patreon.com/external/logo/become_a_patron_button.png)](https://www.patreon.com/cw/shibisty)

# Demo Viewer

A **Chrome** and **Firefox** extension (Manifest V3) that replays game demos right in the browser — no server, no upload, no
game install. Top-down radar, 3D map, first-person view, split screen, sounds, statistics and "what could this player know"
analysis for **CS 1.6, CS:S, CS:GO and CS2**, and for the arena shooters **Quake, QuakeWorld, Quake II, Quake III / Team Arena
and Quake Live** — with teleporters, jump pads, shot tracers, projectiles and the games' own sounds. Accessibility settings
(text size, high contrast, a readable font, less motion, keyboard focus, kills read to screen readers) are offered on the first
start, followed by a short tour of the window.

Demos are read by [gdr — Game Demo Reader](https://github.com/shibisty/gdr): the `@gdrjs/*` packages from npm.

![Demo Viewer: CS 1.6 on de_nuke — first person on top, 3D x-ray map below](docs/screenshots/overview.webp)

## Screenshots

| | |
|---|---|
| ![Radar](docs/screenshots/radar.webp) | ![3D](docs/screenshots/3d.webp) |
| **Radar** — players, view cones, HP, weapons, grenades with flight paths, smoke and fire timers, kill lines | **3D** — the level in WebGL, the radar on the floor, roofs cut away above the followed player |
| ![X-ray](docs/screenshots/xray.webp) | ![Eyes](docs/screenshots/eyes.webp) |
| **X-ray** — see-through walls, players as hitbox capsules (standing / crouching / in the air) | **Eyes** — first person: what the player sees, smoke, flash white-out, crosshair, state line |
| ![Death cam](docs/screenshots/deathcam.webp) | ![Split screen](docs/screenshots/split.webp) |
| **Death cam** — after the followed player dies, the view moves to the killer | **Split screen** — up to 12 windows, each with its own view, player and minimap |
| ![Tab statistics](docs/screenshots/stats.webp) | ![Route](docs/screenshots/route.webp) |
| **Tab** — full scoreboard of any round and the "what they could know" timeline of a player | **Route (Ctrl+click)** — the fastest path to a player, a weapon or the C4: time running / walking, defused in time or not |
| ![Sounds](docs/screenshots/sound.webp) | ![Free camera](docs/screenshots/free.webp) |
| **Sounds on the map** — waves out to the hearing range, what the followed player hears and from where | **Free camera** — fly through the map with W A S D / Q E |
| ![Light theme](docs/screenshots/light.webp) | ![High contrast](docs/screenshots/contrast.webp) |
| **Light and dark themes**, the interface in 54 languages | **High contrast**, a readable font and 150 % text (Accessibility) |
| ![Quake arena](docs/screenshots/quake.webp) | ![Quake statistics](docs/screenshots/quake-stats.webp) |
| **Quake games** — teleporters with their exits, a player just out of one, shotgun tracers, rockets and nails in flight | **Quake statistics** — frags, kills by weapon, armours / mega health / quad taken, teleports, team totals |
| ![Quake Live in 3D](docs/screenshots/quake-3d.webp) | ![Accessibility](docs/screenshots/a11y.webp) |
| **Quake Live in 3D** — the level, jump pads with their arcs, the radar drawn from the level | **First start** — accessibility settings, then the tour |
| ![Tour](docs/screenshots/tour.webp) | |
| **Tour of the window** — each part highlighted and explained; ? in the top bar shows it again | |

## Features

- **Formats:** CS 1.6 / Half-Life (`HLDEMO`), CS:S and CS:GO (`HL2DEMO`, including CS:S from 2008), CS2 (`PBDEMS2`); Quake
  (`.dem`), QuakeWorld (`.mvd`; `.qwd` untested), Quake II (`.dm2`, including the 2023 re-release), Quake III / Team Arena /
  Quake Live (`.dm_68` … `.dm_91`). Archives:
  `.zip`, `.rar` (the official unrar built to WebAssembly — node-unrar-js; a series of maps opens a map picker), `.gz`, `.bz2`;
  7z is not supported. TF2 and Portal: positions only, no game layer.
- **HLTV:** on a hltv.org match page a **▶ Watch in Demo Viewer** button appears next to "GOTV Demo". It opens the viewer and
  downloads the archive: first directly with the browser's cookies; if HLTV refuses, the browser starts the download and the
  extension takes the final file address and fetches it with progress; as the last resort the file lands in Downloads and can be
  dropped into the viewer. Then the map of the series is chosen. HLTV has no public API: it works only on a click on one match and
  never crawls the site. Permissions: `downloads`, access to `*.hltv.org` (another file host is asked for when needed).
- **Radar:** players (team color, view direction, HP ring, name, bomb, blindness), the dead, kill lines, trails. Grenades: the
  flight path and the grenade itself — color, shape and letter by type (H — HE, F — flash, S — smoke, M — molotov, D — decoy); the
  smoke area (game radius) with a dashed border and a seconds-left timer, fire with a timer, HE and flash bursts. Weapons on the
  ground with names. Contrast settings: map brightness, contrast and saturation, marker size, a **High contrast** button.
  Background: the map's radar image (from the map pack, or your own from the game files — parameters of known CS:GO / CS2 maps are
  filled in and remembered per map in IndexedDB) or a "movement map" built from player positions. Maps with levels (Nuke, Train,
  Vertigo) show the level of the followed player; players on another level are faded with ▲ / ▼.
- **3D:** **Top / 3D** above the view (key V). The level is drawn with WebGL (BSP geometry for 1.6, floor and walls from the
  navigation mesh for CS2; without the map pack — tiles where players walked), the radar lies on the floor, roofs above the
  followed player are cut away and everything between the camera and them is carved out. Drag — rotate, Shift / right button —
  pan, wheel — zoom.
- **X-ray and capsules:** **X-ray** / key X — translucent walls. Players in 3D are hitbox-sized capsules (standing 72, crouching
  54 in Source and 36 in 1.6, lifted in a jump); the parts hidden by walls are drawn faded.
- **Eyes (first person):** **Eyes** / key C (Esc — leave; [ and ] — previous / next alive player; without a chosen player the one
  nearest to the view center is taken). The camera sits in the player's eyes (64 units; 46 / 30 crouched in Source / 1.6) and looks
  along the demo's yaw / pitch (interpolated) with the game's field of view (90° horizontal at 4:3, wider on wide screens). Only
  players and items in line of sight (by the map geometry) are shown; smoke is a cloud, grey inside; a flash is a white-out that
  fades; a crosshair and a state line (HP, armor, weapon, crouch / jump). Approximate: no recoil, scopes, hands or weapon models.
- **Death cam:** in Eyes, 1.5 s after the followed player dies the view moves to the killer (and on to the killer's killer).
  Seeking back or a new round returns to the player. View → "Eyes: after death, look through the killer" turns it off.
- **Free camera:** **Free** / key G (Esc — leave) — fly through walls: W A S D — forward / left / back / right (forward is where the
  camera looks, up and down included), Q / E — down / up, Shift — 3× faster, Alt — slower, drag — look, wheel — forward / back. It
  starts where the 3D view (or the player's eyes) looked from; a hint with the coordinates is shown at the bottom.
- **Split screen:** the ⊞ button — up to 12 windows in 1–4 columns. Each window (⚙ bottom left) has its own view (top / 3D / eyes /
  free), followed player, x-ray (as in View / on / off), height (share of the column, 1–6), column and order, and an optional
  **minimap** (top view in the top right corner: the level of the followed player, players, smoke, bomb, view cone). A click makes a
  window active (yellow frame): keys, view buttons and table clicks act on it, and you hear with the ears of its player. The layout
  is remembered (players by name).
- **Stance:** ▼ in the marker (crouching), ▲ and a dashed ring (in the air); the same icons in the table. Source: `m_fFlags`
  (CS:GO / CS2 / CS:S), the `gaitsequence` / `usehull` animation (1.6).
- **Flashes:** a blinded player gets a white halo (strength by duration), an arc and the seconds left; ✷ with seconds in the table
  (tooltip: by whom and how long); "X flashed Y for N s" in the events. CS:GO / CS2 — the `player_blind` event, CS:S —
  `m_flFlashDuration` (the thrower is the last flash that went off); 1.6 HLTV demos do not record blindness.
- **Route (Ctrl+click):** the first point is a player (in the table or on the radar), then players, weapons on the ground (the
  defuse kit in 1.6 too) and the C4, up to 4 points. The fastest path with heights: ladders, stairs, drops, jumps. The panel shows
  the 3D distance, the ground distance, climb and descent, the time running and walking (Shift) at the speed of the weapon in hand,
  and the legs. When the last point is a planted C4: the time to the explosion (exact when the bomb went off in that round,
  otherwise ≈ by the game timer: 1.6 — 35 s, CS:S — 45, CS:GO / CS2 — 40), the defuse time (10 s, 5 with a kit — carried or picked up
  on the way) and the verdict "in time, N s to spare / late by N s" running and walking. Source: the walk grid of the map (1.6), the
  navigation mesh (CS2) or player movement in the demo.
- **Tab — statistics:** while Tab is held, over the view: the score, the round and its time, the C4 (time to explosion / who has
  it), the round bar (winner and how: ✕ — all killed, ✹ — bomb exploded, ✂ — defused, ◷ — time ran out, ☺ — hostages, ⚑ —
  surrender; click — open that round), per team: alive and money; per player: HP / armor, money, inventory, K / D / A, +/−, HS%,
  ADR and grenade damage (when the demo has damage), enemies flashed, opening kills / deaths, multi-kill rounds, grenades thrown,
  kills and damage in the round, state (dead, blinded, crouching, in the air, C4); below — the kills of the round. A short tap on Tab
  (or 📌) pins the window, Tab / Esc closes it. Past rounds show their end, future ones are shown ahead and faded; double click —
  go to the round.
- **What a player could know (Tab → click a player):** a sidebar over the chosen round from start to end with a "now" mark: the
  future faded, the past normal, the current highlighted. Entries: saw an enemy (view cone 90° in 1.6 / CS:S and 106° in CS:GO /
  CS2, up to 3000 units, line of sight by the map geometry — BSP in 1.6, nav-mesh walls in CS2 — not through smoke and not while
  blinded; distance, side, how long, closest), an enemy behind smoke in view, radar (a teammate saw the enemy — which one), heard
  (steps, jumps, shots ×N, grenades, the C4 — distance, side, floor, muffled), blinded (by whom, how long), damage (how much, from
  whom, from where), saw a weapon on the ground / the C4, the kill feed and the bomb, their own death. Filters by kind. ⏵ (or a
  click on an entry) jumps to 0.6 s before it, follows the player and shows on the radar their view cone, a line to the source
  (solid — seen / damage / item, dashed — heard / radar / smoke) and a pulsing mark; for radar, also a line from the teammate who
  spotted it. It is an estimate with average settings: the player's real FOV, resolution, volume and attention are unknown.
- **Sound:** shots (per weapon), steps, jumps and landings, grenades, the bomb (plant, beeps, defuse, explosion), deaths and
  headshots, round-end radio. Steps are derived from movement (running ≥140 u/s on the ground, about every 80 units; walking with
  Shift and crouching are silent) and are heard up to 1100 units. With a followed player you hear what they hear: direction around
  the head (HRTF: front / back / sides), their own steps and shots close, sounds from another floor (height difference >110 units)
  muffled. Without one — from the screen center, in stereo. 🔊 and the volume are next to the speed; above 4× it is silent. CS:S 2008
  SourceTV demos have no shot events: only grenades, the bomb, deaths and rounds sound there.
- **Sounds on the map** (View → "Sounds on the map"): each sound gets an icon at the source (a flash; footprints for steps), a label
  "what · who" and a wave in the team / grenade color that reaches the hearing range in 0.45 s (shots 2600 units, steps 1100), after
  which the dashed border fades. Works on pause too (the last 1.3 s). With a followed player: a line to every sound they hear
  (dashed — through a floor, muffled), a "compass" arc around them towards the sound, unheard sounds faded, and the **Heard by …**
  panel: how long ago, what, who (or "self"), distance, direction relative to the view (ahead / behind-left …), above / below,
  muffled.
- **Quake games:**
  - **Teleporters and jump pads** from the map: a turning swirl at the entrance, the exit with the facing, an arc between them.
  - **Teleports:** a player who goes through a teleporter gets a flash and an arc for a moment, and is not slid across the map.
  - **Shot tracers and projectiles:** shotgun pellets, lightning beams, rails and machine-gun bullets; rockets, grenades, nails
    and plasma in flight with their owners.
  - **Sounds:** the sounds the game recorded in the demo (weapons, steps, pickups, teleports, doors), with the games' own samples.
  - **Score and statistics:** the team score (or the two leaders in a duel / FFA) over time; F / D / S / Eff in the table; the
    weapons, the armour and powerups each player carries.
  - **Tab:** frags, kills by weapon, armours / mega health / quad / pentagram taken (heard from the item sounds), teleports,
    team totals; a click on a player shows what they could know in their current life.
- **Accessibility** (Aa in the top bar; shown first after installing): text size 100–175 % (panels and map labels), high
  contrast (black / white, thick borders, yellow focus, brighter team colors), a readable font (Atkinson Hyperlegible / Verdana),
  reduce motion (no transitions, still teleporters), an always visible focus ring, Tab for keyboard focus (statistics then on T),
  kills announced to screen readers during playback (aria-live), and the list of keyboard shortcuts. The defaults follow the
  system (`prefers-reduced-motion`, `prefers-contrast`, `forced-colors`). The canvases have text descriptions, the event tabs are
  ARIA tabs, a focused button keeps its Space / Enter.
- **Tour** (? in the top bar, or after the first-start settings): 12 steps over the window — open, View, radar image, language and
  theme, accessibility, players, the map, the views, events, playback, statistics. → / Enter — next, ← — back, Esc — leave.
- **Map pack** (`tools/mappack`, ~34 MB): radar images, geometry and navigation of 25 CS 1.6 maps, 22 Condition Zero maps (`*_cz`),
  21 CS2 maps (incl. community Debris, Eldorado, Poseidon and Arms Race), 18 CS:S maps and CS:GO maps by build — 28 maps of CS:GO
  Legacy 1.38.8.1 and de_dust of the 2011 beta; 107 Quake, 109 Quake II and 149 Quake Live maps with their teleporters and jump
  pads; sounds (the CS2 set for CS:GO / CS2, the 1.6 set for 1.6 and CS:S, the Quake, Quake II and Quake Live sets). The level
  meshes are stored with the meshoptimizer codecs (simplified within 1 unit); the Quake radars are drawn from the level in the
  viewer. They are derived from the games' files — keep their rights in mind when publishing the extension in stores.
- **Panels:** demo info; the score and the team table at the current moment (K / D / A / HS, the full inventory — the weapon in hand
  highlighted, grenades by count, C4, defuse kit, armor / helmet, money, HP; 1.6 HLTV demos have no inventory, only the weapon in
  hand); events (kills / all / chat) with a jump on click; the timeline with rounds (color — winner, icon — how it was won), kills
  and the bomb. ○ / ◉ next to a name (in the table and the Tab window) follows the player in the active window.
- **Notifications:** errors and warnings close with ✕ and disappear by themselves (errors after 12 s, warnings after 8 s; a bar shows
  the time left, hovering pauses it).
- **Keys:** Space — play / pause, ← / → — 5 s, Shift+← / → — round, + / − — speed, F — whole map, wheel — zoom, drag — pan, click a
  player (radar or table) — follow, V — 3D, X — x-ray, C — eyes, G — free camera, [ / ] — other player, Tab (hold) or T —
  statistics, Ctrl+O — open a demo. The full list is in Accessibility → Keyboard shortcuts.
- **Languages:** the interface in 54 languages, the Chrome Web Store set: Amharic, Arabic, Bengali, Bulgarian, Catalan,
  Chinese (Simplified and Traditional), Croatian, Czech, Danish, Dutch, English (also UK and US), Estonian, Filipino, Finnish,
  French, German, Greek, Gujarati, Hebrew, Hindi, Hungarian, Indonesian, Italian, Japanese, Kannada, Korean, Latvian,
  Lithuanian, Malay, Malayalam, Marathi, Norwegian, Persian, Polish, Portuguese (Brazil and Portugal), Romanian, Russian,
  Serbian, Slovak, Slovenian, Spanish (Spain and Latin America), Swahili, Swedish, Tamil, Telugu, Thai, Turkish, Ukrainian,
  Vietnamese. The browser language is picked by default and the choice is remembered; Arabic, Persian and Hebrew turn the
  panels right to left (the map and the timeline stay left to right). Each language is loaded only when chosen. The
  translations other than English and Russian were machine-made and have not been reviewed by native speakers yet. **Themes:** light and dark (system by default).
- Parsing runs in a Web Worker with a progress bar; a 260 MB demo (CS:GO, 128 tick) takes ~20 s.
- **Performance:** time lookups are binary searches (no pass over the demo per frame); the table, the sound log and the HUD are
  rebuilt only on change; the timeline is drawn from a cached layer; the radar background with contrast settings is filtered once
  and only its visible part is drawn; sound circles off screen are skipped. Audio: at most 24 voices (quiet ones give way to loud
  ones), HRTF only for the 6 loudest. 3D: at most ~2.5 Mpx and an automatically lower WebGL resolution when frames are slower than
  ~38 fps. A lost WebGL context (driver reset, out of memory) is restored by itself, and the error shows the cause. Frame timings:
  `window.__dv.perf` (ms per part).

## Build

```sh
npm install
npm run build                     # dist/chrome, dist/firefox and zip archives
npm run dev                       # rebuild on changes
```

Chrome: `chrome://extensions` → Developer mode → **Load unpacked** → `apps/extension/dist/chrome`.
Firefox: `about:debugging` → **This Firefox** → **Load Temporary Add-on…** → `apps/extension/dist/firefox/manifest.json`.

## Checks

```sh
npm run typecheck
npm test                          # vitest: dictionaries, replay state, manifests, build
npm run test:e2e                  # Chromium with the extension: opens CS2 and CS 1.6 demos from ../../references/demo (or $GDR_SAMPLES);
                                  # the first-start settings, the tour and the keyboard (e2e/a11y.e2e.ts)
npm run lint:firefox              # web-ext lint
npm run screenshots               # README screenshots → docs/screenshots (English UI, demos from ../../references/demo or $GDR_SAMPLES)
```

e2e tests and screenshots need a Chromium that supports `--load-extension`: `npm run test:e2e:install` (Playwright) or
`CHROME_PATH` pointing at Chrome for Testing.

## Layout

```
apps/extension/
  manifests/        base + chrome / firefox (merged at build time)
  public/           _locales (en, ru), icons
  viewer.html       the viewer page (a tab)        popup.html — the "Open" button
  src/viewer/       main.ts (page), worker.ts (parsing), radar.ts (canvas and 3D), gl3d.ts (WebGL), panes.ts (split screen),
                    timeline.ts, state.ts (replay state at time t), knowledge.ts (what a player could know), nav.ts (routes),
                    sound.ts, overview.ts (radar images), archive.ts (zip / rar / gz / bz2), hltvdl.ts (HLTV downloads),
                    arena.ts / arenastats.ts (Quake: teleports, tracers, statistics), meshradar.ts (radars from the level),
                    a11y.ts / a11y-dialog.ts (accessibility), tour.ts, i18n.ts, theme.ts, format.ts, viewer.css
  src/background.ts the toolbar menu; opens the first-start settings after installing
  src/hltv.ts       the button on hltv.org match pages
  scripts/          build, dev, manifest, zip
  test/, e2e/
docs/screenshots/   README images (tools/screenshots.mjs)
tools/mappack/      the map and sound pack
```

`@gdrjs/*` come from npm (`^0.2.0`). To try unpublished gdr changes, link a local checkout for a while:
`npm install ../../npm/gdr/packages/{core,goldsrc,source1,source2,quake,quakeworld,quake2,idtech3,quake3,quakelive,all}` (do not
commit that).

## License

[MIT](LICENSE)

---

[![Patreon](https://c5.patreon.com/external/logo/become_a_patron_button.png)](https://www.patreon.com/cw/shibisty)

If this project helps you, consider supporting its development on Patreon ❤️
