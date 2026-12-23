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
  for (const success of [true, false]) {
    it(
      'restores the previous add after ' + (success ? 'successful' : 'failed') + ' Undo',
      fakeAsync(() => {
        const service = TestBed.inject(CollectionUndoService);
        const ownership = TestBed.inject(CollectionOwnershipService);
        const completed: string[][] = [];
        const sub = service.completed.subscribe((ids) => completed.push(ids));
        service.accept(headers('add').set('X-Compleat-Undo', 'previous'), 'Owner');
        service.accept(headers('add'), 'Owner');
        expect(service.lastAdd('source')?.token).toBe('undo-token');
        service.undo(service.offer()!);
        const request = TestBed.inject(HttpTestingController).expectOne(
          '/api/collections/undo/undo-token',
        );
        if (success) request.flush(null);
        else request.flush(null, { status: 400, statusText: 'Bad Request' });
        expect(service.offer()).toBeNull();
        expect(service.lastAdd('source')?.token).toBe('previous');
        expect(ownership.invalidate).toHaveBeenCalledTimes(success ? 1 : 0);
        expect(completed).toEqual(success ? [['source', 'target']] : []);
        expect(service.error()).toBe(success ? '' : 'Undo could not be completed safely.');
        sub.unsubscribe();
        tick(4000);
      }),
    );
  }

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
    expect(service.notice()).toBe('Change undone.');
    tick(4000);
    expect(service.notice()).toBe('');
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
  // mtg-client#125: the Undo button leaves with the offer, so the banner has to say the undo
  // landed, and keyboard focus must not fall to <body>.
  it('says what was undone and hands keyboard focus to the page', fakeAsync(() => {
    const done = document.createElement('button');
    done.setAttribute('data-undo-focus', '');
    document.body.appendChild(done);
    const f = TestBed.createComponent(CollectionUndoComponent),
      service = TestBed.inject(CollectionUndoService),
      http = TestBed.inject(HttpTestingController);
    f.detectChanges();
    service.accept(headers('edit'), 'Owner', 'Removed 2 cards');
    service.show({ ...service.offer()!, undoneLabel: 'Bulk edit undone.' });
    f.detectChanges();
    const undo = f.nativeElement.querySelector('.collection-undo-banner button') as HTMLElement;
    undo.focus();
    undo.click();
    http.expectOne('/api/collections/undo/undo-token').flush(null);
    f.detectChanges();
    const notice = f.nativeElement.querySelector('.collection-undo-banner') as HTMLElement;
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.textContent?.trim()).toBe('Bulk edit undone.');
    expect(document.activeElement).toBe(done);
    tick(3999);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Bulk edit undone.');
    tick(1);
    f.detectChanges();
    expect(f.nativeElement.querySelector('.collection-undo-banner')).toBeNull();
    // Without a page control to take it, focus rests on the message itself.
    done.remove();
    service.accept(headers(), 'Owner');
    f.detectChanges();
    (f.nativeElement.querySelector('.collection-undo-banner button') as HTMLElement).focus();
    (f.nativeElement.querySelector('.collection-undo-banner button') as HTMLElement).click();
    http.expectOne('/api/collections/undo/undo-token').flush(null);
    f.detectChanges();
    expect(document.activeElement?.textContent?.trim()).toBe('Move undone.');
    tick(4000);
    f.destroy();
  }));
  it('keeps each undone message for its own four seconds and drops it for a new offer', fakeAsync(() => {
    const service = TestBed.inject(CollectionUndoService),
      http = TestBed.inject(HttpTestingController);
    const undoOnce = (kind: string) => {
      service.accept(headers(kind), 'Owner');
      service.undo(service.offer()!);
      expect(service.busy()).toBeTrue();
      http.expectOne('/api/collections/undo/undo-token').flush(null);
    };
    undoOnce('move');
    expect(service.notice()).toBe('Move undone.');
    tick(3000);
    // A new offer replaces the message at once.
    service.accept(headers('remove'), 'Owner');
    expect(service.notice()).toBe('');
    service.undo(service.offer()!);
    http.expectOne('/api/collections/undo/undo-token').flush(null);
    expect(service.notice()).toBe('Removal undone.');
    // The first message's timer must not cut the second one short.
    tick(1500);
    expect(service.notice()).toBe('Removal undone.');
    undoOnce('edit');
    tick(3000);
    undoOnce('move');
    tick(1500);
    expect(service.notice()).toBe('Move undone.');
    service.hide();
    expect(service.notice()).toBe('');
    tick(5000);
  }));
  it('leaves focus alone when the undo was clicked with a pointer elsewhere', fakeAsync(() => {
    const field = document.createElement('input');
    document.body.appendChild(field);
    const f = TestBed.createComponent(CollectionUndoComponent),
      service = TestBed.inject(CollectionUndoService);
    f.detectChanges();
    service.accept(headers('remove'), 'Owner');
    f.detectChanges();
    field.focus();
    (f.nativeElement.querySelector('.collection-undo-banner button') as HTMLElement).click();
    TestBed.inject(HttpTestingController).expectOne('/api/collections/undo/undo-token').flush(null);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Removal undone.');
    expect(document.activeElement).toBe(field);
    field.remove();
    tick(4000);
    f.destroy();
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
