import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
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
  const search = () => document.querySelector<HTMLInputElement>('.place-overlay input');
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
