import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {
  EMPTY,
  Observable,
  ReplaySubject,
  Subject,
  catchError,
  concatAll,
  concatMap,
  defer,
  filter,
  finalize,
  map,
  of,
  tap,
  timeout,
} from 'rxjs';
import { storedAuth } from './auth-storage';
import { loadDisplay, saveDisplay, validPreferences } from './display-storage';

/** Optional on older servers and on accounts that have not yet made a choice. */
export interface UserPreferences {
  deckLayout?: 'list' | 'visual';
  forumLayout?: 'list' | 'visual' | 'text';
  forumSort?: string;
  collectionLayout?: 'list' | 'visual';
  collectionGroup?: string;
  collectionZoom?: number;
  collectionSwapMode?: boolean;
}

interface DisplaySession {
  owner: string;
  /** Only a successful GET supplies a safe starting point for full replacement. */
  profile?: UserPreferences;
  local: UserPreferences;
  pending: UserPreferences[];
  operations: Subject<Observable<unknown>>;
}

@Injectable({ providedIn: 'root' })
export class PreferencesApiService {
  private readonly base = '/api/preferences';
  // A dropped connection must not hold every later display change behind it.
  private readonly waitMs = 20000;
  private session?: DisplaySession;

  constructor(private http: HttpClient) {}

  load(): Observable<UserPreferences> {
    return defer(() => {
      const session = this.account();
      if (!session) return of({});
      const result = new ReplaySubject<UserPreferences>(1);
      session.operations.next(
        this.read(session).pipe(
          tap(() => result.next(session.local)),
          finalize(() => result.complete()),
        ),
      );
      return result;
    });
  }

  /** PUT replaces the blob. Serialize reads and changes so a late response cannot undo a newer choice. */
  save(prefs: UserPreferences): void {
    const session = this.account();
    if (!session) return;
    const change = validPreferences(prefs);
    session.pending.push(change);
    this.remember(session);
    session.operations.next(
      defer(() => (session.profile ? of(session.profile) : this.read(session))).pipe(
        concatMap((profile) => {
          if (!profile || !this.active(session)) return EMPTY;
          session.profile = { ...profile, ...change };
          return this.http.put(this.base, session.profile).pipe(timeout(this.waitMs));
        }),
        catchError(() => EMPTY),
        finalize(() => session.pending.shift()),
      ),
    );
  }

  private read(session: DisplaySession) {
    return defer(() =>
      this.active(session) ? this.http.get<UserPreferences>(this.base) : EMPTY,
    ).pipe(
      timeout(this.waitMs),
      filter(() => this.active(session)),
      map((remote) => {
        const profile = validPreferences(remote);
        // Keep a device-only choice until the first account save. An explicit false wins.
        if (session.local.collectionZoom !== undefined)
          profile.collectionZoom ??= session.local.collectionZoom;
        if (session.local.collectionSwapMode !== undefined)
          profile.collectionSwapMode ??= session.local.collectionSwapMode;
        session.profile = profile;
        this.remember(session);
        return profile;
      }),
      catchError(() => {
        session.profile = undefined;
        return this.active(session) ? of(null) : EMPTY;
      }),
    );
  }

  private remember(session: DisplaySession) {
    // A user can interact before load finishes. Render queued choices immediately.
    session.local = Object.assign({}, session.profile ?? session.local, ...session.pending);
    saveDisplay(session.owner, session.local);
  }

  private account() {
    const owner = storedAuth('auth_username')?.toLowerCase();
    if (!owner) {
      this.session = undefined;
      return undefined;
    }
    if (this.session?.owner !== owner) {
      const operations = new Subject<Observable<unknown>>();
      operations.pipe(concatAll()).subscribe();
      this.session = { owner, local: loadDisplay(owner), pending: [], operations };
    }
    return this.session;
  }

  private active(session: DisplaySession) {
    return this.session === session && session.owner === storedAuth('auth_username')?.toLowerCase();
  }
}
