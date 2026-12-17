#!/usr/bin/env python3
"""raw/*.mp3 -> sfx/*.ogg(opus) + sfx/*.mp3: mono, trimmed (relative to peak), RMS-matched, short fade-out."""
import subprocess, re, sys, os, glob
TARGET_RMS = -20.0   # dBFS, matched across sfx
TRIM_DB = -45        # relative to peak
MAX_DUR = {'hit_1':.25,'hit_2':.25,'hit_3':.25,'proj_impact':.25,'clink':.25,'ui_click':.2}  # hits land every ~0.34 s
FADE = {'hit_1':.03,'hit_2':.03,'hit_3':.03,'proj_impact':.03,'clink':.03,'ui_click':.03}
LIMIT = 0.84         # ~-1.5 dBFS pre-encode so mp3 true peak stays under -1 dB
LOOPS = {"heartbeat"}
def run(*a):
    return subprocess.run(a, capture_output=True, text=True)
def stat(path, flt):
    r = run("ffmpeg","-hide_banner","-i",path,"-af",flt,"-f","null","-")
    return r.stderr
def peak(path):
    m = re.search(r"max_volume: (-?[\d.]+) dB", stat(path,"volumedetect")); return float(m.group(1))
def rms(path):
    m = re.search(r"RMS level dB: (-?[\d.]+)", stat(path,"astats=metadata=0")) ; 
    return float(m.group(1)) if m else -30.0
def dur(path):
    return float(run("ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",path).stdout)
def proc(n):
    src=f"raw/{n}.mp3"; t1=f"/tmp/{n}_a.wav"; t2=f"/tmp/{n}_b.wav"
    p=peak(src)
    thr=f"{p+TRIM_DB:.1f}dB"
    if n in LOOPS:
        run("ffmpeg","-y","-loglevel","error","-i",src,"-ac","1","-af",f"volume={-1-p}dB",t1)
    else:
        sr=f"silenceremove=start_periods=1:start_threshold={thr}:start_silence=0.005"
        run("ffmpeg","-y","-loglevel","error","-i",src,"-ac","1","-af",f"volume={-1-p}dB,{sr},areverse,{sr},areverse",t1)
    d=dur(t1)
    if n in MAX_DUR and d>MAX_DUR[n]:
        run("ffmpeg","-y","-loglevel","error","-i",t1,"-t",str(MAX_DUR[n]),t2); os.replace(t2,t1); d=dur(t1)
    g=TARGET_RMS-rms(t1)
    fo=FADE.get(n,min(0.05,d*0.3))
    fade="" if n in LOOPS else f",afade=t=out:st={d-fo:.3f}:d={fo:.3f}"
    run("ffmpeg","-y","-loglevel","error","-i",t1,"-af",f"volume={g:.1f}dB,alimiter=limit={LIMIT}:attack=1:release=20:level=0{fade}",t2)
    run("ffmpeg","-y","-loglevel","error","-i",t2,"-c:a","libopus","-b:a","48k","-application","audio",f"sfx/{n}.ogg")
    run("ffmpeg","-y","-loglevel","error","-i",t2,"-c:a","libmp3lame","-b:a","64k",f"sfx/{n}.mp3")
    print(f"{n:12s} {dur(t2):5.2f}s gain {g:+5.1f}dB ogg {os.path.getsize(f'sfx/{n}.ogg'):6d} mp3 {os.path.getsize(f'sfx/{n}.mp3'):6d}")
os.makedirs("sfx",exist_ok=True)
names=sys.argv[1:] or sorted(os.path.basename(f)[:-4] for f in glob.glob("raw/*.mp3") if not os.path.basename(f).startswith("music_"))
for n in names: proc(n)
