import { StyledFrame, styledFrame } from '../testing/styled-frame';

/**
 * The full-screen phone sheets in global.scss: below $bp-phone each deck drawer and the card
 * search panel becomes a fixed sheet from the bar's bottom edge to the screen's. Their rules
 * are global and width-gated, so they are laid out at 375px in a styled frame rather than at
 * whatever width the Karma window has.
 *
 * A desktop browser has no home indicator: --safe-bottom stands in for
 * env(safe-area-inset-bottom), which is all the token reads on a phone.
 */
describe('Full-screen phone sheets and the home indicator', () => {
  let phone: StyledFrame;

  beforeEach(async () => {
    phone = await styledFrame(375, 667);
    phone.doc.documentElement.style.setProperty('--safe-bottom', '34px');
  });

  afterEach(() => phone.frame.remove());

  const SHEETS: [string, string][] = [
    ['card search panel', '<app-card-search-panel class="is-open"></app-card-search-panel>'],
    [
      'deck side panel',
      '<app-deck-detail><div class="side-panel is-open"></div></app-deck-detail>',
    ],
    [
      'deck suggestions drawer',
      '<app-deck-detail><div class="suggestions-panel-wrap is-open"></div></app-deck-detail>',
    ],
    [
      'mana suggestions drawer',
      '<app-deck-detail><div class="mana-panel-wrap is-open"></div></app-deck-detail>',
    ],
    [
      'refine drawer',
      '<app-deck-detail><div class="refine-panel-wrap is-open"></div></app-deck-detail>',
    ],
  ];

  for (const [name, html] of SHEETS) {
    it(`pads the ${name} so its last row scrolls clear of the indicator`, () => {
      phone.doc.body.innerHTML = html;
      const sheet = phone.doc.querySelector<HTMLElement>('.is-open')!;
      const style = phone.win.getComputedStyle(sheet);
      expect(style.position).withContext('laid out as the phone sheet').toBe('fixed');
      expect(style.paddingBottom).toBe('34px');
    });
  }
});
