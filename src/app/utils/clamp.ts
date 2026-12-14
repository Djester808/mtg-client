/** Keeps `value` inside [min, max]. THROWAWAY for MtgEngine#172: proves the mutation gate. */
export function clamp(value: number, min: number, max: number): number {
  // mutation-gate equivalent `value <= min`: value === min returns min either way
  if (value < min) return min;
  // mutation-gate equivalent `value >= max`: value === max returns max either way
  if (value > max) return max;
  return value;
}
