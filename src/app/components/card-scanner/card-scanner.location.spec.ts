import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { ChangeDetectorRef } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideStore } from '@ngrx/store';
import { Actions } from '@ngrx/effects';
import { Subject, of } from 'rxjs';
import { Action } from '@ngrx/store';
import { CardScannerComponent, ScannedCard } from './card-scanner.component';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { ScanFrameService } from '../../services/scan-frame.service';
import { StorageLocationsService } from '../../services/storage-locations.service';
import { authReducer } from '../../store/auth/auth.reducer';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CardDto } from '../../models/card.models';
import { CollectionCardDto } from '../../models/collection.models';

// MtgEngine#438: a scanner session files every scan into the location chosen in its "Filing
// into" field, through the page's one location picker. The real picker and location service
// run; HTTP, the camera frame and the vision call are the faked boundary.
describe('CardScannerComponent session location', () => {
  const BOXES = [
    { id: 'box-a', name: 'Box A' },
    { id: 'box-b', name: 'Trade box' },
  ];
  const card = { oracleId: 'oracle-bolt', name: 'Lightning Bolt', cardTypes: ['Instant'] };
  let fixture: ComponentFixture<CardScannerComponent>;
  let http: HttpTestingController;
  let actions: Subject<Action>;
  let found: ScannedCard[];

  const el = () => fixture.nativeElement as HTMLElement;
  const trigger = () => el().querySelector<HTMLButtonElement>('.scanner-session button.place');
  const noteLine = () => el().querySelector('.session-note[role=status]')!;
  const note = () => noteLine().textContent!.trim();
  const render = () => {
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck(); // OnPush
    fixture.detectChanges();
  };

  beforeEach(() => {
    actions = new Subject<Action>();
    TestBed.configureTestingModule({
      imports: [CardScannerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideStore({ auth: authReducer }),
        { provide: Actions, useValue: new Actions(actions) },
        {
          provide: CardApiService,
          useValue: {
            identifyCard: () => of({ cardName: card.name, oracleId: card.oracleId }),
            loadCard: () => of(card as unknown as CardDto),
          },
        },
        { provide: PrintingsService, useValue: { get: () => of([]), failure: () => null } },
        { provide: ScanFrameService, useValue: { capture: () => Promise.resolve('frame') } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    fixture.destroy();
    http.verify();
  });

  function openScanner(canFile = true) {
    fixture = TestBed.createComponent(CardScannerComponent);
    found = [];
    fixture.componentInstance.cardFound.subscribe((s) => found.push(s));
    fixture.componentRef.setInput('canFile', canFile);
    fixture.detectChanges();
  }

  /** Opens "Filing into", answers its list, and picks the named location. */
  function fileInto(name: string) {
    trigger()!.click();
    fixture.detectChanges();
    http.match('/api/storage-locations').forEach((r) => r.flush(BOXES));
    fixture.detectChanges();
    const options = document.querySelectorAll<HTMLElement>('.place-overlay [role=option]');
    Array.from(options)
      .find((o) => o.textContent!.trim() === name)!
      .click();
    render();
    tick(400); // Let the location picker finish its sheet or dialog exit.
  }

  /** A card framed by the camera: Scan Now, then Add to Collection in the review. */
  function scanAndAdd(step = 'Add to Collection', fromKeyboard = false) {
    const c = fixture.componentInstance;
    c.state = 'previewing';
    (c as unknown as { active: boolean }).active = true; // set by the camera starting
    c.cardDetected = true;
    render();
    el().querySelector<HTMLButtonElement>('.scan-now-btn')!.click();
    flushMicrotasks();
    tick(60);
    render();
    const button = Array.from(
      el().querySelectorAll<HTMLButtonElement>('.result-actions button'),
    ).find((b) => b.textContent!.includes(step))!;
    if (fromKeyboard) button.focus();
    button.click();
    render(); // as the click's own change detection does, before the scanner's next timer
    tick(60);
    render();
  }

  it('files every scan of the session in the chosen location', fakeAsync(() => {
    openScanner();
    expect(trigger()!.getAttribute('aria-label')).toBe('Filing into: No location');
    fileInto('Trade box');
    expect(trigger()!.getAttribute('aria-label')).toBe('Filing into: Trade box');

    scanAndAdd();
    // The session goes on: back to the camera, in the same location, for the next card.
    expect(fixture.componentInstance.state).toBe('previewing');
    expect(trigger()!.getAttribute('aria-label')).toBe('Filing into: Trade box');
    scanAndAdd();

    expect(found.map((s) => s.storageLocationId)).toEqual(['box-b', 'box-b']);
  }));

  it('sends no location while the session is on No location', fakeAsync(() => {
    openScanner();
    scanAndAdd();
    expect(found.map((s) => s.storageLocationId)).toEqual([null]);
  }));

  it('leaves focus where it is when it is still in the dialog after an add', fakeAsync(() => {
    openScanner();
    const close = el().querySelector<HTMLButtonElement>('.scanner-close')!;
    close.focus(); // a pointer click on Add does not move focus off it
    scanAndAdd();
    expect(document.activeElement).toBe(close);
  }));

  it('starts every new session at No location', fakeAsync(() => {
    openScanner();
    fileInto('Box A');
    fixture.destroy(); // closing the scanner removes it from the page
    openScanner();
    expect(trigger()!.getAttribute('aria-label')).toBe('Filing into: No location');
    scanAndAdd();
    expect(found.map((s) => s.storageLocationId)).toEqual([null]);
  }));

  it('offers no location when the target cannot hold one (a wishlist)', () => {
    openScanner(false);
    expect(el().querySelector('.scanner-session')).toBeNull();
    expect(el().querySelector('app-location-select')).toBeNull();
  });

  it('falls back to No location, and says so, when the session location is deleted', fakeAsync(() => {
    openScanner();
    fileInto('Box A');
    const locations = TestBed.inject(StorageLocationsService);

    // Another location going leaves the session where it is.
    locations.remove('box-b').subscribe();
    http.expectOne({ method: 'DELETE', url: '/api/storage-locations/box-b' }).flush(null);
    render();
    expect(trigger()!.getAttribute('aria-label')).toBe('Filing into: Box A');
    expect(note()).toBe('');

    locations.remove('box-a').subscribe();
    http.expectOne({ method: 'DELETE', url: '/api/storage-locations/box-a' }).flush(null);
    render();
    expect(trigger()!.getAttribute('aria-label')).toBe('Filing into: No location');
    expect(note()).toBe('That location was deleted. New scans are filed in no location.');
    scanAndAdd();
    expect(found.map((s) => s.storageLocationId)).toEqual([null]);
  }));

  it("reports each add's answer, in order, in the session line", fakeAsync(() => {
    openScanner();
    scanAndAdd();
    expect(note()).toBe('Adding Lightning Bolt…');
    scanAndAdd();

    actions.next(
      CollectionActions.addCardSuccess({
        collectionId: 'col',
        card: {} as CollectionCardDto,
        summary: null,
      }),
    );
    render();
    expect(note()).toBe('Lightning Bolt added to collection.');
    expect(noteLine().classList).not.toContain('is-error');
    actions.next(CollectionActions.addCardFailure({ collectionId: 'col', error: 'Server error.' }));
    render();
    expect(note()).toBe('Lightning Bolt was not added. Server error.');
    // An add this session did not send leaves the line alone.
    actions.next(CollectionActions.addCardFailure({ collectionId: 'col', error: 'Other.' }));
    render();
    expect(note()).toBe('Lightning Bolt was not added. Server error.');
  }));

  // mtg-client#165 left "Add to Collection" and "added." on a wishlist (MtgEngine#543).
  for (const [target, noun] of [
    ['wishlist', 'Wishlist'],
    ['collection', 'Collection'],
  ] as const)
    it(`names the ${target} on the add button and in the session line`, fakeAsync(() => {
      openScanner(false);
      fixture.componentRef.setInput('target', target);
      scanAndAdd('Add to ' + noun);
      actions.next(
        CollectionActions.addCardSuccess({
          collectionId: 'col',
          card: {} as CollectionCardDto,
          summary: null,
        }),
      );
      render();
      expect(note()).toBe(`Lightning Bolt added to ${target}.`);
    }));

  // The reason is the page's error toast's text, and that toast stack is a live region still in
  // the accessibility tree under the scanner: the line shows it but does not read it twice.
  it('shows why an add failed, in the error colour, without announcing the reason again', fakeAsync(() => {
    openScanner();
    scanAndAdd();
    actions.next(CollectionActions.addCardFailure({ collectionId: 'col', error: 'Not found.' }));
    render();
    const hidden = noteLine().querySelectorAll('[aria-hidden="true"]');
    expect(Array.from(hidden).map((h) => h.textContent!.trim())).toEqual(['Not found.']);
    expect(noteLine().classList).toContain('is-error');

    // The next add clears the reason and the error colour with it.
    scanAndAdd();
    expect(note()).toBe('Adding Lightning Bolt…');
    expect(noteLine().querySelector('[aria-hidden="true"]')).toBeNull();
    expect(noteLine().classList).not.toContain('is-error');
  }));

  for (const step of ['Add to Collection', 'Scan again'])
    it(`keeps focus in the dialog when ${step} takes its review away`, fakeAsync(() => {
      openScanner();
      scanAndAdd(step, true);
      const modal = el().querySelector('.scanner-modal');
      expect(document.activeElement)
        .withContext('focus after ' + step)
        .toBe(modal);
      // From there Shift+Tab wraps to the last control, as from the first, not out of the dialog.
      const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true });
      modal!.dispatchEvent(back);
      expect(back.defaultPrevented).toBeTrue();
    }));
});
