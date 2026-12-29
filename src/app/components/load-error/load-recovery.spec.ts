import { HttpErrorResponse, HttpHeaders, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideMockStore } from '@ngrx/store/testing';
import { of, throwError } from 'rxjs';
import { AccountSafetyComponent } from '../../account/account-safety.component';
import { UserProfileComponent } from '../../community/user-profile/user-profile.component';
import { ExploreComponent } from '../../explore/explore.component';
import { DeckApiService } from '../../services/deck-api.service';
import { ExploreApiService, ExploreEntry } from '../../services/explore-api.service';
import { StorageLocationsService } from '../../services/storage-locations.service';
import { loadFailure } from '../../utils/http-error.utils';
import { LoadErrorComponent } from './load-error.component';

const FAULT = 'The server had a fault. Try again in a moment.';
const WAIT = 'Too many requests. Try again in 37 seconds.';
const fail = (status: number) => new HttpErrorResponse({ status });
const text = (f: ComponentFixture<unknown>, selector: string) =>
  (f.nativeElement as HTMLElement).querySelector(selector)?.textContent?.trim();
const retry = (f: ComponentFixture<unknown>) =>
  (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
    'app-load-error button, :scope > button',
  )!;

// MtgEngine#1010, #982: what a failed read says, and what its Try again does.
describe('load recovery', () => {
  afterEach(() => jasmine.clock().uninstall());
  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2030, 0, 1));
  });

  it('does not blame the connection for a gateway’s 503 page', () => {
    const headers = new HttpHeaders({ 'content-type': 'text/html' });
    const err = new HttpErrorResponse({ status: 503, error: '<html></html>', headers });
    expect(loadFailure(err).message).toBe('The server is unavailable. Try again in a moment.');
  });

  function panel(message: string): ComponentFixture<LoadErrorComponent> {
    const f = TestBed.createComponent(LoadErrorComponent);
    f.componentRef.setInput('heading', "Decks didn't load");
    f.componentRef.setInput('message', message);
    f.detectChanges();
    return f;
  }

  it('does not start the wait again when the panel is rebuilt', () => {
    const { message } = loadFailure(
      new HttpErrorResponse({ status: 429, error: { detail: WAIT } }),
    );
    const first = panel(message);
    jasmine.clock().tick(20_000);
    first.destroy();
    const second = panel(message);
    jasmine.clock().tick(17_000);
    second.detectChanges();
    expect(retry(second).getAttribute('aria-disabled')).toBeNull();
  });

  it('changes the sentence and says so once when the wait ends', () => {
    const f = panel(WAIT);
    expect(text(f, '.le-ready')).toBeFalsy();
    jasmine.clock().tick(37_000);
    f.detectChanges();
    expect(text(f, '.empty-sub')).toBe('Too many requests. You can try again now.');
    expect(text(f, '[aria-live="polite"]')).toBe('You can try again now.');
  });

  it('keeps the same Try again button when a retry fails again', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token: 't', username: 'me' } } }),
      ],
    });
    const f = TestBed.createComponent(AccountSafetyComponent);
    const http = TestBed.inject(HttpTestingController);
    f.detectChanges();
    const failBoth = () => {
      const [first, second] = http.match(() => true);
      first.flush(null, { status: 500, statusText: 'x' });
      expect(second).toBeDefined();
      f.detectChanges();
    };
    failBoth();
    const button = retry(f);
    button.click();
    f.detectChanges();
    expect(retry(f)).toBe(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    failBoth();
    expect(retry(f)).toBe(button);
  });

  it('says what failed as well as why for the location list', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token: 't', username: 'me' } } }),
      ],
    });
    const service = TestBed.inject(StorageLocationsService);
    service.load();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/storage-locations')
      .flush(null, { status: 500, statusText: 'x' });
    expect(service.error()).toBe('Locations could not load. ' + FAULT);
  });

  function profile(status: number): ComponentFixture<UserProfileComponent> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token: null, username: null } } }),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ username: 'bob' })) },
        },
      ],
    });
    const f = TestBed.createComponent(UserProfileComponent);
    f.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.includes('bob'))
      .flush(null, { status, statusText: 'x' });
    f.detectChanges();
    return f;
  }

  for (const [status, said] of [
    [500, FAULT],
    [504, 'The server took too long. Try again in a moment.'],
  ] as const)
    it(`offers Try again for a profile that answered ${status}`, () => {
      const f = profile(status);
      expect(f.nativeElement.textContent).not.toContain('Profile not found');
      expect(text(f, '.empty-title')).toBe("This profile didn't load");
      expect(text(f, '.empty-sub')).toBe(said);
      retry(f).click();
      TestBed.inject(HttpTestingController).expectOne((r) => r.url.includes('bob'));
    });

  it('still says not found for a 404 profile', () => {
    const f = profile(404);
    expect(f.nativeElement.textContent).toContain('Profile not found');
    expect(f.nativeElement.querySelector('app-load-error')).toBeNull();
  });

  function explore() {
    const api = jasmine.createSpyObj<ExploreApiService>('ExploreApiService', [
      'directory',
      'search',
    ]);
    api.directory.and.returnValue(of({ fetchedAt: '2026-10-20', commanders: [] }));
    const decks = jasmine.createSpyObj<DeckApiService>('DeckApiService', ['getDecks']);
    decks.getDecks.and.returnValue(throwError(() => fail(500)));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token: 't' } } }),
        { provide: ExploreApiService, useValue: api },
        { provide: DeckApiService, useValue: decks },
      ],
    });
    const f = TestBed.createComponent(ExploreComponent);
    f.detectChanges();
    return { f, api };
  }

  it('repeats the failed search on Try again', () => {
    const { f, api } = explore();
    api.search.and.returnValues(
      throwError(() => fail(500)),
      of([]),
    );
    f.componentInstance.searchText = 'atraxa';
    f.componentInstance.search();
    f.detectChanges();
    retry(f).click();
    f.detectChanges();
    expect(api.search.calls.allArgs()).toEqual([
      ['atraxa', 'commander'],
      ['atraxa', 'commander'],
    ]);
    expect(f.nativeElement.querySelector('app-load-error')).toBeNull();
  });

  it('says the deck list failed as well as why in the Add dialog', () => {
    const { f } = explore();
    f.componentInstance.openAdd({ name: 'Sol Ring', quantity: 1 } as ExploreEntry);
    expect(f.componentInstance.notice()).toBe('Your decks could not be loaded. ' + FAULT);
  });
});
