import { Injectable, signal, WritableSignal } from '@angular/core';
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
  /** `visual` is the older word for Grid on a phone and Stacks on a desktop. */
  deckLayout?: 'list' | 'grid' | 'stacks' | 'visual';
  deckGroup?: string;
  deckSort?: 'cmc' | 'name' | 'price' | 'rarity' | 'added';
  deckSortDir?: 'asc' | 'desc';
  deckDisplay?: 'full' | 'half' | 'name' | 'text' | 'thumbnail';
  deckZoom?: number;
  deckSwapMode?: boolean;
  forumLayout?: 'list' | 'visual' | 'text';
  forumSort?: string;
  collectionLayout?: 'list' | 'visual';
  collectionGroup?: string;
  collectionZoom?: number;
  collectionSwapMode?: boolean;
  insightViews?: Record<string, string>;
}

function merge(base: UserPreferences, change: UserPreferences): UserPreferences {
  const next = { ...base, ...change };
  if (change.insightViews) next.insightViews = { ...base.insightViews, ...change.insightViews };
  return next;
}
interface DisplaySession {
  /** The signed-in account, or null for a visitor whose choices stay on this device. */
  owner: string | null;
  /** Only a successful GET supplies a safe starting point for full replacement. */
  profile?: UserPreferences;
  local: UserPreferences;
  views: WritableSignal<Record<string, string>>;
  unsaved: UserPreferences;
  pending: UserPreferences[];
  operations: Subject<Observable<unknown>>;
}

@Injectable({ providedIn: 'root' })
export class PreferencesApiService {
  private readonly base = '/api/preferences';
  // A dropped connection must not hold every later display change behind it.
  private readonly waitMs = 20000;
  private readonly session = signal<DisplaySession | undefined>(undefined);

  constructor(private http: HttpClient) {}

  get insightViews() {
    const session = this.session();
    const owner = this.signedInOwner();
    return session?.owner === owner ? session.views() : loadDisplay(owner).insightViews;
  }
  /** What this device last knew of the account's choices, without waiting for the server. */
  cached(): UserPreferences {
    return this.account().local;
  }

  load(): Observable<UserPreferences> {
    return defer(() => {
      const session = this.account();
      if (session.owner === null) return of(session.local);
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
    const change = validPreferences(prefs);
    if (session.owner === null) {
      // A visitor has no account to send to: keep the choice on this device only.
      session.local = merge(session.local, change);
      session.views.set(session.local.insightViews ?? {});
      saveDisplay(null, session.local);
      return;
    }
    session.pending.push(change);
    this.remember(session);
    session.operations.next(
      defer(() => (session.profile ? of(session.profile) : this.read(session))).pipe(
        concatMap((profile) => {
          if (change.insightViews)
            session.unsaved = merge(session.unsaved, { insightViews: change.insightViews });
          if (!profile || !this.active(session)) return EMPTY;
          session.profile = merge(profile, change);
          return this.http.put(this.base, session.profile).pipe(
            timeout(this.waitMs),
            tap(() => (session.unsaved = {})),
          );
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
        const profile = merge(validPreferences(remote), session.unsaved);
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
    session.local = session.pending.reduce(merge, session.profile ?? session.local);
    session.views.set(session.local.insightViews ?? {});
    saveDisplay(session.owner, session.local);
  }

  private account() {
    const owner = this.signedInOwner();
    let session = this.session();
    if (session?.owner !== owner) {
      const operations = new Subject<Observable<unknown>>();
      operations.pipe(concatAll()).subscribe();
      const local = loadDisplay(owner);
      session = {
        owner,
        local,
        views: signal(local.insightViews ?? {}),
        unsaved: {},
        pending: [],
        operations,
      };
      this.session.set(session);
    }
    return session;
  }

  private signedInOwner() {
    return storedAuth('auth_username')?.toLowerCase() || null;
  }

  private active(session: DisplaySession) {
    return this.session() === session && session.owner === this.signedInOwner();
  }
}
