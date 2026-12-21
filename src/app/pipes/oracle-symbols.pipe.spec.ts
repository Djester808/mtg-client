import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { OracleSymbolsPipe } from './oracle-symbols.pipe';
import { KeywordLinkService } from '../services/keyword-link.service';
import { HOSTILE_SYMBOLS, scriptSurface } from '../testing/xss-payloads';

describe('OracleSymbolsPipe', () => {
  let pipe: OracleSymbolsPipe;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });

    // The keyword terms come from the API now instead of a const array in the pipe, so
    // the spec has to hand the service its table before any link can be asserted.
    const keywords = TestBed.inject(KeywordLinkService);
    keywords.load().subscribe();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/rules/keyword-links')
      .flush([
        { match: 'Double Strike', keyword: 'Double Strike' },
        { match: 'Trample', keyword: 'Trample' },
        { match: 'Cascade', keyword: 'Cascade' },
        { match: 'Flying', keyword: 'Flying' },
      ]);

    pipe = new OracleSymbolsPipe(TestBed.inject(DomSanitizer), keywords);
  });

  function html(input: string | null | undefined): string {
    const result = pipe.transform(input);
    if (!result) return '';
    return (result as any).changingThisBreaksApplicationSecurity ?? String(result);
  }

  // ---- Null / empty -------------------------------------------

  it('returns empty string for null', () => expect(pipe.transform(null)).toBe(''));
  it('returns empty string for undefined', () => expect(pipe.transform(undefined)).toBe(''));
  it('returns empty string for empty string', () => expect(pipe.transform('')).toBe(''));

  // ---- Mana symbols -------------------------------------------

  it('converts {W} to white mana icon', () => {
    expect(html('{W}')).toContain('ms-w');
  });

  it('converts {U} to blue mana icon', () => {
    expect(html('{U}')).toContain('ms-u');
  });

  it('converts {B} to black mana icon', () => {
    expect(html('{B}')).toContain('ms-b');
  });

  it('converts {R} to red mana icon', () => {
    expect(html('{R}')).toContain('ms-r');
  });

  it('converts {G} to green mana icon', () => {
    expect(html('{G}')).toContain('ms-g');
  });

  it('converts {T} to tap icon', () => {
    expect(html('{T}')).toContain('ms-tap');
  });

  it('converts {C} to colorless icon', () => {
    expect(html('{C}')).toContain('ms-c');
  });

  it('converts numeric mana {3}', () => {
    expect(html('{3}')).toContain('ms-3');
  });

  it('converts {X} to X icon', () => {
    expect(html('{X}')).toContain('ms-x');
  });

  it('converts hybrid mana {W/U}', () => {
    expect(html('{W/U}')).toContain('ms-wu');
  });

  it('wraps each symbol in ms ms-cost ms-shadow classes', () => {
    const result = html('{W}');
    expect(result).toContain('class="ms ms-cost ms-shadow ms-w"');
  });

  // ---- Loyalty abilities --------------------------------------

  // The glyph replaces the number, so without a name a screen reader is told nothing.
  const LOYALTY: [string, string, string][] = [
    ['+1', 'ms-loyalty-up ms-loyalty-1', 'plus 1 loyalty'],
    ['−2', 'ms-loyalty-down ms-loyalty-2', 'minus 2 loyalty'],
    ['-12', 'ms-loyalty-down ms-loyalty-12', 'minus 12 loyalty'],
    ['−X', 'ms-loyalty-down ms-loyalty-x', 'minus X loyalty'],
    ['0', 'ms-loyalty-zero ms-loyalty-0', '0 loyalty'],
  ];
  for (const [cost, cls, words] of LOYALTY) {
    it(`draws the loyalty cost ${cost} and reads it as "${words}"`, () => {
      expect(html(`${cost}: Do it.`)).toBe(
        `<i class="ms ${cls}" role="img" aria-label="${words}"></i>: Do it.`,
      );
    });
  }

  it('keeps a number that is no loyalty cost as the text the user wrote', () => {
    for (const line of ['1: Sol Ring', '10: Forest', 'X: the rest']) expect(html(line)).toBe(line);
  });

  it('gives a loyalty cost no attribute from the text after it', () => {
    expect(scriptSurface(html(`+1" onload="alert(1): x\n+1:" onload="alert(1)`))).toEqual([]);
  });

  it('converts +1 loyalty ability to loyalty-up icon', () => {
    const result = html('+1: Do something.');
    expect(result).toContain('ms-loyalty-up');
    expect(result).toContain('ms-loyalty-1');
  });

  it('converts −2 loyalty ability (unicode minus) to loyalty-down icon', () => {
    const result = html('−2: Do something.');
    expect(result).toContain('ms-loyalty-down');
    expect(result).toContain('ms-loyalty-2');
  });

  it('converts -2 loyalty ability (hyphen minus) to loyalty-down icon', () => {
    const result = html('-2: Do something.');
    expect(result).toContain('ms-loyalty-down');
  });

  it('converts 0 loyalty ability to loyalty-zero icon', () => {
    const result = html('0: Do something.');
    expect(result).toContain('ms-loyalty-zero');
  });

  it('converts loyalty ability after <br> (mid-text)', () => {
    const result = html('First ability.\n+1: Draw a card.');
    expect(result).toContain('ms-loyalty-up');
  });

  // ---- Newlines -----------------------------------------------

  it('converts newlines to <br>', () => {
    expect(html('Line one\nLine two')).toContain('<br>');
  });

  // ---- Keyword links ------------------------------------------

  it('linkifies Flying keyword', () => {
    const result = html('Flying');
    expect(result).toContain('kw-link');
    expect(result).toContain('kw=Flying');
  });

  it('linkifies Trample keyword', () => {
    expect(html('Trample')).toContain('kw=Trample');
  });

  it('linkifies Double Strike (multi-word keyword)', () => {
    expect(html('Double Strike')).toContain('kw=Double%20Strike');
  });

  it('linkifies a keyword the old hardcoded list did not carry', () => {
    // The pipe used to know sixteen keywords copied from a C# enum; a card reading
    // "Cascade" got plain text.
    expect(html('Cascade')).toContain('kw=Cascade');
  });

  it('does not double-linkify keywords inside existing tags', () => {
    const input = '<a href="/kb?kw=Flying">Flying</a>';
    const result = html(input);
    // Should not contain nested <a> tags
    expect((result.match(/<a /g) ?? []).length).toBe(1);
  });

  // ---- HTML escaping ------------------------------------------

  it('escapes < and > in plain text', () => {
    const result = html('<b>bold</b>');
    expect(result).toContain('&lt;b&gt;');
    expect(result).not.toContain('<b>');
  });

  it('escapes & in plain text', () => {
    expect(html('A & B')).toContain('&amp;');
  });

  // ---- Hostile user text (issue #23) --------------------------
  // Forum post descriptions, deck descriptions and profile comments go through this pipe,
  // and its output is trusted with bypassSecurityTrustHtml, so it must never carry a
  // script surface of its own.

  for (const payload of HOSTILE_SYMBOLS) {
    it(`renders ${payload} with no attribute or element of its own`, () => {
      expect(scriptSurface(html(`Before ${payload} after Flying {W}`))).toEqual([]);
    });
  }

  it('leaves a hostile symbol readable as the text the user wrote', () => {
    const t = document.createElement('template');
    t.innerHTML = html(`{x/y" onmouseover="alert(1)}`);
    expect(t.content.textContent).toBe(`{x/y" onmouseover="alert(1)}`);
    expect(t.content.querySelector('i')).toBeNull();
  });

  it('escapes double and single quotes in plain text', () => {
    const result = html(`say "hi" and 'bye'`);
    expect(result).toContain('&quot;hi&quot;');
    expect(result).toContain('&#39;bye&#39;');
  });

  it('does not let a keyword link carry an injected attribute', () => {
    expect(scriptSurface(html(`Flying" onmouseover="alert(1)`))).toEqual([]);
  });

  // ---- Real Scryfall symbols keep rendering -------------------

  const REAL: [string, string][] = [
    ['{W}', 'ms-w'],
    ['{2/W}', 'ms-2w'],
    ['{W/P}', 'ms-wp'],
    ['{G/U/P}', 'ms-gup'],
    ['{T}', 'ms-tap'],
    ['{Q}', 'ms-untap'],
    ['{E}', 'ms-e'],
    ['{S}', 'ms-s'],
    ['{X}', 'ms-x'],
    ['{∞}', 'ms-infinity'],
    ['{½}', 'ms-1-2'],
    ['{CHAOS}', 'ms-chaos'],
    ['{PW}', 'ms-planeswalker'],
    ['{0}', 'ms-0'],
    ['{20}', 'ms-20'],
    ['{100}', 'ms-100'],
    ['{1000000}', 'ms-1000000'],
  ];
  for (const [sym, cls] of REAL) {
    it(`renders ${sym} as ${cls}`, () => {
      expect(html(sym)).toContain(`<i class="ms ms-cost ms-shadow ${cls}" `);
    });
  }

  it('does not link a keyword inside a symbol’s spoken name', () => {
    // {flying} is symbol-shaped, so the word goes into the glyph's aria-label.
    const out = html('{flying} Flying');
    expect(out).toContain('aria-label="flying"');
    expect(out.match(/class="kw-link"/g)?.length).toBe(1);
  });
});
