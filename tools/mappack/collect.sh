#!/bin/sh
# Collect the source files of the map pack from installed games into tars (run on the computer with the games).
# usage: collect.sh <Steam/steamapps/common> <out dir>
set -e
G="$1"; OUT="$2"; HERE="$(dirname "$0")"
mkdir -p "$OUT"
CS2="$G/Counter-Strike Global Offensive/game/csgo"
HL="$G/Half-Life"
MAPS2="de_ancient de_anubis de_cache de_cbble de_dust2 de_inferno de_mirage de_nuke de_overpass de_train de_vertigo cs_italy cs_office"

# CS2: navigation meshes from the map VPKs
rm -rf "$OUT/cs2nav" && mkdir -p "$OUT/cs2nav"
for m in $MAPS2; do
  [ -f "$CS2/maps/$m.vpk" ] || continue
  python3 "$HERE/vpkx.py" "$CS2/maps/$m.vpk" "$OUT/cs2nav/$m.tar" --include '\.nav$'
done
tar cf "$OUT/cs2-nav.tar" -C "$OUT" cs2nav

# CS2: overview parameters, radar images, sounds
python3 "$HERE/vpkx.py" "$CS2/pak01_dir.vpk" "$OUT/cs2-pak.tar" --include \
  '^(resource/overviews/(de|cs)_[a-z0-9]+\.txt|panorama/images/overheadmaps/(de|cs)_[a-z0-9]+(_lower)?_radar_psd\.vtex_c|sounds/weapons/[a-z0-9_]+/[a-z0-9_]+(_01|-1)\.vsnd_c|sounds/weapons/(hegrenade/hegrenade_detonate_02|flashbang/flashbang_explode1|smokegrenade/smoke_emit|incgrenade/inc_grenade_detonate_1|molotov/molotov_detonate_1|c4/c4_plant|c4/c4_beep2|c4/c4_disarmfinish|c4/c4_explode1|knife/knife_hit_01|knife/knife_swish_light_01|decoy/decoy_draw)\.vsnd_c|sounds/player/(death1|headshot_noarmor_01|kevlar1)\.vsnd_c|sounds/player/footsteps/(concrete_ct_0[1-4]|land_concrete_01|jump_launch_01)\.vsnd_c)$'

# CS 1.6: maps, overviews, sounds (loose files)
tar cf "$OUT/cs16.tar" -C "$HL/cstrike" maps overviews \
  sound/weapons sound/player/die1.wav sound/player/headshot1.wav sound/player/bhit_kevlar-1.wav sound/radio/terwin.wav sound/radio/ctwin.wav \
  sound/radio/bombpl.wav sound/radio/bombdef.wav sound/player/pl_step1.wav sound/player/pl_step2.wav sound/player/pl_step3.wav sound/player/pl_step4.wav sound/player/pl_jump1.wav sound/player/pl_jump2.wav --exclude '*.res' --exclude '*.ztmp' --exclude '*.nav' 2>/dev/null || true
ls -la "$OUT"/*.tar
