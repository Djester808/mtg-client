import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { Router, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { selectIsLoggedIn } from '../../store/auth/auth.selectors';
import { NavbarComponent } from './navbar.component';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ProfileApiService } from '../../services/profile-api.service';
import { EmailVerificationService } from '../../services/email-verification.service';
import { UiPreferencesService } from '../../services/ui-preferences.service';
import { StyledFrame, styledFrame } from '../../testing/styled-frame';

describe('NavbarComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NavbarComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideMockStore({ initialState: { auth: { user: null, token: null } } }),
      ],
    });
  });

  it('shows the original Compleat sigil and wordmark', () => {
    const fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();
    const brand = fixture.nativeElement.querySelector('.compleat-brand');
    expect(brand.getAttribute('aria-label')).toBe('Compleat');
    expect(brand.querySelector('.compleat-sigil').getAttribute('src')).toBe(
      'assets/brand/sigil.png',
    );
    expect(brand.querySelector('.compleat-wordmark').getAttribute('src')).toBe(
      'assets/brand/wordmark.png',
    );
    fixture.destroy();
  });

  it('renders every nav destination in the drawer, not just the bar', () => {
    // The links exist once in TypeScript for this reason; the drawer and the bar both
    // render that array, so a destination cannot be added to only one of them.
    const fixture = TestBed.createComponent(NavbarComponent);
    fixture.componentInstance.toggleMenu();
    fixture.detectChanges();

    const drawer: HTMLElement | null = fixture.nativeElement.querySelector('.mobile-nav');
    expect(drawer).withContext('drawer rendered while open').not.toBeNull();

    const labels = Array.from(drawer!.querySelectorAll('.mobile-nav-link')).map((a) =>
      (a.textContent ?? '').trim(),
    );
    for (const link of fixture.componentInstance.navLinks) {
      expect(labels).toContain(link.label);
    }
  });

  it('offers the rules knowledge base as a destination', () => {
    // The loop above only proves the drawer renders whatever the array holds; it would
    // stay green if the destination itself were dropped.
    const fixture = TestBed.createComponent(NavbarComponent);
    const rules = fixture.componentInstance.navLinks.find((l) => l.path === '/kb');

    expect(rules).withContext('nav must reach /kb').toBeDefined();
    expect(rules!.label).toBe('Rules');
  });

  it('offers the tools as a destination', () => {
    const fixture = TestBed.createComponent(NavbarComponent);
    const tools = fixture.componentInstance.navLinks.find((l) => l.path === '/tools');

    expect(tools).withContext('nav must reach /tools').toBeDefined();
    expect(tools!.label).toBe('Tools');
    // Prefix matching, or the item would stop reading as current on /tools/life-counter —
    // which is the page anyone who opened Tools is actually looking at.
    expect(tools!.exact).toBeFalse();
  });
});

/**
 * The bar folds on whether its words fit (a container query on its host), so these mount it
 * in a box whose width the test sets and let the real styles decide. MtgEngine#536.
 */
