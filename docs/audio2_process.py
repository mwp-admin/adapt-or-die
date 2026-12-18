#!/usr/bin/env python3
"""Audio pass 2: raw fal clips -> game files.

usage: audio2_process.py SFX_RAW_DIR BED_RAW_DIR   (needs numpy, soundfile and ffmpeg)

Sound effects (fal-ai/elevenlabs/sound-effects/v2, <name>.mp3) become mono mp3 in public/sfx: peak-normalised to -3.5 dBFS, silence trimmed
relative to the peak, length capped per sound, RMS pulled down to -20 dBFS where the peak allows (same chain as sfx_pass_process.py).
Room beds (fal-ai/stable-audio-25 text-to-audio, <name>.wav, 20 s) become 12 s seamless loops in public/ambient (ogg opus + mp3): the first
12 s with the 2 s after them crossfaded (equal power) into the head, so the file wraps without a click, high-passed at 28 Hz, mono,
and levelled to one loudness (-27 LUFS) so the `volume` in data/tuning/music.json balances them.
"""
import os, re, subprocess, sys
import numpy as np, soundfile as sf

RAW = sys.argv[1]
BEDS = sys.argv[2] if len(sys.argv) > 2 else None
PUBLIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')

# out name -> raw name
MAP = {
    'spear_stab_1': 'stab_a', 'spear_stab_2': 'stab_b', 'spear_stab_3': 'stab_c',
    'spear_lunge_1': 'lunge_a', 'spear_lunge_2': 'lunge_b',
    'spear_charge_1': 'scharge_a', 'spear_charge_2': 'scharge_b',
    'bow_draw_2': 'bdraw_a', 'bow_draw_3': 'bdraw_b',
    'bow_nock_1': 'nock_a', 'bow_nock_2': 'nock_b', 'bow_nock_3': 'nock_c',
    'bow_release_1': 'bcharged_a', 'bow_release_2': 'bcharged_b',
    'harpoon_1': 'harp_a', 'harpoon_2': 'harp_b',
    'volley_1': 'volley_a', 'volley_2': 'volley_b',
    'spin_1': 'spin_a', 'spin_2': 'spin_b', 'spin_3': 'spin_c',
    'slam_charge_1': 'slamch_a', 'slam_charge_2': 'slamch_b',
    'jump_1': 'jump_a', 'jump_2': 'jump_b', 'jump_3': 'jump_c',
    'land_1': 'land_a', 'land_2': 'land_b', 'land_3': 'land_c',
    'swap_1': 'swap_a', 'swap_2': 'swap_b', 'swap_3': 'swap_c',
    'plunge_1': 'whistle_a', 'plunge_2': 'whistle_b',
    'spawn_1': 'spawn_a', 'spawn_2': 'spawn_b', 'spawn_3': 'spawn_c',
    'spawn_big_1': 'spawnbig_a', 'spawn_big_2': 'spawnbig_b',
    'windup_spit_1': 'wspit_a', 'windup_spit_2': 'wspit_b', 'windup_spit_3': 'wspit_c',
    'windup_lob_1': 'wlob_a', 'windup_lob_2': 'wlob_b', 'windup_lob_3': 'wlob_c',
    'windup_bite_2': 'wbite_a', 'windup_bite_3': 'wbite_b', 'windup_bite_4': 'wbite_c',
    'windup_slam_2': 'wslam_a', 'windup_slam_3': 'wslam_b',
    'windup_inflate_2': 'winfl_a', 'windup_inflate_3': 'winfl_b',
    'windup_charge_2': 'wchg_a', 'windup_charge_3': 'wchg_b',
    'windup_boss_1': 'wboss_a', 'windup_boss_2': 'wboss_b', 'windup_boss_3': 'wboss_c',
    'die_chaser_1': 'dchaser_a', 'die_chaser_2': 'dchaser_b', 'die_chaser_3': 'dchaser_c',
    'die_spitter_1': 'dspit_a', 'die_spitter_2': 'dspit_b', 'die_spitter_3': 'dspit_c',
    'die_shell_1': 'dshell_a', 'die_shell_2': 'dshell_b', 'die_shell_3': 'dshell_c',
    'bloater_2': 'bloat_a', 'bloater_3': 'bloat_b',
    'boss_die_1': 'bossdie_a', 'boss_die_2': 'bossdie_b',
    'clink_2': 'clink_a', 'clink_3': 'clink_b',
    'proj_impact_2': 'pimp_a', 'proj_impact_3': 'pimp_b',
    'lob_2': 'lob_a', 'lob_3': 'lob_b',
    'gsplat_2': 'gsplat_a', 'gsplat_3': 'gsplat_b',
    'slam_3': 'slam_c', 'ui_click_2': 'ui_c', 'kill_big_3': 'dbig_c',
}
# seconds: tells must end inside their skill's tell state, hits land every ~0.3 s
MAXDUR = {
    'spear_stab': .45, 'spear_lunge': .8, 'spear_charge': 1.1, 'bow_draw': .9, 'bow_nock': .4, 'bow_release': .55, 'harpoon': .7, 'volley': .75,
    'spin': .55, 'slam_charge': .7, 'jump': .4, 'land': .3, 'swap': .45, 'plunge': .55,
    'spawn': .5, 'spawn_big': .8, 'windup_spit': .6, 'windup_lob': .65, 'windup_bite': .8, 'windup_slam': .9, 'windup_inflate': .9,
    'windup_charge': .8, 'windup_boss': 1.2, 'die_chaser': .5, 'die_spitter': .65, 'die_shell': .6, 'bloater': .9, 'boss_die': 2.0,
    'clink': .25, 'proj_impact': .3, 'lob': .45, 'gsplat': .5, 'slam': .9, 'ui_click': .2, 'kill_big': 1.0,
}
PEAK = -3.5
TRIM = 'silenceremove=start_periods=1:start_threshold=-48dB,areverse,silenceremove=start_periods=1:start_threshold=-48dB,areverse'


