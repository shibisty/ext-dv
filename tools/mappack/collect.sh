#!/bin/sh
# Collect the source files of the map pack from installed games into tars (run on the computer with the games).
# usage: [CSGO_DIR=… CSGO2011_DIR=… CSS_DIR=…] collect.sh <Steam/steamapps/common> <out dir>
set -e
G="$1"; OUT="$2"; HERE="$(dirname "$0")"
mkdir -p "$OUT"
CS2="$G/Counter-Strike Global Offensive/game/csgo"
HL="$G/Half-Life"

# CS2: every playable map VPK (de_/cs_/ar_, no *_vanity) — its nav, overview and radar (community maps keep their
# radar inside the map VPK or in csgo_community_addons/<map>), the file date (CS2 demos name no map file: versions go by
# date); then overviews, radars and sounds of pak01. Unpack all tars into one folder (pak first, then maps, then addons).
RX='^(maps/[a-z0-9_]+\.nav|resource/overviews/[a-z0-9_]+\.txt|panorama/images/overheadmaps/[a-z0-9_]+_radar(_psd|_tga)?\.vtex_c)$'
rm -rf "$OUT/cs2nav" && mkdir -p "$OUT/cs2nav/maps"
for f in "$CS2"/maps/*.vpk; do
  m=$(basename "$f" .vpk)
  case "$m" in de_*|cs_*|ar_*) ;; *) continue ;; esac
  case "$m" in *_vanity) continue ;; esac
  python3 "$HERE/vpkx.py" "$f" "$OUT/cs2nav/$m.tar" --include "$RX"
  date -r "$f" +%F > "$OUT/cs2nav/maps/$m.date"
done
for f in "$CS2"/../csgo_community_addons/*/*_dir.vpk; do
  [ -f "$f" ] && python3 "$HERE/vpkx.py" "$f" "$OUT/cs2nav/addon_$(basename "$f" _dir.vpk).tar" --include "$RX"
done
grep -o 'PatchVersion=.*' "$CS2/steam.inf" > "$OUT/cs2nav/VERSION" || true
tar cf "$OUT/cs2-nav.tar" -C "$OUT" cs2nav

# CS2: overview parameters, radar images, sounds
python3 "$HERE/vpkx.py" "$CS2/pak01_dir.vpk" "$OUT/cs2-pak.tar" --include \
  '^(resource/overviews/[a-z0-9_]+\.txt|panorama/images/overheadmaps/[a-z0-9_]+(_lower)?_radar(_psd|_tga)?\.vtex_c|sounds/weapons/[a-z0-9_]+/[a-z0-9_]+(_01|-1)\.vsnd_c|sounds/weapons/(hegrenade/hegrenade_detonate_02|flashbang/flashbang_explode1|smokegrenade/smoke_emit|incgrenade/inc_grenade_detonate_1|molotov/molotov_detonate_1|c4/c4_plant|c4/c4_beep2|c4/c4_disarmfinish|c4/c4_explode1|knife/knife_hit_01|knife/knife_swish_light_01|decoy/decoy_draw)\.vsnd_c|sounds/player/(death1|headshot_noarmor_01|kevlar1)\.vsnd_c|sounds/player/footsteps/(concrete_ct_0[1-4]|land_concrete_01|jump_launch_01)\.vsnd_c)$'

# CS 1.6: maps, overviews, sounds (loose files)
tar cf "$OUT/cs16.tar" -C "$HL/cstrike" maps overviews \
  sound/weapons sound/player/die1.wav sound/player/headshot1.wav sound/player/bhit_kevlar-1.wav sound/radio/terwin.wav sound/radio/ctwin.wav \
  sound/radio/bombpl.wav sound/radio/bombdef.wav sound/player/pl_step1.wav sound/player/pl_step2.wav sound/player/pl_step3.wav sound/player/pl_step4.wav sound/player/pl_jump1.wav sound/player/pl_jump2.wav --exclude '*.res' --exclude '*.ztmp' --exclude '*.nav' 2>/dev/null || true

# Condition Zero: its own versions of the classic maps (*_cz.bsp) and their overviews
[ -d "$HL/czero" ] && (cd "$HL/czero" && tar cf "$OUT/czero.tar" maps/*_cz.bsp overviews/*_cz.bmp overviews/*_cz.txt)
# Source 1 builds (CS:GO, CS:S, old CS:GO betas): maps/*.bsp + *.nav, resource/overviews (loose files and pak01)
# CSGO_DIR=<…/csgo> (csgo_legacy or a beta build), CSS_DIR=<…/cstrike>; the tar unpacks into <src>/<name>
s1() { # <game dir> <name>
  [ -d "$1/maps" ] || return 0
  T="$OUT/$2"; rm -rf "$T" && mkdir -p "$T/maps" "$T/resource/overviews"
  cp "$1"/maps/*.bsp "$1"/maps/*.nav "$T/maps/" 2>/dev/null || true
  cp "$1"/resource/overviews/*.txt "$1"/resource/overviews/*.dds "$T/resource/overviews/" 2>/dev/null || true
  for v in "$1"/pak01_dir.vpk "$1"/*_pak_dir.vpk; do
    [ -f "$v" ] && python3 "$HERE/vpkx.py" "$v" "$OUT/$2-pak.tar" --include '^resource/overviews/[a-z0-9_]+(\.txt|_radar\.dds)$' && tar xf "$OUT/$2-pak.tar" -C "$T" && rm "$OUT/$2-pak.tar"
  done
  tar cf "$OUT/$2.tar" -C "$T" . && rm -rf "$T"
}
[ -n "$CSGO_DIR" ] && s1 "$CSGO_DIR" csgo
[ -n "$CSGO2011_DIR" ] && s1 "$CSGO2011_DIR" csgo2011
[ -n "$CSS_DIR" ] && s1 "$CSS_DIR" css
ls -la "$OUT"/*.tar
