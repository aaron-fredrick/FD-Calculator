const EPS = 0.001;
const centsUp = value => Math.ceil(value * 100 - 1e-6) / 100;
const total = values => values.reduce((sum, value) => sum + value, 0);

/**
 * The least cash one account needs on each earlier day to make a payment, found by
 * working backwards through every deposit that ends in time. Minimum deposits and
 * cent rounding are counted. Cash is deposited on the day it is held or kept for the
 * payment, because no decision is made on a day when nothing happens.
 *
 * @param products [{ minimum, payoutsOn }] single-payout products
 */
export function leastCashFor(amount, day, products) {
  const least = new Float64Array(day + 1).fill(amount);
  for (let opened = day - 1; opened >= 0; opened--) {
    for (const { minimum, payoutsOn } of products) {
      if (minimum >= least[opened]) continue;
      const [length, growth] = payoutsOn(opened);
      if (opened + length <= day) {
        // One spare cent covers rounding of the interest.
        least[opened] = Math.min(least[opened], Math.max(minimum, centsUp(least[opened + length] / growth) + 0.01));
      }
    }
  }
  return least;
}

/** Keeps track of one account's strict payments and the deposits made to pay them. */
export class PaymentPlan {
  #payments; #inflows; #leastCash; #known = new Map();

  /**
   * @param payments [{ day, amount }] strict payments in date order
   * @param inflows [{ day, amount }] money arriving in this account, in date order
   * @param products see leastCashFor
   */
  constructor(payments, inflows, products) {
    this.#payments = payments.map(payment => ({ ...payment, covered: [] }));
    this.#inflows = inflows;
    this.#leastCash = (amount, day) => {
      const key = day + "|" + amount;
      if (!this.#known.has(key)) this.#known.set(key, leastCashFor(amount, day, products));
      return this.#known.get(key);
    };
  }

  /** Payments that today's cash must supply, as [{ day, amount, least }] in date order. */
  needs(today) {
    const arriving = this.#inflows.filter(item => item.day > today).map(item => ({ ...item }));
    const needs = [];
    // The latest inflow pays the latest payment, so earlier money is free for earlier ones.
    for (const { day, amount: due, covered } of [...this.#payments].reverse()) {
      if (day <= today) break;
      let amount = due - total(covered.filter(item => item.end > today).map(item => item.amount));
      for (let index = arriving.length - 1; index >= 0 && amount > EPS; index--) {
        const inflow = arriving[index];
        if (inflow.day > day) continue;
        const paid = Math.min(amount, inflow.amount);
        inflow.amount -= paid;
        amount -= paid;
      }
      if (amount > EPS) needs.unshift({ day, amount, least: this.#leastCash(Math.round(amount * 100) / 100, day) });
    }
    return needs;
  }

  /** Remember that a deposit ending on a day was made for these needs. */
  cover(end, needs) {
    for (const need of needs) this.#payments.find(payment => payment.day === need.day).covered.push({ end, amount: need.amount });
  }
}

/**
 * Cash-flow matching: deposits that mature in time to pay each need, using as little
 * of today's cash as possible. Neighbouring payments share a deposit when one alone
 * is below the minimum. Dynamic programming over these groups finds the best split.
 *
 * @param products [{ index, minimum, end, growth, value }] single-payout deposits opened
 *   today. `value` is what one deposited rupee is worth on the plan's end date.
 * @param otherwise what one rupee is worth in the best other use
 * @param costOfWaiting function giving the value a need takes from money that arrives
 *   later, or Infinity when that money comes too late
 * @returns { deposits: [{ index, principal, end, needs }], used, spare, later } where
 *   `spare` is the value of money left over because of minimum deposits, and `later` lists
 *   the needs left for money that arrives later
 */
export function matchPayments(needs, products, otherwise, costOfWaiting = () => Infinity) {
  // best[i] covers every need from i onwards at the lowest cost.
  const best = Array(needs.length + 1);
  best[needs.length] = { cost: 0 };
  for (let first = needs.length - 1; first >= 0; first--) {
    const { day, amount } = needs[first];
    best[first] = { cost: amount * otherwise + best[first + 1].cost, next: first + 1, used: amount, spare: 0 };
    const waiting = costOfWaiting(needs[first]) + best[first + 1].cost;
    if (waiting <= best[first].cost) best[first] = { cost: waiting, next: first + 1, used: 0, spare: 0, waits: true };
    const inTime = products.filter(product => product.end <= day);
    for (let last = first; last < needs.length && inTime.length; last++) {
      let sharing = false, smallest = Infinity;
      for (const product of inTime) {
        let onMaturity = 0;
        for (let index = first; index <= last; index++) onMaturity += needs[index].least[product.end];
        // One spare cent covers rounding of the interest.
        const enough = centsUp(onMaturity / product.growth) + 0.01;
        const principal = Math.max(enough, product.minimum);
        if (enough < smallest) { smallest = enough; sharing = principal > enough; }
        const spare = (principal - enough) * product.value;
        const cost = principal * otherwise - spare + best[last + 1].cost;
        if (cost < best[first].cost - EPS) {
          best[first] = { cost, next: last + 1, used: principal, spare, product };
        }
      }
      // A larger group only helps while the best product's minimum is not met.
      if (!sharing) break;
    }
  }
  const plan = { deposits: [], used: 0, spare: 0, later: [] };
  for (let at = 0; at < needs.length; at = best[at].next) {
    const { product, used, spare, next, waits } = best[at];
    if (waits) plan.later.push(needs[at]);
    plan.used += used;
    plan.spare += spare;
    if (!product) continue;
    const same = plan.deposits.find(item => item.index === product.index);
    if (same) {
      same.principal = Math.round((same.principal + used) * 100) / 100;
      same.needs.push(...needs.slice(at, next));
    } else plan.deposits.push({ index: product.index, principal: used, end: product.end, needs: needs.slice(at, next) });
  }
  return plan;
}
