import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { By } from '@angular/platform-browser';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { StorageLocationsService } from '../../services/storage-locations.service';
import { LocationSelectComponent } from '../location-select/location-select.component';
import { CollectionMetadataComponent } from './collection-metadata.component';

describe('Filing a printing from Owned details', () => {
  let fixture: ComponentFixture<CollectionMetadataComponent>;
  let http: HttpTestingController;

  const endpoint = '/api/storage-locations';
  const details = '/api/collections/c/cards/row/metadata';
  const box = { id: 'a', name: 'Blue trade binder' };
  const second = { id: 'b', name: 'Decks' };
  const form = () => fixture.componentInstance;
  const text = () => (fixture.nativeElement as HTMLElement).textContent!;
  const trigger = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'app-location-select button',
    )!;
  const search = () =>
    document.querySelector<HTMLInputElement>('[role=dialog] input[role=combobox]')!;
  const options = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[role=dialog] [role=option]'));
  const type = (value: string) => {
    search().value = value;
    search().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const press = (key: string) => {
    search().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    fixture.detectChanges();
  };
  function open(stored: string | null = box.id, canFile = true) {
    fixture.componentRef.setInput('collectionId', 'c');
    fixture.componentRef.setInput('rowId', 'row');
    fixture.componentRef.setInput('canFile', canFile);
    fixture.detectChanges();
    http
      .expectOne(details + '?finish=nonfoil')
      .flush({ language: 'en', condition: 'NM', tags: [], storageLocationId: stored });
    fixture.detectChanges();
    http.expectOne('/api/collections/languages').flush([{ code: 'en', name: 'English' }]);
    fixture.detectChanges();
  }
  function save() {
    form().save();
    return http.expectOne({ method: 'PUT', url: details });
  }
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CollectionMetadataComponent],
      providers: [
        {
          provide: BreakpointsService,
          useValue: { isPhone: signal(false), isTouch: signal(false) },
        },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token: 'session', username: 'Nissa' } } }),
      ],
    });

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CollectionMetadataComponent);
  });
  afterEach(() => {
    fixture.destroy();
    http.verify();
  });

  it('loads the filed name and submits only the new location and finish details in one PUT', () => {
    open();
    http.expectOne(endpoint).flush([box, second]);
    fixture.detectChanges();
    expect(trigger().textContent).toContain(box.name);
    trigger().click();
    fixture.detectChanges();
    type('DEC');
    press('ArrowDown');
    press('Enter');
    const req = save();
    expect(req.request.body.storageLocationId).toBe('b');
    expect(req.request.body.updateLocation).toBeUndefined();
    expect(req.request.body.quantity).toBeUndefined();
    expect(req.request.body.finish).toBe('nonfoil');
    req.flush(null);
  });
  it('clears explicitly and omits a previously saved change on the next save', () => {
    open();
    http.expectOne(endpoint).flush([box]);
    fixture.detectChanges();
    trigger().click();
    fixture.detectChanges();
    options()[0].click();
    const clear = save();
    expect(clear.request.body.updateLocation).toBeTrue();
    expect(clear.request.body.storageLocationId).toBeNull();
    clear.flush(null);
    const next = save();
    expect(next.request.body.updateLocation).toBeUndefined();
    expect(next.request.body.storageLocationId).toBeUndefined();
    next.flush(null);
  });
  it('does not touch an existing destination when the language alone changes', () => {
    open();
    http.expectOne(endpoint).flush([box]);
    fixture.debugElement
      .query(By.css('.cm-language app-select-menu'))
      .triggerEventHandler('valueChange', 'ja');
    fixture.detectChanges();
    expect(text()).toContain('destination');
    expect(trigger().textContent).toContain('Keep destination location');
    const req = save();
    expect(req.request.body.language).toBe('ja');
    expect(req.request.body.storageLocationId).toBeUndefined();
    expect(req.request.body.updateLocation).toBeUndefined();
    req.flush(null);
  });
  function show() {
    expect(search()).toBeNull();
    trigger().focus();
    trigger().click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(search());
    const id = search().getAttribute('aria-controls')!;
    expect(document.getElementById(id)?.getAttribute('role')).toBe('listbox');
  }
  function showList() {
    open();
    http.expectOne(endpoint).flush([box, second]);
    fixture.detectChanges();
    show();
  }
  function create() {
    open(null);
    http.expectNone(endpoint);
    show();
    http.expectOne(endpoint).flush([]);
    fixture.detectChanges();
    expect(options().length).toBe(1);
    expect(document.querySelector('.place-overlay')?.textContent).toContain('No locations yet');
    type('   Travel   ');
    expect(options()[0].textContent).toContain('Create “Travel”');
    press('Enter');
    http.expectNone(endpoint);
    press('ArrowUp');
    press('Enter');
    const req = http.expectOne({ method: 'POST', url: endpoint });
    expect(req.request.body).toEqual({ name: 'Travel' });
    return req;
  }
  it('creates only on explicit choice, caches the result and waits for Save', () => {
    const req = create();
    expect(search().readOnly).toBeTrue();
    press('Enter');
    http.expectNone(endpoint);
    req.flush({ id: 'x', name: 'Travel' });
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger());
    expect(trigger().textContent).toContain('Travel');
    http.expectNone(details);
    show();
    expect(options().map((o) => o.textContent?.trim())).toEqual(['No location', 'Travel']);
    expect(options()[1].getAttribute('aria-selected')).toBe('true');
    press('Escape');
    const saveReq = save();
    expect(saveReq.request.body.storageLocationId).toBe('x');
    saveReq.flush(null);
  });
  it('keeps a conflict inside the open picker and recovers without a card update', () => {
    create().flush({ detail: 'Too many boxes' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(document.querySelector('.place-overlay [role=alert]')?.textContent).toContain(
      'Too many boxes',
    );
    expect(search().readOnly).toBeFalse();
    type('map');
    expect(document.querySelector('.place-overlay [role=alert]')).toBeNull();
    press('Escape');
    expect(form().locationDraft).toBeUndefined();
  });
  it('cancels abandoned creates and does not change the draft', () => {
    const req = create();
    press('Escape');
    expect(req.cancelled).toBeTrue();
    expect(form().locationDraft).toBeUndefined();
  });
  it('cancels writes on logout', () => {
    const req = create();
    TestBed.inject(MockStore).setState({ auth: { token: null, username: null } });
    fixture.detectChanges();
    expect(req.cancelled).toBeTrue();
    expect(search()).toBeNull();
  });
  it('keeps the open picker, the pending create and the list through a token refresh', () => {
    const req = create();
    TestBed.inject(MockStore).setState({ auth: { token: 'refreshed', username: 'Nissa' } });
    fixture.detectChanges();
    expect(req.cancelled).toBeFalse();
    expect(search().value).toBe('   Travel   ');
    req.flush({ id: 'x', name: 'Travel' });
    fixture.detectChanges();
    expect(search()).toBeNull();
    expect(trigger().textContent).toContain('Travel');
    expect(TestBed.inject(StorageLocationsService).list()).toEqual([{ id: 'x', name: 'Travel' }]);
    const saveReq = save();
    expect(saveReq.request.body.storageLocationId).toBe('x');
    saveReq.flush(null);
  });
  it('keeps naming the saved location after a token refresh', () => {
    showList();
    press('Escape');
    TestBed.inject(MockStore).setState({ auth: { token: 'refreshed', username: 'Nissa' } });
    fixture.detectChanges();
    expect(trigger().textContent).toContain(box.name);
    http.expectNone(endpoint);
  });
  it('drops cached locations on account change and cancels pending requests', () => {
    showList();
    const store = TestBed.inject(MockStore);
    store.setState({ auth: { token: 'other', username: 'Jace' } });
    fixture.detectChanges();
    expect(search()).toBeNull();
    expect(trigger().textContent).toContain('unavailable');
    show();
    const req = http.expectOne(endpoint);
    expect(options().length).toBe(0);
    store.setState({ auth: { token: 'third', username: 'Chandra' } });
    expect(req.cancelled).toBeTrue();
  });
  it('retries a failed load and preserves an unknown id without sending an explicit clear', () => {
    open();
    show();
    expect(trigger().textContent).toContain('Loading locations');
    http.expectOne(endpoint).flush({ detail: 'Unavailable' }, { status: 503, statusText: 'Busy' });
    fixture.detectChanges();
    expect(document.querySelector('.place-overlay [role=alert]')?.textContent).toContain(
      'Unavailable',
    );
    document.querySelector<HTMLButtonElement>('.place-overlay [role=alert] button')!.click();
    http.expectOne(endpoint).flush([second]);
    fixture.detectChanges();
    expect(document.querySelector('.place-overlay [role=alert]')).toBeNull();
    press('Escape');
    expect(trigger().textContent).toContain('unavailable');
    const req = save();
    expect(req.request.body.updateLocation).toBeUndefined();
    req.flush(null);
    show();
    http.expectOne(endpoint).flush([box]);
    fixture.detectChanges();
    expect(trigger().textContent).toContain(box.name);
  });
  it('handles exact matches, case folding, whitespace, wraparound and focus return', () => {
    showList();
    type('   ');
    expect(options().length).toBe(3);
    press('ArrowUp');
    expect(search().getAttribute('aria-activedescendant')).toBe(options()[2].id);
    press('ArrowUp');
    expect(search().getAttribute('aria-activedescendant')).toBe(options()[1].id);
    press('ArrowDown');
    press('ArrowDown');
    expect(search().getAttribute('aria-activedescendant')).toBe(options()[0].id);
    press('ArrowUp');
    expect(search().getAttribute('aria-activedescendant')).toBe(options()[2].id);
    type('DeCKs ');
    expect(search().getAttribute('aria-activedescendant')).toBeNull();
    expect(options().length).toBe(1);
    expect(options()[0].textContent).toContain('Decks');
    press('Escape');
    expect(document.activeElement).toBe(trigger());
    expect(search()).toBeNull();
    expect(trigger().textContent).toContain(box.name);
  });
  it('refreshes a deleted location without replacing the draft with a clear', () => {
    showList();
    options()[2].click();
    fixture.detectChanges();
    save().flush({ detail: 'Location missing' }, { status: 404, statusText: 'Missing' });
    http.expectOne(endpoint).flush([box]);
    fixture.detectChanges();
    expect(form().locationDraft).toBe('b');
    expect(trigger().textContent).toContain('unavailable');
    expect(form().saveError()).toBe('Location missing');
    expect(form().error()).toBe('');
    expect(form().busy()).toBeFalse();
  });
  for (const fail of [false, true])
    it('ignores stale save ' + (fail ? 'failure' : 'success') + ' after a row switch', () => {
      showList();
      options()[2].click();
      const old = save();
      fixture.componentRef.setInput('rowId', 'next');
      fixture.detectChanges();
      http
        .expectOne('/api/collections/c/cards/next/metadata?finish=nonfoil')
        .flush({ language: 'ja', tags: [], storageLocationId: null });
      fixture.detectChanges();
      if (fail) old.flush({ detail: 'Old error' }, { status: 404, statusText: 'Missing' });
      else old.flush(null);
      fixture.detectChanges();
      expect(form().error()).toBe('');
      expect(form().saveError()).toBe('');
      expect(form().notice()).toBe('');
      expect(form().location).toBeNull();
      expect(trigger().textContent).toContain('No location');
    });
  it('submits an explicit destination choice even after changing language', () => {
    showList();
    options()[2].click();
    form().language = 'ja';
    fixture.detectChanges();
    expect(text()).toContain('destination');
    const req = save();
    expect(req.request.body.storageLocationId).toBe('b');
    req.flush(null);
    expect(form().location).toBe('b');
    expect(form().locationDraft).toBeUndefined();
    form().language = 'en';
    expect(form().location).toBeUndefined();
  });
  it('excludes wishlists and sends no location change', () => {
    open(null, false);
    expect(trigger()).toBeNull();
    form().locationDraft = box.id;
    const req = save();
    expect(req.request.body.updateLocation).toBeUndefined();
    expect(req.request.body.storageLocationId).toBeUndefined();
    req.flush(null);
  });
  it('keeps the stored box when only condition changes and emits the submitted language', () => {
    open();
    http.expectOne(endpoint).flush([box]);
    form().condition = 'LP';
    const emit = spyOn(form().languageChanged, 'emit');
    const req = save();
    expect('storageLocationId' in req.request.body).toBeFalse();
    form().language = 'ja';
    req.flush(null);
    expect(emit).toHaveBeenCalledOnceWith('en');
    form().language = 'en';
    expect(form().location).toBe(box.id);
  });
  it('does not start a location reload after a conflict or a 404 on a different field', () => {
    open(null);
    save().flush({ detail: 'Row gone' }, { status: 404, statusText: 'Missing' });
    http.expectNone(endpoint);
    form().locationDraft = box.id;
    save().flush({ detail: 'Try later' }, { status: 409, statusText: 'Conflict' });
    expect(form().locationDraft).toBe(box.id);
    http.expectNone(endpoint);
  });
  it('replaces an existing id from a create response and keeps the owner list sorted', () => {
    showList();
    type('Alpha');
    press('ArrowUp');
    press('Enter');
    http.expectOne(endpoint).flush({ id: second.id, name: 'Alpha' });
    fixture.detectChanges();
    expect(trigger().textContent).toContain('Alpha');
    show();
    expect(options().map((o) => o.textContent?.trim())).toEqual(['No location', 'Alpha', box.name]);
  });
  it('drops session data and cancels a create even without an open picker', () => {
    const locations = TestBed.inject(StorageLocationsService);
    locations.create('First').subscribe();
    http.expectOne(endpoint).flush(box);
    expect(locations.list()).toEqual([box]);
    locations.create('Other').subscribe();
    const req = http.expectOne(endpoint);
    TestBed.inject(MockStore).setState({ auth: { token: 'another', username: 'Jace' } });
    expect(req.cancelled).toBeTrue();
    expect(locations.list()).toBeNull();
  });
  it('does not navigate during composition or on an unrelated key', () => {
    showList();
    press('a');
    search().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', isComposing: true }));
    fixture.detectChanges();
    expect(search().getAttribute('aria-activedescendant')).toBeNull();
    press('ArrowDown');
    expect(search().getAttribute('aria-activedescendant')).toBe(options()[0].id);
    search().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
    fixture.detectChanges();
    expect(search()).not.toBeNull();
  });
  it('keeps the active choice visible and prevents both arrow scrolling and Enter submission', () => {
    showList();
    const list = options()[0].parentElement!;
    list.style.maxHeight = '44px';
    list.scrollTop = list.scrollHeight;
    expect(list.scrollTop).toBeGreaterThan(0);
    const arrow = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true });
    search().dispatchEvent(arrow);
    expect(arrow.defaultPrevented).toBeTrue();
    expect(list.scrollTop).toBe(0);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    search().dispatchEvent(enter);
    expect(enter.defaultPrevented).toBeTrue();
    expect(form().locationDraft).toBeNull();
    http.expectNone(details);
  });
  it('allows editing the search before the owner list is available', () => {
    open(null);
    show();
    type('deck');
    const arrow = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true });
    search().dispatchEvent(arrow);
    expect(arrow.defaultPrevented).toBeFalse();
    http.expectOne(endpoint).flush([box, second]);
    fixture.detectChanges();
    expect(options().length).toBe(2);
    expect(options()[0].textContent).toContain(second.name);
    expect(options()[1].textContent).toContain('Create');
  });
  it('ignores Enter without a current option and after a list shrinks', () => {
    showList();
    const picker = fixture.debugElement.query(By.directive(LocationSelectComponent))
      .componentInstance as LocationSelectComponent;
    const pick = spyOn(picker, 'pick');
    press('Enter');
    press('ArrowUp');
    picker.locations.list.set([box]);
    fixture.detectChanges();
    press('Enter');
    expect(pick).not.toHaveBeenCalled();
    press('ArrowUp');
    press('Enter');
    expect(pick).toHaveBeenCalledOnceWith(box);
  });
  it('reopens ready for editing after cancellation and reports unexpected creation errors', () => {
    const req = create();
    press('Escape');
    expect(req.cancelled).toBeTrue();
    show();
    expect(search().readOnly).toBeFalse();
    type('New');
    press('ArrowDown');
    press('Enter');
    http.expectOne(endpoint).flush(null, { status: 500, statusText: 'Server error' });
    fixture.detectChanges();
    expect(document.querySelector('.place-overlay [role=alert]')?.textContent).toContain(
      'Location could not be created.',
    );
  });
  it('invalidates stale lists and errors on refresh and sign-out', () => {
    const service = TestBed.inject(StorageLocationsService);
    expect(service.loading()).toBeFalse();
    expect(service.error()).toBe('');
    service.load();
    http.expectOne(endpoint).flush([box]);
    service.load();
    http.expectNone(endpoint);
    service.load(true);
    expect(service.loading()).toBeTrue();
    http.expectOne(endpoint).flush(null, { status: 500, statusText: 'Internal' });
    expect(service.list()).toBeNull();
    expect(service.error()).toBe(
      'Locations could not load. The server had a fault. Try again in a moment.',
    );
    TestBed.inject(MockStore).setState({ auth: { token: null, username: null } });
    expect(service.error()).toBe('');
  });
  /** Deletes a location through the manager the field's own link opens (MtgEngine#440). */
  function deleteFromManager(location: { id: string; name: string }) {
    deleteInManager(location);
    document.querySelector<HTMLButtonElement>('[aria-label="Close manage locations"]')!.click();
    fixture.detectChanges();
  }
  function deleteInManager(location: { id: string; name: string }) {
    const manage = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button'),
    ).find((b) => b.textContent?.trim() === 'Manage locations…')!;
    manage.click();
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>(`[aria-label="Delete ${location.name}"]`)!.click();
    http.expectOne(`${endpoint}/${location.id}/usage`).flush({ cards: 3 });
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('.confirm-ok')!.click();
    http
      .expectOne({ method: 'DELETE', url: `${endpoint}/${location.id}` })
      .flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();
  }

  it('reports a delete at once and returns focus to its link when the manager closes', () => {
    open();
    http.expectOne(endpoint).flush([box, second]);
    fixture.detectChanges();
    const told: string[] = [];
    form().locationRemoved.subscribe((id) => told.push(id));
    deleteInManager(box);
    expect(told).toEqual([box.id]);
    expect(document.querySelector('app-location-manager')).not.toBeNull();

    document.querySelector<HTMLButtonElement>('[aria-label="Close manage locations"]')!.click();
    fixture.detectChanges();
    expect(document.activeElement?.classList).toContain('cm-manage');
  });

  it('shows No location once the stored location is deleted, and sends no change on Save', () => {
    open();
    http.expectOne(endpoint).flush([box, second]);
    fixture.detectChanges();
    deleteFromManager(box);

    expect(trigger().getAttribute('aria-label')).toBe('Location: No location');
    const put = save();
    expect(put.request.body.storageLocationId).toBeUndefined();
    put.flush(null);
  });

  it('keeps the stored location when another one is deleted', () => {
    open();
    http.expectOne(endpoint).flush([box, second]);
    fixture.detectChanges();
    deleteFromManager(second);
    expect(trigger().getAttribute('aria-label')).toBe('Location: ' + box.name);
  });

  it('drops a pending choice of a location deleted before Save', () => {
    open(second.id);
    http.expectOne(endpoint).flush([box, second]);
    fixture.detectChanges();
    trigger().click();
    fixture.detectChanges();
    type('blue');
    press('ArrowDown');
    press('Enter');
    expect(trigger().getAttribute('aria-label')).toBe('Location: ' + box.name);
    deleteFromManager(box);

    expect(trigger().getAttribute('aria-label')).toBe('Location: ' + second.name);
    const put = save();
    expect(put.request.body.storageLocationId).toBeUndefined();
    put.flush(null);
  });

  it('keeps a pending choice when another location is deleted before Save', () => {
    open(second.id);
    http.expectOne(endpoint).flush([box, second]);
    fixture.detectChanges();
    trigger().click();
    fixture.detectChanges();
    type('blue');
    press('ArrowDown');
    press('Enter');
    deleteFromManager(second);

    expect(trigger().getAttribute('aria-label')).toBe('Location: ' + box.name);
    const put = save();
    expect(put.request.body.storageLocationId).toBe(box.id);
    put.flush(null);
  });

  it('requires an explicit opt-in before the location field can appear', () => {
    expect(form().canFile).toBeFalse();
    fixture.componentRef.setInput('collectionId', 'c');
    fixture.componentRef.setInput('rowId', 'row');
    fixture.detectChanges();
    http
      .expectOne(details + '?finish=nonfoil')
      .flush({ language: 'en', tags: [], storageLocationId: box.id });
    fixture.detectChanges();
    http.expectOne('/api/collections/languages').flush([]);
    fixture.detectChanges();
    expect(trigger()).toBeNull();
    http.expectNone(endpoint);
  });
});
