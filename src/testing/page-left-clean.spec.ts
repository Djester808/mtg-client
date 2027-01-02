import { hideRunReport, keepPage } from './page-left-clean';

describe('The page between two specs (MtgEngine#1215)', () => {
  // Two alike: the order is random, and whichever runs second sees what the first left.
  for (const which of ['one', 'the other']) {
    it(`is as it was, whatever an earlier spec left on it (${which})`, () => {
      const root = document.documentElement;
      expect(root.classList).not.toContain('left-by-a-spec');
      expect(root.getAttribute('data-left-by-a-spec')).toBeNull();
      expect(document.body.style.getPropertyValue('--left-by-a-spec')).toBe('');

      root.classList.add('left-by-a-spec');
      root.setAttribute('data-left-by-a-spec', 'yes');
      document.body.style.setProperty('--left-by-a-spec', '1');
    });
  }

  it('puts changed, added and removed attributes back', () => {
    const page = document.implementation.createHTMLDocument('');
    page.documentElement.setAttribute('class', 'was-there');
    page.body.setAttribute('style', 'color: red;');
    const restore = keepPage(page);

    page.documentElement.setAttribute('class', 'changed');
    page.documentElement.setAttribute('data-navigation', 'top');
    page.body.removeAttribute('style');
    restore();

    expect(page.documentElement.getAttribute('class')).toBe('was-there');
    expect(page.documentElement.hasAttribute('data-navigation')).toBeFalse();
    expect(page.body.getAttribute('style')).toBe('color: red;');
  });

  it("starts a fixture at the top of the body: the run's report takes no room", () => {
    if (location.pathname.endsWith('/debug.html')) pending('the debug page shows the report');
    // Its own report, as tall as one after failures: only some reporters draw one.
    const report = document.createElement('div');
    report.className = 'jasmine_html-reporter';
    report.style.height = '800px';
    document.body.prepend(report);
    const fixture = document.body.appendChild(document.createElement('div'));
    document.body.scrollTop = 0;
    const { top } = fixture.getBoundingClientRect();
    fixture.remove();
    report.remove();

    expect(top).toBe(0);
  });

  for (const [path, styles] of [
    ['/context.html', 1],
    ['/debug.html', 0],
  ] as const) {
    it(`adds ${styles} style to hide the report on ${path}`, () => {
      const page = document.implementation.createHTMLDocument('');
      hideRunReport(page, path);
      expect(page.head.querySelectorAll('style').length).toBe(styles);
    });
  }
});