describe('NavbarComponent folding', () => {
  let box: HTMLDivElement;
  let still: HTMLStyleElement;
  let fixture: ComponentFixture<NavbarComponent>;

  /** Two frames: layout, then the ResizeObserver callbacks it queued. */
  const settle = () =>
    new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

  async function mountAt(width: number): Promise<NavbarComponent> {
    box.style.width = `${width}px`;
    fixture = TestBed.createComponent(NavbarComponent);
    box.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await settle();
    return fixture.componentInstance;
  }

  async function resizeTo(width: number): Promise<void> {
    box.style.width = `${width}px`;
    await settle();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NavbarComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideMockStore({ initialState: { auth: { user: null, token: null } } }),
      ],
    });
    box = document.body.appendChild(document.createElement('div'));
    // The toggle cross-fades out over 160 ms before it becomes display:none; the tests
    // read where it settles.
    still = document.head.appendChild(document.createElement('style'));
    still.textContent = '.nav-toggle { transition: none !important; }';
  });

  afterEach(() => {
    fixture.destroy();
    box.remove();
    still.remove();
  });

  it('closes the drawer once the bar has room to unfold, and keeps it closed coming back', async () => {
    const nav = await mountAt(375);
    nav.toggleMenu();
    await settle();
    expect(nav.menuOpen()).withContext('a folded bar keeps its drawer open').toBeTrue();

    // An unfolded bar draws neither the drawer nor its toggle, so an open menu there is a
    // state nothing shows and nothing can close, and it leaves the page inert behind it.
    await resizeTo(2400);
    expect(nav.menuOpen()).withContext('closed when the bar unfolds').toBeFalse();

    await resizeTo(375);
    expect(nav.menuOpen()).withContext('not reopened by folding again').toBeFalse();
  });

  it('closes the account menu once the bar folds it away', async () => {
    const nav = await mountAt(2400);
    nav.toggleAccount();
    await settle();
    expect(nav.accountOpen()).withContext('an unfolded bar keeps its account menu').toBeTrue();

    await resizeTo(375);
    expect(nav.accountOpen()).withContext('closed when the bar folds').toBeFalse();
  });

  it('hands focus from a bar link to the menu button when the bar folds', async () => {
    await mountAt(2400);
    const host: HTMLElement = fixture.nativeElement;
    host.querySelector<HTMLElement>('.nav-links a[href="/tools"]')!.focus();

    await resizeTo(375);

    expect(document.activeElement).toBe(host.querySelector('.nav-toggle'));
  });

  it('hands focus from a drawer link to the same link in the bar when the bar unfolds', async () => {
    const nav = await mountAt(375);
    nav.toggleMenu();
    fixture.detectChanges();
    await settle();
    const host: HTMLElement = fixture.nativeElement;
    host.querySelector<HTMLElement>('.mobile-nav a[href="/tools"]')!.focus();

    await resizeTo(2400);

    expect(document.activeElement).toBe(host.querySelector('.nav-links a[href="/tools"]'));
  });

  it('hands focus on when the browser dropped it from the hidden drawer before the bar unfolded', async () => {
    // Unfolding hides the drawer at once but the menu button only after its fade, so in a
    // real window focus is already on <body> when the bar notices it has unfolded.
    const nav = await mountAt(375);
    nav.toggleMenu();
    fixture.detectChanges();
    await settle();
    const host: HTMLElement = fixture.nativeElement;
    const link = host.querySelector<HTMLElement>('.mobile-nav a[href="/tools"]')!;
    link.focus();
    link.blur();

    await resizeTo(2400);

    expect(document.activeElement).toBe(host.querySelector('.nav-links a[href="/tools"]'));
  });

  it('sends focus from the menu button to the first link when the bar unfolds', async () => {
    await mountAt(375);
    const host: HTMLElement = fixture.nativeElement;
    host.querySelector<HTMLElement>('.nav-toggle')!.focus();

    await resizeTo(2400);

    expect(document.activeElement).toBe(host.querySelector('.nav-links a'));
  });

  it('leaves focus on the logo, which both shapes draw', async () => {
    await mountAt(2400);
    const host: HTMLElement = fixture.nativeElement;
    const logo = host.querySelector<HTMLElement>('.nav-logo')!;
    logo.focus();

    await resizeTo(375);

    expect(document.activeElement).toBe(logo);
  });

  it('does not pull focus back into the bar once it has gone to the page', async () => {
    await mountAt(2400);
    const host: HTMLElement = fixture.nativeElement;
    host.querySelector<HTMLElement>('.nav-links a[href="/tools"]')!.focus();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    elsewhere.focus();
    elsewhere.remove();

    await resizeTo(375);

    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus on the page when the user clicked away before the bar folded', async () => {
    await mountAt(2400);
    const host: HTMLElement = fixture.nativeElement;
    host.querySelector<HTMLElement>('.nav-links a[href="/tools"]')!.focus();
    (document.activeElement as HTMLElement).blur();
    document.body.click();

    await resizeTo(375);

    expect(document.activeElement).toBe(document.body);
  });

  it('stops watching the bar once it is destroyed', async () => {
    const nav = await mountAt(375);
    fixture.destroy();
    nav.menuOpen.set(true);
    // Taking the toggle out of the page shrinks it to nothing, which reads as "unfolded" to
    // anything still watching it.
    await settle();
    expect(nav.menuOpen()).toBeTrue();
  });
});

