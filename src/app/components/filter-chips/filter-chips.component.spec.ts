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
    <div style="padding: 60px">
      <app-filter-chips [chips]="chips"></app-filter-chips>
    </div>
  `,
})
class HostComponent {
  chips: FilterChip[] = [
    { code: 'W', symbol: 'w' },
    { code: 'common', label: 'C', rarity: 'common' },
    { code: 'owned', label: 'Owned' },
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

  for (const [index, kind] of [
    [0, 'colour pip'],
    [1, 'rarity badge'],
    [2, 'text chip'],
  ] as const) {
    it(`takes a tap 20px above a ${kind}'s centre, outside its drawn edge`, () => {
      const chip = render()[index];
      removeTouchRules = applyTouchRules();
      const box = chip.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2 - 20;

      expect(y).toBeLessThan(box.top);
      expect(document.elementFromPoint(x, y)?.closest('button')).toBe(chip);
    });
  }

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
