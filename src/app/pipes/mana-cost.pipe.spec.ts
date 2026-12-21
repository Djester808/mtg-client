import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { ManaCostPipe } from './mana-cost.pipe';
import { HOSTILE_SYMBOLS, scriptSurface } from '../testing/xss-payloads';

describe('ManaCostPipe', () => {
  let pipe: ManaCostPipe;

  beforeEach(() => {
    pipe = new ManaCostPipe(TestBed.inject(DomSanitizer));
  });

  function html(input: string | null | undefined): string {
    const result = pipe.transform(input);
    if (!result) return '';
    return (result as any).changingThisBreaksApplicationSecurity ?? String(result);
  }

  it('returns empty string for null, undefined and empty', () => {
    expect(pipe.transform(null)).toBe('');
    expect(pipe.transform(undefined)).toBe('');
    expect(pipe.transform('')).toBe('');
  });

  it('renders a cost as one glyph per symbol, the first naming the whole cost', () => {
    expect(html('{2}{W/U}{G/U/P}')).toBe(
      '<i class="ms ms-cost ms-shadow ms-2" role="img" ' +
        'aria-label="2 generic, white or blue, Phyrexian green or blue"></i>' +
        '<i class="ms ms-cost ms-shadow ms-wu" aria-hidden="true"></i>' +
        '<i class="ms ms-cost ms-shadow ms-gup" aria-hidden="true"></i>',
    );
  });

  it('renders {T} as the tap glyph, not ms-t', () => {
    expect(html('{T}')).toContain('ms-tap');
  });

  it('turns a split card separator newline into <br>', () => {
    expect(html('{R}\n{G}')).toContain('<br>');
  });

  // Issue #23: this pipe trusts its output with bypassSecurityTrustHtml and used to do
  // no escaping at all.

  it('escapes markup in its input before building HTML', () => {
    const out = html(`<img src=x onerror=alert(1)> // {W}`);
    expect(scriptSurface(out)).toEqual([]);
    expect(out).toContain('&lt;img');
  });

  for (const payload of HOSTILE_SYMBOLS) {
    it(`renders ${payload} with no attribute or element of its own`, () => {
      expect(scriptSurface(html(`{1}${payload}{W}`))).toEqual([]);
    });
  }
});
