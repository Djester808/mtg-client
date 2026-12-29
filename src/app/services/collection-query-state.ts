import { Injectable } from '@angular/core';
import { CardFilterState } from '../models/card-filters';
export interface CollectionPageRequest {
  location?: string;
  page: number;
  pageSize: number;
  query?: string;
  matchCase?: boolean;
  matchWord?: boolean;
  regex?: boolean;
  colorMode?: CardFilterState['colorMode'];
  colors?: string[];
  types?: string[];
  rarities?: string[];
  cmc?: string | null;
  set?: string | null;
  finish?: string;
  condition?: string;
  language?: string;
  tag?: string;
  duplicatesOnly?: boolean;
  sort?: string;
  sortDir?: string;
  groupSameCard?: boolean;
  group?: string;
}
/** The rows a binder loads at a time. */
export const COLLECTION_PAGE_SIZE = 100;

@Injectable({ providedIn: 'root' })
export class CollectionQueryState {
  private id = '';
  private request: CollectionPageRequest = { page: 1, pageSize: COLLECTION_PAGE_SIZE };
  /**
   * Set by the page on screen: whether it says itself that this collection's refresh failed,
   * or why the query was refused, so the toast would only repeat it (MtgEngine#1046).
   */
  pageSaysFailure: ((id: string, refused: boolean) => boolean) | null = null;
  get(id: string): CollectionPageRequest {
    return id === this.id ? this.request : { page: 1, pageSize: COLLECTION_PAGE_SIZE };
  }
  set(id: string, request: CollectionPageRequest): void {
    this.id = id;
    this.request = request;
  }
  reset(): void {
    this.id = '';
    this.request = { page: 1, pageSize: COLLECTION_PAGE_SIZE };
  }
  from(state: CardFilterState, grouped: boolean, group = 'none'): CollectionPageRequest {
    return {
      ...state,
      colors: [...state.colors],
      types: [...state.types],
      rarities: [...state.rarities],
      groupSameCard: grouped,
      group,
      page: 1,
      pageSize: COLLECTION_PAGE_SIZE,
    };
  }
}
