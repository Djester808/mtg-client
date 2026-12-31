import { Injectable, signal } from '@angular/core';
import { loadFailure } from '../utils/http-error.utils';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, shareReplay, tap } from 'rxjs/operators';
import { PrintingDto } from '../models/card.models';

/**
 * The single owner of printings loading and caching.
 *
 * Seven components used to run their own `printingsCache` map plus a load-subject
 * pipeline over one of three duplicate API methods for the same endpoint. This service
 * replaces all of them: one app-wide cache, in-flight de-duplication (concurrent
 * requests for the same oracle id share one HTTP call), and a synchronous `cached()`
 * accessor for template getters that render from the cache.
 */
@Injectable({ providedIn: 'root' })
export class PrintingsService {
  private readonly cache = new Map<string, PrintingDto[]>();
  private readonly inflight = new Map<string, Observable<PrintingDto[]>>();
  /** Why the last load of a card's printings failed. A signal, so a view that reads it redraws. */
  private readonly failures = signal<ReadonlyMap<string, { message: string }>>(new Map());

  constructor(private http: HttpClient) {}

  /** Synchronous cache read for template getters; null until loaded. */
  cached(oracleId: string): PrintingDto[] | null {
    return this.cache.get(oracleId) ?? null;
  }

  /** Null unless the last load failed: an empty list alone does not say which it was. */
  failure(oracleId: string): { message: string } | null {
    return this.failures().get(oracleId) ?? null;
  }

  private note(oracleId: string, failure: { message: string } | null): void {
    const next = new Map(this.failures());
    if (failure) next.set(oracleId, failure);
    else next.delete(oracleId);
    this.failures.set(next);
  }

  has(oracleId: string): boolean {
    return this.cache.has(oracleId);
  }

  /**
   * Keeps server order (plain copies before special frames within a set). Cached after
   * the first load; a failed load resolves to an empty array and is retried on the
   * next call rather than cached.
   */
  get(oracleId: string): Observable<PrintingDto[]> {
    const hit = this.cache.get(oracleId);
    if (hit) return of(hit);

    let req = this.inflight.get(oracleId);
    if (!req) {
      req = this.http.get<PrintingDto[]>(`/api/cards/${oracleId}/printings`).pipe(
        tap((printings) => {
          this.cache.set(oracleId, printings);
          this.inflight.delete(oracleId);
          this.note(oracleId, null);
        }),
        catchError((err) => {
          this.inflight.delete(oracleId);
          this.note(oracleId, loadFailure(err));
          return of([] as PrintingDto[]);
        }),
        shareReplay(1),
      );
      this.inflight.set(oracleId, req);
    }
    return req;
  }
}
