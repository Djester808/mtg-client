import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FilterChip, FilterChipsComponent } from './filter-chips.component';

/**
 * Tap targets on a touch screen (MtgEngine#313), measured in the browser Karma runs.
 *
 * Karma's Chrome can hover, so `(hover: none)` never matches here. Rather than restate the
 * CSS, the spec takes the app's own compiled `(hover: none)` blocks, the chip component's
 * included, and applies them unconditionally: the browser then lays the chips out as a
 * phone would, and hit-testing answers what a finger would hit.
 */
@Component({
  standalone: true,
  imports: [FilterChipsComponent],
  template: `
    <div style="padding: 60px; width: 110px">
      <app-filter-chips [chips]="chips"></app-filter-chips>
    </div>
  `,
})
class HostComponent {
  // Narrow enough to wrap into two rows, so a chip has a neighbour beside it and below it.
  chips: FilterChip[] = [
    { code: 'W', symbol: 'w' },
    { code: 'U', symbol: 'u' },
    { code: 'common', label: 'C', rarity: 'common' },
    { code: 'owned', label: 'Owned' },
    { code: 'B', symbol: 'b' },
    { code: 'rare', label: 'R', rarity: 'rare' },
  ];
}

/** Applies every `(hover: none)` block loaded so far without its media condition. */
function applyTouchRules(): () => void {
  const lifted: string[] = [];
  const sameOrigin = Array.from(document.styleSheets).filter(
    (sheet) => !sheet.href || sheet.href.startsWith(location.origin),
  );
  for (const sheet of sameOrigin) {
    for (const rule of Array.from(sheet.cssRules)) {
      if (
        rule instanceof CSSMediaRule &&
        rule.conditionText.replace(/\s/g, '') === '(hover:none)'
      ) {
        lifted.push(...Array.from(rule.cssRules, (inner) => inner.cssText));
      }
    }
  }
  const style = document.createElement('style');
  style.textContent = lifted.join('\n');
  document.head.appendChild(style);
  return () => style.remove();
}

describe('FilterChipsComponent touch targets', () => {
  let removeTouchRules: () => void = () => undefined;

  afterEach(() => removeTouchRules());

  function render(): HTMLButtonElement[] {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    return Array.from(fixture.nativeElement.querySelectorAll('app-filter-chips button'));
  }

  function hit(x: number, y: number): Element | null | undefined {
    return document.elementFromPoint(x, y)?.closest('button');
  }

  it('gives a tap 2px inside any edge of a drawn chip to that chip, not a neighbour', () => {
    const chips = render();
    removeTouchRules = applyTouchRules();
    // Precondition: the chips wrap into several rows, so every chip has a neighbour beside it
    // or below it to lose a tap to. On one row the edge checks below would prove nothing.
    // Compared by whole rows, not by top edges: chips of different heights centre-aligned on
    // one line have different tops too.
    const firstBottom = chips[0].getBoundingClientRect().bottom;
    const rowsBelow = chips.filter((c) => c.getBoundingClientRect().top >= firstBottom);
    expect(rowsBelow.length).toBeGreaterThan(0);
    const misses: string[] = [];

    chips.forEach((chip, i) => {
      const box = chip.getBoundingClientRect();
      const midX = box.left + box.width / 2;
      const midY = box.top + box.height / 2;
      const edges: [string, number, number][] = [
        ['top', midX, box.top + 2],
        ['right', box.right - 2, midY],
        ['bottom', midX, box.bottom - 2],
        ['left', box.left + 2, midY],
      ];
      for (const [edge, x, y] of edges) {
        if (hit(x, y) !== chip) misses.push(`chip ${i} ${edge}`);
      }
    });

    expect(misses).toEqual([]);
  });

  it('takes a tap in the gap just outside a chip for that chip', () => {
    const chip = render()[0];
    removeTouchRules = applyTouchRules();
    const box = chip.getBoundingClientRect();

    expect(hit(box.right + 1, box.top + box.height / 2)).toBe(chip);
  });

  it('keeps the drawn chips their size, so the phone facet line still fits', () => {
    const chips = render();
    const before = chips.map((c) => c.getBoundingClientRect());
    removeTouchRules = applyTouchRules();
    const after = chips.map((c) => c.getBoundingClientRect());

    after.forEach((box, i) => {
      expect(box.width).toBe(before[i].width);
      expect(box.height).toBe(before[i].height);
      expect(box.height).toBeLessThan(44);
    });
  });
});