describe('NavbarComponent avatar', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NavbarComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideMockStore({
          initialState: { auth: { username: 'Nissa', token: 'jwt' } },
          selectors: [{ selector: selectIsLoggedIn, value: true }],
        }),
      ],
    });
  });

  afterEach(() => TestBed.inject(MockStore).resetSelectors());

  it('loads the profile once and shows the picture in the bar', () => {
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();

    http.expectOne('/api/profile/me').flush({
      email: 'n@example.com',
      privateStats: { collectionValueUsd: 0, copiesValued: 0, unpublishedDecks: 0 },
      profile: {
        username: 'Nissa',
        displayName: 'Nissa Revane',
        avatarUrl: '/api/users/Nissa/avatar?v=1',
      },
    });
    fixture.detectChanges();

    expect(fixture.componentInstance.avatarUrl()).toBe('/api/users/Nissa/avatar?v=1');
    expect(fixture.nativeElement.querySelector('app-user-avatar img.ua-img')).toBeTruthy();
    // The signed-in shell also reads the email verification status, in the same turn.
    http.expectOne('/api/account');
    http.verify();
  });

  it('drops the cached profile on sign-out so the next account does not inherit a face', () => {
    const http = TestBed.inject(HttpTestingController);
    const profiles = TestBed.inject(ProfileApiService);
    const fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();

    http.expectOne('/api/profile/me').flush({
      email: 'n@example.com',
      privateStats: { collectionValueUsd: 0, copiesValued: 0, unpublishedDecks: 0 },
      profile: { username: 'Nissa', displayName: null, avatarUrl: '/avatar.png' },
    });
    expect(profiles.myProfile()).not.toBeNull();

    profiles.clearMyProfile();

    expect(profiles.myProfile()).toBeNull();
    expect(fixture.componentInstance.avatarUrl()).toBeNull();
    http.expectOne('/api/account');
    http.verify();
  });
});

