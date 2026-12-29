import { Injectable } from '@angular/core';

/** Only retries compete for slots. Normal image loads keep the browser's own priority. */
@Injectable({ providedIn: 'root' })
export class TileRetryQueue {
  private readonly active = new Set<() => void>();
  private readonly waiting = new Set<() => void>();
  private sequence = 0;

  enqueue(start: () => void) {
    if (this.active.has(start)) return;
    this.waiting.add(start);
    this.drain();
  }

  release(start: () => void) {
    this.waiting.delete(start);
    this.active.delete(start);
    this.drain();
  }

  private drain() {
    while (this.active.size < 6 && this.waiting.size) {
      const next = this.waiting.values().next().value;
      this.waiting.delete(next);
      this.active.add(next);
      next();
    }
  }

  /** A fresh cache key, even for two tiles with the same versioned scan. */
  fresh(src: string) {
    const [base, hash] = src.split('#', 2);
    return (
      base +
      (base.includes('?') ? '&' : '?') +
      'retry=' +
      Date.now() +
      '-' +
      ++this.sequence +
      (hash ? '#' + hash : '')
    );
  }
}
