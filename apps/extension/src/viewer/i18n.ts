// Interface languages: English (the reference, bundled here) and 53 more (the Chrome Web Store locales), each in
// locales/<code>.json and loaded on demand (a separate chunk per language). Static text of the pages is marked with data-i
// (text), data-i-title, data-i-ph (placeholder), data-i-aria; dynamic text goes through t(). Missing keys fall back to
// English. Arabic, Persian and Hebrew turn the page right-to-left.

export type Dict = Record<string, string>;

/** the Chrome Web Store locales: the interface languages */
export const LANG_CODES = [
  'en', 'en_GB', 'en_US', 'ar', 'am', 'bg', 'bn', 'ca', 'cs', 'da', 'de', 'el', 'es', 'es_419', 'et', 'fa', 'fi', 'fil', 'fr', 'gu',
  'he', 'hi', 'hr', 'hu', 'id', 'it', 'ja', 'kn', 'ko', 'lt', 'lv', 'ml', 'mr', 'ms', 'nl', 'no', 'pl', 'pt_BR', 'pt_PT', 'ro', 'ru',
  'sk', 'sl', 'sr', 'sv', 'sw', 'ta', 'te', 'th', 'tr', 'uk', 'vi', 'zh_CN', 'zh_TW',
] as const;
export type Lang = (typeof LANG_CODES)[number];

/** each language by its own name */
export const LANG_NAMES: Record<Lang, string> = {
  en: 'English', en_GB: 'English (UK)', en_US: 'English (US)', ar: 'العربية', am: 'አማርኛ', bg: 'Български', bn: 'বাংলা',
  ca: 'Català', cs: 'Čeština', da: 'Dansk', de: 'Deutsch', el: 'Ελληνικά', es: 'Español', es_419: 'Español (Latinoamérica)',
  et: 'Eesti', fa: 'فارسی', fi: 'Suomi', fil: 'Filipino', fr: 'Français', gu: 'ગુજરાતી', he: 'עברית', hi: 'हिन्दी', hr: 'Hrvatski',
  hu: 'Magyar', id: 'Bahasa Indonesia', it: 'Italiano', ja: '日本語', kn: 'ಕನ್ನಡ', ko: '한국어', lt: 'Lietuvių', lv: 'Latviešu',
  ml: 'മലയാളം', mr: 'मराठी', ms: 'Bahasa Melayu', nl: 'Nederlands', no: 'Norsk', pl: 'Polski', pt_BR: 'Português (Brasil)',
  pt_PT: 'Português (Portugal)', ro: 'Română', ru: 'Русский', sk: 'Slovenčina', sl: 'Slovenščina', sr: 'Српски', sv: 'Svenska',
  sw: 'Kiswahili', ta: 'தமிழ்', te: 'తెలుగు', th: 'ไทย', tr: 'Türkçe', uk: 'Українська', vi: 'Tiếng Việt', zh_CN: '简体中文',
  zh_TW: '繁體中文',
};

/** written right to left */
export const RTL_LANGS: ReadonlySet<Lang> = new Set<Lang>(['ar', 'fa', 'he']);

