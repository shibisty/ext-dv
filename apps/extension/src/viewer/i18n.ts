// Interface languages: English (reference) and Russian. Static text of the pages is marked with data-i (text),
// data-i-title, data-i-ph (placeholder), data-i-aria; dynamic text goes through t().

export type Dict = Record<string, string>;
export type Lang = 'en' | 'ru';

const EN: Dict = {
  'app.title': 'Demo Viewer',
  'top.open': 'Open demo…', 'top.open.t': 'Open a demo: .dem, or packed .zip / .gz / .bz2 (Ctrl+O)',
  'top.overview': 'Radar image…', 'top.overview.t': 'Load a radar (overview) image of the map: .png/.jpg/.webp/.bmp, optionally with the overview .txt',
  'top.theme.t': 'Light / dark theme', 'top.lang.t': 'Interface language', 'top.info.t': 'Demo details',
  'start.head': 'Open a Counter-Strike demo',
  'start.text': 'Drop a demo file here or press the button. Everything is processed locally in the browser.',
  'start.formats': 'Supported: CS 1.6 / Half-Life (HLDEMO), CS:S, CS:GO and other Source games (HL2DEMO), CS2 (PBDEMS2). Packed demos: .zip, .rar (an HLTV series: you choose the map), .gz, .bz2.',
  'start.button': 'Choose a demo…',
  'drop': 'Drop the demo to open it',
  'progress.read': 'Reading {name}…', 'progress.unpack': 'Unpacking…', 'progress.parse': 'Parsing: {p} %', 'progress.build': 'Preparing the replay…',
  'err.title': 'Could not open the demo', 'err.format': 'This is not a known demo format (expected HLDEMO, HL2DEMO or PBDEMS2).',
  'err.generic': 'Error: {error}', 'err.archive': '7z archives cannot be opened here: extract the .dem file first (ZIP, RAR, GZ and BZ2 work).', 'err.worker': 'The parser stopped: {error}',
  'info.title': 'Demo', 'info.map': 'Map', 'info.game': 'Game', 'info.server': 'Server', 'info.client': 'Recorded by', 'info.duration': 'Duration',
  'info.ticks': 'Ticks', 'info.tickrate': 'Tick rate', 'info.protocol': 'Protocol', 'info.format': 'Format', 'info.file': 'File', 'info.build': 'Build',
  'info.rounds': 'Rounds', 'info.players': 'Players', 'info.warnings': 'Warnings', 'info.parsed': 'Parsed in {s} s',
  'teams.t': 'Terrorists', 'teams.ct': 'Counter-Terrorists', 'teams.other': 'Spectators and others',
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
  'slog.title': 'Heard by {n}', 'slog.none': 'silence', 'slog.self': 'self', 'slog.u': 'u', 'slog.muffled': 'muffled',
  'slog.step': 'steps', 'slog.jump': 'jump', 'slog.land': 'landing', 'slog.bomb': 'C4', 'slog.death': 'death', 'slog.shot': 'shot',
  'slog.front': 'ahead', 'slog.back': 'behind', 'slog.left': 'left', 'slog.right': 'right', 'slog.frontleft': 'ahead-left',
  'slog.frontright': 'ahead-right', 'slog.backleft': 'behind-left', 'slog.backright': 'behind-right', 'slog.above': 'above', 'slog.below': 'below',
  'stats.at.end': 'end of the round ({c})', 'stats.at.future': 'ahead: end of the round ({c})', 'stats.current': 'Current round', 'stats.goround': 'Go to the round',
  'stats.pin.t': 'Keep the window open (a short Tab press does the same; Tab or Esc closes)',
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
  'popup.formats': 'CS 1.6 · CS:GO · CS2 (.dem, .zip, .gz, .bz2)',
};

