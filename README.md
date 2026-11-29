# token-radar-sonar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/hyesky/token-radar-sonar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/hyesky/token-radar-sonar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Sonar ranks every protocol that records no token by what a launch would be worth — a self-calibrating value model (TVL bands fitted from the snapshot's own live tokens, category factor, momentum, youth decay, chain heat) plus a concrete farm plan for each row, and a static dashboard with sortable views, category filters and a per-protocol detail drawer.

## Run it

```sh
node main.ts --input <path-to-kit>/input/snapshot.json
# outside the grader, write outputs beside the repo:
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-kit>/input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=8m9bxsyn&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