describe('NavbarComponent landmarks and keyboard', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NavbarComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideMockStore({
          initialState: { auth: { username: 'Nissa', token: 'jwt' } },
          selectors: [{ selector: selectIsLoggedIn, value: true }],
        }),
        // The rail renders only off the default 'top' preference; a stub keeps the choice
        // out of localStorage, where it would leak into every later spec.
        { provide: UiPreferencesService, useValue: { state: signal({ navigation: 'compact' }) } },
      ],
    });
  });

  afterEach(() => TestBed.inject(MockStore).resetSelectors());

  /** Focus needs a connected element; a detached fixture never holds document.activeElement. */
  function mount() {
    const fixture = TestBed.createComponent(NavbarComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    return fixture;
  }

  it('names the bar, the drawer and the rail as three distinct navigation regions', () => {
    const fixture = mount();
    fixture.componentInstance.toggleMenu();
    fixture.detectChanges();

    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('nav') as NodeListOf<Element>,
    ).map((n) => n.getAttribute('aria-label'));
    expect(labels).toEqual(['Primary', 'Menu', 'Sidebar']);
    expect(fixture.nativeElement.querySelector('aside'))
      .withContext('no unlabelled aside left')
      .toBeNull();
    fixture.destroy();
  });

  it('announces whether the account menu is open', () => {
    const fixture = mount();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.account-btn');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('type')).toBe('button');

    button.click();
    fixture.detectChanges();

    expect(button.getAttribute('aria-expanded')).toBe('true');
    const controlled = fixture.nativeElement.querySelector(
      '#' + button.getAttribute('aria-controls'),
    );
    expect(controlled).withContext('aria-controls names the open dropdown').not.toBeNull();
    expect(controlled.classList).toContain('account-dropdown');
    fixture.destroy();
  });

  it('returns focus to the account button when Escape closes the menu', () => {
    // Spied rather than read from document.activeElement: in the narrow Karma window the bar
    // is folded, the account cluster is display:none, and nothing in it can hold focus.
    const fixture = mount();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.account-btn');
    const focus = spyOn(button, 'focus');
    button.click();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.account-dropdown')).toBeNull();
    expect(focus).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('leaves a hidden copy of the closing account menu to fade', () => {
    const fixture = mount();
    // The folded Karma window hides the cluster, and a menu with no box makes no copy.
    const cluster: HTMLElement = fixture.nativeElement.querySelector('.account-menu');
    cluster.style.setProperty('display', 'flex', 'important');
    cluster.style.setProperty('visibility', 'visible', 'important');
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.account-btn');
    button.click();
    fixture.detectChanges();
    button.click();
    fixture.detectChanges();
    expect(
      document.querySelector('[data-leaving="menu"].account-dropdown')?.getAttribute('aria-hidden'),
    ).toBe('true');
    fixture.destroy();
  });

  it('leaves focus alone when Escape has no account menu to close', () => {
    const fixture = mount();
    const focus = spyOn(
      fixture.nativeElement.querySelector('.account-btn') as HTMLElement,
      'focus',
    );

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(focus).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('keeps focus in the open drawer and hands it back to the toggle on Escape', () => {
    const fixture = mount();
    const toggle: HTMLButtonElement = fixture.nativeElement.querySelector('.nav-toggle');
    toggle.focus();
    toggle.click();
    fixture.detectChanges();

    const drawer: HTMLElement = fixture.nativeElement.querySelector('.mobile-nav');
    expect(drawer.contains(document.activeElement))
      .withContext('focus moves into the drawer')
      .toBeTrue();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.mobile-nav')).toBeNull();
    expect(document.activeElement).toBe(toggle);
    fixture.destroy();
  });

  it('makes the rail inert while the drawer is open', () => {
    const fixture = mount();
    const rail: HTMLElement = fixture.nativeElement.querySelector('.desktop-rail');
    expect(rail.hasAttribute('inert')).toBeFalse();

    fixture.componentInstance.toggleMenu();
    fixture.detectChanges();

    expect(rail.hasAttribute('inert')).toBeTrue();
    fixture.destroy();
  });
});

// MtgEngine#979: the current link was marked by class alone, which a screen reader cannot hear.
describe('NavbarComponent current link', () => {
  let signedIn: boolean;

  beforeEach(() => {
    signedIn = true;
    TestBed.configureTestingModule({
      imports: [NavbarComponent, HttpClientTestingModule],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideMockStore({ initialState: { auth: { username: 'Nissa', token: 'jwt' } } }),
        { provide: UiPreferencesService, useValue: { state: signal({ navigation: 'compact' }) } },
      ],
    });
  });

  afterEach(() => TestBed.inject(MockStore).resetSelectors());

  /** The names of the links marked current in each of the three shapes of the navigation. */
  async function currentAt(url: string) {
    TestBed.inject(MockStore).overrideSelector(selectIsLoggedIn, signedIn);
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(NavbarComponent);
    fixture.componentInstance.toggleMenu();
    // Opened before the bar is first watched: the narrow runner's fold closes it a frame later.
    if (signedIn) fixture.componentInstance.toggleAccount();
    fixture.detectChanges();
    // routerLinkActive reads the route a turn after its link is made.
    await fixture.whenStable();
    fixture.detectChanges();
    const names = (scope: string) =>
      Array.from(
        fixture.nativeElement.querySelectorAll(
          `${scope} [aria-current]`,
        ) as NodeListOf<HTMLElement>,
      ).map((a) => {
        expect(a.getAttribute('aria-current')).toBe('page');
        return (
          a.getAttribute('aria-label') ?? (a.querySelector('.rail-label') ?? a).textContent!.trim()
        );
      });
    const found = {
      bar: names('.top-bar'),
      drawer: names('.mobile-nav'),
      rail: names('.desktop-rail'),
    };
    fixture.destroy();
    return found;
  }

  const everywhere = (name: string) => ({ bar: [name], drawer: [name], rail: [name] });

  it('marks exactly one link for a page of the main list, settings included', async () => {
    expect(await currentAt('/')).toEqual(everywhere('Home'));
    expect(await currentAt('/deck/abc')).toEqual(everywhere('Decks'));
    expect(await currentAt('/community/players')).toEqual(everywhere('Community'));
    expect(await currentAt('/settings')).toEqual(everywhere('Settings'));
  });

  it('marks the one account link for an account page', async () => {
    expect(await currentAt('/account')).toEqual({
      bar: ['Profile'],
      drawer: ['Profile'],
      rail: [],
    });
    expect(await currentAt('/account/security')).toEqual({
      bar: ['Account & security'],
      drawer: ['Account & security'],
      rail: [],
    });
  });

  it('makes the bar’s Create Account quiet on the pages with their own main button', async () => {
    signedIn = false;
    TestBed.inject(MockStore).overrideSelector(selectIsLoggedIn, false);
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(NavbarComponent);
    const quiet = async (url: string) => {
      await router.navigateByUrl(url);
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement)
        .querySelector('a.nav-btn')!
        .classList.contains('is-quiet');
    };
    expect(await quiet('/login')).toBeTrue();
    expect(await quiet('/register')).toBeTrue();
    expect(await quiet('/recover-account?from=x')).toBeTrue();
    expect(await quiet('/')).toBeFalse();
    expect(await quiet('/tools')).toBeFalse();
    fixture.destroy();
  });

  it('marks Sign In and Create Account for a signed-out reader', async () => {
    signedIn = false;
    expect(await currentAt('/login')).toEqual({ bar: ['Sign In'], drawer: ['Sign In'], rail: [] });
    expect(await currentAt('/register')).toEqual({
      bar: ['Create Account'],
      drawer: ['Create Account'],
      rail: [],
    });
  });
});