const RU: Dict = {
  'app.title': 'Demo Viewer',
  'top.open': 'Открыть демку…', 'top.open.t': 'Открыть демку: .dem или упакованную .zip / .gz / .bz2 (Ctrl+O)',
  'top.overview': 'Радар карты…', 'top.overview.t': 'Загрузить изображение радара (overview) карты: .png/.jpg/.webp/.bmp, можно вместе с .txt',
  'top.theme.t': 'Светлая / тёмная тема', 'top.lang.t': 'Язык интерфейса', 'top.info.t': 'Сведения о демке',
  'start.head': 'Откройте демку Counter-Strike',
  'start.text': 'Перетащите файл демки сюда или нажмите кнопку. Всё обрабатывается локально в браузере.',
  'start.formats': 'Поддерживаются: CS 1.6 / Half-Life (HLDEMO), CS:S, CS:GO и другие игры Source (HL2DEMO), CS2 (PBDEMS2). Упакованные демки: .zip, .rar (серия HLTV — выбор карты), .gz, .bz2.',
  'start.button': 'Выбрать демку…',
  'drop': 'Отпустите демку, чтобы открыть',
  'progress.read': 'Чтение {name}…', 'progress.unpack': 'Распаковка…', 'progress.parse': 'Разбор: {p} %', 'progress.build': 'Подготовка повтора…',
  'err.title': 'Не удалось открыть демку', 'err.format': 'Это не известный формат демки (ожидается HLDEMO, HL2DEMO или PBDEMS2).',
  'err.generic': 'Ошибка: {error}', 'err.archive': 'Архивы 7z здесь не открываются: сначала извлеките .dem (ZIP, RAR, GZ и BZ2 подходят).', 'err.worker': 'Разбор остановился: {error}',
  'info.title': 'Демка', 'info.map': 'Карта', 'info.game': 'Игра', 'info.server': 'Сервер', 'info.client': 'Записал', 'info.duration': 'Длительность',
  'info.ticks': 'Тиков', 'info.tickrate': 'Тикрейт', 'info.protocol': 'Протокол', 'info.format': 'Формат', 'info.file': 'Файл', 'info.build': 'Сборка',
  'info.rounds': 'Раундов', 'info.players': 'Игроков', 'info.warnings': 'Предупреждения', 'info.parsed': 'Разобрано за {s} с',
  'teams.t': 'Террористы', 'teams.ct': 'Спецназ', 'teams.other': 'Зрители и прочие',
  'score.k': 'У', 'score.d': 'С', 'score.a': 'П', 'score.hs': 'ГШ', 'score.k.t': 'Убийства к текущему моменту', 'score.d.t': 'Смерти', 'score.a.t': 'Помощь', 'score.hs.t': 'Убийства в голову',
  'score.follow.t': 'Щелчок: следить за игроком на радаре; повторный щелчок — перестать. Ctrl+щелчок: выбрать для пути между двумя игроками',
  'events.title': 'События', 'events.kills': 'Убийства', 'events.all': 'Все', 'events.chat': 'Чат',
  'events.round': 'Раунд {n}', 'events.none': 'Событий нет',
  'ev.planted': 'заложил бомбу', 'ev.planted.site': 'заложил бомбу на {site}', 'ev.defused': 'разминировал бомбу', 'ev.exploded': 'Бомба взорвалась',
  'ev.dropped': 'выбросил бомбу', 'ev.pickup': 'подобрал бомбу', 'ev.begin_plant': 'начал закладку', 'ev.begin_defuse': 'начал разминирование',
  'ev.connect': 'подключился', 'ev.disconnect': 'отключился', 'ev.team': 'перешёл: {team}',
  'ev.win.2': 'Победа террористов', 'ev.win.3': 'Победа спецназа', 'ev.win.0': 'Ничья',
  'reason.bomb_exploded': 'бомба взорвалась', 'reason.bomb_defused': 'бомба разминирована', 'reason.ter_win': 'все противники уничтожены', 'reason.ct_win': 'все противники уничтожены',
  'reason.target_saved': 'время вышло', 'reason.hostages_rescued': 'заложники спасены', 'reason.hostages_not_rescued': 'заложники не спасены',
  'reason.t_surrender': 'террористы сдались', 'reason.ct_surrender': 'спецназ сдался', 'reason.draw': 'ничья',
  'reason.vip_escaped': 'VIP спасён', 'reason.vip_killed': 'VIP убит', 'reason.vip_not_escaped': 'VIP не спасён',
  'play.play.t': 'Пуск / пауза (Пробел)', 'play.back.t': 'Назад на 5 секунд (←)', 'play.fwd.t': 'Вперёд на 5 секунд (→)',
  'play.prev.t': 'Предыдущий раунд (Shift+←)', 'play.next.t': 'Следующий раунд (Shift+→)', 'play.speed.t': 'Скорость воспроизведения (+ / −)',
  'play.round': 'Раунд {n}/{total}', 'play.warmup': 'Разминка', 'play.freeze': 'закупка',
  'view.menu': 'Вид', 'view.names': 'Имена игроков', 'view.cones': 'Направление взгляда', 'view.trails': 'Следы', 'view.killLines': 'Линии убийств',
  'view3d.top': 'Сверху', 'view3d.top.t': 'Вид сверху (основной): колесо — масштаб, перетаскивание — сдвиг', 'view3d.3d': '3D',
  'view3d.3d.t': 'Вид в 3D: перетаскивание — поворот, Shift или правая кнопка — сдвиг, колесо — ближе/дальше (клавиша V — переключить)', 'view3d.reset.t': 'Показать всю карту',
  'view3d.free': 'Свободная', 'view3d.free.t': 'Свободная камера: полёт где угодно (клавиша G; W A S D — движение, Q / E — вниз / вверх, Shift — быстрее, Alt — медленнее, перетаскивание — обзор, колесо — вперёд / назад; Esc — выйти)',
  'free.hint': 'WASD — движение · Q/E — вниз/вверх · Shift ×3 · Alt медленно · мышь — обзор · колесо',
  'view3d.fp': 'Глаза', 'view3d.fp.t': 'От первого лица: что видит выбранный игрок, условно (клавиша C; [ и ] — другие игроки; Esc — выйти). Если игрок не выбран — берётся ближайший', 'fp.pick': 'Сначала выберите игрока: щелчок по нему на радаре или в таблице',
  'view3d.xray': 'Рентген', 'view3d.xray.t': 'Прозрачные стены в 3D (клавиша X)',
  'view.xray': '3D: прозрачные стены (рентген, клавиша X)', 'view.capsules': '3D: игроки капсулами размером хитбокса (стоя / присед / прыжок)',
  'stance.duck': 'присел', 'stance.air': 'в воздухе (прыжок)', 'legend.blind': 'ослеплён: сколько секунд осталось',
  'blind.t': 'Ослеплён флешкой{by}: осталось {s} с из {d} с', 'ev.blinded': 'ослепил', 'ev.blind.s': 'на {s} с',
  'path.first': 'Сначала Ctrl+щелчок по игроку: маршрут начинается от игрока', 'path.gone': '{n} сейчас нет на карте',
  'path.kit': 'набор сапёра', 'path.bomb': 'C4', 'path.c4left': 'До взрыва: {s} с', 'path.c4left.est': 'До взрыва: ≈{s} с (стандартный таймер игры)',
  'path.def.kit': 'Разминирование с набором: {s} с', 'path.def.pick': 'Набор подобран по пути: разминирование {s} с', 'path.def.nokit': 'Без набора: разминирование {s} с',
  'path.c4.ok': '{m}: успевает, запас {s} с', 'path.c4.late': '{m}: не успевает на {s} с', 'path.c4.t': 'Добежит за {s} с до взрыва',
  'path.c4.notplanted': 'Бомба сейчас не заложена',
  'stats.c4': 'C4 заложена{site}: {s} с', 'stats.c4.est': 'C4 заложена{site}: ≈{s} с', 'stats.c4.dropped': 'C4 на земле', 'stats.c4.carried': 'C4: {n}',
  'stats.player': 'Игрок', 'stats.hp': 'HP', 'stats.hp.t': 'Здоровье и броня (H — шлем)', 'stats.money': 'Деньги', 'stats.inv': 'Инвентарь',
  'stats.diff': '+/−', 'stats.diff.t': 'Убийства минус смерти', 'stats.hsp': 'HS%', 'stats.hsp.t': 'Доля убийств в голову',
  'stats.adr': 'ADR', 'stats.adr.t': 'Средний урон по противникам за раунд', 'stats.ud': 'UD', 'stats.ud.t': 'Урон гранатами и огнём',
  'stats.ef': 'EF', 'stats.ef.t': 'Ослеплено противников флешками (подсказка: секунды, свои)', 'stats.ef.v': '{s} с слепоты; ослеплено своих: {tm}',
  'stats.fk': 'FK/FD', 'stats.fk.t': 'Первые убийства / первые смерти в раундах', 'stats.multi': '2K+', 'stats.multi.t': 'Раундов с двумя и более убийствами',
  'stats.nades': 'Гранаты', 'stats.nades.t': 'Брошено гранат', 'stats.round': 'Раунд', 'stats.round.t': 'В этом раунде: убийства · урон',
  'stats.state': 'Сейчас', 'stats.dead': 'мёртв', 'stats.blind': 'ослеплён {s}/{d} с', 'stats.teamline': 'живы {a}/{n} · ${m}',
  'stats.roundkills': 'Убийства в этом раунде', 'stats.hint': 'Держите Tab — посмотреть, короткое нажатие — закрепить. Щелчок по раунду — открыть его (двойной — перейти), по игроку — что он мог знать.',
  'view.soundViz': 'Звуки на карте: волна до границы слышимости; при слежении — что слышит игрок',
  'slog.title': 'Слышит {n}', 'slog.none': 'тихо', 'slog.self': 'сам', 'slog.u': 'ед.', 'slog.muffled': 'приглушённо',
  'slog.step': 'шаги', 'slog.jump': 'прыжок', 'slog.land': 'приземление', 'slog.bomb': 'C4', 'slog.death': 'смерть', 'slog.shot': 'выстрел',
  'slog.front': 'спереди', 'slog.back': 'сзади', 'slog.left': 'слева', 'slog.right': 'справа', 'slog.frontleft': 'спереди слева',
  'slog.frontright': 'спереди справа', 'slog.backleft': 'сзади слева', 'slog.backright': 'сзади справа', 'slog.above': 'сверху', 'slog.below': 'снизу',
  'stats.at.end': 'конец раунда ({c})', 'stats.at.future': 'наперёд: конец раунда ({c})', 'stats.current': 'Текущий раунд', 'stats.goround': 'Перейти к раунду',
  'stats.pin.t': 'Закрепить окно (короткое нажатие Tab — то же; Tab или Esc — закрыть)',
  'know.open.t': 'Щелчок: что этот игрок мог знать в раунде', 'know.note': 'Оценка при усреднённых настройках: обзор {fov}°, противник замечается до {sight} ед., звуки в пределах слышимости; дым и ослепление скрывают; стены — {geo}.',
  'know.geo.mesh': 'геометрия карты (BSP)', 'know.geo.nav': 'стены по навигационной сетке (приблизительно)', 'know.geo.none': 'данных карты нет, только расстояние и конус',
  'know.k.see': 'видел', 'know.k.radar': 'радар', 'know.k.smoke': 'в дыму', 'know.k.hear': 'слышал', 'know.k.blind': 'ослеплён', 'know.k.hurt': 'урон', 'know.k.item': 'предметы', 'know.k.feed': 'килфид', 'know.k.death': 'смерть',
  'know.see': 'Видел', 'know.smoke': 'за дымом', 'know.radar': 'Радар:', 'know.via': 'заметил', 'know.hear': 'Слышал', 'know.blind': 'Ослеплён флешкой', 'know.hurt': 'Получил {n} урона от',
  'know.item': 'Увидел', 'know.c4planted': 'заложенную C4', 'know.c4ground': 'C4 на земле', 'know.death': 'Убит', 'know.feed': 'Килфид:',
  'know.bomb.planted': 'Бомба заложена', 'know.bomb.defused': 'Бомба разминирована', 'know.bomb.exploded': 'Бомба взорвалась',
  'know.c4snd.c4_plant': 'установку C4', 'know.c4snd.c4_defused': 'разминирование C4', 'know.c4snd.c4_explode': 'взрыв C4',
  'know.for': '{s} с', 'know.closest': 'ближе всего {d}', 'know.now': 'сейчас · {c}', 'know.none': 'ничего', 'know.go.t': 'Перейти к этому моменту и показать в конусе зрения игрока',
  'panes.t': 'Сплит-экран: до 12 окон, у каждого свой вид, игрок, рентген и высота', 'panes.add': '+ Окно', 'panes.cols': 'Колонки:', 'panes.one': 'Вернуть одно окно',
  'panes.count': 'окон: {n} из {max}', 'panes.hint': 'Щелчок по окну делает его активным: клавиши, таблица и кнопки сверху действуют на него. ⚙ слева внизу окна — его настройки.',
  'pane.menu.t': 'Настройки окна', 'pane.title': 'Окно {n}', 'pane.view': 'Вид', 'pane.follow': 'Игрок', 'pane.nobody': '— никто —', 'pane.xray': 'Рентген', 'pane.mini': 'Миникарта', 'follow.t': 'Следить за игроком в активном окне (щелчок по строке — то же)', 'follow.tab.t': 'Следить за игроком в активном окне',
  'pane.xray.def': 'как в «Вид»', 'pane.xray.on': 'вкл.', 'pane.xray.off': 'выкл.', 'pane.height': 'Высота', 'pane.col': 'Колонка', 'pane.order': 'Порядок', 'pane.up': 'Выше / раньше', 'pane.down': 'Ниже / позже', 'pane.close': 'Закрыть окно',
  'fp.none': 'Нет живого игрока, чьими глазами смотреть', 'fp.spec': '☠ {victim} убит — глазами убийцы', 'view.deathCam': 'Глаза: после смерти — взгляд убийцы', 'err.close': 'Закрыть',
  'maps.title': 'Какую карту?', 'maps.hint': 'В архиве серия: выберите карту (остальные останутся в архиве).', 'maps.cancel': 'Отмена',
  'hltv.title': 'Демка с HLTV', 'hltv.request': 'Запрашиваю демку у HLTV…', 'hltv.browser': 'Браузер начинает загрузку…',
  'hltv.download': 'Скачиваю архив: {d} из {t} МБ ({p} %)', 'hltv.download.n': 'Скачиваю архив: {d} МБ',
  'hltv.perm': 'Архив лежит на {host}. Разрешить расширению скачать его оттуда?', 'hltv.allow': 'Разрешить',
  'hltv.saved': 'HLTV дал скачать файл только самому браузеру: он сохраняется в папку загрузок. Когда загрузка закончится, перетащите .rar сюда (или выберите через «Открыть демку…»).',
  'hltv.show': 'Показать в загрузках', 'hltv.cancel': 'Отмена', 'hltv.err': 'Загрузка с HLTV: {error}',
  'view3d.nogl': 'Не удалось запустить 3D (WebGL)', 'view3d.err': '3D', 'view3d.lost': 'Видеокарта сбросила 3D-контекст — восстанавливаю… (вид сверху работает; если не пройдёт — перезапустите браузер)',
  'path.title': '{a} → {b}', 'path.swap.t': 'Поменять местами: от второго игрока к первому', 'path.close.t': 'Убрать путь',
  'path.hint': 'Ctrl+щелчок по следующей точке: игрок (в таблице или на радаре), оружие на земле или C4 — до 4 точек',
  'path.len': 'Расстояние', 'path.len.v': '{d} ед. (по земле {h}; подъём {up}, спуск {down})', 'path.run': 'Бегом', 'path.walk': 'Шагом (Shift)',
  'path.speed': '{w}: бег {v} ед./с, шаг {wv} ед./с', 'path.dead': 'Один из игроков сейчас не жив',
  'path.none': 'Путь между этими местами не найден', 'path.src.grid': 'Проходимая область из файла карты (CS 1.6)',
  'path.src.areas': 'Навигационная сетка карты (CS2)', 'path.src.moves': 'Данных карты нет: путь проложен по перемещениям игроков в этой демке',
  'score.unseen': 'Жив, но вне поля зрения записавшего: позиции нет', 'pack.note': 'Карта: файлы {game}', 'pack.exact': 'та же версия', 'pack.game': 'та же игра', 'pack.approx': 'версия может отличаться', 'pack.exact.tip': 'Демка указывает файл карты, и это тот же файл (совпал CRC / MD5)', 'pack.game.tip': 'Файлы карты из той же игры; какая версия карты была в матче, демка не сообщает', 'pack.approx.tip': 'Другая игра или другая версия карты: стены, маршруты и радар могут не совпадать с демкой', 'pack.none': 'Для этой карты нет данных: используется карта перемещений',
  'view.cutaway': '3D: убирать крыши над выбранным игроком', 'sound.t': 'Звуки игры при проигрывании (вкл./выкл.)', 'sound.vol.t': 'Громкость', 'view.paths': 'Траектории полёта', 'view.timers': 'Таймеры дыма и огня', 'view.items': 'Оружие на земле',
  'view.mapBright': 'Яркость карты', 'view.mapContrast': 'Контраст карты', 'view.mapSat': 'Цвета карты', 'view.markers': 'Размер меток',
  'view.contrast': 'Высокий контраст', 'view.contrast.t': 'Притушить карту и сделать её серой, чтобы игроки, гранаты и предметы выделялись', 'view.reset': 'Сбросить',
  'g.he': 'Осколочная', 'g.flash': 'Световая', 'g.smoke': 'Дымовая', 'g.molotov': 'Молотов', 'g.decoy': 'Ложная',
  'inv.none': 'в этой демке нет данных об инвентаре', 'inv.kit': 'Набор сапёра', 'inv.armor': 'Бронежилет', 'inv.helmet': 'Бронежилет и шлем',
  'view.grenades': 'Гранаты', 'view.dead': 'Погибшие', 'view.walkmap': 'Карта перемещений (если нет радара)', 'view.hp': 'Кольца здоровья',
  'view.fit': 'Вся карта (F)', 'view.fit.t': 'Показать всю карту (двойной щелчок по радару)',
  'ov.title': 'Радар карты', 'ov.load': 'Загрузить изображение…', 'ov.loadTxt': 'Загрузить .txt…', 'ov.posx': 'pos_x', 'ov.posy': 'pos_y', 'ov.scale': 'scale',
  'ov.hint': 'CS:GO / CS2: pos_x, pos_y и scale из resource/overviews/<карта>.txt. Для известных карт подставляются сами. Изображение запоминается для этой карты.',
  'ov.opacity': 'Прозрачность', 'ov.remove': 'Убрать изображение', 'ov.close': 'Закрыть', 'ov.saved': 'Радар для {map} сохранён', 'ov.fit': 'Подогнать под карту перемещений',
  'misc.unknown': 'неизвестно', 'misc.world': 'мир', 'misc.bot': 'БОТ', 'misc.hltv': 'HLTV / GOTV',
  'warn.legacy': 'Сущности этой версии Source пока не разбираются: показаны только заголовок демки и шкала времени.',
  'popup.text': 'Откройте просмотрщик во вкладке и перетащите туда демку.', 'popup.open': 'Открыть Demo Viewer',
  'popup.formats': 'CS 1.6 · CS:GO · CS2 (.dem, .zip, .gz, .bz2)',
};