const EN: Dict = {
  'app.title': 'Demo Viewer',
  'top.open': 'Open demo…', 'top.open.t': 'Open a demo: .dem, .dm2, .dm_68–.dm_91, .mvd, .qwd, or packed .zip / .gz / .bz2 (Ctrl+O)',
  'top.overview': 'Radar image…', 'top.overview.t': 'Load a radar (overview) image of the map: .png/.jpg/.webp/.bmp, optionally with the overview .txt',
  'a11y.open': 'Accessibility settings', 'a11y.open.t': 'Accessibility: text size, contrast, font, motion, keyboard',
  'a11y.title': 'Accessibility', 'a11y.intro': 'Changes apply at once and are remembered.',
  'a11y.welcome': 'Welcome to Demo Viewer', 'a11y.welcome.t': 'First, set the viewer up for you. You can change all of this later with the Aa button in the top bar. Then a short tour shows what is where.',
  'a11y.text': 'Text size', 'a11y.contrast': 'High contrast', 'a11y.contrast.t': 'Black and white panels, thick borders, yellow focus and selection; brighter team colors on the map',
  'a11y.font': 'Readable font', 'a11y.font.t': 'Atkinson Hyperlegible or Verdana in the panels and on the map',
  'a11y.motion': 'Reduce motion', 'a11y.motion.t': 'No animations or transitions, no spinning teleporters',
  'a11y.focus': 'Always show the focus', 'a11y.focus.t': 'A thick ring around the focused control, also after a mouse click',
  'a11y.tab': 'Tab moves the keyboard focus', 'a11y.tab.t': 'The statistics then open with T instead of Tab',
  'a11y.announce': 'Announce kills to screen readers', 'a11y.announce.t': 'Kills are read out as they happen during playback',
  'a11y.more': 'Sounds are also drawn on the map as waves (View → Sounds on the map); map brightness, contrast and marker size are in View.',
  'a11y.keys': 'Keyboard shortcuts', 'a11y.reset': 'Reset', 'a11y.done': 'Done', 'a11y.skip': 'Skip the tour',
  'a11y.canvas': 'Map of the demo: players, grenades and events. The players are listed in the left panel; [ and ] switch the followed player.',
  'a11y.timeline': 'Timeline: rounds and kills; ← and → move by 5 seconds',
  'keys.play': 'play / pause', 'keys.seek': '5 seconds back / forward', 'keys.round': 'previous / next round', 'keys.speed': 'faster / slower',
  'keys.stats': 'statistics (hold; a short press keeps them open)', 'keys.statsT': 'statistics, open / close', 'keys.3d': 'top / 3D view',
  'keys.xray': 'x-ray', 'keys.eyes': 'first person (eyes)', 'keys.cycle': 'previous / next player', 'keys.free': 'free camera (W A S D, Q E)',
  'keys.fit': 'fit the whole map', 'keys.esc': 'leave the eyes / free camera / statistics', 'keys.open': 'open a demo',
  'tour.back': 'Back', 'tour.next': 'Next', 'tour.finish': 'Finish', 'tour.skip': 'Skip', 'tour.count': '{n} of {total}',
  'tour.s.open': 'Open a demo', 'tour.s.open.t': 'Open a demo or an archive (.zip, .rar, .gz, .bz2) with this button, Ctrl+O, or by dropping the file on the window. Counter-Strike 1.6, Source, GO and 2, Quake, QuakeWorld, Quake II and Quake III / Live demos are read. On hltv.org a ▶ Watch in Demo Viewer button opens a match demo directly.',
  'tour.s.view': 'What the map shows', 'tour.s.view.t': 'Names, view cones, health, trails, kill lines, grenades and their timers, weapons on the ground, teleporters and shot tracers; map brightness, contrast and marker size.',
  'tour.s.radar': 'Radar image', 'tour.s.radar.t': 'Most maps come with a radar image or a 3D level. For other maps, load the radar image from your game files here.',
  'tour.s.lang': 'Language and theme', 'tour.s.lang.t': 'The interface in 54 languages; the ◐ button next to it switches the light and dark theme.',
  'tour.s.a11y': 'Accessibility', 'tour.s.a11y.t': 'Text size, high contrast, a readable font, less motion, the keyboard focus, kills read out to screen readers, and the list of keyboard shortcuts. The ? button runs this tour again.',
  'tour.s.players': 'Players', 'tour.s.players.t': 'The scoreboard: health, armour, weapons and money. Click a player to follow them; Ctrl+click two players (or a player and a weapon or the C4) for the fastest route between them.',
  'tour.s.map': 'The map', 'tour.s.map.t': 'Drag to move, wheel to zoom, click a player to follow. Sounds spread as waves to the edge of hearing. F fits the whole map.',
  'tour.s.views': 'Views', 'tour.s.views.t': 'Top or 3D (V), x-ray through walls (X), the eyes of a player (C; [ and ] switch the player), a free camera (G), and ⊞ to split the screen into up to 12 windows.',
  'tour.s.events': 'Events', 'tour.s.events.t': 'Kills, all events and the chat. Click an event to jump to that moment.',
  'tour.s.play': 'Playback', 'tour.s.play.t': 'Space plays and pauses, ← → move by 5 seconds, Shift+← → by rounds, + − change the speed. Click the timeline to jump; the round strip shows who won each round.',
  'tour.s.stats': 'Statistics', 'tour.s.stats.t': 'Hold Tab (or press T) over the map: the full scoreboard, the round history, and what any player could know at that moment — whom they saw and heard.',
  'tour.s.end': 'That is all', 'tour.s.end.t': 'Open a demo to begin. This button shows the tour again.',
  'tour.open': 'Take the tour', 'tour.open.t': 'A tour of the window', 'tour.start': 'Start the tour',
  'top.theme.t': 'Light / dark theme', 'top.lang.t': 'Interface language', 'top.info.t': 'Demo details',
  'start.head': 'Open a game demo',
  'start.text': 'Drop a demo file here or press the button. Everything is processed locally in the browser.',
  'start.formats': 'Supported: CS 1.6 / Half-Life (HLDEMO), CS:S, CS:GO and other Source games (HL2DEMO), CS2 (PBDEMS2); Quake (.dem), QuakeWorld (.mvd, .qwd), Quake II (.dm2), Quake III / Team Arena / Quake Live (.dm_68 … .dm_91). Packed demos: .zip, .rar (an HLTV series: you choose the map), .gz, .bz2.',
  'start.button': 'Choose a demo…',
  'drop': 'Drop the demo to open it',
  'progress.read': 'Reading {name}…', 'progress.unpack': 'Unpacking…', 'progress.parse': 'Parsing: {p} %', 'progress.build': 'Preparing the replay…',
  'err.title': 'Could not open the demo', 'err.format': 'This is not a known demo format (expected HLDEMO, HL2DEMO or PBDEMS2).',
  'err.generic': 'Error: {error}', 'err.archive': '7z archives cannot be opened here: extract the .dem file first (ZIP, RAR, GZ and BZ2 work).', 'err.worker': 'The parser stopped: {error}',
  'info.title': 'Demo', 'info.map': 'Map', 'info.game': 'Game', 'info.server': 'Server', 'info.client': 'Recorded by', 'info.duration': 'Duration',
  'info.ticks': 'Ticks', 'info.tickrate': 'Tick rate', 'info.protocol': 'Protocol', 'info.format': 'Format', 'info.file': 'File', 'info.build': 'Build',
  'info.rounds': 'Rounds', 'info.players': 'Players', 'info.warnings': 'Warnings', 'info.parsed': 'Parsed in {s} s',
  'teams.t': 'Terrorists', 'teams.ct': 'Counter-Terrorists', 'teams.other': 'Spectators and others', 'teams.red': 'Red', 'teams.blue': 'Blue', 'teams.players': 'Players',
  'score.f': 'F', 'score.f.t': 'Frags (the scoreboard: suicides and team kills take one off)', 'score.s': 'S', 'score.s.t': 'Suicides and team kills',
  'score.eff': 'Eff', 'score.eff.t': 'Efficiency: kills / (kills + deaths)',
  'score.k': 'K', 'score.d': 'D', 'score.a': 'A', 'score.hs': 'HS', 'score.k.t': 'Kills up to the current moment', 'score.d.t': 'Deaths', 'score.a.t': 'Assists', 'score.hs.t': 'Headshot kills',
  'score.follow.t': 'Click: follow this player on the radar; click again to stop. Ctrl+click: choose for the path between two players',
  'events.title': 'Events', 'events.kills': 'Kills', 'events.all': 'All', 'events.chat': 'Chat',
  'events.round': 'Round {n}', 'events.none': 'No events',
  'ev.planted': 'planted the bomb', 'ev.planted.site': 'planted the bomb at {site}', 'ev.defused': 'defused the bomb', 'ev.exploded': 'Bomb exploded',
  'ev.dropped': 'dropped the bomb', 'ev.pickup': 'picked up the bomb', 'ev.begin_plant': 'started planting', 'ev.begin_defuse': 'started defusing',
  'ev.connect': 'connected', 'ev.disconnect': 'disconnected', 'ev.team': 'joined {team}',
  'ev.win.2': 'Terrorists win', 'ev.win.3': 'Counter-Terrorists win', 'ev.win.0': 'Round draw',
  'reason.bomb_exploded': 'bomb exploded', 'reason.bomb_defused': 'bomb defused', 'reason.ter_win': 'all enemies eliminated', 'reason.ct_win': 'all enemies eliminated',
  'reason.target_saved': 'time ran out', 'reason.hostages_rescued': 'hostages rescued', 'reason.hostages_not_rescued': 'hostages not rescued',
  'reason.t_surrender': 'terrorists surrendered', 'reason.ct_surrender': 'counter-terrorists surrendered', 'reason.draw': 'draw',
  'reason.vip_escaped': 'VIP escaped', 'reason.vip_killed': 'VIP assassinated', 'reason.vip_not_escaped': 'VIP did not escape',
  'play.play.t': 'Play / pause (Space)', 'play.back.t': '5 seconds back (←)', 'play.fwd.t': '5 seconds forward (→)',
  'play.prev.t': 'Previous round (Shift+←)', 'play.next.t': 'Next round (Shift+→)', 'play.speed.t': 'Playback speed (+ / −)',
  'play.round': 'Round {n}/{total}', 'play.warmup': 'Warmup', 'play.freeze': 'freeze time',
  'view.menu': 'View', 'view.names': 'Player names', 'view.cones': 'View direction', 'view.trails': 'Trails', 'view.killLines': 'Kill lines',
  'view3d.top': 'Top', 'view3d.top.t': 'Top view (main): zoom with the wheel, move by dragging', 'view3d.3d': '3D',
  'view3d.3d.t': '3D view: drag to rotate, Shift or right button to move, wheel to zoom (key V switches)', 'view3d.reset.t': 'Show the whole map',
  'view3d.free': 'Free', 'view3d.free.t': 'Free camera: fly anywhere (key G; W A S D — move, Q / E — down / up, Shift — faster, Alt — slower, drag — look, wheel — forward / back; Esc leaves)',
  'free.hint': 'WASD — move · Q/E — down/up · Shift ×3 · Alt slow · drag — look · wheel',
  'view3d.fp': 'Eyes', 'view3d.fp.t': 'First person: what the followed player sees, approximately (key C; [ and ] — other players; Esc leaves). Without a chosen player the nearest one is taken', 'fp.pick': 'Choose a player first: click them on the radar or in the table',
  'view3d.xray': 'X-ray', 'view3d.xray.t': 'See-through walls in 3D (key X)',
  'view.xray': '3D: see-through walls (X-ray, key X)', 'view.capsules': '3D: players as hitbox capsules (stand / crouch / jump)',
  'stance.duck': 'crouching', 'stance.air': 'in the air (jump)', 'legend.blind': 'blinded: seconds left',
  'blind.t': 'Blinded by a flashbang{by}: {s} s left of {d} s', 'ev.blinded': 'blinded', 'ev.blind.s': 'for {s} s',
  'path.first': 'Ctrl+click a player first: the route starts at a player', 'path.gone': '{n} is not on the map now',
  'path.kit': 'defuse kit', 'path.bomb': 'C4', 'path.c4left': 'Until the explosion: {s} s', 'path.c4left.est': 'Until the explosion: ≈{s} s (default timer of the game)',
  'path.def.kit': 'Defuse with a kit: {s} s', 'path.def.pick': 'Kit picked up on the way: defuse {s} s', 'path.def.nokit': 'No kit: defuse {s} s',
  'path.c4.ok': '{m}: in time, {s} s to spare', 'path.c4.late': '{m}: too late by {s} s', 'path.c4.t': 'Arrives running {s} s before the explosion',
  'path.c4.notplanted': 'The bomb is not planted now',
  'stats.c4': 'C4 planted{site}: {s} s', 'stats.c4.est': 'C4 planted{site}: ≈{s} s', 'stats.c4.dropped': 'C4 on the ground', 'stats.c4.carried': 'C4: {n}',
  'stats.player': 'Player', 'stats.hp': 'HP', 'stats.hp.t': 'Health and armor (H: helmet)', 'stats.money': 'Money', 'stats.inv': 'Inventory',
  'stats.diff': '+/−', 'stats.diff.t': 'Kills minus deaths', 'stats.hsp': 'HS%', 'stats.hsp.t': 'Headshot kills',
  'stats.adr': 'ADR', 'stats.adr.t': 'Average damage to enemies per round', 'stats.ud': 'UD', 'stats.ud.t': 'Damage by HE grenades and fire',
  'stats.ef': 'EF', 'stats.ef.t': 'Enemies blinded by flashbangs (hover: seconds, teammates)', 'stats.ef.v': '{s} s of blindness; teammates blinded: {tm}',
  'stats.fk': 'FK/FD', 'stats.fk.t': 'First kills / first deaths of rounds', 'stats.multi': '2K+', 'stats.multi.t': 'Rounds with two or more kills',
  'stats.nades': 'Nades', 'stats.nades.t': 'Grenades thrown', 'stats.round': 'Round', 'stats.round.t': 'This round: kills · damage',
  'stats.state': 'Now', 'stats.dead': 'dead', 'stats.blind': 'blind {s}/{d} s', 'stats.teamline': '{a}/{n} alive · ${m}',
  'stats.roundkills': 'Kills this round', 'stats.hint': 'Hold Tab to look, a short press keeps it open. Click a round to see it (double click: go there), click a player for what they could know.',
  'view.soundViz': 'Sounds on the map: waves to the edge of hearing; with a followed player — what they hear',
  'view.teleporters': 'Teleporters and jump pads', 'view.tracers': 'Shot tracers and projectiles',
  'slog.title': 'Heard by {n}', 'slog.none': 'silence', 'slog.self': 'self', 'slog.u': 'u', 'slog.muffled': 'muffled',
  'slog.step': 'steps', 'slog.jump': 'jump', 'slog.land': 'landing', 'slog.bomb': 'C4', 'slog.death': 'death', 'slog.shot': 'shot', 'slog.misc': 'sound',
  'slog.front': 'ahead', 'slog.back': 'behind', 'slog.left': 'left', 'slog.right': 'right', 'slog.frontleft': 'ahead-left',
  'slog.frontright': 'ahead-right', 'slog.backleft': 'behind-left', 'slog.backright': 'behind-right', 'slog.above': 'above', 'slog.below': 'below',
  'stats.at.end': 'end of the round ({c})', 'stats.at.future': 'ahead: end of the round ({c})', 'stats.current': 'Current round', 'stats.goround': 'Go to the round',
  'stats.pin.t': 'Keep the window open (a short Tab press does the same; Tab or Esc closes)',
  'stats.weapon': 'Weapon', 'stats.wkills': 'Kills with the {w}', 'stats.sui.v': 'Suicides: {s}, team kills: {tk}', 'stats.tele': 'Tele',
  'stats.tele.t': 'Teleports used', 'stats.tele.v': 'Telefrags: {n}', 'stats.total': 'Team', 'stats.life': 'life {a}–{b}',
  'stats.hint.arena': 'Hold Tab to look, a short press keeps it open. RA/YA/GA — red, yellow, green armour, MH — mega health, Q — quad, P — pentagram, R — ring. Click a player for what they could know in their current life.',
  'item.red_armor': 'Red armour', 'item.yellow_armor': 'Yellow armour', 'item.green_armor': 'Green armour', 'item.armor': 'Armour',
  'item.mega_health': 'Mega health', 'item.quad': 'Quad damage', 'item.pentagram': 'Pentagram of protection', 'item.ring': 'Ring of shadows',
  'item.invulnerability': 'Invulnerability', 'item.battle_suit': 'Battle suit', 'item.haste': 'Haste', 'item.regeneration': 'Regeneration',
  'item.invisibility': 'Invisibility', 'item.weapon': 'a weapon', 'item.health': 'health', 'item.shard': 'armour shard', 'item.ammo': 'ammo',
  'item.biosuit': 'Biosuit', 'item.power_armor': 'Power armour', 'item.item': 'an item', 'item.flight': 'Flight',
  'know.open.t': 'Click: what this player could know in the round', 'know.note': 'Estimate with average settings: field of view {fov}°, enemies noticed up to {sight} u, sounds within hearing range; smoke and blindness hide; walls — {geo}.',
  'know.geo.mesh': 'map geometry (BSP)', 'know.geo.nav': 'navigation mesh walls (approximate)', 'know.geo.none': 'no map data, by distance and view only',
  'know.k.see': 'seen', 'know.k.radar': 'radar', 'know.k.smoke': 'in smoke', 'know.k.hear': 'heard', 'know.k.blind': 'blinded', 'know.k.hurt': 'hit', 'know.k.item': 'items', 'know.k.feed': 'kill feed', 'know.k.death': 'death',
  'know.see': 'Saw', 'know.smoke': 'behind smoke', 'know.radar': 'Radar:', 'know.via': 'spotted by', 'know.hear': 'Heard', 'know.blind': 'Blinded by a flash of', 'know.hurt': 'Took {n} damage from',
  'know.item': 'Saw', 'know.c4planted': 'the planted C4', 'know.c4ground': 'the C4 on the ground', 'know.death': 'Killed by', 'know.feed': 'Feed:',
  'know.bomb.planted': 'Bomb planted', 'know.bomb.defused': 'Bomb defused', 'know.bomb.exploded': 'Bomb exploded',
  'know.c4snd.c4_plant': 'planting C4', 'know.c4snd.c4_defused': 'defusing C4', 'know.c4snd.c4_explode': 'C4 explosion',
  'know.for': 'for {s} s', 'know.closest': 'closest {d}', 'know.now': 'now · {c}', 'know.none': 'nothing', 'know.go.t': 'Go to this moment and show it in the player’s view',
  'panes.t': 'Split screen: up to 12 windows, each with its own view, player, X-ray and height', 'panes.add': '+ Window', 'panes.cols': 'Columns:', 'panes.one': 'Back to one window',
  'panes.count': '{n} of {max} windows', 'panes.hint': 'Click a window to make it active: keys, the table and the buttons above act on it. ⚙ at the bottom left of a window — its settings.',
  'pane.menu.t': 'Window settings', 'pane.title': 'Window {n}', 'pane.view': 'View', 'pane.follow': 'Player', 'pane.nobody': '— nobody —', 'pane.xray': 'X-ray', 'pane.mini': 'Minimap', 'follow.t': 'Follow this player in the active window (click the row too)', 'follow.tab.t': 'Follow this player in the active window',
  'pane.xray.def': 'as in View', 'pane.xray.on': 'on', 'pane.xray.off': 'off', 'pane.height': 'Height', 'pane.col': 'Column', 'pane.order': 'Order', 'pane.up': 'Up / earlier', 'pane.down': 'Down / later', 'pane.close': 'Close the window',
  'fp.none': 'No alive player to look through', 'fp.spec': '☠ {victim} was killed — the killer\'s eyes', 'view.deathCam': 'Eyes: after death, look through the killer', 'err.close': 'Close',
  'maps.title': 'Which map?', 'maps.hint': 'The archive holds a series: choose the map to open (the others stay in the archive).', 'maps.cancel': 'Cancel',
  'hltv.title': 'HLTV demo', 'hltv.request': 'Asking HLTV for the demo…', 'hltv.browser': 'The browser is starting the download…',
  'hltv.download': 'Downloading the archive: {d} of {t} MB ({p} %)', 'hltv.download.n': 'Downloading the archive: {d} MB',
  'hltv.perm': 'The archive is on {host}. Allow the extension to read it from there?', 'hltv.allow': 'Allow',
  'hltv.saved': 'HLTV let only the browser itself download the file: it goes to your downloads folder. When it is done, drop the .rar here (or choose it with "Open demo…").',
  'hltv.show': 'Show in downloads', 'hltv.cancel': 'Cancel', 'hltv.err': 'HLTV download: {error}',
  'view3d.nogl': 'The 3D view could not start (WebGL)', 'view3d.err': '3D view', 'view3d.lost': 'The graphics card dropped the 3D context — restoring… (Top view works; if it stays, restart the browser)',
  'path.title': '{a} → {b}', 'path.swap.t': 'Swap: from the second player to the first', 'path.close.t': 'Clear the path',
  'path.hint': 'Ctrl+click the next point: a player (table or radar), a weapon on the ground or the C4 — up to 4 points',
  'path.len': 'Distance', 'path.len.v': '{d} u (on the ground {h} u; up {up}, down {down})', 'path.run': 'Running', 'path.walk': 'Walking (Shift)',
  'path.speed': '{w}: {v} u/s running, {wv} u/s walking', 'path.dead': 'One of the players is not alive now',
  'path.none': 'No way found between these places', 'path.src.grid': 'Walkable area from the map file (CS 1.6)',
  'path.src.areas': 'Navigation mesh of the map (CS2)', 'path.src.moves': 'No map data: the way follows where players went in this demo',
  'score.unseen': 'Alive, out of the recorder\'s view: no position', 'pack.note': 'Map: {game} files', 'pack.exact': 'the same version', 'pack.game': 'same game', 'pack.approx': 'version may differ', 'pack.exact.tip': 'The demo names its map file, and this is the same file (CRC / MD5 match)', 'pack.game.tip': 'Map files of the demo\'s own game; the demo does not say which version of the map it was played on', 'pack.approx.tip': 'Another game or another version of the map: walls, routes and the radar may not match the demo exactly', 'pack.none': 'No map data for this level: the movement map is used',
  'view.cutaway': '3D: hide roofs above the followed player', 'sound.t': 'Sounds of the game while playing (on/off)', 'sound.vol.t': 'Volume', 'view.paths': 'Flight paths', 'view.timers': 'Smoke and fire timers', 'view.items': 'Weapons on the ground',
  'view.mapBright': 'Map brightness', 'view.mapContrast': 'Map contrast', 'view.mapSat': 'Map colors', 'view.markers': 'Marker size',
  'view.contrast': 'High contrast', 'view.contrast.t': 'Dim and grey out the map so players, grenades and items stand out', 'view.reset': 'Reset',
  'g.he': 'HE', 'g.flash': 'Flash', 'g.smoke': 'Smoke', 'g.molotov': 'Molotov', 'g.decoy': 'Decoy',
  'inv.none': 'no inventory data in this demo', 'inv.kit': 'Defuse kit', 'inv.armor': 'Kevlar', 'inv.helmet': 'Kevlar + helmet',
  'view.grenades': 'Grenades', 'view.dead': 'Dead players', 'view.walkmap': 'Movement map (if no radar image)', 'view.hp': 'Health rings',
  'view.fit': 'Fit map (F)', 'view.fit.t': 'Show the whole map (double click on the radar)',
  'ov.title': 'Radar image', 'ov.load': 'Load image…', 'ov.loadTxt': 'Load .txt…', 'ov.posx': 'pos_x', 'ov.posy': 'pos_y', 'ov.scale': 'scale',
  'ov.hint': 'CS:GO / CS2: pos_x, pos_y and scale from resource/overviews/<map>.txt. Known maps are set automatically. The image is remembered for this map.',
  'ov.opacity': 'Opacity', 'ov.remove': 'Remove image', 'ov.close': 'Close', 'ov.saved': 'Radar image for {map} saved', 'ov.fit': 'Fit image to the movement map',
  'misc.unknown': 'unknown', 'misc.world': 'world', 'misc.bot': 'BOT', 'misc.hltv': 'HLTV / GOTV',
  'warn.legacy': 'Entities of this Source version are not decoded yet: only the demo header and timeline are shown.',
  'popup.text': 'Open the viewer in a tab and drop a demo there.', 'popup.open': 'Open Demo Viewer',
  'popup.formats': 'CS 1.6 · CS:S · CS:GO · CS2 · Quake 1–3 · QuakeWorld · Quake Live',
};

