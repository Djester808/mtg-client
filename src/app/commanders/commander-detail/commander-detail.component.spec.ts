import { BehaviorSubject, Subject, of } from 'rxjs';
import { convertToParamMap } from '@angular/router';
import { CommanderDetailComponent } from './commander-detail.component';
import { AppComponent } from '../../app.component';
import { mountStyled, StyledFrame, styledFrame } from '../../testing/styled-frame';
import { navBarBottom } from '../../shared/shell-metrics';

/**
 * The hero laid out inside the real shell (.app-content and its stylesheet), so the bar's
 * clearance comes from where the app puts it. --safe-top stands in for
 * env(safe-area-inset-top): 59px is an iPhone 15 Pro in portrait, 0 is any screen without
 * a notch. The hero must start at the bar's bottom edge and keep its own 68px below it at
 * every inset: less and the back link slides under the bar, more and the inset is counted
 * twice (MtgEngine#257).
 */
describe('CommanderDetailComponent hero under the bar', () => {
  const HERO = `<div class="commander-detail-page"><div class="cd-hero">
    <div class="cd-hero-bg"></div>
    <div class="cd-hero-content">
      <div class="cd-card-wrap"><div class="cd-card-placeholder"><span>A</span></div></div>
      <div class="cd-hero-info">
        <div class="cd-back"><a class="back-link">Commander Hub</a></div>
        <h1 class="cd-name">Atraxa, Praetors' Voice</h1>
      </div>
    </div>
  </div></div>`;
  const frames: StyledFrame[] = [];
  afterEach(() => frames.splice(0).forEach((f) => f.frame.remove()));

  it('draws a compact selected bracket with a scaled label', async () => {
    const f = await styledFrame(375, 667);
    frames.push(f);
    const host = mountStyled(
      f,
      'app-commander-detail',
      '<button class="deck-chip bracket-1" role="radio" aria-checked="true">B1</button>',
      CommanderDetailComponent,
    );
    const chip = host.querySelector('button')!;
    const style = f.doc.defaultView!.getComputedStyle(chip);
    expect(style.height).toBe('28px');
    expect(style.borderRadius).toBe('8px');
    expect(style.fontSize).toBe('12px');
    f.doc.documentElement.style.setProperty('--text-scale', '2');
    expect(style.fontSize).toBe('24px');
  });

  const cases = [
    { name: 'a 375 phone, no notch', w: 375, h: 667, top: 0 },
    { name: 'a 1280 desktop', w: 1280, h: 800, top: 0 },
    { name: 'an iPhone 15 Pro in portrait', w: 393, h: 852, top: 59 },
  ];
  for (const c of cases) {
    it(`starts at the bar and keeps 68px of its own below it on ${c.name}`, async () => {
      const f = await styledFrame(c.w, c.h);
      frames.push(f);
      f.doc.documentElement.style.setProperty('--safe-top', `${c.top}px`);
      const shell = mountStyled(
        f,
        'app-root',
        '<div class="app-shell"><main class="app-content"></main></div>',
        AppComponent,
      );
      const page = mountStyled(f, 'app-commander-detail', HERO, CommanderDetailComponent);
      shell.querySelector('main')!.appendChild(page);

      const bar = navBarBottom(f.doc);
      const box = (sel: string) => page.querySelector(sel)!.getBoundingClientRect();
      expect(bar)
        .withContext('bar bottom')
        .toBe(52 + c.top);
      expect(box('.cd-hero').top).withContext('hero starts at the bar').toBe(bar);
      expect(box('.cd-hero-content').top - bar)
        .withContext('hero space below the bar')
        .toBe(68);
      expect(box('.back-link').top).withContext('back link clears the bar').toBeGreaterThan(bar);
    });
  }
});

describe('CommanderDetailComponent route ordering', () => {
  it('cancels previous commander responses and resets tag filters on reused routes', () => {
    const params = new BehaviorSubject(convertToParamMap({ oracleId: 'old' }));
    const first = new Subject<any>(),
      second = new Subject<any>();
    const api = {
      getCommanderProfile: jasmine.createSpy().and.returnValues(first, second),
      getCommanderCards: () => of({ cards: [], totalDecks: 0 }),
      getCommanderDecks: () => of([]),
    };
    const page = new CommanderDetailComponent(
      { paramMap: params } as any,
      api as any,
      {} as any,
      { markForCheck: () => undefined } as any,
    );
    page.ngOnInit();
    page.deckTag = 'old-tag';
    params.next(convertToParamMap({ oracleId: 'new' }));
    second.next({ name: 'new' });
    first.next({ name: 'old' });
    expect((page.profile as any).name).toBe('new');
    expect(page.deckTag).toBe('');
    page.ngOnDestroy();
    expect(second.observed).toBeFalse();
  });
});
