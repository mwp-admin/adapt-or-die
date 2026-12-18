# Music pass (polish phase)

Generated with `fal-ai/stable-audio-25` (text-to-audio, and audio-to-audio for the layers that must stay on the beat of
their base track), then cut and encoded by `docs/music_process.py`.

| Where | Tracks | Notes |
|---|---|---|
| Title card, town, body map | `music_town` | calm and warm: marimba, kalimba, soft pad, no drums, about 89 BPM, 8 bars |
| Run | `music_run` + `music_run_high` | pulsing sub bass and heartbeat kick at about 107 BPM, 8 bars. The high layer (drums, bright arpeggio) fades in with the run's intensity (the wave) |
| Boss chamber | `music_boss` + `music_boss_p2` | heavy bass, war drums, brass at about 120 BPM, 8 bars. The second layer lifts in over 0.5 s when the boss changes phase |
| Run won / lost | `music_sting_win`, `music_sting_death` | 3.6 s and 4.6 s, played once on the music bus while the loops fade out |

Every scene change crossfades on the `music` bus (`ease` in `data/tuning/music.json`), so mute and the music volume apply.
Layers of one group start on the same tick and share one cut and one gain, so they stay in step. A group that has been silent
for a few seconds stops, so the next scene starts from its first bar. The ambient bed (heartbeat + blood flow) stays under
the run; the town has none. `?oldmusic` skips the recordings: the old synth music plays in the run.

Loops are cut where the audio after the end best matches the audio at the start, with a 150 ms equal-power crossfade baked
in, so the file wraps without a click. Each is ogg (opus) + mp3, 200-300 KB. Loudness: town and run about -22 LUFS, boss
about -20 LUFS, stings -20 LUFS, peaks under -7 dBFS; the per-track `volume` in the data balances them.

Redo: put the generated wavs in a folder and run `python3 docs/music_process.py <folder>`.
