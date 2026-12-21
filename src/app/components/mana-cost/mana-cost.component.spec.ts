import { TestBed } from '@angular/core/testing';
import { ManaCostComponent } from './mana-cost.component';

describe('ManaCostComponent', () => {
  function draw(cost: string | null): HTMLElement {
    const fixture = TestBed.createComponent(ManaCostComponent);
    fixture.componentRef.setInput('cost', cost);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  /** What assistive technology is given: each image's name, and whether any glyph is exposed. */
  function read(el: HTMLElement) {
    return {
      images: Array.from(el.querySelectorAll('[role="img"]')).map((n) =>
        n.getAttribute('aria-label'),
      ),
      exposedGlyphs: el.querySelectorAll('i:not([aria-hidden="true"])').length,
    };
  }

  it('reads a Scryfall cost as one image named in words, with every glyph hidden', () => {
    const el = draw('{X}{2}{W/U}{G/P}{S}');
    expect(el.querySelectorAll('i').length).toBe(5);
    expect(read(el)).toEqual({
      images: ['X, 2 generic, white or blue, Phyrexian green, snow'],
      exposedGlyphs: 0,
    });
  });

  it('reads a cost written without braces the same way', () => {
    const el = draw('12WC');
    expect(el.querySelectorAll('i').length).toBe(3);
    expect(read(el)).toEqual({ images: ['12 generic, white, colorless'], exposedGlyphs: 0 });
  });

  it('draws each symbol with its own mana-font glyph', () => {
    const glyphs = (cost: string) =>
      Array.from(draw(cost).querySelectorAll('i')).map((i) =>
        Array.from(i.classList).filter((c) => !['ms', 'ms-cost', 'ms-shadow'].includes(c)),
      );
    expect(glyphs('{X}{12}{W/U}{G/U/P}{2/G}{T}{chaos}')).toEqual([
      ['ms-x'],
      ['ms-12'],
      ['ms-wu'],
      ['ms-gup'],
      ['ms-2g'],
      ['ms-tap'],
      ['ms-chaos'],
    ]);
    // Without braces, a character that is no symbol draws as colorless.
    expect(glyphs('12w?')).toEqual([['ms-12'], ['ms-w'], ['ms-c']]);
  });

  it('offers no unnamed image for a card with no cost', () => {
    const unset = TestBed.createComponent(ManaCostComponent);
    unset.detectChanges();
    for (const el of [draw(''), draw(null), unset.nativeElement as HTMLElement]) {
      expect(read(el).images).toEqual([]);
      expect(el.querySelector('[aria-label]')).toBeNull();
    }
  });
});
