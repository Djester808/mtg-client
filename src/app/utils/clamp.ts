/** Keeps `value` inside [min, max]. THROWAWAY for MtgEngine#172: proves the mutation gate. */
export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
