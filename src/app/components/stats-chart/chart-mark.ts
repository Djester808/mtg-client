import { formatCount } from '../../utils/format-count';
import { signal, WritableSignal } from '@angular/core';

// Keep only a weak reference so an open chart can be destroyed without a leave event.
let owner: WeakRef<WritableSignal<unknown>> | undefined;

export function openMark<T>() {
  const mark = signal<T | null>(null);
  return Object.assign(mark.asReadonly(), {
    set(value: T | null) {
      const previous = owner?.deref();
      if (value !== null && previous !== mark) {
        previous?.set(null);
        owner = new WeakRef(mark);
      } else if (value === null && previous === mark) {
        owner = undefined;
      }
      mark.set(value);
    },
  });
}

export function shortCount(value: number): string {
  return value >= 10000 ? Math.round(value / 1000) + 'K' : formatCount(value);
}

export function markText(label: string, value: number, total: number, mana = false) {
  const percent = total ? (100 * value) / total : 0;
  const share = Math.round(percent);
  const text = percent > 0 && percent < 1 ? '<1' : share === 100 && value < total ? '>99' : share;
  const shareText = text + '%';
  return {
    shareText,
    count: shortCount(value),
    name: [
      mana ? 'Mana value ' + label : label,
      formatCount(value) + (mana ? (value === 1 ? ' card' : ' cards') : ''),
      shareText,
    ].join(', '),
  };
}
