import { HOSTILE_SYMBOLS, scriptSurface } from './xss-payloads';

// The pipe specs trust this check to notice an attribute a hostile symbol opened, so what it
// lets through for a glyph's spoken name is pinned here.
describe('scriptSurface', () => {
  it('passes a glyph that is named in words or hidden', () => {
    expect(
      scriptSurface(
        '<i class="ms ms-2" role="img" aria-label="2 generic, one half, ∞ or ½"></i>' +
          '<i class="ms ms-w" aria-hidden="true"></i>',
      ),
    ).toEqual([]);
  });

  it('reports a spoken name holding anything but words', () => {
    expect(scriptSurface('<i aria-label="(white"></i>')).toEqual(['aria-label "(white" on <i>']);
    expect(scriptSurface('<i aria-label="white;"></i>')).toEqual(['aria-label "white;" on <i>']);
    expect(scriptSurface('<i aria-label=""></i>')).toEqual(['aria-label "" on <i>']);
  });

  it('reports every hostile symbol written into an attribute unescaped', () => {
    for (const symbol of HOSTILE_SYMBOLS) {
      expect(scriptSurface(`<i class="${symbol.slice(1, -1)}"></i>`))
        .withContext(symbol)
        .not.toEqual([]);
    }
  });

  it('reports a glyph’s attributes on any other element', () => {
    expect(scriptSurface('<a role="img" aria-hidden="true"></a>')).toEqual([
      'role "img" on <a>',
      'aria-hidden "true" on <a>',
    ]);
  });

  it('reports a glyph turned into a control, or hidden with anything but true', () => {
    for (const role of ['button', 'button img', 'img button'])
      expect(scriptSurface(`<i role="${role}"></i>`)).toEqual([`role "${role}" on <i>`]);
    for (const hidden of ['false', 'untrue', 'true false'])
      expect(scriptSurface(`<i aria-hidden="${hidden}"></i>`)).toEqual([
        `aria-hidden "${hidden}" on <i>`,
      ]);
  });

  it('still reports any other attribute on a glyph', () => {
    expect(scriptSurface('<i title="white"></i>')).toEqual(['attribute title on <i>']);
  });
});
