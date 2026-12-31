/** The shortest run of outcomes around the likeliest one that covers `cover` of the probability. */
export function likelyRange(values: number[], cover = 0.65): { lo: number; hi: number; p: number } {
  let lo = values.indexOf(Math.max(...values))
  let hi = lo
  let p = values[lo] ?? 0
  while (p < cover && (lo > 0 || hi < values.length - 1)) {
    const below = lo > 0 ? values[lo - 1] : -1
    const above = hi < values.length - 1 ? values[hi + 1] : -1
    if (above >= below) p += values[++hi]
    else p += values[--lo]
  }
  return { lo, hi, p }
}
