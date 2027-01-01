import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { AuthActions } from '../store/auth/auth.actions';
import { SignOutService } from './sign-out.service';

const jwt = (user: string, session: string) =>
  `h.${btoa(JSON.stringify({ sub: user, session }))}.s`;

describe('SignOutService', () => {
  let service: SignOutService;
  let store: MockStore;
  let dispatch: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideMockStore({ initialState: { auth: { token: jwt('ann', 'one') } } })],
    });
    store = TestBed.inject(MockStore);
    service = TestBed.inject(SignOutService);
    dispatch = spyOn(store, 'dispatch');
  });

  it('signs out the session that asked and keeps the words for the sign-in page, once', () => {
    const asked = service.asked();
    service.after(asked, 'Password changed. Sign in again.');
    expect(dispatch).toHaveBeenCalledOnceWith(AuthActions.logout());
    expect(service.take()).toBe('Password changed. Sign in again.');
    expect(service.take()).withContext('said once').toBe('');
  });

  it('leaves a later sign-in alone and says nothing about it', () => {
    const asked = service.asked();
    store.setState({ auth: { token: jwt('ann', 'two') } });
    service.after(asked, 'Password changed. Sign in again.');
    expect(dispatch).not.toHaveBeenCalled();
    expect(service.take()).toBe('');
  });
});