/** the loaded dictionaries (English always) */
export const DICTS: Partial<Record<Lang, Dict>> & { en: Dict } = { en: EN };
export const LANGS: { id: Lang; title: string }[] = LANG_CODES.map((id) => ({ id, title: LANG_NAMES[id] }));

// every locales/<code>.json is a chunk of its own, loaded when the language is chosen
const LOADERS = import.meta.glob<Dict>('./locales/*.json', { import: 'default' });

/** load a language's dictionary (once) */
export async function loadLang(l: Lang): Promise<Dict> {
  const have = DICTS[l];
  if (have) return have;
  const f = LOADERS[`./locales/${l}.json`];
  const d = f ? await f() : EN;
  DICTS[l] = d;
  return d;
}

const KEY = 'dv.lang';
let lang: Lang = 'en';
const listeners = new Set<() => void>();
const isLang = (s: string): s is Lang => (LANG_CODES as readonly string[]).includes(s);

/**
 * the browser's languages → the closest interface language: exact codes with a region (pt-BR, zh-TW, es-419, en-GB),
 * Chinese by script or region, Portuguese and Spanish by region, the old codes (iw, in, tl, nb / nn), then the base
 * language; Belarusian reads Russian; English otherwise
 */
export function matchBrowserLang(list: readonly string[]): Lang {
  for (const raw of list) {
    const parts = raw.replace(/_/g, '-').split('-');
    const base = (parts[0] ?? '').toLowerCase();
    const sub = parts.slice(1).map((p) => p.toLowerCase());
    const region = sub.find((p) => /^([a-z]{2}|\d{3})$/.test(p))?.toUpperCase();
    if (region && isLang(`${base}_${region}`)) return `${base}_${region}` as Lang;
    if (base === 'zh') return sub.includes('hant') || ['TW', 'HK', 'MO'].includes(region ?? '') ? 'zh_TW' : 'zh_CN';
    if (base === 'pt') return region === 'BR' ? 'pt_BR' : 'pt_PT';
    if (base === 'es') return !region || region === 'ES' ? 'es' : 'es_419';
    if (base === 'en') return ['GB', 'UK', 'IE', 'AU', 'NZ', 'ZA', 'IN', 'SG', 'HK', 'MT'].includes(region ?? '') ? 'en_GB' : 'en';
    const alias: Record<string, Lang> = { iw: 'he', in: 'id', tl: 'fil', nb: 'no', nn: 'no', be: 'ru' };
    if (alias[base]) return alias[base]!;
    if (isLang(base)) return base;
  }
  return 'en';
}

