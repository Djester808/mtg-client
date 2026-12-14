/** Keeps `value` inside [min, max]. THROWAWAY for MtgEngine#172: proves the mutation gate. */
export function clamp(value: number, min: number, max: number): number {
  // Stryker disable next-line EqualityOperator: `<=` is equivalent, value === min returns min either way
  if (value < min) return min;
  // Stryker disable next-line EqualityOperator: `>=` is equivalent, value === max returns max either way
  if (value > max) return max;
  return value;
}
