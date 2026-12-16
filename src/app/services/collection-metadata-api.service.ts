import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { tap } from 'rxjs';
import { CollectionCardsChangedDto } from '../models/collection.models';
import { CollectionOwnershipService } from './collection-ownership.service';
export interface CollectionMetadata {
  storageLocationId?: string | null;
  updateLocation?: boolean;
  finish?: string;
  language: string;
  condition: string | null;
  purchasePrice: number | null;
  currency: string | null;
  tags: string[];
}
export interface BulkEditResult {
  undoToken: string;
  expiresAt: string;
  affected: number;
  /** What the edit changed (MtgEngine#115); absent from an API that predates it. */
  changes?: CollectionCardsChangedDto;
}
export type BulkEditAction = 'tag' | 'untag' | 'condition' | 'remove';
@Injectable({ providedIn: 'root' })
export class CollectionMetadataApiService {
  private readonly ownership = inject(CollectionOwnershipService);
  constructor(private http: HttpClient) {}
  get(collectionId: string, rowId: string, finish?: string) {
    return this.http.get<CollectionMetadata>(
      `/api/collections/${collectionId}/cards/${rowId}/metadata`,
      finish ? { params: { finish } } : {},
    );
  }
  update(collectionId: string, rowId: string, metadata: CollectionMetadata) {
    return this.http.put<void>(
      `/api/collections/${collectionId}/cards/${rowId}/metadata`,
      metadata,
    );
  }
  bulk(
    collectionId: string,
    cardIds: string[],
    action: BulkEditAction,
    tag: string | null,
    condition: string | null,
  ) {
    return this.http
      .post<BulkEditResult>(`/api/collections/${collectionId}/cards/bulk`, {
        cardIds,
        action,
        tag,
        condition,
      })
      .pipe(tap((result) => this.ownership.applyChanges(result.changes ?? null)));
  }
  /** Undo puts back rows this page never saw, so the owned counts reload. */
  undo(token: string) {
    return this.http
      .post<void>(`/api/collections/undo/${token}`, {})
      .pipe(tap(() => this.ownership.invalidate()));
  }
}
