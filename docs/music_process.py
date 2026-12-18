#!/usr/bin/env python3
"""Generated music (wav) -> public/music/*.ogg (opus) + *.mp3, and the stings -> public/sfx/*.mp3.

usage: music_process.py RAW_DIR   (needs numpy, soundfile and ffmpeg)

A loop is cut out of a longer generation: the start (first 12 s, on a quarter-beat grid) and the length (the bar count at the
tempo, +-3%) where the audio just after the end best matches the audio at the start. Then a 150 ms equal-power crossfade
of the tail into the head is baked in, so the wrap is continuous and the file plays seamless from 0 to its end. Stems of one
piece share the cut points of their first stem, and one gain, so they stay in step and keep their balance.
"""
import subprocess, sys, os, re
import numpy as np, soundfile as sf

RAW = sys.argv[1] if len(sys.argv) > 1 else 'raw'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')
XF = 0.15
# name: (file, bpm, bars, stem-of, target LUFS of the group's first stem)
LOOPS = {
    'music_town':     ('town.wav',      89,    8, None,         -22),
    'music_run':      ('run_low.wav',   108,   8, None,         -22),
    'music_run_high': ('run_high95.wav', 108,  8, 'music_run',  None),
    'music_boss':     ('boss.wav',      117.5, 8, None,         -20),
    'music_boss_p2':  ('boss_p2c.wav',   117.5, 8, 'music_boss', None),
}
STINGS = {'music_sting_win': 'victory.wav', 'music_sting_death': 'death.wav'}

def lufs(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True)
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', r.stderr)[-1])

def cut(y, sr, bpm, bars, fixed):
    mono = y.mean(1)
    L0 = bars * 4 * 60 / bpm * sr
    win = int(1.5 * sr)
    beat = 60 / bpm * sr
    if fixed:
        s, L = fixed
        c = 0.0
    else:
        best = None
        for s in np.arange(0, min(12 * sr, len(y) - L0 * 1.05 - win), beat / 4):
            s = int(s)
            h = mono[s:s + win] - mono[s:s + win].mean()
            for f in np.arange(0.97, 1.03, 0.0005):
                e = int(s + L0 * f)
                if e + win > len(mono): continue
                t = mono[e:e + win] - mono[e:e + win].mean()
                c = float((h * t).sum() / (np.linalg.norm(h) * np.linalg.norm(t) + 1e-9))
                if best is None or c > best[0]: best = (c, s, e - s)
        c, s, L = best
    n = int(XF * sr)
    seg = y[s:s + L + n].copy()
    t = np.linspace(0, np.pi / 2, n)[:, None]
    loop = seg[:L].copy()
    loop[:n] = seg[:n] * np.sin(t) + seg[L:L + n] * np.cos(t)
    return loop, (s, L), c

def encode(wav, name, loop):
    """loops: ogg (opus) + mp3 under public/music; stings: mp3 under public/sfx (the sample path plays mp3)."""
    run = lambda *a: subprocess.run(a, check=True, capture_output=True)
    if loop:
        run('ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-b:a', '112k', f'{OUT}/music/{name}.mp3')
        run('ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libopus', '-b:a', '96k', f'{OUT}/music/{name}.ogg')
    else:
        run('ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-b:a', '96k', f'{OUT}/sfx/{name}.mp3')

os.makedirs(f'{OUT}/music', exist_ok=True)
cuts, gains = {}, {}
for name, (file, bpm, bars, stem, target) in LOOPS.items():
    y, sr = sf.read(os.path.join(RAW, file), always_2d=True)
    loop, pts, corr = cut(y, sr, bpm, bars, cuts.get(stem))
    cuts[name] = pts
    tmp = f'/tmp/{name}.wav'
    sf.write(tmp, loop, sr)
    if target is not None: gains[name] = target - lufs(tmp)
    g = gains[stem or name]
    # one gain per piece, peaks held under -1 dB so the mp3/opus stay clean
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp, '-af', f'volume={g:.2f}dB,alimiter=limit=0.89:attack=5:release=50:level=disabled', f'/tmp/{name}_n.wav'], check=True)
    encode(f'/tmp/{name}_n.wav', name, True)
    print(f'{name}: corr {corr:.2f}  start {pts[0]/sr:.2f}s  len {pts[1]/sr:.3f}s  gain {g:+.1f} dB')

for name, file in STINGS.items():
    y, sr = sf.read(os.path.join(RAW, file), always_2d=True)
    lvl = np.abs(y).max(1)
    on = int(np.argmax(lvl > lvl.max() * 0.02))
    off = len(lvl) - int(np.argmax(lvl[::-1] > lvl.max() * 0.01))
    sf.write(f'/tmp/{name}.wav', y[max(0, on - int(0.02 * sr)):off], sr)
    g = -20 - lufs(f'/tmp/{name}.wav')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'/tmp/{name}.wav', '-af', f'volume={g:.2f}dB,alimiter=limit=0.89:level=disabled,afade=t=out:st={(off-on)/sr-0.4:.2f}:d=0.4', f'/tmp/{name}_n.wav'], check=True)
    encode(f'/tmp/{name}_n.wav', name, False)
    print(f'{name}: {(off-on)/sr:.2f}s  gain {g:+.1f} dB')