export const DICTS: Record<Lang, Dict> = { en: EN, ru: RU };
export const LANGS: { id: Lang; title: string }[] = [{ id: 'en', title: 'English' }, { id: 'ru', title: 'Русский' }];

const KEY = 'dv.lang';
let lang: Lang = 'en';
const listeners = new Set<() => void>();

/** ru/uk/be → Russian, everything else → English */
export function matchBrowserLang(list: readonly string[]): Lang {
  for (const l of list) {
    const c = l.toLowerCase().slice(0, 2);
    if (c === 'ru' || c === 'uk' || c === 'be') return 'ru';
    if (c === 'en') return 'en';
  }
  return 'en';
}

export function detectLang(): Lang {
  try {
    const s = localStorage.getItem(KEY);
    if (s === 'en' || s === 'ru') return s;
  } catch { /* storage is not available */ }
  return matchBrowserLang(typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : []);
}

export function getLang(): Lang { return lang; }

export function setLang(l: Lang, save = true): void {
  lang = l;
  if (save) try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  if (typeof document !== 'undefined') { document.documentElement.lang = l; applyDom(document); }
  for (const f of listeners) f();
}

export function onLangChange(f: () => void): void { listeners.add(f); }

export function t(key: string, vars: Record<string, string | number> = {}): string {
  const s = DICTS[lang][key] ?? DICTS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export function has(key: string): boolean { return key in DICTS.en; }

export function applyDom(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-i]').forEach((e) => { e.textContent = t(e.dataset.i!); });
  root.querySelectorAll<HTMLElement>('[data-i-title]').forEach((e) => { e.title = t(e.dataset.iTitle!); });
  root.querySelectorAll<HTMLInputElement>('[data-i-ph]').forEach((e) => { e.placeholder = t(e.dataset.iPh!); });
  root.querySelectorAll<HTMLElement>('[data-i-aria]').forEach((e) => { e.setAttribute('aria-label', t(e.dataset.iAria!)); });
}
