import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { ChangeDetectorRef } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { Actions } from '@ngrx/effects';
import { CardScannerComponent, ScannedCard } from './card-scanner.component';
import { CardApiService, CardVisionResult } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { ScanFrameService } from '../../services/scan-frame.service';
import { CardDto, PrintingDto } from '../../models/card.models';
import { checkedAt, pressKey, radioGroup, radioStates, radios } from '../../testing/radio-group';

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

  async function checkFinalFrame(close: boolean) {
    const scanner = fixture.componentInstance;
    scanner.state = 'previewing';
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    const video = el.querySelector('video')!;
    const source = document.createElement('canvas');
    const brush = source.getContext('2d')!;
    brush.fillStyle = 'white';
    brush.fillRect(0, 0, source.width, source.height);
    const stream = source.captureStream();
    scanner['stream'] = stream;
    video.muted = true;
    video.srcObject = stream;
    const playing = video.play();
    brush.fillRect(0, 0, source.width, source.height);
    await playing;
    brush.drawImage(video, 0, 0);
    expect(brush.getImageData(1, 1, 1, 1).data[0])
      .withContext('live preview')
      .toBeGreaterThan(245);
    if (close) scanner.close();
    fixture.destroy();
    expect(stream.getVideoTracks()[0].readyState).toBe('ended');
    const frame = document.querySelector<HTMLCanvasElement>('[data-leaving] canvas.scanner-video')!;
    expect(frame).toBeTruthy();
    expect(frame.getContext('2d')!.getImageData(1, 1, 1, 1).data[0]).toBeGreaterThan(245);
  }

  it('keeps the final scanner pixels after the camera track stops', () => checkFinalFrame(true));
  it('keeps the live frame on destroy without close', () => checkFinalFrame(false));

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
    refusal?: HttpErrorResponse,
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
              return refusal ? throwError(() => refusal) : of(IDENTIFIED);
            },
            loadCard: () => of(card),
          },
        },
        { provide: PrintingsService, useValue: { get: printings } },
        { provide: ScanFrameService, useValue: { capture } },
        provideHttpClient(), // the rules text's keyword links; nothing is answered
        provideHttpClientTesting(),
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

  for (const [status, message] of [
    [502, 'The AI service is unavailable — please retry'],
    [504, 'The AI service timed out — please retry'],
  ] as const) {
    it(`blames the AI service for a bare ${status} from the card reader`, fakeAsync(() => {
      spyOn(console, 'error');
      setup(() => of(PRINTINGS), undefined, new HttpErrorResponse({ status }));
      scan();
      expect(el.textContent).toContain(message);
    }));
  }

  it('adds the printing picked in review instead', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    scan();

    el.querySelectorAll<HTMLButtonElement>('.printing-thumb')[2].click();
    tick(60);
    add();

    expect(found.map((s) => s.scryfallId)).toEqual(['scry-a25']);
  }));

  // MtgEngine#648: one printing of N, so a radio group the arrows choose in, wrapping.
  it('is a radio group of printings: the identified one checked, the arrows choose and wrap', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    scan();
    const group = () => radioGroup(el, 'Select your printing:');
    expect(radioStates(group())).toEqual(checkedAt(1, 3));

    document.body.appendChild(el);
    try {
      radios(group())[1].focus();
      for (const [key, at] of [
        ['ArrowRight', 2],
        ['ArrowRight', 0],
        ['ArrowUp', 2],
      ] as const) {
        pressKey(key);
        fixture.detectChanges();
        expect(document.activeElement).withContext(key).toBe(radios(group())[at]);
        expect(radioStates(group())).withContext(key).toEqual(checkedAt(at, 3));
      }
      add();
      expect(found.map((s) => s.scryfallId)).toEqual(['scry-a25']);
    } finally {
      el.remove();
    }
  }));

  it('keeps the first printing a Tab stop when none is chosen', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    scan();
    fixture.componentInstance.selectedPrinting = null;
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    expect(radioStates(radioGroup(el, 'Select your printing:'))).toEqual(
      [false, false, false].map((_, k) => ({ checked: 'false', tabStop: k === 0 })),
    );
  }));

  // MtgEngine#568: the thumb showed its set code as text and again as the picture's alt, so a
  // screen reader said "m11 M11". The picture is decorative; the button is named by the set's
  // name and the collector number, which are otherwise only in the tooltip.
  it('names each printing from its visible set code first (WCAG 2.5.3), and hides the picture from a screen reader', fakeAsync(() => {
    setup(() =>
      of([
        {
          scryfallId: 'scry-m11',
          setCode: 'm11',
          setName: 'Magic 2011',
          collectorNumber: '149',
          imageUriSmall: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
        } as PrintingDto,
      ]),
    );
    scan();

    const thumb = el.querySelector<HTMLButtonElement>('.printing-thumb')!;
    expect(thumb.getAttribute('aria-label')).toBe('M11, Magic 2011 #149');
    expect(thumb.title).toBe('M11, Magic 2011 #149');
    // Label in Name: the text the thumb shows starts its accessible name.
    const shown = thumb.querySelector('.printing-set')!.textContent!.trim();
    expect(shown).toBe('M11');
    expect(thumb.getAttribute('aria-label')!.startsWith(shown)).toBeTrue();
    expect(thumb.querySelector('img:not(.set-icon)')!.getAttribute('alt')).toBe('');
  }));

  // MtgEngine#568: spacing is on the 4 px scale (the 8 px steps are on it too).
  describe('spacing', () => {
    const onScale = (v: string) => parseFloat(v) % 4 === 0;
    const SPACING = [
      'paddingTop',
      'paddingRight',
      'paddingBottom',
      'paddingLeft',
      'rowGap',
      'columnGap',
    ] as const;
    // What the shared styles own (the button and square-control mixins, the segmented control, the
    // mana symbols) is not this stylesheet's to change: it is the app's, and filed apart.
    const SHARED = '.scanner-close, .scan-btn, .finish-options, app-mana-cost';
    /** Every padding and gap this stylesheet owns that is off the scale, as "element property value". */
    const offScale = () =>
      Array.from(el.querySelectorAll<HTMLElement>('.scanner-modal *'))
        .filter((node) => !node.closest(SHARED))
        .flatMap((node) => {
          const style = getComputedStyle(node);
          return SPACING.filter((p) => style[p] !== 'normal' && !onScale(style[p])).map(
            (p) => `${node.className || node.tagName} ${p} ${style[p]}`,
          );
        });
    // The margins this stylesheet sets under the review's captions and text.
    const MARGINS = ['.printing-label', '.result-type', '.result-oracle'];
    const WITH_RULES_TEXT = PRINTINGS.map(
      (p) => ({ ...p, oracleText: 'Deals 3 damage.\nDraw a card.' }) as PrintingDto,
    );

    it('puts every padding and gap in the review on the scale, chosen printing or not', fakeAsync(() => {
      setup(() => of(WITH_RULES_TEXT));
      scan();
      const selected = el.querySelector('.printing-thumb.selected')!;
      expect(selected).not.toBeNull();
      expect(el.querySelector('.printing-thumb:not(.selected)')).not.toBeNull();

      expect(offScale()).toEqual([]);
      for (const sel of MARGINS)
        expect(onScale(getComputedStyle(el.querySelector(sel)!).marginBottom))
          .withContext(sel)
          .toBeTrue();
    }));

    it('puts every padding and gap in the camera view on the scale', fakeAsync(() => {
      setup(() => of(PRINTINGS));
      const c = fixture.componentInstance;
      c.state = 'previewing';
      c.scanCount = 1;
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck(); // OnPush
      fixture.detectChanges();

      expect(el.querySelector('.status-badge')).not.toBeNull();
      expect(el.querySelector('.scan-counter')).not.toBeNull();
      expect(offScale()).toEqual([]);
    }));
  });

  // MtgEngine#568: the frame drawn over the camera is the app's accent, not a gold of its own.
  it('draws the camera frame in the stylesheet accent', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    const c = fixture.componentInstance;
    c.state = 'previewing';
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck(); // OnPush
    fixture.detectChanges();
    const priv = c as unknown as {
      initDetection(): void;
      drawOverlay(ctx: CanvasRenderingContext2D, w: number, h: number): void;
      smoothed: { x: number; y: number; w: number; h: number };
    };
    priv.initDetection(); // the camera has started: the token is read here
    priv.smoothed = { x: 100, y: 50, w: 60, h: 40 };
    const canvas = fixture.nativeElement.querySelector('.overlay-canvas') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

    priv.drawOverlay(ctx, canvas.width, canvas.height);

    // What the token paints, read through a canvas of its own: any CSS colour syntax compares.
    const swatch = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    swatch.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent');
    swatch.fillRect(0, 0, 1, 1);
    // The top-left corner accent: along the frame's top edge, 10 px outside the card.
    expect(Array.from(ctx.getImageData(99, 40, 1, 1).data)).toEqual(
      Array.from(swatch.getImageData(0, 0, 1, 1).data),
    );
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
      .filter((b) => b.getAttribute('aria-checked') === 'true')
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

  it('names the finish group and starts on Regular', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    scan();

    const group = radioGroup(el, 'Finish');
    expect(radios(group).map((b) => b.textContent!.trim())).toEqual(['Regular', 'Foil', 'Etched']);
    expect(radioStates(group)).toEqual(checkedAt(0, 3));
  }));

  // MtgEngine#648: one finish of three, so the arrows choose, and wrap.
  it('chooses the finish with the arrow keys, wrapping from Regular to Etched', fakeAsync(() => {
    setup(() => of(PRINTINGS));
    scan();
    document.body.appendChild(el);
    try {
      const group = () => radioGroup(el, 'Finish');
      radios(group())[0].focus();
      pressKey('ArrowLeft');
      fixture.detectChanges();
      expect(document.activeElement).toBe(radios(group())[2]);
      expect(radioStates(group())).toEqual(checkedAt(2, 3));
      add();
      expect(found.map((s) => s.finish)).toEqual(['etched']);
    } finally {
      el.remove();
    }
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
