#!/usr/bin/env python3
"""Raw fal sound effects -> game-ready mono mp3: peak-normalise to -3.5 dBFS, trim relative to the peak, cap the length, RMS -20 dBFS where the peak allows."""
import re, subprocess, sys, json, os
RAW = sys.argv[2]  # raw clips from fal (<name>.mp3); usage: sfx_pass_process.py <out dir> <raw dir>
OUT = sys.argv[1]
# out name -> raw name
MAP = {
 'sword_1':'sword_a','sword_2':'sword_b','sword_3':'sword_c',
 'swing_1':'spear_a','swing_2':'spear_b','swing_3':'spear_c',
 'hit_1':'hit_a','hit_2':'hit_b','hit_3':'hit_c',
 'hit_heavy_1':'hvy_a','hit_heavy_2':'hvy_b','hit_heavy_3':'hvy_c',
 'kill_1':'dsm_a','kill_2':'dsm_b','kill_3':'dsm_c',
 'kill_big_1':'dbig_a','kill_big_2':'dbig_b',
 'germ_hurt_1':'ghurt_a','germ_hurt_2':'ghurt_b','germ_hurt_3':'ghurt_c',
 'enamel_hurt_1':'phurt_a','enamel_hurt_2':'phurt_b','enamel_hurt_3':'phurt_c',
 'dash_1':'dash_a','dash_2':'dash_b','dash_3':'dash_c',
 'bow_shot_1':'bow_a','bow_shot_2':'bow_b','bow_shot_3':'bow_c',
 'bow_draw':'bowdraw_a',
 'spit_1':'spit_a','spit_2':'spit_b','spit_3':'spit_c',
 'dna_1':'pick_a','dna_2':'pick_b','dna_3':'pick_c',
 'boss_roar_1':'roar_a','boss_roar_2':'roar_b',
 'slam_1':'slam_a','slam_2':'slam_b',
 'step_1':'foot_a','step_2':'foot_b','step_3':'foot_c','step_4':'foot_d',
 'pad_enter':'pad_a','door_open':'door_a',
 'ui_click_1':'ui_a','ui_click_2':'ui_b',
}
def stats(path, pre=''):
    af = (pre + ',' if pre else '') + 'volumedetect'
    r = subprocess.run(['ffmpeg','-hide_banner','-nostats','-i',path,'-af',af,'-f','null','-'],capture_output=True,text=True).stderr
    m = float(re.search(r'mean_volume: (-?[\d.]+)',r).group(1)); x = float(re.search(r'max_volume: (-?[\d.]+)',r).group(1))
    d = re.findall(r'time=(\d+):(\d+):([\d.]+)',r)[-1]; dur = int(d[0])*3600+int(d[1])*60+float(d[2])
    return m, x, dur
MAXDUR = {'hit_1':.25,'hit_2':.25,'hit_3':.25,'hit_heavy_1':.4,'hit_heavy_2':.4,'hit_heavy_3':.4,'germ_hurt_1':.35,'germ_hurt_2':.35,'germ_hurt_3':.35,'enamel_hurt_1':.3,'enamel_hurt_3':.3,'ui_click_1':.2,'step_1':.3,'step_2':.3,'step_3':.3,'step_4':.3,'dna_1':.4,'dna_3':.4,'bow_shot_2':.3,'bow_shot_3':.3,'door_open':.6}  # hits land every ~0.34 s
PEAK = -3.5      # dBFS ceiling before encoding (mp3 overshoot stays under -1)
TRIM = 'silenceremove=start_periods=1:start_threshold=-42dB,areverse,silenceremove=start_periods=1:start_threshold=-42dB,areverse'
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
