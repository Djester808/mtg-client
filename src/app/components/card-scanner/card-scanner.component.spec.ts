import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { ChangeDetectorRef } from '@angular/core';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { Actions } from '@ngrx/effects';
import { CardScannerComponent, ScannedCard } from './card-scanner.component';
import { CardApiService, CardVisionResult } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { ScanFrameService } from '../../services/scan-frame.service';
import { CardDto, PrintingDto } from '../../models/card.models';

describe('CardScannerComponent — dialog semantics', () => {
  let fixture: ComponentFixture<CardScannerComponent>;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CardScannerComponent],
      providers: [
        { provide: CardApiService, useValue: {} },
        { provide: PrintingsService, useValue: {} },
        { provide: Actions, useValue: new Actions(NEVER) },
      ],
    });
    fixture = TestBed.createComponent(CardScannerComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => fixture.destroy());

  it('is a modal dialog labelled by its title, with focus moved inside it', () => {
    const dialog = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      el.querySelector('#' + dialog.getAttribute('aria-labelledby'))!.textContent!.trim(),
    ).toBe('Scan Card');
    expect(dialog.contains(document.activeElement)).toBeTrue();
  });

  it('the icon-only close button is named "Close"', () => {
    const close = el.querySelector<HTMLButtonElement>('.scanner-close')!;
    expect(close.getAttribute('aria-label')).toBe('Close');
    expect(document.activeElement).toBe(close);
  });

  // The overlay covers the screen above the bar and centres the modal in what it leaves.
  // A desktop browser has no notch: the --safe-* tokens stand in for env(safe-area-inset-*).
  it('centres the modal inside the safe area, clear of the island and the home indicator', () => {
    const root = document.documentElement;
    const insets = { top: '59px', right: '21px', bottom: '34px', left: '13px' };
    Object.entries(insets).forEach(([edge, v]) => root.style.setProperty(`--safe-${edge}`, v));
    try {
      const overlay = getComputedStyle(el.querySelector('.scanner-overlay')!);
      expect(overlay.paddingTop).toBe('59px');
      expect(overlay.paddingRight).toBe('21px');
      expect(overlay.paddingBottom).toBe('34px');
      expect(overlay.paddingLeft).toBe('13px');
    } finally {
      Object.keys(insets).forEach((edge) => root.style.removeProperty(`--safe-${edge}`));
    }
  });

  it('Escape closes the scanner', () => {
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    el.querySelector('.scanner-modal')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(closed).toBe(1);
  });
});