/**
 * A desktop browser has no notch, so one is stood in for through the --safe-* tokens, which
 * is what env(safe-area-inset-*) feeds them on a phone with viewport-fit=cover. These read
 * the laid-out bar, so they hold at whatever width the Karma window has.
 */
describe('NavbarComponent safe areas', () => {
  const root = document.documentElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NavbarComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideMockStore({ initialState: { auth: { user: null, token: null } } }),
      ],
    });
  });

  afterEach(() => {
    root.style.removeProperty('--safe-top');
    root.style.removeProperty('--safe-left');
  });

  function measure() {
    const fixture = TestBed.createComponent(NavbarComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const bar = el.querySelector('.top-bar')!.getBoundingClientRect();
    const logo = el.querySelector('.nav-logo')!.getBoundingClientRect();
    fixture.destroy();
    return { bar, logo };
  }

  it('is 52px tall with its logo inside it where there is no notch', () => {
    const { bar, logo } = measure();
    expect(bar.top).toBe(0);
    expect(bar.height).toBe(52);
    expect(logo.top).toBeGreaterThanOrEqual(0);
    expect(logo.bottom).toBeLessThanOrEqual(52);
  });

  it('paints under a notch and keeps its row below it', () => {
    root.style.setProperty('--safe-top', '47px');
    const { bar, logo } = measure();
    expect(bar.top).withContext('the bar still starts at the screen edge').toBe(0);
    expect(bar.height).withContext('the 52px row plus the inset').toBe(99);
    expect(logo.top)
      .withContext('nothing in the row sits under the notch')
      .toBeGreaterThanOrEqual(47);
    expect(logo.bottom).toBeLessThanOrEqual(99);
  });

  it('keeps the logo clear of a landscape notch on the left', () => {
    const plain = measure().logo.left;
    root.style.setProperty('--safe-left', '59px');
    expect(measure().logo.left).toBe(plain + 59);
  });
});

