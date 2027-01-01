import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideStore } from '@ngrx/store';
import { CollectionBulkToolsComponent } from './collection-bulk-tools.component';
import { BinderLocations } from '../../services/binder-locations';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { StorageLocationsService } from '../../services/storage-locations.service';
import { authReducer } from '../../store/auth/auth.reducer';
import { clearAuth, saveAuth } from '../../services/auth-storage';

// MtgEngine#439: the Edit… dialog files the whole selection in one location, or clears it, in
// one request, through the page's one location picker; the page's banner undoes it. The real
// API, location and undo services run; only HTTP is faked.
describe('CollectionBulkToolsComponent Set location', () => {
  let fixture: ComponentFixture<CollectionBulkToolsComponent>;
  let http: HttpTestingController;
  const BOXES = [
    { id: 'box-1', name: 'Box 1' },
    { id: 'box-2', name: 'Trade box' },
  ];

  const panel = () => document.querySelector('.bulk-panel') as HTMLElement;
  const submit = () => panel().querySelector('button[type=submit]') as HTMLButtonElement;
  const tabNames = () =>
    Array.from(panel().querySelectorAll('[role=tab]')).map((t) => t.textContent!.trim());
  const trigger = () => panel().querySelector('button.place') as HTMLButtonElement;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  async function open(ids: string[], filed = true) {
    TestBed.inject(BinderLocations).enabled.set(filed);
    fixture = TestBed.createComponent(CollectionBulkToolsComponent);
    fixture.componentRef.setInput('collectionId', 'col');
    fixture.componentRef.setInput('selectedIds', new Set(ids));
    fixture.componentRef.setInput('open', true);
    await settle();
  }
  async function chooseTab(id: string) {
    (document.querySelector('#bulk-' + id) as HTMLButtonElement).click();
    await settle();
  }
  /** Opens the picker, answers its list, and picks the named location. */
  async function pick(name: string) {
    trigger().click();
    await settle();
    http.match('/api/storage-locations').forEach((r) => r.flush(BOXES));
    await settle();
    const options = document.querySelectorAll<HTMLElement>('.place-overlay [role=option]');
    const option = Array.from(options).find((o) => o.textContent!.trim() === name)!;
    option.click();
    await settle();
  }
  function answer(affected: number) {
    const req = http.expectOne('/api/collections/col/cards/bulk');
    req.flush({ undoToken: 'undo-439', expiresAt: '2999-01-01T00:00:00Z', affected });
    return req.request.body;
  }

  beforeEach(() => {
    saveAuth('token', 'Owner');
    TestBed.configureTestingModule({
      imports: [CollectionBulkToolsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideStore({ auth: authReducer }),
        BinderLocations,
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    fixture?.destroy();
    TestBed.inject(CollectionUndoService).hide();
    http
      .match((r) => r.url.endsWith('/filter-choices'))
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush({ types: [], tags: [] }));
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
    http.verify();
    clearAuth();
  });

  it('spends the first backdrop click on the location list and the next on the editor', async () => {
    await open(['r1']);
    await chooseTab('location');
    const closed = jasmine.createSpy();
    fixture.componentInstance.closed.subscribe(closed);
    trigger().click();
    await settle();
    http.expectOne({ method: 'GET', url: '/api/storage-locations' }).flush(BOXES);
    await settle();
    const overlay = panel().closest<HTMLElement>('.bulk-overlay')!;
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    overlay.click();
    await settle();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(closed).not.toHaveBeenCalled();
    overlay.click();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('files every selected row in the chosen location in one request, and its Undo is sent', async () => {
    await open(['r1', 'r2']);
    await chooseTab('location');
    await pick('Trade box');
    expect(trigger().getAttribute('aria-label')).toBe('Location: Trade box');
    // The count is in the title; on the button it wrapped the foot in a wide font.
    expect(submit().textContent!.trim()).toBe('Set location');
    submit().click();
    expect(answer(2)).toEqual({
      cardIds: ['r1', 'r2'],
      action: 'location',
      tag: null,
      condition: null,
      locationId: 'box-2',
    });
    const undo = TestBed.inject(CollectionUndoService);
    const offer = undo.offer()!;
    expect(offer.label).toBe('Filed 2 cards in “Trade box”');
    expect(offer.kind).toBe('edit');
    expect(offer.collections).toEqual(['col']);
    undo.undo(offer);
    http.expectOne({ method: 'POST', url: '/api/collections/undo/undo-439' }).flush(null);
    expect(undo.offer()).toBeNull();
  });

  it('applies nothing until a location is chosen, so no row loses its location by surprise', async () => {
    await open(['r1', 'r2']);
    await chooseTab('location');
    expect(trigger().getAttribute('aria-label')).toBe('Location: Choose one');
    expect(submit().textContent!.trim()).toBe('Set location');
    expect(submit().disabled).toBeTrue();
    // Enter in the form submits it; the guard in apply() must hold as well as the button.
    fixture.componentInstance.apply();
    http.expectNone('/api/collections/col/cards/bulk');
  });

  it('asks again when the chosen location is deleted, and keeps it when another one is', async () => {
    await open(['r1', 'r2']);
    await chooseTab('location');
    await pick('Trade box');
    const locations = TestBed.inject(StorageLocationsService);
    const remove = async (id: string) => {
      locations.remove(id).subscribe();
      http.expectOne({ method: 'DELETE', url: `/api/storage-locations/${id}` }).flush(null);
      await settle();
    };

    await remove('box-1');
    expect(trigger().getAttribute('aria-label')).toBe('Location: Trade box');
    expect(submit().disabled).toBeFalse();

    await remove('box-2');
    expect(trigger().getAttribute('aria-label')).toBe('Location: Choose one');
    expect(submit().disabled).toBeTrue();
    fixture.componentInstance.apply();
    http.expectNone('/api/collections/col/cards/bulk');
  });

  it('clears the location with a null id once No location is chosen, and says so', async () => {
    await open(['r1']);
    await chooseTab('location');
    await pick('No location');
    expect(trigger().getAttribute('aria-label')).toBe('Location: No location');
    expect(submit().disabled).toBeFalse();
    expect(submit().textContent!.trim()).toBe('Clear location');
    submit().click();
    expect(answer(1)).toEqual(jasmine.objectContaining({ action: 'location', locationId: null }));
    expect(TestBed.inject(CollectionUndoService).offer()!.label).toBe(
      'Cleared the location of 1 card',
    );
  });

  it('sends no location with any other action, even after one was chosen', async () => {
    await open(['r1']);
    await chooseTab('location');
    await pick('Box 1');
    // The other tabs keep their own action names once a location was chosen.
    await chooseTab('condition');
    expect(submit().textContent!.trim()).toBe('Set condition');
    // Remove is its own button, asked from whichever tab is open.
    (panel().querySelector('.bulk-remove') as HTMLButtonElement).click();
    await settle();
    (document.querySelector('app-confirm-dialog .confirm-ok') as HTMLButtonElement).click();
    expect(answer(1)).toEqual(jasmine.objectContaining({ action: 'remove', locationId: null }));
  });

  it('reopens with no location chosen after a cancelled choice', async () => {
    await open(['r1']);
    await chooseTab('location');
    await pick('Box 1');
    fixture.componentRef.setInput('open', false);
    await settle();
    fixture.componentRef.setInput('open', true);
    await settle();
    await chooseTab('location');
    expect(trigger().getAttribute('aria-label')).toBe('Location: Choose one');
    expect(submit().disabled).toBeTrue();
  });

  it('names the edit without a location name when the location left the list before it landed', async () => {
    await open(['r1']);
    await chooseTab('location');
    await pick('Box 1');
    submit().click();
    TestBed.inject(StorageLocationsService).list.set([BOXES[1]]);
    answer(1);
    expect(TestBed.inject(CollectionUndoService).offer()!.label).toBe(
      'Filed 1 card in the chosen location',
    );
    // A sign-in change empties the list altogether while the request runs.
    TestBed.inject(StorageLocationsService).list.set(BOXES);
    TestBed.inject(CollectionUndoService).hide();
    fixture.componentRef.setInput('open', false);
    await settle();
    fixture.componentRef.setInput('open', true);
    await settle();
    await chooseTab('location');
    await pick('Box 1');
    submit().click();
    TestBed.inject(StorageLocationsService).list.set(null);
    answer(1);
    expect(TestBed.inject(CollectionUndoService).offer()!.label).toBe(
      'Filed 1 card in the chosen location',
    );
  });

  it('offers four tabs in a binder, and ArrowLeft from the first wraps to Set location', async () => {
    await open(['r1']);
    expect(tabNames()).toEqual(['Add tag', 'Remove tag', 'Set condition', 'Set location']);
    const first = document.querySelector('#bulk-tag') as HTMLButtonElement;
    // A real key: on the focused tab, and bubbling to the tab list (appTabKeys).
    first.focus();
    first.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true, bubbles: true }),
    );
    await settle();
    expect(document.activeElement?.id).toBe('bulk-location');
  });

  it('does not offer Set location in a wishlist, whose cards have no location', async () => {
    await open(['r1'], false);
    expect(tabNames()).toEqual(['Add tag', 'Remove tag', 'Set condition']);
    expect(document.querySelector('app-location-select')).toBeNull();
  });
});
