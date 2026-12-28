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
    <!-- Fixed at the frame's top-left: elementFromPoint only sees the viewport, and a failing
         test makes Karma's reporter push everything below it down, off-screen. -->
    <div style="position: fixed; top: 0; left: 0; padding: 60px; width: 110px">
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

describe('FilterChipsComponent chosen state', () => {
  const chips: FilterChip[] = [
    { code: 'name', label: 'Name' },
    { code: 'cmc', label: 'CMC' },
  ];

  function render(inputs: Record<string, unknown>): HTMLButtonElement[] {
    const fixture = TestBed.createComponent(FilterChipsComponent);
    for (const [name, value] of Object.entries({ chips, active: new Set(['cmc']), ...inputs }))
      fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return Array.from(fixture.nativeElement.querySelectorAll('button'));
  }

  /** What each chip shows and what it says. */
  const states = (buttons: HTMLButtonElement[]) =>
    buttons.map((b) => [
      b.classList.contains('is-active'),
      b.getAttribute('aria-pressed'),
      b.getAttribute('aria-checked'),
    ]);

  it('says which chip is pressed without being asked to', () => {
    expect(states(render({}))).toEqual([
      [false, 'false', null],
      [true, 'true', null],
    ]);
  });

  it('is a named radio group with one tab stop for a one-of-several choice', () => {
    const buttons = render({ radioGroup: 'Sort' });
    const row = buttons[0].parentElement!;

    expect(row.getAttribute('role')).toBe('radiogroup');
    expect(row.getAttribute('aria-label')).toBe('Sort');
    expect(buttons.map((b) => b.getAttribute('role'))).toEqual(['radio', 'radio']);
    expect(buttons.map((b) => b.getAttribute('tabindex'))).toEqual(['-1', '0']);
    expect(states(buttons)).toEqual([
      [false, null, 'false'],
      [true, null, 'true'],
    ]);
  });

  it('keeps every radio reachable while none is chosen', () => {
    const buttons = render({ radioGroup: 'Sort', active: new Set() });

    expect(buttons.map((b) => b.getAttribute('tabindex'))).toEqual([null, null]);
  });

  it('never draws an action chip as chosen', () => {
    expect(states(render({ toggleable: false }))).toEqual([
      [false, null, null],
      [false, null, null],
    ]);
  });
});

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

  it('leaves no dead strip in the gap between two neighbouring chips', () => {
    const chips = render();
    removeTouchRules = applyTouchRules();
    const boxes = chips.map((c) => c.getBoundingClientRect());
    const dead: string[] = [];
    let beside = 0;
    let below = 0;

    // Every half-pixel across the gap must hit one of the two chips that bound it.
    const sweep = (
      from: number,
      to: number,
      at: (t: number) => [number, number],
      pair: HTMLButtonElement[],
    ) => {
      for (let t = from + 0.25; t < to; t += 0.5) {
        if (!pair.includes(hit(...at(t)) as HTMLButtonElement)) {
          dead.push(`${pair[0].title}/${pair[1].title}@${t}`);
        }
      }
    };

    boxes.forEach((a, i) => {
      boxes.forEach((b, j) => {
        if (i === j) return;
        const midY = a.top + a.height / 2;
        const midX = a.left + a.width / 2;
        // b starts just right of a, on a's centre line.
        if (b.left > a.right && b.left - a.right < 10 && midY > b.top && midY < b.bottom) {
          beside++;
          sweep(a.right, b.left, (x) => [x, midY], [chips[i], chips[j]]);
        }
        // b starts just below a, on a's centre column.
        if (b.top > a.bottom && b.top - a.bottom < 10 && midX > b.left && midX < b.right) {
          below++;
          sweep(a.bottom, b.top, (y) => [midX, y], [chips[i], chips[j]]);
        }
      });
    });

    // Precondition: neighbours exist both beside and below, so the sweeps above ran.
    expect(beside).toBeGreaterThan(0);
    expect(below).toBeGreaterThan(0);
    expect(dead).toEqual([]);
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