/**
 * The toggle and drawer exist below $bp-nav and the rail above it, so the rendered navbar is
 * laid out in styled frames of a landscape phone's size, on each side of the breakpoint,
 * with iPhone 15 Pro landscape insets standing in for env(safe-area-inset-*).
 */
describe('NavbarComponent safe areas in landscape', () => {
  let markup: string;
  let fixture: ComponentFixture<NavbarComponent>;
  const frames: StyledFrame[] = [];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NavbarComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideMockStore({ initialState: { auth: { user: null, token: null } } }),
        { provide: UiPreferencesService, useValue: { state: signal({ navigation: 'compact' }) } },
      ],
    });
    // Kept alive until the test ends: Angular drops a component's styles from the page
    // once its last instance is destroyed, and the frames copy them from there.
    fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();
    fixture.componentInstance.toggleMenu();
    fixture.detectChanges();
    markup = fixture.nativeElement.outerHTML;
  });

  afterEach(() => {
    frames.splice(0).forEach((f) => f.frame.remove());
    fixture.destroy();
  });

  async function landscape(width: number, height: number): Promise<StyledFrame> {
    const f = await styledFrame(width, height);
    frames.push(f);
    const root = f.doc.documentElement.style;
    root.setProperty('--safe-left', '59px');
    root.setProperty('--safe-right', '59px');
    root.setProperty('--safe-bottom', '21px');
    f.doc.body.innerHTML = markup;
    return f;
  }

  it('keeps the toggle and the drawer rows clear of the notch and the corners', async () => {
    const { doc, win } = await landscape(852, 393);
    // Computed offsets, not client rects: the toggle scales in through @starting-style, and
    // the drawer's own scrollbar takes a few pixels off its rows' right edge.
    const toggle = win.getComputedStyle(doc.querySelector('.nav-toggle')!);
    expect(toggle.right).withContext('12px in from the right inset').toBe('71px');
    const row = doc.querySelector('.mobile-nav-link')!.getBoundingClientRect();
    expect(row.left)
      .withContext('12px in from the left inset')
      .toBe(59 + 12);
    const drawer = win.getComputedStyle(doc.querySelector('.mobile-nav')!);
    expect(drawer.paddingRight).withContext('12px in from the right inset').toBe('71px');
    expect(drawer.paddingBottom).withContext('12px above the home indicator').toBe('33px');
  });

  it('widens the rail by the left inset and keeps its icons out of it', async () => {
    const { doc, win } = await landscape(932, 430);
    const rail = doc.querySelector<HTMLElement>('.desktop-rail')!;
    expect(rail.getBoundingClientRect().width).toBe(64 + 59);
    expect(rail.querySelector('a')!.getBoundingClientRect().left).toBe(59 + 8);
    expect(win.getComputedStyle(rail).paddingBottom).toBe('33px');
  });
});

