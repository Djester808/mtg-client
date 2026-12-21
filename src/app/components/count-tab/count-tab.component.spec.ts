import { Component } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { FinishCounts } from '../../models/card-finishes';
import { CountTabComponent } from './count-tab.component';

@Component({
  standalone: true,
  imports: [CountTabComponent],
  template: `<div (click)="opened = opened + 1">
    <app-count-tab [row]="row" [compact]="compact" [where]="where" />
  </div>`,
})
class HostComponent {
  row: FinishCounts = { quantity: 0, quantityFoil: 0, quantityEtched: 0 };
  compact = false;
  where = '';
  opened = 0;
}

const counts = (quantity: number, quantityFoil: number, quantityEtched = 0): FinishCounts => ({
  quantity,
  quantityFoil,
  quantityEtched,
});

describe('CountTabComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  function show(row: FinishCounts): HTMLElement {
    host.row = row;
    fixture.detectChanges();
    return tab();
  }
  const tab = () => fixture.nativeElement.querySelector('app-count-tab') as HTMLElement;
  /** What a sighted reader sees on the tab, glyphs included, tip left out. */
  const drawn = () => (tab().querySelector('.count-tab-face')?.textContent ?? '').trim();
  const number = () => tab().querySelector<HTMLElement>('.count-tab-total')!;

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('draws nothing and names nothing when no copy is owned', () => {
    const el = show(counts(0, 0, 0));
    expect(el.hidden).toBeTrue();
    expect(el.textContent!.trim()).toBe('');
    expect(el.getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-label')).toBeNull();
  });

  it('shows just the number for regular copies alone', () => {
    const el = show(counts(3, 0));
    expect(el.hidden).toBeFalse();
    expect(drawn()).toBe('3');
    expect(el.getAttribute('role')).toBe('img');
    expect(el.getAttribute('aria-label')).toBe('3 regular');
  });

  it('shows the total and one glyph per owned finish, named by the exact split', () => {
    const el = show(counts(2, 1, 2));
    // The gaps are drawn by the layout, so the text runs together.
    expect(drawn()).toBe('5✦◆');
    expect(el.getAttribute('aria-label')).toBe('2 regular · 1 foil · 2 etched');
    expect(el.querySelector('.count-tab-tip')!.textContent!.trim()).toBe(
      '2 regular · 1 foil · 2 etched',
    );
  });

  it('marks each glyph with its finish and hides every glyph from assistive tech', () => {
    const el = show(counts(0, 1, 2));
    const glyphs = Array.from(el.querySelectorAll<HTMLElement>('.count-tab-glyph'));
    expect(glyphs.map((g) => g.dataset['finish'])).toEqual(['foil', 'etched']);
    expect(el.querySelector('.count-tab-face')!.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('.count-tab-tip')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('adds where the copies are to the name', () => {
    host.where = 'in deck';
    const el = show(counts(1, 1));
    expect(el.getAttribute('aria-label')).toBe('1 regular · 1 foil in deck');
  });

  it('lays out compact on request', () => {
    host.compact = true;
    expect(show(counts(1, 0)).classList).toContain('compact');
    host.compact = false;
    expect(show(counts(1, 0)).classList).not.toContain('compact');
  });

  it('keeps a tap on the tab from opening the card under it', () => {
    show(counts(1, 0));
    tab().click();
    expect(host.opened).toBe(0);
  });

  describe('motion', () => {
    it('does not move on first render', () => {
      show(counts(2, 0));
      expect(tab().className).not.toMatch(/is-bump/);
      expect(number().getAnimations().length + tab().getAnimations().length).toBe(0);
    });

    it('bumps the tab when the count changes, and again on the next change', () => {
      show(counts(2, 0));
      show(counts(3, 0));
      const first = tab().className;
      expect(tab().className).toMatch(/is-bump-(a|b)/);
      show(counts(4, 0));
      expect(tab().className).toMatch(/is-bump-(a|b)/);
      expect(tab().className).not.toBe(first);
    });

    it('does not bump when the row changes but the total stays', () => {
      show(counts(2, 0));
      show(counts(1, 1));
      expect(tab().className).not.toMatch(/is-bump/);
    });

    it('bumps a count change on the same row', () => {
      show({ ...counts(2, 0), id: 'r1' } as FinishCounts);
      show({ ...counts(3, 0), id: 'r1' } as FinishCounts);
      expect(tab().className).toMatch(/is-bump-a/);
    });

    it('does not bump when a recycled cell shows another row', () => {
      show({ ...counts(2, 0), id: 'r1' } as FinishCounts);
      show({ ...counts(3, 0), id: 'r2' } as FinishCounts);
      expect(tab().className).not.toMatch(/is-bump/);
      // ...and that row's own next change does.
      show({ ...counts(4, 0), id: 'r2' } as FinishCounts);
      expect(tab().className).toMatch(/is-bump-a/);
    });
  });

  describe('long press', () => {
    const press = (type: string, pointerType = 'touch') =>
      tab().dispatchEvent(new PointerEvent(type, { pointerType, bubbles: true }));

    it('shows the split after a 500 ms touch press, and hides it on release', fakeAsync(() => {
      show(counts(2, 1));
      press('pointerdown');
      tick(499);
      fixture.detectChanges();
      expect(tab().classList).not.toContain('is-pressed');
      tick(1);
      fixture.detectChanges();
      expect(tab().classList).toContain('is-pressed');
      press('pointerup');
      fixture.detectChanges();
      expect(tab().classList).not.toContain('is-pressed');
    }));

    it('does not show the split when the finger lifts early', fakeAsync(() => {
      show(counts(2, 1));
      press('pointerdown');
      tick(300);
      press('pointercancel');
      tick(500);
      fixture.detectChanges();
      expect(tab().classList).not.toContain('is-pressed');
    }));

    it('leaves a mouse press alone: the pointer already hovers the split', fakeAsync(() => {
      show(counts(2, 1));
      press('pointerdown', 'mouse');
      tick(600);
      fixture.detectChanges();
      expect(tab().classList).not.toContain('is-pressed');
    }));

    describe('at the right edge', () => {
      const tip = () => tab().querySelector<HTMLElement>('.count-tab-tip')!;
      const right = () => tip().getBoundingClientRect().right;
      const tile = () => tab().parentElement!;
      const page = document.documentElement;

      /** Puts the tile's left edge `room` px from the page's right edge. */
      function placeTile(room: number): void {
        show(counts(2, 1, 1));
        tile().style.cssText = `position: fixed; top: 0; left: ${page.clientWidth - room}px`;
      }

      it('moves the tip back onto the page when the pointer enters the tile', () => {
        placeTile(30);
        expect(right()).toBeGreaterThan(page.clientWidth);
        tile().dispatchEvent(new PointerEvent('pointerenter'));
        expect(right()).toBeCloseTo(page.clientWidth, 0);
      });

      it('keeps the tip on the page when the pointer comes back to the tile', () => {
        placeTile(30);
        tile().dispatchEvent(new PointerEvent('pointerenter'));
        tile().dispatchEvent(new PointerEvent('pointerenter'));
        expect(right()).toBeCloseTo(page.clientWidth, 0);
      });

      it('moves the tip back when focus enters the tile', () => {
        placeTile(30);
        tile().dispatchEvent(new FocusEvent('focusin'));
        expect(right()).toBeCloseTo(page.clientWidth, 0);
      });

      it('moves the tip back for a held finger', fakeAsync(() => {
        placeTile(30);
        press('pointerdown');
        tick(500);
        expect(right()).toBeCloseTo(page.clientWidth, 0);
        press('pointerup');
      }));

      it('keeps the tip inside a pane that clips it', () => {
        show(counts(2, 1, 1));
        const pane = tile().parentElement!;
        pane.style.cssText = 'position: fixed; top: 0; left: 0; width: 200px; overflow: hidden';
        tile().style.cssText = 'position: relative; margin-left: 180px';
        tile().dispatchEvent(new PointerEvent('pointerenter'));
        expect(right()).toBeCloseTo(200, 0);
      });

      it('leaves a tip with room in place, also after it had to move', () => {
        placeTile(30);
        tile().dispatchEvent(new PointerEvent('pointerenter'));
        tile().style.left = '0';
        tile().dispatchEvent(new PointerEvent('pointerenter'));
        expect(tip().getBoundingClientRect().left).toBeCloseTo(
          tab().getBoundingClientRect().left,
          0,
        );
      });

      for (const event of ['pointerenter', 'focusin'])
        it(`stops listening to a tile that outlives the tab (${event})`, () => {
          const el = show(counts(2, 1, 1));
          const kept = tile();
          fixture.destroy();
          kept.append(el);
          document.body.append(kept);
          el.style.setProperty('--count-tab-tip-back', '7px');
          kept.dispatchEvent(new Event(event));
          kept.remove();
          expect(el.style.getPropertyValue('--count-tab-tip-back')).toBe('7px');
        });

      it('has nothing to move while no copy is owned', () => {
        show(counts(0, 0));
        tile().dispatchEvent(new PointerEvent('pointerenter'));
        expect(tab().style.getPropertyValue('--count-tab-tip-back')).toBe('');
      });
    });

    describe('Escape', () => {
      const tip = () => tab().querySelector<HTMLElement>('.count-tab-tip')!;
      const shown = () => getComputedStyle(tip()).visibility === 'visible';
      const escape = () =>
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const tile = () => tab().parentElement!;

      function holdUntilShown(): void {
        show(counts(2, 1));
        press('pointerdown');
        tick(500);
        fixture.detectChanges();
        expect(shown()).toBeTrue();
      }

      it('puts a showing split away without moving the pointer or focus', fakeAsync(() => {
        holdUntilShown();
        escape();
        fixture.detectChanges();
        expect(shown()).toBeFalse();
        // The hover or focus rules alone do not bring it back while the reader stays put.
        tab().style.setProperty('--count-tab-tip', 'visible');
        expect(shown()).toBeFalse();
      }));

      it('brings the split back once the pointer leaves the tile and returns', fakeAsync(() => {
        holdUntilShown();
        escape();
        fixture.detectChanges();
        tile().dispatchEvent(new MouseEvent('mouseleave'));
        fixture.detectChanges();
        tab().style.setProperty('--count-tab-tip', 'visible');
        expect(shown()).toBeTrue();
      }));

      it('keeps the split away while focus moves inside the tile, and back once it leaves', fakeAsync(() => {
        holdUntilShown();
        escape();
        fixture.detectChanges();
        tab().style.setProperty('--count-tab-tip', 'visible');
        tile().dispatchEvent(new FocusEvent('focusout', { relatedTarget: tab() }));
        fixture.detectChanges();
        expect(shown()).toBeFalse();
        tile().dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body }));
        fixture.detectChanges();
        expect(shown()).toBeTrue();
      }));

      it('leaves a hidden split alone, so a later hover still shows it', fakeAsync(() => {
        show(counts(2, 1));
        escape();
        fixture.detectChanges();
        expect(tab().classList).not.toContain('is-dismissed');
        tab().style.setProperty('--count-tab-tip', 'visible');
        expect(shown()).toBeTrue();
      }));
    });

    it('keeps the long press from raising the context menu while the split shows', fakeAsync(() => {
      show(counts(2, 1));
      const early = new MouseEvent('contextmenu', { cancelable: true, bubbles: true });
      tab().dispatchEvent(early);
      expect(early.defaultPrevented).toBeFalse();
      press('pointerdown');
      tick(500);
      const menu = new MouseEvent('contextmenu', { cancelable: true, bubbles: true });
      tab().dispatchEvent(menu);
      expect(menu.defaultPrevented).toBeTrue();
      press('pointerleave');
    }));
  });
});
