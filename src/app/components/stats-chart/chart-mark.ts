export function shortCount(value: number): string {
  return value >= 10000 ? Math.round(value / 1000) + 'K' : value.toLocaleString('en-US');
}

export function markText(label: string, value: number, total: number) {
  const percent = total ? (100 * value) / total : 0;
  const share = Math.round(percent);
  const text = percent > 0 && percent < 1 ? '<1' : share === 100 && value < total ? '>99' : share;
  return {
    count: shortCount(value),
    share,
    name: [label, value.toLocaleString('en-US'), text + '%'].join(', '),
  };
}
