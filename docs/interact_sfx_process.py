#!/usr/bin/env python3
"""Raw fal sound effects -> game-ready mono mp3 (trim, fade, RMS -20 dBFS capped by a -1.5 dB peak ceiling)."""
import re, subprocess, sys, json, os
RAW = 'sfx_raw'
OUT = sys.argv[1]
# out name -> raw name
MAP = {'cyst_hit_1':'cyst_hit_a','cyst_hit_2':'cyst_hit_b','cyst_burst_1':'cyst_burst_a','cyst_burst_2':'cyst_burst_b','door_lock':'door_lock_a'}
def stats(path, pre=''):
    af = (pre + ',' if pre else '') + 'volumedetect'
    r = subprocess.run(['ffmpeg','-hide_banner','-nostats','-i',path,'-af',af,'-f','null','-'],capture_output=True,text=True).stderr
    m = float(re.search(r'mean_volume: (-?[\d.]+)',r).group(1)); x = float(re.search(r'max_volume: (-?[\d.]+)',r).group(1))
    d = re.findall(r'time=(\d+):(\d+):([\d.]+)',r)[-1]; dur = int(d[0])*3600+int(d[1])*60+float(d[2])
    return m, x, dur
MAXDUR = {'cyst_hit_1':.4,'cyst_hit_2':.4,'cyst_burst_1':1.0,'cyst_burst_2':1.0,'door_lock':.6}  # hits land every ~0.34 s
PEAK = -3.5      # dBFS ceiling before encoding (mp3 overshoot stays under -1)
TRIM = 'silenceremove=start_periods=1:start_threshold=-55dB,areverse,silenceremove=start_periods=1:start_threshold=-55dB,areverse'
rows = []
for out, raw in MAP.items():
    src = f'{RAW}/{raw}.mp3'
    _, x, _ = stats(src)
    tmp = f'/tmp/sfx_{out}.wav'
    # 1) peak-normalise, trim silence relative to that peak, fades
    subprocess.run(['ffmpeg','-y','-hide_banner','-loglevel','error','-i',src,'-af',f'volume={PEAK - x:.2f}dB,{TRIM},afade=t=in:d=0.003','-ac','1','-ar','44100',tmp],check=True)
    m, x1, dur = stats(tmp)
    # 2) bring the RMS down to -20 if it is louder (never push the peak over the ceiling)
    gain = min(0.0, -20 - m)
    dst = f'{OUT}/{out}.mp3'
    dur = min(dur, MAXDUR.get(out, 9))
    fade = min(0.04 if out not in MAXDUR else 0.03, dur/4)
    subprocess.run(['ffmpeg','-y','-hide_banner','-loglevel','error','-i',tmp,'-af',f'volume={gain:.2f}dB,atrim=end={dur:.3f},afade=t=out:st={dur-fade:.3f}:d={fade:.3f},alimiter=limit=0.66:level=disabled','-ac','1','-ar','44100','-b:a','64k',dst],check=True)
    m2, x2, d2 = stats(dst)
    rows.append((out, d2, PEAK - x + gain, m2, x2, os.path.getsize(dst)))
print(f"{'file':14} {'dur':>5} {'gain':>6} {'rms':>6} {'peak':>6} {'bytes':>7}")
for r in rows: print(f'{r[0]:14} {r[1]:5.2f} {r[2]:+6.1f} {r[3]:6.1f} {r[4]:6.1f} {r[5]:7d}')
