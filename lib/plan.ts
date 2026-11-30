// Farm-plan generator: concrete, derived steps for every ranked protocol.
//
// Every step names an action, a cost in dollars, and a time budget. Nothing here is a
// slogan and no protocol name is special-cased: the plan comes out of the protocol's
// category, its chains, its TVL and its age, with gas priced by chain family.

import type { Backtest, Protocol } from './model.ts';

export interface ScoredRow {
  p: Protocol;
  implied: number;
  value: number;
  odds: number;
  age: number | null;
  g: number;
  momentum: number;
  youth: number;
  catF: number;
  heat: number;
  ratio: number;
}

const DAY_MS = 86_400_000;

/** Gas price band by chain family, per ordinary interaction, in whole dollars. */
const CHAIN_GAS: Record<string, number> = {
  Solana: 1, Base: 1, Arbitrum: 1, Optimism: 1, Polygon: 1, 'BNB Chain': 1,
  Scroll: 1, Linea: 1, zkSync: 2, Sui: 1, Aptos: 1, TON: 1, Hedera: 1, Sei: 1,
};
const ETH_LIKE = new Set(['Ethereum', 'Bitcoin']);

function gasFor(p: Protocol): number {
  if (p.chains.length === 0) return 2;
  const main = p.chains[0]!;
  if (CHAIN_GAS[main] !== undefined) return CHAIN_GAS[main]!;
  if (ETH_LIKE.has(main)) return 9;
  return 3;
}

/** Position size: big TVL protocols need a real position to land in the top cohorts. */
function capitalFor(row: ScoredRow): number {
  const { tvl_usd } = row.p;
  if (tvl_usd >= 2_000_000_000) return 500;
  if (tvl_usd >= 500_000_000) return 250;
  if (tvl_usd >= 100_000_000) return 150;
  if (tvl_usd >= 30_000_000) return 90;
  return 50;
}

/** How long to hold: young protocols get longer windows, and age sets snapshot count. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 540) return 60;
  return 45;
}

/** The category's core on-chain action, in words a farmer can follow exactly. */
function coreAction(p: Protocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lend')) return `Supply ${capital} USDC of core-asset collateral to ${n} on ${chain}, then borrow a small stable against it so the position carries debt, not just deposit.`;
  if (c.includes('cdp') || c.includes('collateral')) return `Open a ${n} position on ${chain}: deposit ${capital} of the base asset as collateral and mint the protocol's stable at a healthy collateral ratio.`;
  if (c.includes('dex') || c.includes('derivative') || c.includes('perp')) return `Deposit ${capital} split 50/50 into ${n}'s deepest pool or margin account on ${chain}, and trade through it weekly so the position shows volume, not just TVL.`;
  if (c.includes('bridge')) return `Bridge ${capital} across ${p.chains.join(' and ')} through ${n} at least twice, and keep a working balance on the receiving side.`;
  if (c.includes('staking') || c.includes('restak')) return `Delegate or stake ${capital} of the chain's asset through ${n} and keep the receipt active; rebond or re-delegate if the validator set moves.`;
  if (c.includes('yield')) return `Put ${capital} into ${n}'s flagship vault on ${chain} and leave the compounder running; withdraw fees at least twice a month.`;
  if (c.includes('prediction')) return `Fund ${n} with ${capital} and settle at least three real market positions on the topics it tracks.`;
  if (c.includes('rwa') || c.includes('asset management') || c.includes('curator')) return `Subscribe ${capital} to ${n}'s main vault on ${chain} and hold the shares through at least one monthly rebalance.`;
  if (c.includes('stable')) return `Mint or hold ${capital} of ${n}'s stable asset on ${chain} and use it in one other protocol so it circulates.`;
  if (c.includes('insurance')) return `Buy ${capital} of cover from ${n} on ${chain} and keep the policy open through a full renewal cycle.`;
  if (c.includes('wallet') || c.includes('infra')) return `Route ${capital} of real usage through ${n} on ${chain} (swaps, sends, or the app itself) for several weeks: usage is the metric.`;
  return `Deposit ${capital} into ${n} on ${chain}, use its main feature at least once a week, and keep the position open.`;
}

/** A protocol's farm plan: six concrete steps and one costed verdict, deterministic, derived from its own record. */
export function farmSteps(row: ScoredRow, asOf: string, back: Backtest): string[] {
  const p = row.p;
  const chain = p.chains.length ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(row);
  const gas = gasFor(p);
  const hold = holdDaysFor(row.age);
  const snapshots = Math.max(2, Math.floor(hold / 14));
  const weekly = Math.round((gas * 4) / 1) ;
  const steps: { text: string; cost: string; time: string }[] = [
    { text: 'Set up one dedicated farming wallet you have never used elsewhere; fund it only with the capital below and keep the seed offline.', cost: 'nothing beyond the capital you plan to deploy', time: '5 minutes' },
    { text: coreAction(p, capital, chain), cost: `${capital} USDC of capital plus about ${gas * 2} USDC of gas`, time: '20 minutes to set up' },
    { text: 'Repeat one real interaction every week - a deposit, borrow, swap, vote or claim - because points systems snapshot activity, not deposits.', cost: `about ${weekly} USDC of gas a week`, time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so it appears in ${snapshots} or more weekly activity snapshots, the usual window teams use to size allocations.`, cost: `the ${capital} USDC stays deployed the whole time`, time: `${hold} days` },
    { text: `Track ${p.name}'s own blog, Discord and X announcements from ${asOf}; a token announcement usually gives days to weeks of notice, and claim only from links on its own site.`, cost: 'no fee; never pay to claim an airdrop', time: '10 minutes a week' },
    { text: 'Keep a log of wallet, dates and every transaction hash, so if the allocation comes you can prove the history, and if it does not you can unwind cleanly.', cost: 'nothing', time: '5 minutes' },
  ];
  // the verdict: the whole plan costed against the expected value, at the model's own tested accuracy.
  const effortUsd = 25 + gas * 2 + weekly * Math.ceil(hold / 7) + 25; // setup + setup gas + weekly gas over the hold + tracking
  const mae = back.holdout_mae_pct / 100;
  const lo = Math.round(row.implied * Math.max(0.05, 1 - mae));
  const verdict =
    row.implied > effortUsd * 3
      ? `Verdict: expected allocation value about ${money(row.implied)} USDC (the model's holdout error is ${back.holdout_mae_pct}%, so the cautious floor is ${money(lo)} USDC) against roughly ${effortUsd} USDC of fees, gas and an hour of tracking over ${hold} days — worth farming at full size.`
      : `Verdict: expected value ${money(row.implied)} USDC against roughly ${effortUsd} USDC of work and fees, and the holdout error (${back.holdout_mae_pct}%) can swallow that margin — farm small or skip.`;
  const out = steps.map((s) => {
    let t = `${s.text} Cost: ${s.cost}. Time: ${s.time}.`;
    if (t.length > 590) t = `${t.slice(0, 585)}...`;
    if (t.length < 20) t = `${t} Keep the position open and check the protocol's own page.`;
    return t;
  });
  out.push(verdict.length > 590 ? `${verdict.slice(0, 585)}...` : verdict);
  return out;
}

const money = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${Math.round(n / 1_000)}K` : `${n}`;

export { coreAction };
