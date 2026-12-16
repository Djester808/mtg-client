import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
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
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token: 'session' } } }),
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
    const req = save();
    expect(req.request.body.language).toBe('ja');
    expect(req.request.body.storageLocationId).toBeUndefined();
    expect(req.request.body.updateLocation).toBeUndefined();
    req.flush(null);
  });
  function show() {
    trigger().focus();
    trigger().click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(search());
  }
  function showList() {
    open();
    http.expectOne(endpoint).flush([box, second]);
    fixture.detectChanges();
    show();
  }
  function create() {
    open(null);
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
    TestBed.inject(MockStore).setState({ auth: { token: null } });
    fixture.detectChanges();
    expect(req.cancelled).toBeTrue();
    expect(search()).toBeNull();
  });
  it('drops cached locations on account change and cancels pending requests', () => {
    showList();
    const store = TestBed.inject(MockStore);
    store.setState({ auth: { token: 'other' } });
    fixture.detectChanges();
    expect(search()).toBeNull();
    expect(trigger().textContent).toContain('unavailable');
    show();
    const req = http.expectOne(endpoint);
    expect(options().length).toBe(0);
    store.setState({ auth: { token: 'third' } });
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
    expect(form().error()).toBe('Location missing');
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
    const req = save();
    expect(req.request.body.updateLocation).toBeUndefined();
    req.flush(null);
  });
});
