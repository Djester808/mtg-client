export function t96Covered(): number {
  return 1;
}

export function t96Uncovered(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    total += i;
  }
  if (total > 10) {
    total -= 10;
  }
  return total;
}
