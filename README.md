# storm-rider-flight-game

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/khaw22/storm-rider-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/khaw22/storm-rider-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

STORM RIDER — ride 48 rings through 14 wind shifts and 5 storm surges before the front swallows your glider. Safe flight loses: shave the ring edge or the storm takes you.

A chase-view flight game over mountains, sea and patchwork fields. Thread glowing target rings to push the storm front back; near-miss the rim to build a streak (x2, x3, x5) and push it back further. Center passes reset the streak — and the front gains. Six named zones narrow the rings from 0.34 to 0.20, wind shifts telegraph one second early, and five surges spike the front. The HUD keeps altitude, speed and heading lit at all times, beside a storm-distance meter that visibly shrinks on safe passes and jumps back on near-misses. The dilemma is measured, not decorative: over 300 seeded courses a center-aim pilot finished 0/300 (caught by the storm every time) while an edge-aim pilot finished 284/300.

Controls: Arrow keys / WASD / mouse drag to steer, Shift boost, Space brake, Enter start/restart, M mute.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
# then serve game/ with any static server, e.g.:
npx serve game
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