def run(*a):
    subprocess.run(a, check=True, capture_output=True)


def stats(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'volumedetect', '-f', 'null', '-'], capture_output=True, text=True).stderr
    m = float(re.search(r'mean_volume: (-?[\d.]+)', r).group(1))
    x = float(re.search(r'max_volume: (-?[\d.]+)', r).group(1))
    d = re.findall(r'time=(\d+):(\d+):([\d.]+)', r)[-1]
    return m, x, int(d[0]) * 3600 + int(d[1]) * 60 + float(d[2])


def lufs(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True)
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', r.stderr)[-1])


def sfx():
    rows = []
    for out, raw in MAP.items():
        src = f'{RAW}/{raw}.mp3'
        _, x, _ = stats(src)
        tmp = f'/tmp/a2_{out}.wav'
        run('ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', src, '-af', f'volume={PEAK - x:.2f}dB,{TRIM},afade=t=in:d=0.003', '-ac', '1', '-ar', '44100', tmp)
        m, _, dur = stats(tmp)
        gain = min(0.0, -20 - m)
        cap = MAXDUR[re.sub(r'_\d+$', '', out)]
        dur = min(dur, cap)
        fade = min(0.04, dur / 4)
        dst = f'{PUBLIC}/sfx/{out}.mp3'
        run('ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', tmp, '-af',
            f'volume={gain:.2f}dB,atrim=end={dur:.3f},afade=t=out:st={dur - fade:.3f}:d={fade:.3f},alimiter=limit=0.66:level=disabled', '-ac', '1', '-ar', '44100', '-b:a', '64k', dst)
        m2, x2, d2 = stats(dst)
        rows.append((out, d2, m2, x2, os.path.getsize(dst)))
    print(f"{'file':18} {'dur':>5} {'rms':>6} {'peak':>6} {'bytes':>7}")
    for r in rows:
        print(f'{r[0]:18} {r[1]:5.2f} {r[2]:6.1f} {r[3]:6.1f} {r[4]:7d}')


def beds():
    os.makedirs(f'{PUBLIC}/ambient', exist_ok=True)
    L, XF = 12.0, 2.0
    for name in ['flesh', 'liver', 'bruise', 'start', 'chest', 'ante', 'boss']:
        y, sr = sf.read(f'{BEDS}/{name}.wav', always_2d=True)
        y = y.mean(1)
        n, ln = int(XF * sr), int(L * sr)
        seg = y[: ln + n]
        loop = seg[:ln].copy()
        t = np.linspace(0, np.pi / 2, n)
        loop[:n] = seg[:n] * np.sin(t) + seg[ln:ln + n] * np.cos(t)
        tmp = f'/tmp/bed_{name}.wav'
        sf.write(tmp, loop, sr)
        g = -27 - lufs(tmp)
        norm = f'/tmp/bed_{name}_n.wav'
        run('ffmpeg', '-y', '-loglevel', 'error', '-i', tmp, '-af', f'highpass=f=28,volume={g:.2f}dB,alimiter=limit=0.7:level=disabled', '-ac', '1', '-ar', '44100', norm)
        run('ffmpeg', '-y', '-loglevel', 'error', '-i', norm, '-c:a', 'libopus', '-b:a', '40k', f'{PUBLIC}/ambient/bed_{name}.ogg')
        run('ffmpeg', '-y', '-loglevel', 'error', '-i', norm, '-b:a', '56k', f'{PUBLIC}/ambient/bed_{name}.mp3')
        print(f'bed_{name}: gain {g:+.1f} dB  {os.path.getsize(f"{PUBLIC}/ambient/bed_{name}.ogg")} B ogg')


sfx()
if BEDS:
    beds()
