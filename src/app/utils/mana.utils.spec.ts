import { renderManaSymbols, symbolToClass } from './mana.utils';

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
    // Harmless letters, but no half of a symbol is this long.
    expect(symbolToClass('W/ABCD')).toBe('ms-c');
  });

  it('draws only well-formed symbols', () => {
    for (const s of ['W', 'w', '2/W', 'G/U/P', '∞', '½', 'CHAOS', '1000000']) {
      expect(renderManaSymbols(`{${s}}`))
        .withContext(s)
        .toContain(symbolToClass(s));
    }
    for (const s of HOSTILE) {
      expect(renderManaSymbols(`{${s}}`))
        .withContext(s)
        .toBe(`{${s}}`);
    }
  });
});

describe('renderManaSymbols', () => {
  /** The text a screen reader is given: plain text, and each image's name in brackets. */
  function spoken(text: string): string {
    const box = document.createElement('div');
    box.innerHTML = renderManaSymbols(text);
    for (const hidden of Array.from(box.querySelectorAll('[aria-hidden="true"]'))) hidden.remove();
    for (const glyph of Array.from(box.querySelectorAll('i')))
      glyph.replaceWith(`[${glyph.role} ${glyph.getAttribute('aria-label')}]`);
    return box.textContent!;
  }

  it('turns symbols into glyphs and leaves other brace pairs as text', () => {
    expect(renderManaSymbols('{T}: Add {G/U/P}{2}. {not a symbol}')).toBe(
      '<i class="ms ms-cost ms-shadow ms-tap" role="img" aria-label="tap"></i>: Add ' +
        '<i class="ms ms-cost ms-shadow ms-gup" role="img" aria-label="Phyrexian green or blue, 2 generic"></i>' +
        '<i class="ms ms-cost ms-shadow ms-2" aria-hidden="true"></i>. {not a symbol}',
    );
  });

  const WORDS: [string, string][] = [
    ['2', '2 generic'],
    ['0', '0 generic'],
    ['1000000', '1000000 generic'],
    ['X', 'X'],
    ['Y', 'Y'],
    ['Z', 'Z'],
    // Near misses of a number and of the Phyrexian half are read as written.
    ['A1', 'A1'],
    ['1A', '1A'],
    ['P', 'pawprint'],
    ['W/XP', 'white or XP'],
    ['W/PW', 'white or planeswalker'],
    ['W', 'white'],
    ['U', 'blue'],
    ['B', 'black'],
    ['R', 'red'],
    ['G', 'green'],
    ['C', 'colorless'],
    ['w', 'white'],
    ['S', 'snow'],
    ['T', 'tap'],
    ['Q', 'untap'],
    ['E', 'energy'],
    ['CHAOS', 'chaos'],
    ['PW', 'planeswalker'],
    ['∞', 'infinite'],
    ['½', 'one half'],
    ['A', 'acorn'],
    ['TK', 'ticket'],
    ['D', 'land drop'],
    ['L', 'legendary'],
    ['H', 'Phyrexian'],
    ['HW', 'half white'],
    ['HR', 'half red'],
    ['W/U', 'white or blue'],
    ['2/W', '2 generic or white'],
    ['C/R', 'colorless or red'],
    ['W/P', 'Phyrexian white'],
    ['g/u/p', 'Phyrexian green or blue'],
  ];
  for (const [sym, words] of WORDS) {
    it(`reads {${sym}} as "${words}"`, () => {
      expect(spoken(`{${sym}}`)).toBe(`[img ${words}]`);
    });
  }

  it('reads a word it draws as an unknown symbol as the word the user wrote', () => {
    expect(spoken('{hello}')).toBe('[img hello]');
  });

  it('gives neighbouring symbols one name, and symbols with text between them their own', () => {
    expect(spoken('{2}{W}{U}')).toBe('[img 2 generic, white, blue]');
    expect(spoken('{1}{R} // {T}, {G}')).toBe('[img 1 generic, red] // [img tap], [img green]');
  });
});
