import { Injectable } from '@angular/core';
import { CollectionDetailDto } from '../models/collection.models';
import { CollectionQueryState, CollectionPageRequest } from './collection-query-state';
@Injectable()
export class CollectionPageService {
  readonly size = 100;
  index = 0;
  total = 0;
  private key = '';
  private acceptedPage: CollectionDetailDto['pageData'];
  private id = '';
  private refresh: (() => void) | null = null;
  /** Includes the debounce, when the old page still belongs to the previous selection. */
  pending = false;
  /**
   * False, or why the page asked for was not read: the reason when one is known, else true.
   * Only reading a page, or asking again, ends it.
   */
  failed: boolean | string = false;
  /** A new page was asked for and has not arrived: the rows shown answer an older query. */
  private behind = false;
  /**
   * The rows shown are the saved copy of the plain page, standing in for a filtered read that
   * failed (#1081): they answer no filter or search. Only a page that was read ends this.
   */
  unfiltered = false;
  /**
   * Why the rows shown cannot stand for a whole card, or ''. An edit in place rebuilds the
   * page data, which ends `pending`; only a page that was read ends this.
   */
  get hold(): '' | 'loading' | 'failed' {
    if (!this.behind) return '';
    return this.failed ? 'failed' : 'loading';
  }
  /** Counts the requests begun, so a wait measured from the last one can start again. */
  requests = 0;
  begin(): void {
    this.requests++;
    this.failed = false;
    this.pending = true;
    this.behind = true;
  }
  fail(message?: string): void {
    // A failure from the old request cannot settle a newer debounced selection.
    if (this.timer) return;
    this.pending = false;
    this.failed = message || true;
    // The cards on screen are still the last page read: name that one.
    this.index = (this.acceptedPage?.page ?? 1) - 1;
  }
  /** The page asked for was read. An older one, under a newer debounce, does not count. */
  loaded(): void {
    if (this.timer) return;
    this.behind = false;
    this.failed = false;
    this.unfiltered = false;
  }
  /** The saved plain copy went on screen for the filtered read that failed for `reason`. */
  showSaved(reason?: string): void {
    this.behind = true;
    this.failed = reason || true;
    this.unfiltered = true;
  }
  retry(): void {
    this.schedule();
  }

  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private queries: CollectionQueryState) {}
  /** `asked` is the query the first load sends, when it carries kept filters (#1081). */
  bind(id: string, refresh: () => void, asked?: CollectionPageRequest): void {
    this.destroy();
    this.key = asked ? JSON.stringify(asked) : '';
    this.index = 0;
    this.total = 0;
    this.acceptedPage = undefined;
    this.id = id;
    this.queries.reset();
    if (asked) this.queries.set(id, asked);
    this.refresh = refresh;
  }
  get pages(): number {
    return Math.max(1, Math.ceil(this.total / this.size));
  }
  rows(collection: CollectionDetailDto, request: CollectionPageRequest) {
    if (!collection.pageData) return collection.cards;
    const key = JSON.stringify(request);
    if (this.key && key !== this.key) {
      this.index = 0;
      this.queries.set(this.id, request);
      this.schedule();
    } else if (!this.key) {
      this.queries.set(this.id, request);
      // Initial load has no filters. Refetch only when restoring a non-default query.
      if (
        request.colors?.length ||
        request.query ||
        request.cmc ||
        request.location ||
        request.groupSameCard ||
        request.sort !== 'name' ||
        request.group !== 'none'
      )
        this.schedule();
    }
    this.key = key;
    this.total = collection.pageData.total;
    if (this.acceptedPage !== collection.pageData) {
      this.acceptedPage = collection.pageData;
      if (!this.timer) {
        this.pending = false;
        this.index = collection.pageData.page - 1;
      }
    }
    return collection.cards;
  }
  go(index: number): void {
    this.index = Math.max(0, Math.min(this.pages - 1, index));
    this.queries.set(this.id, { ...this.queries.get(this.id), page: this.index + 1 });
    this.schedule();
  }
  private schedule(): void {
    this.begin();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.refresh?.();
    }, 180);
  }
  destroy(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = false;
    this.failed = false;
    this.behind = false;
    this.unfiltered = false;
    this.refresh = null;
    this.queries.reset();
  }
}
