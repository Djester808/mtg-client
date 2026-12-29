import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CommunityComponent } from './community.component';
import { ScrollEdgesDirective } from '../directives/scroll-edges.directive';

/**
 * The tab strip's jobs: name the four destinations, hand its edges to `appScrollEdges`, and
 * keep the active tab and a focused tab centred on a strip that pans. The strip is narrowed
 * by hand so it pans whatever the runner's window is; the phone geometry itself is measured
 * in `playwright/community-tabs.spec.ts`.
 */
describe('CommunityComponent', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [CommunityComponent],
      providers: [provideRouter([])],
    }),
  );

  it('offers all four community destinations', () => {
    const fixture = TestBed.createComponent(CommunityComponent);
    fixture.detectChanges();

    const tabs: HTMLElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('.community-tab'),
    );
    const text = tabs.map((t) => (t.textContent ?? '').replace(/\s+/g, ' ').trim());

    expect(tabs.length).toBe(4);
    expect(text[0]).toContain('Decks');
    expect(text[1]).toContain('Commanders');
    expect(text[2]).toContain('Explore');
    expect(text[3]).toContain('Players');
  });

  it('hands the strip to appScrollEdges rather than watching it itself', () => {
    // The component used to carry its own scroll listener, ResizeObserver and pair of
    // signals for this, duplicating the directive the deck board uses. If the attribute
    // is ever dropped the fades die silently — nothing else in the app would notice.
    const fixture = TestBed.createComponent(CommunityComponent);
    fixture.detectChanges();

    const strip = fixture.debugElement.query(By.directive(ScrollEdgesDirective));
    expect(strip).withContext('appScrollEdges applied to the tab strip').not.toBeNull();
    expect(strip.nativeElement.classList).toContain('community-tabs');
  });

  it('drops "Community" from the first label so the tabs fit a phone', () => {
    // The word is redundant — you are on the Community page — and it is what let the
    // tabs stop being a sliced scrolling strip on a phone.
    const fixture = TestBed.createComponent(CommunityComponent);
    fixture.detectChanges();

    const optional = fixture.nativeElement.querySelector('.tab-word-optional');
    expect(optional).withContext('the droppable word is its own element').not.toBeNull();
    expect((optional.textContent ?? '').trim()).toBe('Community');
  });

  /**
   * A strip that shows the first tab and half the second, whatever width the runner's window
   * has: the case Chrome's own focus scrolling leaves alone, because some of the focused tab
   * already shows. A wide spacer after the last tab leaves room to centre any tab, so no
   * centring is hidden by the strip's end.
   */
  function narrowStrip(strip: HTMLElement) {
    // 1px first: below the nav breakpoint a tab grows into spare width, so measure the
    // tabs at their own size.
    strip.style.cssText = 'overflow-x: auto; scroll-snap-type: none; padding: 0; width: 1px';
    strip.insertAdjacentHTML('beforeend', '<span style="flex: 0 0 1000px"></span>');
    const tabs: HTMLElement[] = Array.from(strip.querySelectorAll('.community-tab'));
    strip.style.width = `${tabs[1].offsetLeft + tabs[1].offsetWidth / 2}px`;
    return { strip, tabs };
  }

  /** px between a tab's centre and the strip's, as drawn (fractional, as `appScrollEdges` measures). */
  const offCentre = (strip: HTMLElement, tab: HTMLElement) => {
    const s = strip.getBoundingClientRect();
    const t = tab.getBoundingClientRect();
    return t.left + t.width / 2 - (s.left + strip.clientLeft + strip.clientWidth / 2);
  };

  /** Two frames: the strip's ResizeObserver reports a size change in the next one. */
  const frames = () =>
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

  /**
   * The strip on /c/players, drawn by the router as the app draws it: a bare TestBed fixture
   * runs the component's after-render work in the zone's tick before its first draw, when
   * there is no strip yet. Players, the last tab, is the active one.
   */
  async function routedStrip() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'c',
            component: CommunityComponent,
            children: [{ path: 'players', children: [] }],
          },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create('/c/players');
    const strip: HTMLElement = harness.routeNativeElement!.querySelector('.community-tabs')!;
    const { tabs } = narrowStrip(strip);
    return { strip, tabs, players: tabs[3] };
  }

  it('centres the active tab once the strip pans', async () => {
    const { strip, players } = await routedStrip();
    expect(players.classList).withContext('the active tab').toContain('active');

    await frames();

    // Within a px: scrollLeft lands on whole device pixels.
    expect(Math.abs(offCentre(strip, players))).toBeLessThanOrEqual(1);
  });

  // MtgEngine#979: the current tab was marked by class alone, which a screen reader cannot hear.
  it('says which tab is current, and only that one', async () => {
    const paths = ['forum', 'commanders', 'explore', 'players'];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'c',
            component: CommunityComponent,
            children: paths.map((path) => ({ path, children: [] })),
          },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create();
    for (const path of paths) {
      await harness.navigateByUrl(`/c/${path}`);
      const current = Array.from(
        harness.routeNativeElement!.querySelectorAll('.community-tab[aria-current]'),
      );
      expect(current.map((a) => [a.getAttribute('href'), a.getAttribute('aria-current')])).toEqual([
        [`/c/${path}`, 'page'],
      ]);
    }
  });

  describe('keyboard focus on a strip that pans', () => {
    function focusFixture() {
      const fixture = TestBed.createComponent(CommunityComponent);
      fixture.detectChanges();
      const strip: HTMLElement = fixture.nativeElement.querySelector('.community-tabs');
      return { fixture, ...narrowStrip(strip) };
    }

    it('centres a half-shown tab that Tab lands on', () => {
      const { fixture, strip, tabs } = focusFixture();
      const commanders = tabs[1];
      expect(strip.scrollWidth).withContext('the strip pans').toBeGreaterThan(strip.clientWidth);

      commanders.focus();

      expect(Math.abs(offCentre(strip, commanders))).toBeLessThanOrEqual(1);
      fixture.destroy();
    });

    it('brings the first tab back to the start when focus returns to it', () => {
      const { fixture, strip, tabs } = focusFixture();
      tabs[1].focus();
      expect(strip.scrollLeft).withContext('panned to Commanders').toBeGreaterThan(0);

      tabs[0].focus();

      expect(strip.scrollLeft).toBe(0);
      fixture.destroy();
    });
  });
});
