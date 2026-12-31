import { CountWrites } from './count-writes.service';
import { injectCollectionWrite } from '../store/collection/collection-write';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { tap } from 'rxjs';
import { CardFinish, CollectionCardsChangedDto } from '../models/collection.models';
import { CollectionOwnershipService } from './collection-ownership.service';
import type { SeenCard } from '../utils/seen-cards';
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
  /** The copies a remove of one finish took; an API that predates it removed whole rows. */
  copiesRemoved?: number;
}
export type BulkEditAction = 'tag' | 'untag' | 'condition' | 'location' | 'remove';
@Injectable({ providedIn: 'root' })
export class CollectionMetadataApiService {
  private readonly writes = inject(CountWrites);
  private readonly trackWrite = injectCollectionWrite();
  private readonly ownership = inject(CollectionOwnershipService);
  constructor(private http: HttpClient) {}
  get(collectionId: string, rowId: string, finish?: string) {
    return this.http.get<CollectionMetadata>(
      `/api/collections/${collectionId}/cards/${rowId}/metadata`,
      finish ? { params: { finish } } : {},
    );
  }
  update(collectionId: string, rowId: string, metadata: CollectionMetadata) {
    return this.http
      .put<void>(`/api/collections/${collectionId}/cards/${rowId}/metadata`, metadata)
      .pipe(this.trackWrite(collectionId));
  }
  bulk(
    collectionId: string,
    cardIds: string[],
    action: BulkEditAction,
    tag: string | null,
    condition: string | null,
    locationId: string | null,
    seen?: SeenCard[],
    finish?: CardFinish,
  ) {
    const save = () =>
      this.http
        .post<BulkEditResult>(`/api/collections/${collectionId}/cards/bulk`, {
          cardIds,
          action,
          tag,
          condition,
          // Read only by the location action, where null clears it (MtgEngine#439).
          locationId,
          // Sent by remove only (MtgEngine#997).
          ...(seen ? { seen } : {}),
          // Remove takes only this finish's copies from each row (MtgEngine#1077).
          ...(finish ? { finish } : {}),
        })
        .pipe(this.trackWrite(collectionId));
    return (seen ? this.writes.bulk(collectionId, save) : save()).pipe(
      tap((result) => this.ownership.applyChanges(result.changes ?? null)),
    );
  }
}
