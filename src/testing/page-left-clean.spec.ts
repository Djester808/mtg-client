import { keepPage } from './page-left-clean';

describe('The page between two specs (MtgEngine#1215)', () => {
  // Two alike: the order is random, and whichever runs second sees what the first left.
  for (const which of ['one', 'the other']) {
    it(`is as it was, whatever an earlier spec left on it (${which})`, () => {
      const root = document.documentElement;
      expect(root.classList).not.toContain('left-by-a-spec');
      expect(root.getAttribute('data-left-by-a-spec')).toBeNull();
      expect(document.body.style.getPropertyValue('--left-by-a-spec')).toBe('');
      expect(document.getElementById('left-by-a-spec')).toBeNull();

      root.classList.add('left-by-a-spec');
      root.setAttribute('data-left-by-a-spec', 'yes');
      document.body.style.setProperty('--left-by-a-spec', '1');
      document.body.appendChild(document.createElement('div')).id = 'left-by-a-spec';
    });
  }

  it('puts changed and removed attributes back, and takes away only what came later', () => {
    const page = document.implementation.createHTMLDocument('');
    page.documentElement.setAttribute('class', 'was-there');
    page.body.setAttribute('style', 'color: red;');
    const own = page.body.appendChild(page.createElement('main'));
    const restore = keepPage(page);

    page.documentElement.setAttribute('class', 'changed');
    page.documentElement.setAttribute('data-navigation', 'top');
    page.body.removeAttribute('style');
    page.body.appendChild(page.createElement('div'));
    const gone = restore();

    expect(page.documentElement.getAttribute('class')).toBe('was-there');
    expect(page.documentElement.hasAttribute('data-navigation')).toBeFalse();
    expect(page.body.getAttribute('style')).toBe('color: red;');
    expect(Array.from(page.body.children)).toEqual([own]);
    expect(gone.map((el) => el.tagName)).toEqual(['DIV']);
  });
});
