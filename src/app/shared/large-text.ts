import { DOCUMENT } from '@angular/common';
import { DestroyRef, Signal, inject, signal } from '@angular/core';

/** `html[data-large-text]` (a text size from 125%) for a template that moves an element with
 * it. Styles use the attribute itself. Call it where injection is allowed. */
export function largeText(): Signal<boolean> {
  const root = inject(DOCUMENT).documentElement;
  const read = () => root.hasAttribute('data-large-text');
  const on = signal(read());
  const observer = new MutationObserver(() => on.set(read()));
  observer.observe(root, { attributeFilter: ['data-large-text'] });
  inject(DestroyRef).onDestroy(() => observer.disconnect());
  return on.asReadonly();
}
