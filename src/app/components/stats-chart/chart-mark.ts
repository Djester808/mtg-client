export function shortCount(value: number): string {
  return value >= 10000 ? Math.round(value / 1000) + 'K' : value.toLocaleString('en-US');
}

export function markText(label: string, value: number, total: number) {
  const share = total ? Math.round((100 * value) / total) : 0;
  return {
    count: shortCount(value),
    share,
    name: [label, value.toLocaleString('en-US'), share + '%'].join(', '),
  };
}
