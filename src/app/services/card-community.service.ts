import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map, shareReplay } from 'rxjs/operators';
import { ExploreApiService, ExploreEntry, ExplorePage } from './explore-api.service';
import { loadFailure, LoadFailure } from '../utils/http-error.utils';
export interface CardCommunity {
  global: ExplorePage | null;
  context: ExploreEntry | null;
  contextRequested: boolean;
  commanders: ExploreEntry[];
  failed: boolean;
  /** Why the first page that failed did, for the message; null when nothing failed. */
  reason: LoadFailure | null;
}
/** A page that did not load, kept apart from a page that is simply not there. */
interface PageFailure {
  reason: LoadFailure;
}
type PageRead = ExplorePage | PageFailure;
const isFailure = (page: PageRead | null): page is PageFailure => !!page && 'reason' in page;
@Injectable({ providedIn: 'root' })
export class CardCommunityService {
  private readonly api = inject(ExploreApiService);
  private readonly cache = new Map<string, { expires: number; value: Observable<PageRead> }>();
  private page(id: string, kind: string): Observable<PageRead> {
    const key = kind + '|' + id,
      cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    const request: Observable<PageRead> = this.api.page(id, kind).pipe(
      catchError((err) => {
        if (this.cache.get(key)?.value === request) this.cache.delete(key);
        return of({ reason: loadFailure(err) });
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    this.cache.set(key, { expires: Date.now() + 300000, value: request });
    if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value!);
    return request;
  }
  invalidate(card: string, commander: string | null): void {
    this.cache.delete('card|' + card);
    if (commander) this.cache.delete('commander|' + commander);
  }
  load(card: string, commander: string | null): Observable<CardCommunity> {
    return forkJoin({
      global: this.page(card, 'card'),
      leader: commander ? this.page(commander, 'commander') : of(null),
    }).pipe(
      map((read) => {
        const global = isFailure(read.global) ? null : read.global;
        const leader = isFailure(read.leader) ? null : read.leader;
        const reason = [read.global, read.leader].find(isFailure)?.reason ?? null;
        const commanders = new Map<string, ExploreEntry>();
        for (const entry of [
          ...(global?.commanders ?? []),
          ...(global?.sections.flatMap((s) => s.cards) ?? []),
        ])
          if (entry.kind === 'commander' && entry.card) commanders.set(entry.card.oracleId, entry);
        const context =
          leader?.sections.flatMap((s) => s.cards).find((entry) => entry.card?.oracleId === card) ??
          null;
        return {
          global,
          context,
          contextRequested: !!commander,
          commanders: [...commanders.values()]
            .sort((a, b) => (b.decks ?? -1) - (a.decks ?? -1))
            .slice(0, 8),
          failed: !global || (!!commander && !leader),
          reason,
        };
      }),
    );
  }
}
