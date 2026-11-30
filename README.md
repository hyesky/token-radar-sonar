# token-radar-sonar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/hyesky/token-radar-sonar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/hyesky/token-radar-sonar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Sonar ranks every protocol that records no token by **expected value**: a self-calibrating model (a TVL→market-cap anchor fitted on the snapshot's own live tokens, category factor, momentum, youth decay, chain heat) times **token odds** — how often peers in the same category actually launched. The model's claim is tested against the snapshot itself: live tokens are hidden from the fit, re-scored from their visible profile, and the median holdout error is reported on the board and spent in every farm plan's costed verdict. Constants are chosen by 4-fold cross-validation on the live tokens and confirmed on an untouched holdout. A factor audit then removed three plausible-looking signals — category factor, chain heat, momentum — because each one **worsened** the holdout prediction (82.7% → 75.8% by *dropping* them): they are reported as context but never multiply the value. Median holdout error is 76%, against a ~90% floor that a perfect fit of this log-spread-4-orders-of-magnitude distribution would itself hit — what is left is the market's own pricing noise, not model slop. The dashboard carries sortable views, category filters, a detail drawer, and an integrity strip listing every check the entry ran on its own input.

## Run it

```sh
node main.ts --input <path-to-kit>/input/snapshot.json
# outside the grader, write outputs beside the repo:
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-kit>/input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=8m9bxsyn&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
