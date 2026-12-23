import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { CollectionMetadataApiService } from './collection-metadata-api.service';
import { ScannedActionsSubject } from '@ngrx/store';
import { saveAuth, clearAuth } from './auth-storage';
import { CollectionOwnershipService } from './collection-ownership.service';

describe('CollectionMetadataApiService', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [HttpClientTestingModule] }));
  it('subtracts removed copies without reloading ownership', () => {
    saveAuth('token', 'Owner');
    try {
      const http = TestBed.inject(HttpTestingController);
      const ownership = TestBed.inject(CollectionOwnershipService);
      const row = {
        id: 'row',
        oracleId: 'card',
        scryfallId: null,
        quantity: 2,
        quantityFoil: 1,
        quantityEtched: 0,
      };
      ownership.ensure();
      http.expectOne('/api/collections/owned').flush([row, { ...row, id: 'other', quantity: 3 }]);
      ownership.remember([row]);
      expect(ownership.count('card')).toEqual({ normal: 5, foil: 2, etched: 0 });
      TestBed.inject(CollectionMetadataApiService)
        .bulk('collection', ['row'], 'remove', null, null, null)
        .subscribe();
      http.expectOne('/api/collections/collection/cards/bulk').flush({
        affected: 1,
        changes: { rows: [], removedIds: ['row'], summary: {} },
      });
      expect(ownership.count('card')).toEqual({ normal: 3, foil: 1, etched: 0 });
      http.verify();
    } finally {
      clearAuth();
    }
  });

  it('sends and cancels a standalone write and stops watching for session resets', () => {
    TestBed.configureTestingModule({ providers: [ScannedActionsSubject] });
    const actions = TestBed.inject(ScannedActionsSubject);
    const http = TestBed.inject(HttpTestingController);
    const request = TestBed.inject(CollectionMetadataApiService)
      .bulk('collection', ['row'], 'remove', null, null, null)
      .subscribe();
    const post = http.expectOne('/api/collections/collection/cards/bulk');
    expect(post.request.method).toBe('POST');
    expect(actions.observed).toBeTrue();
    request.unsubscribe();
    expect(post.cancelled).toBeTrue();
    expect(actions.observed).toBeFalse();
    http.verify();
  });

  // Undo of a bulk edit goes through CollectionUndoService, the page's one undo banner.
  it('keeps purchase metadata on owner routes', () => {
    const api = TestBed.inject(CollectionMetadataApiService),
      http = TestBed.inject(HttpTestingController);
    const metadata = {
      language: 'fr',
      condition: 'LP',
      purchasePrice: 12,
      currency: 'EUR',
      tags: ['Trade'],
    };
    api.get('collection', 'row').subscribe();
    http.expectOne('/api/collections/collection/cards/row/metadata').flush(metadata);
    api.update('collection', 'row', metadata).subscribe();
    const update = http.expectOne('/api/collections/collection/cards/row/metadata');
    expect(update.request.body).toEqual(metadata);
    update.flush(null);
    api.bulk('collection', ['row'], 'tag', 'Trade', null, null).subscribe();
    const bulk = http.expectOne('/api/collections/collection/cards/bulk');
    expect(bulk.request.body.cardIds).toEqual(['row']);
    bulk.flush({ undoToken: 'token', expiresAt: '', affected: 1 });
    http.verify();
  });
});
