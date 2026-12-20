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
  const note = () => el().querySelector('.session-note[role=status]')!.textContent!.trim();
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
        { provide: PrintingsService, useValue: { get: () => of([]) } },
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
  }

  /** A card framed by the camera: Scan Now, then Add to Collection in the review. */
  function scanAndAdd() {
    const c = fixture.componentInstance;
    c.state = 'previewing';
    (c as unknown as { active: boolean }).active = true; // set by the camera starting
    c.cardDetected = true;
    render();
    el().querySelector<HTMLButtonElement>('.scan-now-btn')!.click();
    flushMicrotasks();
    tick(60);
    render();
    Array.from(el().querySelectorAll<HTMLButtonElement>('.result-actions button'))
      .find((b) => b.textContent!.includes('Add to Collection'))!
      .click();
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
    expect(note()).toBe('Lightning Bolt added.');
    actions.next(CollectionActions.addCardFailure({ collectionId: 'col', error: 'Server error.' }));
    render();
    expect(note()).toBe('Lightning Bolt was not added. Server error.');
    // An add this session did not send leaves the line alone.
    actions.next(CollectionActions.addCardFailure({ collectionId: 'col', error: 'Other.' }));
    render();
    expect(note()).toBe('Lightning Bolt was not added. Server error.');
  }));
});