describe('NavbarComponent email verification prompt', () => {
  const ACCOUNT = {
    id: 'user',
    username: 'Nissa',
    email: 'nissa@example.test',
    emailVerified: false,
    createdAt: '2026-01-01T00:00:00Z',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NavbarComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideMockStore({
          initialState: { auth: { username: 'Nissa', token: 'jwt' } },
          selectors: [{ selector: selectIsLoggedIn, value: true }],
        }),
      ],
    });
  });

  afterEach(() => TestBed.inject(MockStore).resetSelectors());

  /** Mounts the bar and answers its reads; the account is read a turn after the session. */
  function mount(account: object | 'fail' | 'signed-out') {
    const http = TestBed.inject(HttpTestingController);
    if (account === 'signed-out') {
      TestBed.inject(MockStore).overrideSelector(selectIsLoggedIn, false);
    }
    const fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();
    tick();
    http.match('/api/profile/me').forEach((r) => r.flush({}, { status: 404, statusText: '' }));
    if (account === 'fail') {
      http.expectOne('/api/account').flush({}, { status: 503, statusText: 'Unavailable' });
    } else if (account !== 'signed-out') {
      http.expectOne('/api/account').flush(account);
    }
    fixture.detectChanges();
    http.verify();
    return fixture;
  }
  const verifyLinks = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLAnchorElement>('a.verify-item'));

  /** Every place the prompt shows: dot class, labels, hidden text and the menu entries. */
  function promptShown(fixture: ComponentFixture<NavbarComponent>) {
    const el = fixture.nativeElement as HTMLElement;
    const toggle = el.querySelector<HTMLButtonElement>('.nav-toggle')!;
    const account = el.querySelector<HTMLButtonElement>('.account-btn');
    if (account && !fixture.componentInstance.accountOpen()) account.click();
    if (!fixture.componentInstance.menuOpen()) fixture.componentInstance.toggleMenu();
    fixture.detectChanges();
    return {
      marked: Array.from(el.querySelectorAll('.needs-verification')).length,
      menuLabel: toggle.getAttribute('aria-label'),
      hiddenText: el.textContent!.includes('email not verified'),
      entries: verifyLinks(el).length,
    };
  }
  const NONE = { marked: 0, menuLabel: 'Menu', hiddenText: false, entries: 0 };

  it('says nothing while there is no session', fakeAsync(() => {
    expect(promptShown(mount('signed-out'))).toEqual(NONE);
  }));

  it('says nothing while the status is unknown because the account could not be read', fakeAsync(() => {
    const fixture = mount('fail');
    expect(fixture.nativeElement.querySelector('.account-btn'))
      .withContext('signed in')
      .not.toBeNull();
    expect(promptShown(fixture)).toEqual(NONE);
  }));

  it('takes every marker away once a re-read finds the email verified', fakeAsync(() => {
    const fixture = mount(ACCOUNT);
    expect(promptShown(fixture)).toEqual({
      marked: 2,
      menuLabel: 'Menu, email not verified',
      hiddenText: true,
      entries: 2,
    });

    TestBed.inject(EmailVerificationService).refresh();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/account')
      .flush({ ...ACCOUNT, emailVerified: true });
    fixture.detectChanges();

    expect(promptShown(fixture)).toEqual(NONE);
  }));

  it('marks the account controls and offers the form while the email is unverified', fakeAsync(() => {
    const fixture = mount(ACCOUNT);
    const el = fixture.nativeElement as HTMLElement;
    const toggle = el.querySelector<HTMLButtonElement>('.nav-toggle')!;
    const account = el.querySelector<HTMLButtonElement>('.account-btn')!;

    expect(toggle.classList).toContain('needs-verification');
    expect(toggle.getAttribute('aria-label')).toBe('Menu, email not verified');
    expect(account.classList).toContain('needs-verification');
    expect(account.textContent).toContain(', email not verified');

    account.click();
    fixture.detectChanges();
    const inDropdown = verifyLinks(el.querySelector('#account-menu')!);
    expect(inDropdown.map((a) => a.textContent!.trim())).toEqual(['Verify your email']);
    expect(inDropdown[0].getAttribute('href')).toBe('/account/security#email-verification');

    fixture.componentInstance.toggleMenu();
    fixture.detectChanges();
    const inDrawer = verifyLinks(el.querySelector('#mobile-nav')!);
    expect(inDrawer.map((a) => a.getAttribute('href'))).toEqual([
      '/account/security#email-verification',
    ]);
  }));

  it('shows none of it once the server reports the email verified', fakeAsync(() => {
    const fixture = mount({ ...ACCOUNT, emailVerified: true });
    const el = fixture.nativeElement as HTMLElement;
    const toggle = el.querySelector<HTMLButtonElement>('.nav-toggle')!;
    const account = el.querySelector<HTMLButtonElement>('.account-btn')!;

    expect(toggle.classList).not.toContain('needs-verification');
    expect(toggle.getAttribute('aria-label')).toBe('Menu');
    expect(account.classList).not.toContain('needs-verification');
    expect(account.textContent).not.toContain('not verified');

    account.click();
    fixture.componentInstance.toggleMenu();
    fixture.detectChanges();
    expect(verifyLinks(el)).toEqual([]);
  }));
});
