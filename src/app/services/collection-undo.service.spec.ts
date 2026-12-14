import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideHttpClient, HttpHeaders } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { CollectionUndoService } from './collection-undo.service';
import { CollectionUndoComponent } from '../components/collection-undo/collection-undo.component';
import { CollectionOwnershipService } from './collection-ownership.service';
import { saveAuth, clearAuth } from './auth-storage';
const headers = (kind = 'move') =>
  new HttpHeaders({
    'X-Compleat-Undo': 'undo-token',
    'X-Compleat-Undo-Expires': new Date(Date.now() + 60000).toISOString(),
    'X-Compleat-Undo-Collections': 'source,target',
    'X-Compleat-Undo-Kind': kind,
  });
describe('Collection mutation undo', () => {
  beforeEach(() => {
    saveAuth('token', 'Owner');
    TestBed.configureTestingModule({
      imports: [CollectionUndoComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({
          initialState: {
            auth: { username: 'Owner' },
            collection: { activeCollection: { id: 'source' } },
            deck: { activeDeck: null },
          },
        }),
        { provide: CollectionOwnershipService, useValue: { invalidate: jasmine.createSpy() } },
      ],
    });
  });
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    clearAuth();
  });
  it('shows a bounded undo offer and refreshes the affected collection after undo', fakeAsync(() => {
    const f = TestBed.createComponent(CollectionUndoComponent),
      service = TestBed.inject(CollectionUndoService),
      store = TestBed.inject(MockStore),
      dispatch = spyOn(store, 'dispatch');
    f.detectChanges();
    service.accept(headers(), 'Owner');
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('move completed');
    f.nativeElement.querySelector('button').click();
    const request = TestBed.inject(HttpTestingController).expectOne(
      '/api/collections/undo/undo-token',
    );
    expect(request.request.method).toBe('POST');
    request.flush(null);
    expect(dispatch).toHaveBeenCalled();
    expect(service.offer()).toBeNull();
    tick(6000);
    f.destroy();
  }));
  it('keeps last-added undo available after the brief banner and clears it once used', fakeAsync(() => {
    const f = TestBed.createComponent(CollectionUndoComponent);
    f.componentRef.setInput('collectionId', 'source');
    f.detectChanges();
    const service = TestBed.inject(CollectionUndoService);
    service.accept(headers('add'), 'Owner');
    tick(6000);
    expect(service.offer()).toBeNull();
    expect(service.lastAdd('source')).not.toBeNull();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Undo last added card');
    f.nativeElement.querySelector('button').click();
    TestBed.inject(HttpTestingController).expectOne('/api/collections/undo/undo-token').flush(null);
    expect(service.lastAdd('source')).toBeNull();
    f.destroy();
  }));
  it('does not offer undo for another account or malformed response and reports a conflict', fakeAsync(() => {
    const service = TestBed.inject(CollectionUndoService);
    service.accept(new HttpHeaders(), 'Owner');
    expect(service.offer()).toBeNull();
    service.accept(headers(), 'Other');
    expect(service.offer()).toBeNull();
    service.accept(headers(), 'Owner');
    const offer = service.offer()!;
    saveAuth('other', 'Other');
    service.undo(offer);
    TestBed.inject(HttpTestingController).expectNone('/api/collections/undo/undo-token');
    saveAuth('token', 'Owner');
    service.undo(offer);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/collections/undo/undo-token')
      .flush({ detail: 'These cards changed.' }, { status: 409, statusText: 'Conflict' });
    expect(service.error()).toContain('These cards changed.');
    tick(6000);
  }));
  // A delete moves focus to the page header, so this sentence is the only thing that says it
  // worked; it names what was deleted, in the banner's role="status" region (MtgEngine#27).
  it('announces a labelled offer by its label instead of the generic sentence', fakeAsync(() => {
    const f = TestBed.createComponent(CollectionUndoComponent),
      service = TestBed.inject(CollectionUndoService);
    f.detectChanges();
    service.accept(headers('delete'), 'Owner', 'Deleted “Trade binder”.');
    f.detectChanges();
    const status = f.nativeElement.querySelector('[role="status"]') as HTMLElement;
    expect(status.textContent).toContain('Deleted “Trade binder”.');
    expect(status.textContent).not.toContain('completed');
    expect(status.querySelector('button')!.textContent).toContain('Undo');
    tick(6000);
    f.destroy();
  }));
  // The import sheet offers its own Undo for the hour and hands it back to the banner on close.
  it('shows a handed-back offer for five seconds, or until it expires if that is sooner', fakeAsync(() => {
    const service = TestBed.inject(CollectionUndoService);
    service.accept(headers(), 'Owner');
    const offer = service.offer()!;
    service.hide();
    expect(service.offer()).toBeNull();
    tick(6000);

    service.error.set('An earlier undo failed.');
    service.show(offer);
    expect(service.offer()).toBe(offer);
    expect(service.error()).toBe('');
    tick(4999);
    expect(service.offer()).toBe(offer);
    tick(1);
    expect(service.offer()).toBeNull();

    service.show({ ...offer, expires: Date.now() + 2000 });
    tick(2000);
    expect(service.offer()).toBeNull();
  }));
  it('does not show an offer whose hour has passed', fakeAsync(() => {
    const service = TestBed.inject(CollectionUndoService);
    service.accept(headers(), 'Owner');
    const offer = service.offer()!;
    service.hide();
    service.show({ ...offer, expires: Date.now() });
    expect(service.offer()).toBeNull();
    service.show({ ...offer, expires: Date.now() - 1 });
    expect(service.offer()).toBeNull();
  }));
  it('keeps a later offer up when an earlier one hid and its timer runs out', fakeAsync(() => {
    const service = TestBed.inject(CollectionUndoService);
    service.accept(headers(), 'Owner');
    const first = service.offer()!;
    service.hide();
    tick(3000);
    const second = { ...first, token: 'second' };
    service.show(second);
    tick(3000);
    expect(service.offer()).toBe(second);
    tick(2000);
    expect(service.offer()).toBeNull();
  }));
  it('tells the caller whether its undo landed', fakeAsync(() => {
    const service = TestBed.inject(CollectionUndoService),
      http = TestBed.inject(HttpTestingController),
      heard: boolean[] = [];
    service.accept(headers(), 'Owner');
    const offer = service.offer()!;
    service.undo(offer, (undone) => heard.push(undone));
    http.expectOne('/api/collections/undo/undo-token').flush(null);
    service.undo(offer, (undone) => heard.push(undone));
    http
      .expectOne('/api/collections/undo/undo-token')
      .flush({ detail: 'Gone.' }, { status: 409, statusText: 'Conflict' });
    expect(heard).toEqual([true, false]);
    tick(6000);
  }));
});
