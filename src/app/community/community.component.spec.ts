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

  /** px between a tab's centre and the strip's, as drawn. */
  const offCentre = (strip: HTMLElement, tab: HTMLElement) =>
    tab.offsetLeft + tab.clientWidth / 2 - strip.scrollLeft - strip.clientWidth / 2;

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

  /** The strip changes width, as it does when a phone rotates or the text size changes. */
  async function resizeStrip(strip: HTMLElement) {
    strip.style.width = `${strip.clientWidth + 40}px`;
    await frames();
  }

  it('centres the active tab once the strip pans', async () => {
    const { strip, players } = await routedStrip();
    expect(players.classList).withContext('the active tab').toContain('active');

    await frames();

    expect(offCentre(strip, players)).toBeCloseTo(0, 0);
  });

  it('centres the active tab again when the strip resizes before the reader has moved it', async () => {
    // MtgEngine#670: a text-size change or a rotation reflows the strip after the first
    // centring, which would leave the active tab where the old widths put it.
    const { strip, players } = await routedStrip();
    await frames();
    const before = strip.scrollLeft;

    await resizeStrip(strip);

    expect(strip.scrollLeft).withContext('the strip moved to the new centre').not.toBe(before);
    expect(offCentre(strip, players)).toBeCloseTo(0, 0);
  });

  describe('once the reader moves the strip, a resize leaves it where they put it', () => {
    const takeovers: [string, (strip: HTMLElement, tabs: HTMLElement[]) => void][] = [
      ['a swipe', (strip) => strip.dispatchEvent(new TouchEvent('touchstart', { bubbles: true }))],
      ['a wheel turn', (strip) => strip.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))],
      [
        'a tap on a tab',
        (_, tabs) => tabs[1].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })),
      ],
      ['keyboard focus on a tab', (_, tabs) => tabs[0].focus()],
    ];

    for (const [how, takeOver] of takeovers) {
      it(`after ${how}`, async () => {
        const { strip, tabs } = await routedStrip();
        await frames();
        expect(strip.scrollLeft).withContext('centred on Players at first').toBeGreaterThan(0);

        takeOver(strip, tabs);
        // Where the reader leaves it: the start of the strip, away from the active tab.
        strip.scrollLeft = 0;
        await resizeStrip(strip);

        expect(strip.scrollLeft).toBe(0);
      });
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

      expect(offCentre(strip, commanders)).toBeCloseTo(0, 0);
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
