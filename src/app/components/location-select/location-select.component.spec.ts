import { LocationManagerComponent } from '../location-manager/location-manager.component';
import { By, REMOVE_STYLES_ON_COMPONENT_DESTROY } from '@angular/platform-browser';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { signal } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { NEEDS_CONNECTION } from '../../shared/needs-connection.directive';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { Store, provideStore } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { clearAuth } from '../../services/auth-storage';
import { AuthActions } from '../../store/auth/auth.actions';
import { AuthEffects } from '../../store/auth/auth.effects';
import { authReducer } from '../../store/auth/auth.reducer';
import { LocationSelectComponent } from './location-select.component';

// The real store, AuthEffects, interceptor and refresh service: an expired access token runs
// the same silent refresh the app runs every 15 minutes (#430).
describe('LocationSelectComponent across a silent token refresh', () => {
  let fixture: ComponentFixture<LocationSelectComponent>;
  let http: HttpTestingController;
  let chosen: (string | null)[];
  const endpoint = '/api/storage-locations';
  const expired = { status: 401, statusText: 'Unauthorized' };
  const trigger = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.place')!;
  const search = () =>
    document.querySelector<HTMLInputElement>('.place-overlay [role=dialog] input');
  const alert = () => document.querySelector('.place-overlay [role=alert]');
  const refresh = () =>
    http.expectOne('/api/auth/refresh').flush({ token: 'new-jwt', username: 'Nissa' });

  /** Types a new name, chooses Create, and answers the create with an expired-token 401. */
  function createAfterRefresh() {
    trigger().click();
    fixture.detectChanges();
    search()!.value = 'Vault';
    search()!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    for (const key of ['ArrowDown', 'Enter'])
      search()!.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
    http.expectOne({ method: 'POST', url: endpoint }).flush(null, expired);
    refresh();
    fixture.detectChanges();
    const replay = http.expectOne({ method: 'POST', url: endpoint });
    expect(replay.request.headers.get('Authorization')).toBe('Bearer new-jwt');
    expect(replay.request.body).toEqual({ name: 'Vault' });
    return replay;
  }

  beforeEach(() => {
    clearAuth();
    TestBed.configureTestingModule({
      imports: [LocationSelectComponent],
      providers: [
        { provide: REMOVE_STYLES_ON_COMPONENT_DESTROY, useValue: false },
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideStore({ auth: authReducer }),
        provideEffects(AuthEffects),
      ],
    });
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(Store).dispatch(
      AuthActions.loginSuccess({ token: 'old-jwt', username: 'Nissa' }),
    );
    fixture = TestBed.createComponent(LocationSelectComponent);
    chosen = [];
    fixture.componentInstance.chosen.subscribe((id) => chosen.push(id));
    fixture.componentRef.setInput('value', 'a');
    fixture.detectChanges();
    http.expectOne(endpoint).flush([{ id: 'a', name: 'Alice Box' }]);
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture.destroy();
    http.verify();
    clearAuth();
  });

  it('uses the shared desktop menu exit when closing locations', () => {
    trigger().click();
    fixture.detectChanges();
    fixture.componentInstance.close();
    fixture.detectChanges();
    const copy = document.querySelector('.place-overlay[data-leaving]')!;
    expect(getComputedStyle(copy).animationName).toBe('layer-menu-out');
  });

  it('creates the location after the refresh and files the card under it', () => {
    createAfterRefresh().flush({ id: 'v', name: 'Vault' });
    fixture.componentRef.setInput('value', 'v');
    fixture.detectChanges();

    expect(chosen).toEqual(['v']);
    expect(search()).toBeNull();
    expect(trigger().getAttribute('aria-label')).toBe('Location: Vault');
  });

  it('keeps the typed name and announces the error when the replayed create fails', () => {
    createAfterRefresh().flush(
      { detail: 'You already have 200 locations.' },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();

    expect(alert()?.textContent?.trim()).toBe('You already have 200 locations.');
    expect(search()?.value).toBe('Vault');
    expect(search()?.readOnly).toBeFalse();
    expect(chosen).toEqual([]);
  });

  it('holds Try again for the wait a 429 names', () => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date());
    try {
      fixture.componentInstance.locations.load(true);
      http
        .expectOne(endpoint)
        .flush(
          { detail: 'Too many requests. Try again in 3 seconds.' },
          { status: 429, statusText: 'Too Many Requests' },
        );
      fixture.detectChanges();
      trigger().click();
      fixture.detectChanges();
      // Opening the list asks again; answer it the same way if it does.
      http
        .match(endpoint)
        .forEach((r) =>
          r.flush(
            { detail: 'Too many requests. Try again in 3 seconds.' },
            { status: 429, statusText: 'Too Many Requests' },
          ),
        );
      fixture.detectChanges();
      const retry = alert()!.querySelector('button')!;
      expect(retry.getAttribute('aria-disabled')).toBe('true');
      retry.click();
      http.expectNone(endpoint);
      jasmine.clock().tick(3100);
      fixture.detectChanges();
      expect(alert()!.textContent).toContain('You can try again now.');
      retry.click();
      http.expectOne(endpoint).flush([]);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('still names the saved location after a refresh elsewhere in the app', () => {
    TestBed.inject(HttpClient).get('/api/decks').subscribe();
    http.expectOne('/api/decks').flush(null, expired);
    refresh();
    http.expectOne('/api/decks').flush([]);
    fixture.detectChanges();

    expect(trigger().getAttribute('aria-label')).toBe('Location: Alice Box');
    http.expectNone(endpoint);
  });
});

// MtgEngine#440: at the cap, the refusal is a way out, not a dead end.
describe('LocationSelectComponent at the 200-location cap', () => {
  let fixture: ComponentFixture<LocationSelectComponent>;
  let http: HttpTestingController;
  const endpoint = '/api/storage-locations';
  const full = Array.from({ length: 200 }, (_, i) => ({ id: 'l' + i, name: 'Box ' + i }));
  const search = () =>
    document.querySelector<HTMLInputElement>('.place-overlay [role=dialog] input')!;
  const alert = () => document.querySelector('.place-overlay [role=alert]');
  const manageButton = () =>
    Array.from(
      document.querySelectorAll<HTMLButtonElement>('.place-overlay [role=alert] button'),
    ).find((b) => b.textContent?.trim() === 'Manage locations…');

  function refuseCreate(list: { id: string; name: string }[]) {
    fixture.componentRef.setInput('value', null);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button.place').click();
    fixture.detectChanges();
    http.expectOne(endpoint).flush(list);
    fixture.detectChanges();
    search().value = 'Box 999';
    search().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    for (const key of ['ArrowUp', 'Enter'])
      search().dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
    http
      .expectOne({ method: 'POST', url: endpoint })
      .flush(
        { detail: 'You can keep up to 200 storage locations.' },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();
  }

  const phone = signal(false);
  beforeEach(() => {
    phone.set(false);
    TestBed.configureTestingModule({
      imports: [LocationSelectComponent],
      providers: [
        { provide: BreakpointsService, useValue: { isPhone: phone, isTouch: phone } },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideStore({ auth: authReducer }),
      ],
    });
    TestBed.inject(Store).dispatch(AuthActions.loginSuccess({ token: 'jwt', username: 'Nissa' }));
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LocationSelectComponent);
  });
  afterEach(() => {
    fixture.destroy();
    http.verify();
  });

  it('drops the last filter before the next opening measures the list', () => {
    refuseCreate(full);
    expect(fixture.componentInstance.rows().length).toBe(1);
    fixture.componentInstance.close();
    fixture.detectChanges();
    expect(fixture.componentInstance.query()).toBe('');
    expect(fixture.componentInstance.rows().length).toBe(201);
  });

  it('takes one Back for the manager and one for the location sheet', () => {
    const menu = fixture.componentInstance;
    let state = {};
    spyOn(history, 'pushState').and.callFake((value) => (state = value));
    spyOnProperty(history, 'state').and.callFake(() => state);
    const back = spyOn(history, 'back');
    phone.set(true);
    refuseCreate(full);
    const sheet = state;
    manageButton()!.click();
    fixture.detectChanges();
    expect(menu.managing()).toBeTrue();
    const manager: LocationManagerComponent = fixture.debugElement.query(
      By.directive(LocationManagerComponent),
    ).componentInstance;
    manager.pending.set({ ...full[0], cards: 1 });
    fixture.detectChanges();
    expect(document.querySelector('app-confirm-dialog [role=alertdialog]')).not.toBeNull();
    state = {};
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
    fixture.detectChanges();
    expect(document.querySelector('app-confirm-dialog [role=alertdialog]')).toBeNull();
    expect(menu.managing()).toBeTrue();
    expect(state).toEqual(sheet);
    state = {};
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
    fixture.detectChanges();
    expect(menu.managing()).toBeFalse();
    expect(menu.menu?.open).toBeTrue();
    expect(document.activeElement).toBe(search());
    expect(state).toEqual(sheet);
    state = {};
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
    fixture.detectChanges();
    expect(menu.menu?.open).toBeFalse();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('button.place'));
    expect(back).not.toHaveBeenCalled();
  });

  it('offers Manage locations with the cap message, and opens the manager from it', () => {
    refuseCreate(full);
    expect(alert()?.textContent).toContain('You can keep up to 200 storage locations.');

    manageButton()!.click();
    fixture.detectChanges();
    expect(document.querySelector('app-location-manager [role=dialog]')).not.toBeNull();
    expect(document.querySelector('#lm-title')?.textContent).toBe('Manage locations');
  });

  it('clears the refusal when the manager closes, so the next try starts fresh', () => {
    refuseCreate(full);
    manageButton()!.click();
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('[aria-label="Close manage locations"]')!.click();
    fixture.detectChanges();

    expect(document.querySelector('app-location-manager')).toBeNull();
    expect(alert()).toBeNull();
    // The button that opened it went with the message, so focus goes back to the search.
    expect(document.activeElement).toBe(
      document.querySelector('.place-overlay [role=dialog] input'),
    );
  });

  it('offers no manager for a refusal below the cap', () => {
    refuseCreate(full.slice(1));
    expect(alert()?.textContent).toContain('You can keep up to 200 storage locations.');
    expect(manageButton()).toBeUndefined();
  });
});

// MtgEngine#1003: what the open list offers, says and emits.
describe('LocationSelectComponent choices', () => {
  let fixture: ComponentFixture<LocationSelectComponent>;
  let http: HttpTestingController;
  let chosen: (string | null)[];
  const endpoint = '/api/storage-locations';
  const boxes = [
    { id: 'a', name: 'Alice Box' },
    { id: 'b', name: 'Binder' },
  ];
  const trigger = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.place')!;
  const list = () => document.querySelector<HTMLElement>('.place-overlay:not([data-leaving])');
  const options = () => Array.from(list()!.querySelectorAll<HTMLElement>('[role=option]'));
  const said = () => list()!.querySelector('.visually-hidden[role=status]')!.textContent!.trim();

  function open(value: string | null): void {
    fixture.componentRef.setInput('value', value);
    fixture.detectChanges();
    trigger().click();
    fixture.detectChanges();
    http.match(endpoint).forEach((r) => r.flush(boxes));
    fixture.detectChanges();
  }
  function type(text: string): void {
    const field = list()!.querySelector('input')!;
    field.value = text;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [LocationSelectComponent],
      providers: [
        { provide: BreakpointsService, useValue: { isPhone: () => false, isTouch: () => false } },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideStore({ auth: authReducer }),
      ],
    });
    TestBed.inject(Store).dispatch(AuthActions.loginSuccess({ token: 'jwt', username: 'Nissa' }));
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LocationSelectComponent);
    chosen = [];
    fixture.componentInstance.chosen.subscribe((id) => chosen.push(id));
  });
  afterEach(() => {
    fixture.destroy();
    clearAuth();
  });

  it('checks No location for a card filed nowhere, and emits null for it', () => {
    open(null);
    expect(options().map((o) => o.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    options()[1].click();
    fixture.detectChanges();
    expect(chosen).toEqual(['a']);
    open('a');
    options()[0].click();
    expect(chosen).toEqual(['a', null]);
  });

  it('announces how many choices the typed name leaves', () => {
    open(null);
    expect(said()).toBe('3 choices');
    type('bInDeR');
    expect(said()).toBe('1 choice');
    type('Bin');
    expect(said()).toBe('2 choices');
  });

  it('announces that it is creating while the create is in flight', () => {
    open(null);
    type('Vault');
    options()[0].click();
    fixture.detectChanges();
    expect(said()).toBe('Creating location…');
    expect(chosen).toEqual([]);
  });

  it('says a location it does not know is unavailable', () => {
    fixture.componentRef.setInput('value', 'gone');
    fixture.detectChanges();
    expect(trigger().textContent!.trim()).toBe('Loading locations…');
    http.expectOne(endpoint).flush(boxes);
    fixture.detectChanges();
    expect(trigger().textContent!.trim()).toBe('Location unavailable');
  });

  /** Creates the typed name, which the server refuses. */
  function refuseCreate(): void {
    type('Vault');
    options()[0].click();
    http
      .expectOne({ method: 'POST', url: endpoint })
      .flush({ detail: 'Not that name.' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
  }
  const refusal = () =>
    Array.from(list()!.querySelectorAll('[role=alert]'), (a) => a.textContent!.trim());

  /** Opens for a location the loaded list does not hold, which reads the list again. */
  function openForUnknown() {
    fixture.componentRef.setInput('value', 'gone');
    fixture.detectChanges();
    http.expectOne(endpoint).flush(boxes);
    fixture.detectChanges();
    trigger().click();
    fixture.detectChanges();
    return http.expectOne(endpoint);
  }

  it('reads the list again when it opens for a location the list does not hold', () => {
    openForUnknown().flush([...boxes, { id: 'gone', name: 'Vault' }]);
    fixture.detectChanges();
    expect(trigger().textContent!.trim()).toBe('Vault');
  });

  it('keeps a refusal, and offers no manager, when the list then fails to load', () => {
    const reload = openForUnknown();
    refuseCreate();
    reload.flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(refusal()).toContain('Not that name.');
    expect(list()!.textContent).not.toContain('Manage locations…');
  });

  it('drops a refusal once another name is typed', () => {
    open(null);
    refuseCreate();
    expect(refusal()).toContain('Not that name.');
    type('Vaul');
    expect(refusal()).toEqual([]);
  });

  it('files nothing when its list closed before the create answered', () => {
    open(null);
    type('Vault');
    options()[0].click();
    list()!
      .querySelector('input')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    fixture.detectChanges();
    expect(list()).toBeNull();
    http
      .match({ method: 'POST', url: endpoint })
      .forEach((r) => r.cancelled || r.flush({ id: 'v', name: 'Vault' }));
    expect(chosen).toEqual([]);
  });

  it('gives focus back to the opener its host named, rebuilt while the manager was open', async () => {
    const opener = () => {
      const button = document.body.appendChild(document.createElement('button'));
      button.className = 'host-manage';
      return button;
    };
    const first = opener();
    first.focus();
    fixture.detectChanges();
    fixture.componentInstance.manage('.host-manage');
    fixture.detectChanges();
    http.match(endpoint).forEach((r) => r.flush(boxes));
    fixture.detectChanges();
    first.remove();
    const rebuilt = opener();
    document.querySelector<HTMLButtonElement>('[aria-label="Close manage locations"]')!.click();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement).toBe(rebuilt);
    rebuilt.remove();
  });

  it('closes its open list when the account changes', () => {
    open(null);
    TestBed.inject(Store).dispatch(AuthActions.logout());
    fixture.detectChanges();
    expect(list()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('takes an account change before it has drawn its field', fakeAsync(() => {
    TestBed.inject(Store).dispatch(AuthActions.logout());
    // An error inside the subscription is rethrown on the next tick.
    expect(() => tick()).not.toThrow();
  }));
});

// MtgEngine#438: the trigger names the field its host gives it, and it follows the app's one
// offline rule, since opening it reads the list live.
describe('LocationSelectComponent trigger', () => {
  let fixture: ComponentFixture<LocationSelectComponent>;
  const offline = signal(false);
  const trigger = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.place')!;

  beforeEach(() => {
    offline.set(false);
    TestBed.configureTestingModule({
      imports: [LocationSelectComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideStore({ auth: authReducer }),
        { provide: OfflineNoticeService, useValue: { offline, answered: () => false } },
      ],
    });
    fixture = TestBed.createComponent(LocationSelectComponent);
    fixture.detectChanges();
  });
  afterEach(() => fixture.destroy());

  it('is named by the field its host names', () => {
    expect(trigger().getAttribute('aria-label')).toBe('Location: No location');
    fixture.componentRef.setInput('name', 'Filing into');
    fixture.detectChanges();
    expect(trigger().getAttribute('aria-label')).toBe('Filing into: No location');
  });

  it('is off while offline and says why, and on again once back', () => {
    offline.set(true);
    fixture.detectChanges();
    expect(trigger().disabled).toBeTrue();
    expect(trigger().title).toBe(NEEDS_CONNECTION);
    offline.set(false);
    fixture.detectChanges();
    expect(trigger().disabled).toBeFalse();
    expect(trigger().title).toBe('No location');
  });

  it("says the host's words while no choice is made yet", () => {
    fixture.componentRef.setInput('value', undefined);
    fixture.detectChanges();
    expect(trigger().textContent!.trim()).toBe('Keep destination location');
    fixture.componentRef.setInput('unsetLabel', 'Leave where it is');
    fixture.detectChanges();
    expect(trigger().textContent!.trim()).toBe('Leave where it is');
  });

  it('stays off for its host while online', () => {
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();
    expect(trigger().disabled).toBeTrue();
    expect(trigger().title).toBe('No location');
  });
});
