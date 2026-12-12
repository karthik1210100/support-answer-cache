/** The chance of seeing `k` or fewer events in `n` tries when each has probability `p`. */
function atMost(k: number, n: number, p: number): number {
  let term = (1 - p) ** n, sum = term;
  for (let i = 1; i <= k; i++) sum += term *= ((n - i + 1) / i) * (p / (1 - p));
  return sum;
}

/**
 * The highest true rate that `k` events in `n` tries still leaves plausible: above it, a result this good would
 * happen less than 5% of the time (exact one-sided binomial limit, Clopper and Pearson).
 */
export function upperLimit(k: number, n: number): number {
  if (k >= n) return 1;
  let low = k / n, high = 1;
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (atMost(k, n, middle) > 0.05) low = middle;
    else high = middle;
  }
  return high;
}
