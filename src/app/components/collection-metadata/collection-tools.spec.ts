import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of, throwError } from 'rxjs';
import { CollectionMetadataComponent } from './collection-metadata.component';
import { CollectionBulkToolsComponent } from '../collection-bulk-tools/collection-bulk-tools.component';
import { CollectionMetadataApiService } from '../../services/collection-metadata-api.service';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { clearAuth, saveAuth } from '../../services/auth-storage';

describe('Owned metadata and bulk editing', () => {
  let api: jasmine.SpyObj<CollectionMetadataApiService>;
  beforeEach(() => {
    api = jasmine.createSpyObj('CollectionMetadataApiService', ['get', 'update', 'bulk']);
    api.get.and.returnValue(
      of({ language: 'en', condition: 'LP', purchasePrice: 12, currency: 'USD', tags: ['Trade'] }),
    );
    api.update.and.returnValue(of(undefined));
    TestBed.configureTestingModule({
      imports: [CollectionMetadataComponent, CollectionBulkToolsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CollectionMetadataApiService, useValue: api },
      ],
    });
  });
  it('loads and saves private purchase details without altering quantities', () => {
    const fixture = TestBed.createComponent(CollectionMetadataComponent);
    fixture.componentRef.setInput('collectionId', 'collection');
    fixture.componentRef.setInput('rowId', 'row');
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(page.purchasePrice).toBe(12);
    page.language = 'fr';
    page.tags = ['Trade', 'Staples'];
    page.save();
    expect(api.update).toHaveBeenCalledWith('collection', 'row', {
      finish: 'nonfoil',
      language: 'fr',
      condition: 'LP',
      purchasePrice: 12,
      currency: 'USD',
      tags: ['Trade', 'Staples'],
    });
    expect(page.notice()).toContain('saved');
    fixture.destroy();
  });
  it('loads and saves only the selected finish', () => {
    const fixture = TestBed.createComponent(CollectionMetadataComponent);
    fixture.componentRef.setInput('collectionId', 'collection');
    fixture.componentRef.setInput('rowId', 'row');
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.finish = 'etched';
    page.load();
    expect(api.get).toHaveBeenCalledWith('collection', 'row', 'etched');
    page.save();
    expect(api.update.calls.mostRecent().args[2]).toEqual(
      jasmine.objectContaining({ finish: 'etched' }),
    );
    fixture.destroy();
  });
  it('surfaces load and write failures', () => {
    api.get.and.returnValue(throwError(() => new Error('offline')));
    const fixture = TestBed.createComponent(CollectionMetadataComponent);
    fixture.componentRef.setInput('collectionId', 'collection');
    fixture.componentRef.setInput('rowId', 'row');
    fixture.detectChanges();
    expect(fixture.componentInstance.error()).toContain('could not load');
    fixture.destroy();
  });
  it('offers Undo only within the server expiry and sends exactly the selected row ids', fakeAsync(() => {
    api.bulk.and.returnValue(
      of({ undoToken: 'token', expiresAt: new Date(Date.now() + 5000).toISOString(), affected: 2 }),
    );
    const fixture = TestBed.createComponent(CollectionBulkToolsComponent);
    fixture.componentRef.setInput('collectionId', 'collection');
    fixture.componentRef.setInput('selectedIds', new Set(['one', 'two']));
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.tag = 'Trade';
    page.apply();
    // Only a remove says what the reader saw (MtgEngine#997).
    expect(api.bulk).toHaveBeenCalledWith(
      'collection',
      ['one', 'two'],
      'tag',
      'Trade',
      null,
      null,
      undefined,
    );
    // The page's one undo banner carries the offer (MtgEngine#441), and drops it at expiry.
    const undo = TestBed.inject(CollectionUndoService);
    expect(undo.offer()?.token).toBe('token');
    // Signed out, the offer has no owner, so no banner shows it to anyone.
    expect(undo.offer()?.owner).toBe('');
    tick(4999);
    expect(undo.offer()?.token).toBe('token');
    tick(2);
    expect(undo.offer()).toBeNull();
    fixture.destroy();
    tick(300); // Finish the bulk dialog exit on the same fake clock.
    clearAuth();
  }));
  it('keeps newer-work conflicts visible instead of claiming Undo succeeded', () => {
    saveAuth('jwt', 'Owner');
    const undo = TestBed.inject(CollectionUndoService);
    undo.show({
      token: 'token',
      expires: Date.now() + 60000,
      collections: ['collection'],
      kind: 'edit',
      owner: 'Owner',
      undoneLabel: 'Bulk edit undone.',
    });
    undo.undo(undo.offer()!);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/collections/undo/token')
      .flush(
        { detail: 'These cards changed after the bulk edit.' },
        { status: 409, statusText: 'Conflict' },
      );
    expect(undo.error()).toContain('changed');
    expect(undo.notice()).toBe('');
    expect(undo.offer()).toBeNull();
    clearAuth();
  });
});
