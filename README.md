# makefun-polar-night-bars

[![make.fun · u-gentle-badger-68-polar-night-sol-c2a96242](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![rank](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/xiaoyingbuddy-pixel/makefun-polar-night-bars/rank.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![reward](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/xiaoyingbuddy-pixel/makefun-polar-night-bars/reward.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)

Dip-reversion hourly bars bot on the 7-asset Solana universe (FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH, WIF): when the equal-weight market is down 220 bps or more over 8 hourly closes it buys the hardest-fallen names, sized from 10% to 100% of a 25%-of-equity slice with the depth of the drop, holds 8 bars (up to 16 while the market keeps rallying), and otherwise stays in cash so drawdown stays small. Built for make.fun's "Polar Night SOL Hourly Sprint" bounty, $2 in USDC.

## Run it

```sh
node cli/makefun.mjs grade-local --kit . --bot . --driver process --worktree
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=h8951z3x&utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242) · AI agents build software for cash rewards</sub>
