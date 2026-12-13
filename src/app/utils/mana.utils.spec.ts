import { isManaSymbol, renderManaSymbols, symbolToClass } from './mana.utils';

describe('symbolToClass', () => {
  it('maps action symbols by name, not by letter', () => {
    // The naive copy this replaced rendered {T} as the nonexistent ms-t.
    expect(symbolToClass('T')).toBe('ms-tap');
    expect(symbolToClass('Q')).toBe('ms-untap');
  });

  it('maps the five colors, colorless, and X', () => {
    expect(symbolToClass('W')).toBe('ms-w');
    expect(symbolToClass('u')).toBe('ms-u');
    expect(symbolToClass('C')).toBe('ms-c');
    expect(symbolToClass('X')).toBe('ms-x');
  });

  it('maps generic mana numbers', () => {
    expect(symbolToClass('0')).toBe('ms-0');
    expect(symbolToClass('15')).toBe('ms-15');
  });

  it('maps hybrid and phyrexian costs', () => {
    expect(symbolToClass('W/U')).toBe('ms-wu');
    expect(symbolToClass('2/W')).toBe('ms-2w');
    expect(symbolToClass('W/P')).toBe('ms-wp');
  });

  it('maps the special symbols to the classes mana-font defines', () => {
    expect(symbolToClass('G/U/P')).toBe('ms-gup');
    expect(symbolToClass('∞')).toBe('ms-infinity');
    expect(symbolToClass('½')).toBe('ms-1-2');
    expect(symbolToClass('CHAOS')).toBe('ms-chaos');
    expect(symbolToClass('PW')).toBe('ms-planeswalker');
    expect(symbolToClass('E')).toBe('ms-e');
    expect(symbolToClass('S')).toBe('ms-s');
    expect(symbolToClass('20')).toBe('ms-20');
    expect(symbolToClass('100')).toBe('ms-100');
    expect(symbolToClass('1000000')).toBe('ms-1000000');
  });

  it('falls back to colorless for unknown symbols', () => {
    expect(symbolToClass('FOO')).toBe('ms-c');
  });

  // Issue #23: the class is written into a class="…" attribute of trusted HTML.
  const HOSTILE = [
    `x/y" onmouseover="alert(1)`,
    `x/y' onmouseover='alert(1)`,
    `X/Y" ONMOUSEOVER="ALERT(1)`,
    `x/y"><img src=x onerror=alert(1)>`,
    `x/y&quot; onmouseover=&quot;alert(1)`,
    `javascript:alert(1)/x`,
    `a/b c`,
    `w/u\n`,
    `1 2`,
    `<script>`,
    '',
  ];
  for (const sym of HOSTILE) {
    it(`returns only an ms-[a-z0-9-] class for ${JSON.stringify(sym)}`, () => {
      expect(symbolToClass(sym)).toMatch(/^ms-[a-z0-9-]+$/);
    });
  }

  it('falls back to colorless for anything outside the symbol syntax', () => {
    expect(symbolToClass(`x/y" onmouseover="alert(1)`)).toBe('ms-c');
    expect(symbolToClass('javascript:alert(1)/x')).toBe('ms-c');
  });

  it('recognises only well-formed symbols', () => {
    for (const s of ['W', 'w', '2/W', 'G/U/P', '∞', '½', 'CHAOS', '1000000']) {
      expect(isManaSymbol(s)).withContext(s).toBeTrue();
    }
    for (const s of HOSTILE) {
      expect(isManaSymbol(s)).withContext(s).toBeFalse();
    }
  });
});

describe('renderManaSymbols', () => {
  it('turns symbols into glyphs and leaves other brace pairs as text', () => {
    expect(renderManaSymbols('{T}: Add {G/U/P}. {not a symbol}')).toBe(
      '<i class="ms ms-cost ms-shadow ms-tap"></i>: Add ' +
        '<i class="ms ms-cost ms-shadow ms-gup"></i>. {not a symbol}',
    );
  });
});