export function detectLang(): Lang {
  try {
    const s = localStorage.getItem(KEY);
    if (s && isLang(s)) return s;
  } catch { /* storage is not available */ }
  return matchBrowserLang(typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : []);
}

export function getLang(): Lang { return lang; }

/** switch the language: its dictionary is loaded first, then the page is relabelled */
export async function setLang(l: Lang, save = true): Promise<void> {
  await loadLang(l);
  lang = l;
  if (save) try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = l.replace('_', '-');
    document.documentElement.dir = RTL_LANGS.has(l) ? 'rtl' : 'ltr';
    applyDom(document);
  }
  for (const f of listeners) f();
}

/** the language of the browser or the one chosen before, loaded: run before the page is built */
export function initLang(): Promise<void> { return setLang(detectLang(), false); }

export function onLangChange(f: () => void): void { listeners.add(f); }

export function t(key: string, vars: Record<string, string | number> = {}): string {
  const s = DICTS[lang]?.[key] ?? EN[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export function has(key: string): boolean { return key in DICTS.en; }

export function applyDom(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-i]').forEach((e) => { e.textContent = t(e.dataset.i!); });
  root.querySelectorAll<HTMLElement>('[data-i-title]').forEach((e) => { e.title = t(e.dataset.iTitle!); });
  root.querySelectorAll<HTMLInputElement>('[data-i-ph]').forEach((e) => { e.placeholder = t(e.dataset.iPh!); });
  root.querySelectorAll<HTMLElement>('[data-i-aria]').forEach((e) => { e.setAttribute('aria-label', t(e.dataset.iAria!)); });
}
