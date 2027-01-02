import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './auth.service';

describe('AuthService sign-out', () => {
  let service: AuthService;
  let http: HttpTestingController;
  let sent: jasmine.Spy;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    sent = spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 204 }));
  });
  afterEach(() => http.verify());

  it('ends the token’s session and the cookie’s', () => {
    service.logout('jwt').subscribe();
    const request = http.expectOne('/api/auth/logout');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('Authorization')).toBe('Bearer jwt');
    request.flush(null);
    expect(sent).not.toHaveBeenCalled();
  });

  it('leaves another account’s cookie where it is: none sent, none cleared', (done) => {
    service.logout('jwt', false).subscribe(() => {
      expect(sent).toHaveBeenCalledOnceWith('/api/auth/logout', {
        method: 'POST',
        credentials: 'omit',
        keepalive: true,
        headers: { Authorization: 'Bearer jwt' },
      });
      done();
    });
  });

  it('sends nothing with neither a token nor its own cookie', (done) => {
    service.logout(null, false).subscribe(() => {
      expect(sent).not.toHaveBeenCalled();
      done();
    });
  });
});
