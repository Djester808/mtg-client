import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { CollectionApiService } from './collection-api.service';
import { CollectionUndoService } from './collection-undo.service';
import { CollectionOwnershipService } from './collection-ownership.service';

// The server hides a deleted collection and answers with an undo offer (MtgEngine#27). The
// list hands the banner a sentence naming what went; other callers keep the generic text.
describe('CollectionApiService deleteCollection', () => {
  let api: CollectionApiService;
  let http: HttpTestingController;
  let accept: jasmine.Spy;
  let invalidate: jasmine.Spy;
  const headers = {
    'X-Compleat-Undo': 'token',
    'X-Compleat-Undo-Expires': '2999-01-01T00:00:00Z',
    'X-Compleat-Undo-Collections': 'col',
    'X-Compleat-Undo-Kind': 'delete',
  };

  beforeEach(() => {
    localStorage.setItem('auth_username', 'Owner');
    accept = jasmine.createSpy('accept');
    invalidate = jasmine.createSpy('invalidate');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CollectionUndoService, useValue: { accept } },
        { provide: CollectionOwnershipService, useValue: { invalidate } },
      ],
    });
    api = TestBed.inject(CollectionApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    localStorage.removeItem('auth_username');
  });

  it('sends one DELETE and hands the offer and its label to the banner', () => {
    let done = false;
    api.deleteCollection('col', 'Deleted “Trade binder”.').subscribe(() => (done = true));
    const request = http.expectOne('/api/collections/col');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { headers });
    expect(done).toBeTrue();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(accept).toHaveBeenCalledTimes(1);
    const [received, owner, label] = accept.calls.mostRecent().args;
    expect(received.get('X-Compleat-Undo')).toBe('token');
    expect(owner).toBe('Owner');
    expect(label).toBe('Deleted “Trade binder”.');
  });

  it('passes no label when the caller gives none', () => {
    api.deleteCollection('col').subscribe();
    http.expectOne('/api/collections/col').flush(null, { headers });
    expect(accept.calls.mostRecent().args[2]).toBeUndefined();
  });
});
