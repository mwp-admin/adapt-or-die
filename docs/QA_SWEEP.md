# QA sweep (polish P11)

Played end to end on the P7 build (main at `352bb06`): title, town, gate, body map, run (rooms, boss), victory and death
recap, Retry / Back to town. Desktop 1000x600 with keyboard + mouse, phone 390x844, and a gamepad (a scripted
standard-mapping pad driving the real input code). `?oldknight`, `?oldboss`, `?oldgerms`, `?oldmusic` and all four
together load, and the boss room renders with them. No console errors, no failed requests, no uncaught exceptions in any
pass.

Shots: `docs/shots/qa-flow-desktop.png`, `qa-flow-phone.png`, `qa-flow-gamepad.png`, `qa-phone-hud-before-after.png`,
`qa-phone-run-before-after.png`.

## Fixed in this PR

| # | Bug | Where | Fix |
|---|-----|-----|-----|
| 1 | After the first visit to the town, the HP bar lost its row layout: the heart sat above the bar (desktop and phone). `show(true)` cleared the inline `display:flex`. | `ui/dom.ts` | `show` sets `flex`; e2e asserts it |
| 2 | The run tag ("Lung Infection · boss: ...") covered the HP bar at 960 px and narrower. | `ui/theme.ts` | tag moves under the bar, smaller, ellipsis |
| 3 | The boss bar sat on top of the HP bar at 960 px and narrower. | `ui/theme.ts` | boss bar starts lower at that width |
| 4 | Phone width: the control prompt ("WASD Move", "Attack (hold...)") covered the ability icons. | `ui/theme.ts` | prompt sits above the hotbar |
| 5 | The pick cards ("ADAPT") were drawn under the hotbar and weapon slots, which stayed bright on top of the dimmed screen and could cover the hint line. | `ui/dom.ts` | the pick screen sits above the HUD |
| 6 | The body map had no gamepad input: with a pad you could not pick a site, press Go, or go back. A pad player was stuck on the map. | `ui/BodyMap.ts` | D-pad / stick walks the sites, A = Go, B = back, hint line shows the pad keys; e2e `map-gamepad` |

## Listed, not fixed (for Leo)

- **Phone has no touch controls.** The title says "Needs keyboard + mouse or a gamepad". At 390 px the layout holds
  after the fixes above, but it cannot be played. Touch controls are a big job; only if the owner wants phone play.
- **Town camera.** The knight is small on screen (it reads as a speck at 1000x600) and the building labels at the top
  edge are cut off ("Marrow Gym", "Bloodstream Tree"; on the phone "Blo..."). Framing/zoom is a design call; it is the
  town (Nora's area).
- **Hitches: not judged.** Everything was played under software GL (SwiftShader), where the whole game runs at 10-30 fps
  and the numbers are not real. The long frames seen are one-offs at scene changes: title 2.3 s, town load ~1 s, run start
  ~1.6 s (level build and first draw of new materials). They need a look on a real GPU by the owner. The "GPU stall due to
  ReadPixels" warning appears once per page; the only pixel reads in the code are the minimap's 2D canvas, so it is most
  likely the screenshot tool.
- **Recap backdrop.** The HUD (weapon slots, hotbar) is still faintly visible behind the victory and death recap.
  Cosmetic.
- **Map "Back to town (Esc)" button** still says Esc when a pad is connected (the hint line beside it shows the pad keys).
  Cosmetic.
- **Pick cards on a phone** are wider than the screen (a swipe row, one card visible at a time). Fine with a pad or
  keys 1/2/3; moot until there are touch controls.

## Not covered

Real-GPU frame times and feel, real touch input, a real controller (the pad was scripted, standard mapping only), the
live Pages build after this PR (checked after the merge).