// MtgEngine#123: the review used to show the scanned printing and then add the card's
// default printing as a nonfoil. These drive a scan with the camera and the vision call
// replaced (the services are the boundary), then press the review's own controls.
describe('CardScannerComponent — what Add to Collection hands back', () => {
  const card = {
    oracleId: 'oracle-bolt',
    name: 'Lightning Bolt',
    cardTypes: ['Instant'],
  } as unknown as CardDto;
  const printing = (scryfallId: string, setCode: string) =>
    ({ scryfallId, setCode, setName: setCode, collectorNumber: '1' }) as PrintingDto;
  // The catalog's default printing comes first, as the API lists them.
  const PRINTINGS = [
    printing('scry-msc', 'msc'),
    printing('scry-m11', 'm11'),
    printing('scry-a25', 'a25'),
  ];
  const IDENTIFIED: CardVisionResult = {
    cardName: 'Lightning Bolt',
    collectorNumber: '149',
    setName: 'Magic 2011',
    setCode: 'm11',
    oracleId: 'oracle-bolt',
    scryfallId: 'scry-m11',
    verified: true,
    error: null,
  };

  let fixture: ComponentFixture<CardScannerComponent>;
  let el: HTMLElement;
  let found: ScannedCard[];

  /** What reached the vision endpoint, one entry per upload. */
  let uploaded: string[];

  function setup(
    printings: () => Observable<PrintingDto[]>,
    capture: () => Promise<string> = () => Promise.resolve('shrunk-frame'),
  ): void {
    uploaded = [];
    TestBed.configureTestingModule({
      imports: [CardScannerComponent],
      providers: [
        {
          provide: CardApiService,
          useValue: {
            identifyCard: (frame: string) => {
              uploaded.push(frame);
              return of(IDENTIFIED);
            },
            loadCard: () => of(card),
          },
        },
        { provide: PrintingsService, useValue: { get: printings } },
        { provide: ScanFrameService, useValue: { capture } },
        { provide: Actions, useValue: new Actions(NEVER) },
      ],
    });
    fixture = TestBed.createComponent(CardScannerComponent);
    el = fixture.nativeElement;
    found = [];
    fixture.componentInstance.cardFound.subscribe((s) => found.push(s));
    fixture.detectChanges();
  }

  /** A scan that the camera has already framed: press Scan Now and let the review load. */
  function scan(): void {
    const c = fixture.componentInstance;
    c.state = 'previewing';
    (c as unknown as { active: boolean }).active = true; // set by the camera starting
    c.cardDetected = true;
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck(); // OnPush
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.scan-now-btn')!.click();
    flushMicrotasks();
    tick(60);
    fixture.detectChanges();
  }

  const add = () => {
    Array.from(el.querySelectorAll<HTMLButtonElement>('.result-actions button'))
      .find((b) => b.textContent!.includes('Add to Collection'))!
      .click();
    tick(60); // the scanner returns to the camera for the next card
  };

  afterEach(() => fixture.destroy());

  it('adds the printing the scanner identified, as a nonfoil, not the default printing', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    scan();
    expect(el.querySelector('.printing-thumb.selected')!.textContent).toContain('M11');

    add();

    expect(found).toEqual([
      {
        oracleId: 'oracle-bolt',
        scryfallId: 'scry-m11',
        finish: 'nonfoil',
        storageLocationId: null,
      },
    ]);
  }));

  it('adds the printing picked in review instead', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    scan();

    el.querySelectorAll<HTMLButtonElement>('.printing-thumb')[2].click();
    tick(60);
    add();

    expect(found.map((s) => s.scryfallId)).toEqual(['scry-a25']);
  }));

  it('announces which printing is chosen, and moves it when another is picked', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    scan();
    const pressed = () =>
      Array.from(el.querySelectorAll('.printing-thumb')).map((b) => b.getAttribute('aria-pressed'));
    expect(pressed()).toEqual(['false', 'true', 'false']);
    const group = el.querySelector('.printing-strip');
    expect(group?.getAttribute('role')).toBe('group');
    expect(el.querySelector(`#${group?.getAttribute('aria-labelledby')}`)?.textContent).toContain(
      'Select your printing',
    );

    el.querySelectorAll<HTMLButtonElement>('.printing-thumb')[2].click();
    tick(60);
    fixture.detectChanges();

    expect(pressed()).toEqual(['false', 'false', 'true']);
  }));

  it('keeps the identified printing when the printing list fails to load', fakeAsync(() => {
    setup(() => throwError(() => new Error('offline')));
    scan();

    add();

    expect(found.map((s) => s.scryfallId)).toEqual(['scry-m11']);
  }));

  const finishButtons = () =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('.finish-options > button'));
  const pressed = () =>
    finishButtons()
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.textContent!.trim());

  for (const [index, finish, label] of [
    [1, 'foil', 'Foil'],
    [2, 'etched', 'Etched'],
  ] as const) {
    it(`adds the ${finish} finish chosen in review`, fakeAsync(() => {
      setup(() => of(PRINTINGS));
      scan();

      finishButtons()[index].click();
      fixture.detectChanges();
      expect(pressed()).toEqual([label]);
      expect(
        el.querySelector<HTMLElement>('.finish-options')!.style.getPropertyValue('--seg-index'),
      ).toBe(String(index));
      add();

      expect(found.map((s) => [s.scryfallId, s.finish])).toEqual([['scry-m11', finish]]);
    }));
  }

  it('names the finish group and starts on Nonfoil', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    scan();

    const group = el.querySelector('.finish-options')!;
    expect(group.getAttribute('role')).toBe('group');
    expect(el.querySelector(`#${group.getAttribute('aria-labelledby')}`)!.textContent!.trim()).toBe(
      'Finish',
    );
    expect(finishButtons().map((b) => b.textContent!.trim())).toEqual([
      'Nonfoil',
      'Foil',
      'Etched',
    ]);
    expect(pressed()).toEqual(['Nonfoil']);
  }));

  it('uploads the shrunk frame, not the camera image', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    scan();

    expect(uploaded).toEqual(['shrunk-frame']);
  }));

  it('uploads nothing and says why when the frame cannot be prepared', fakeAsync(() => {
    setup(
      () => of(PRINTINGS),
      () => Promise.reject(new Error('The camera has no picture yet.')),
    );
    scan();

    expect(uploaded).toEqual([]);
    expect(el.querySelector('.scan-status')!.textContent!.trim()).toBe('Scan failed');
  }));
});
