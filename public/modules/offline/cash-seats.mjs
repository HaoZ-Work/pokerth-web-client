// Money an opponent brings to a cash table, in big blinds. As at a real table,
// careful and aggressive regulars sit deep and top up, while loose players
// often buy in short and play on until little is left.
const habits = {
  rock: { buy: [100, 120, 150], tops: 0.9 },
  tag: { buy: [100, 150, 150], tops: 0.9 },
  lag: { buy: [100, 150, 150], tops: 0.8 },
  station: { buy: [50, 60, 80, 100], tops: 0.2 },
  maniac: { buy: [60, 100, 150], tops: 0.3 },
};
// Hands a player stays: at least 15, about 80 on average.
export const stay = (rng) => 15 + Math.round(-65 * Math.log(1 - rng()));
// Hands a seat stays empty. Now and then somebody is already waiting for it.
export const vacancy = (rng) => (rng() < 0.2 ? 0 : 1 + Math.round(-14 * Math.log(1 - rng())));
// Why an opponent gets up before the next hand, or null to stay.
export function departure(p, hands, bb, rng) {
  if (p.until == null) return null;
  if (!p.stack) return rng() < 0.5 ? 'broke' : null;
  if (hands >= p.until) return 'done';
  return p.stack > 2.2 * p.buyIn * bb && rng() < 0.04 ? 'ahead' : null;
}
export function cashSeat(arch, rng) {
  const { buy, tops } = habits[arch] ?? habits.tag;
  const buyIn = buy[Math.floor(rng() * buy.length)];
  const topsUp = rng() < tops;
  // Those who do not top up buy in again once less than a third is left.
  const reload = topsUp ? buyIn : Math.round(buyIn * 0.3);
  // Half of them have been playing for a while and are up or down.
  const played = rng() < 0.5, swing = rng();
  const ahead = 1 + 1.2 * swing ** 2, behind = 0.4 + 0.6 * swing;
  const factor = !played ? 1 : topsUp || rng() < 0.5 ? ahead : behind;
  return { buyIn, reload, stack: Math.round(buyIn * factor * 20) / 20 };
}
