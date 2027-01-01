const counts = new Intl.NumberFormat('en-US');

/** Group display counts like Angular’s number pipe. Keep numeric data unchanged. */
export function formatCount(value: number): string {
  return counts.format(value);
}
