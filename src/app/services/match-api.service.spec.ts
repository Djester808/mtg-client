import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { MatchApiService } from './match-api.service';

describe('MatchApiService', () => {
  let sut: MatchApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    sut = TestBed.inject(MatchApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('posts a finished game with its seats', () => {
    const request = {
      clientMatchId: 'game-1',
      startingLife: 40,
      startedAt: '2026-08-22T10:00:00.000Z',
      seats: [
        {
          seat: 0,
          displayName: 'Nissa',
          token: 'jwt',
          won: true,
          lossReason: 'Unspecified' as const,
          finalLife: 12,
        },
        {
          seat: 1,
          displayName: 'A guest',
          won: false,
          lossReason: 'LifeTotal' as const,
          finalLife: -2,
        },
      ],
    };

    sut.record(request).subscribe();

    const req = http.expectOne('/api/matches');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(request);
    req.flush({ matchId: 'm1', attributedUsernames: ['Nissa'] });
  });

  it('signs a seat in without touching the app session', () => {
    sut.seatSignIn('nissa', 'hunter2222').subscribe();

    const req = http.expectOne('/api/auth/seat-token');
    expect(req.request.body).toEqual({ username: 'nissa', password: 'hunter2222' });
    // No credentials mode: the endpoint sets no cookie and must not be handed the device's.
    expect(req.request.withCredentials).toBeFalse();
    req.flush({});
  });

  it('withdraws a seat sign-in by its token', () => {
    sut.seatSignOut('seat-jwt').subscribe();

    const req = http.expectOne('/api/auth/seat-token/revoke');
    expect(req.request.body).toEqual({ token: 'seat-jwt' });
    req.flush(null);
  });
});
