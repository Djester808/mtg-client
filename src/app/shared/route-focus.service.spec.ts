import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { RouteFocusService } from './route-focus.service';

/** Flipped by a test to stand in for a page's data arriving. */
const dataArrived = signal(false);

@Component({
  standalone: true,
  template: '<h1>Alpha</h1><button id="in-alpha">Alpha action</button>',
})
class AlphaPageComponent {}

@Component({
  standalone: true,
  template: '<h1>Beta</h1><button id="in-beta">Beta action</button>',
})
class BetaPageComponent {}

@Component({ standalone: true, template: '<h1 tabindex="0">Tabbable</h1>' })
class TabbablePageComponent {}

@Component({ standalone: true, template: '<p>A full-screen tool with no heading.</p>' })
class BarePageComponent {}

@Component({
  standalone: true,
  template: `
    <button id="in-late">Late action</button>
    @if (arrived()) {
      <h1>Late</h1>
    }
  `,
})
class LatePageComponent {
  readonly arrived = dataArrived;
}

@Component({
  standalone: true,
  template: `
    @if (arrived()) {
      <h1 id="loaded">Deck name</h1>
    } @else {
      <h1 id="loading">Loading…</h1>
    }
  `,
})
class SwapPageComponent {
  readonly arrived = dataArrived;
}

describe('RouteFocusService', () => {
  let harness: RouterTestingHarness;
  let main: HTMLElement;
  let service: RouteFocusService;

  /** Lets the service's post-render check and any DOM observer callbacks run. */
  async function settle(): Promise<void> {
    harness.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    await new Promise((resolve) => setTimeout(resolve));
  }

  async function go(url: string): Promise<void> {
    await harness.navigateByUrl(url);
    await settle();
  }

  function focused(): string {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return 'body';
    if (el === main) return 'main';
    return el.id || el.textContent?.trim() || el.tagName;
  }

  beforeEach(async () => {
    dataArrived.set(false);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'alpha', title: 'Alpha', component: AlphaPageComponent },
          { path: 'beta', title: 'Beta', component: BetaPageComponent },
          { path: 'bare', title: 'Bare', component: BarePageComponent },
          { path: 'tabbable', title: 'Tabbable', component: TabbablePageComponent },
          { path: 'late', title: 'Late', component: LatePageComponent },
          { path: 'swap', title: 'Swap', component: SwapPageComponent },
        ]),
      ],
    });
    harness = await RouterTestingHarness.create();
    main = harness.fixture.nativeElement;
    main.setAttribute('tabindex', '-1');
    (document.activeElement as HTMLElement | null)?.blur();
    service = TestBed.inject(RouteFocusService);
    service.watch(main);
  });

  it('leaves focus alone on the first page load, so Tab still starts at the skip link', async () => {
    await go('/alpha');

    expect(focused()).toBe('body');
  });

  it('moves focus to the new page heading, out of the Tab order, after a navigation', async () => {
    await go('/alpha');
    main.querySelector<HTMLElement>('#in-alpha')!.focus();

    await go('/beta');

    expect(focused()).toBe('Beta');
    expect(main.querySelector('h1')!.getAttribute('tabindex')).toBe('-1');
    expect(service.announcement()).withContext('the heading speaks for itself').toBe('');
  });

  it('does not move focus when only the query changes', async () => {
    await go('/alpha');
    await go('/beta');
    main.querySelector<HTMLElement>('#in-beta')!.focus();

    await go('/beta?sort=name');

    expect(focused()).toBe('in-beta');
  });

  describe('scroll position of main', () => {
    beforeEach(() => {
      main.style.display = 'block';
      main.style.height = '100px';
      main.style.overflowY = 'auto';
    });
    function scrollDown(): void {
      const filler = document.createElement('div');
      filler.style.height = '1000px';
      main.appendChild(filler);
      main.scrollTop = 400;
      expect(main.scrollTop).toBe(400);
    }

    it('opens a new page at its top, not at the old page offset', async () => {
      await go('/alpha');
      scrollDown();

      await go('/bare');

      expect(main.scrollTop).toBe(0);
    });

    it('keeps the offset when only the query changes', async () => {
      await go('/alpha');
      await go('/beta');
      scrollDown();

      await go('/beta?sort=name');

      expect(main.scrollTop).toBe(400);
    });
  });

  it('focuses the main landmark and announces the title when a page has no heading', async () => {
    await go('/alpha');

    await go('/bare');

    expect(focused()).toBe('main');
    expect(service.announcement()).toBe('Bare');
  });

  it('clears the last announcement on the next navigation', async () => {
    await go('/alpha');
    await go('/bare');

    await go('/beta');

    expect(service.announcement()).toBe('');
  });

  it('moves focus to a heading that renders after the data arrives', async () => {
    await go('/alpha');
    await go('/late');
    expect(focused()).withContext('before the data').toBe('main');

    dataArrived.set(true);
    await settle();

    expect(focused()).toBe('Late');
  });

  it('follows the heading when a loading heading is swapped for the loaded one', async () => {
    await go('/alpha');
    await go('/swap');
    expect(focused()).withContext('while loading').toBe('loading');

    dataArrived.set(true);
    await settle();

    expect(focused()).toBe('loaded');
  });

  it('never takes focus back from something the person focused while the page loaded', async () => {
    await go('/alpha');
    await go('/late');
    main.querySelector<HTMLElement>('#in-late')!.focus();

    dataArrived.set(true);
    await settle();

    expect(focused()).toBe('in-late');
  });

  it('stops waiting for a heading once the settle window has passed', async () => {
    service.settleMs = 20;
    await go('/alpha');
    await go('/late');
    await new Promise((resolve) => setTimeout(resolve, 40));

    dataArrived.set(true);
    await settle();

    expect(focused()).toBe('main');
  });

  it('keeps a tabindex the page gave its own heading', async () => {
    await go('/alpha');

    await go('/tabbable');

    expect(focused()).toBe('Tabbable');
    expect(main.querySelector('h1')!.getAttribute('tabindex')).toBe('0');
  });

  it('does not pull focus back to a heading the person clicked away from', async () => {
    await go('/alpha');
    await go('/late');
    dataArrived.set(true);
    await settle();
    expect(focused()).withContext('heading focused once it arrived').toBe('Late');

    (document.activeElement as HTMLElement).blur();
    main.appendChild(document.createElement('p'));
    await settle();

    expect(focused()).toBe('body');
  });

  it('drops a navigation that a newer one overtook before it ran', async () => {
    await go('/alpha');
    const observe = spyOn(MutationObserver.prototype, 'observe').and.callThrough();

    await harness.navigateByUrl('/beta');
    await go('/alpha');

    expect(observe).withContext('only the newest navigation watches main').toHaveBeenCalledTimes(1);
    expect(focused()).toBe('Alpha');
  });

  it('stops everything when the app is torn down', async () => {
    await go('/alpha');
    const observe = spyOn(MutationObserver.prototype, 'observe').and.callThrough();
    await harness.navigateByUrl('/beta');

    TestBed.resetTestingModule();
    await new Promise((resolve) => setTimeout(resolve));

    expect(observe).not.toHaveBeenCalled();
    expect(service.announcement()).toBe('');
  });
});
