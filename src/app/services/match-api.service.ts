import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { LossReason } from '../models/life-counter.models';

/** One seat as it goes onto the record. Mirrors `RecordMatchSeatRequest`. */
export interface RecordMatchSeat {
  seat: number;
  displayName: string;
  /**
   * The seat token that seat's player got from `seatSignIn`, or omitted for a guest.
   *
   * This is what makes the record mean anything: the server writes a seat against an account
   * only when it holds that account's own token, so a device cannot post losses onto a
   * stranger's name. A seat with no token is stored as a guest.
   */
  token?: string;
  won: boolean;
  lossReason: LossReason;
  finalLife: number;
}

export interface RecordMatchRequest {
  /** The game's id; filing the same id twice returns the first filing. */
  clientMatchId: string;
  startingLife: number;
  startedAt: string;
  seats: RecordMatchSeat[];
}

export interface MatchRecorded {
  matchId: string;
  /** The accounts the game actually counted for. Guests are absent. */
  attributedUsernames: string[];
}

export interface MatchSummary {
  matchId: string;
  recordedAt: string;
  seatCount: number;
  won: boolean;
  lossReason: LossReason;
  finalLife: number;
  opponents: string[];
}

export interface PlayerRecord {
  played: number;
  wins: number;
  losses: number;
  winRate: number;
  recent: MatchSummary[];
}

/** What `POST /api/auth/seat-token` returns. Mirrors `SeatTokenResponse`. */
export interface SeatSignIn {
  /** Files one game, nothing else; spent when that game is filed. */
  token: string;
  /** The server's spelling: sign-in takes an email address too. */
  username: string;
  expiresAt: string;
  record: PlayerRecord;
}

/** Games played at a real table, filed from the life counter, and the seats that sign in to them. */
@Injectable({ providedIn: 'root' })
export class MatchApiService {
  private readonly base = '/api/matches';
  private readonly seatBase = '/api/auth/seat-token';
  private readonly http = inject(HttpClient);

  /**
   * Files a finished game.
   *
   * Each signed-in seat proves itself with its seat token in the body. The request itself
   * goes up as whoever the app is signed in as (`authInterceptor` adds that), or as nobody —
   * the server files a table with no app session on its seat sign-ins alone, because a seat
   * token cannot authenticate a request.
   */
  record(request: RecordMatchRequest): Observable<MatchRecorded> {
    return this.http.post<MatchRecorded>(this.base, request);
  }

  /**
   * Signs a player in at one seat.
   *
   * Deliberately not `AuthService.login`: that sets the device's refresh cookie, and the
   * device belongs to whoever opened the app. This sets no cookie, opens no session, and the
   * token it returns can file a game and nothing else.
   */
  seatSignIn(username: string, password: string): Observable<SeatSignIn> {
    return this.http.post<SeatSignIn>(this.seatBase, { username, password });
  }

  /** Withdraws a seat sign-in on the server. Holding the token is the authority. */
  seatSignOut(token: string): Observable<void> {
    return this.http.post<void>(`${this.seatBase}/revoke`, { token });
  }
}
