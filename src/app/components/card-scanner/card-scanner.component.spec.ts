import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { ChangeDetectorRef } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { NEVER, Observable, defer, of, Subject, throwError } from 'rxjs';
import { Actions } from '@ngrx/effects';
import { CardScannerComponent, ScannedCard } from './card-scanner.component';
import { CardApiService, CardVisionResult } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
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
  /** Why the last printings load failed, as PrintingsService keeps it. */
  let failed: { message: string } | null;

  function setup(
    printings: () => Observable<PrintingDto[]>,
    capture: () => Promise<string> = () => Promise.resolve('shrunk-frame'),
    refusal?: HttpErrorResponse,
  ): void {
    uploaded = [];
    failed = null;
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
        { provide: PrintingsService, useValue: { get: printings, failure: () => failed } },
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

  describe('checking an uncertain scan', () => {
    const read = {
      cardName: 'Lightnig Bolt',
      verified: false,
      collectorNumber: '149',
      setCode: null,
      setName: null,
      oracleId: null,
      scryfallId: null,
      error: null,
    };
    const other = { ...card, name: 'Lightning Strike', oracleId: 'strike' };
    const failure = (status: number) => throwError(() => new HttpErrorResponse({ status }));
    const button = (text: string) =>
      Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim().includes(text))!;
    const field = () => el.querySelector<HTMLInputElement | HTMLTextAreaElement>('.si-input')!;
    const status = () =>
      Array.from(el.querySelectorAll('[role=status]'))
        .map((n) => n.textContent!.trim())
        .filter(Boolean);
    const render = () => {
      flushMicrotasks();
      fixture.detectChanges();
      tick(60);
      fixture.detectChanges();
    };
    function camera(
      printings: () => Observable<PrintingDto[]> = () => of(PRINTINGS),
      capture?: () => Promise<string>,
    ) {
      setup(printings, capture);
      // The press guard's clock follows tick().
      spyOn(performance, 'now').and.callFake(() => Date.now());
      const api = TestBed.inject(CardApiService);
      const identify = spyOn(api, 'identifyCard').and.returnValue(of(read));
      const search = jasmine.createSpy('searchCards').and.returnValue(of([]));
      const fuzzy = jasmine.createSpy('getCardByName').and.returnValue(of(card));
      Object.assign(api, { searchCards: search, getCardByName: fuzzy });
      spyOn(navigator.mediaDevices, 'getUserMedia').and.resolveTo(new MediaStream());
      spyOn(HTMLVideoElement.prototype, 'play').and.resolveTo();
      spyOn(window, 'requestAnimationFrame').and.returnValue(0);
      button('Open Camera').click();
      fixture.detectChanges();
      render();
      return { identify, search, fuzzy };
    }
    function take() {
      fixture.componentInstance.cardDetected = true;
      fixture.componentInstance.scanNow();
      render();
    }
    function edit(value: string) {
      field().focus();
      field().value = value;
      field().dispatchEvent(new Event('input'));
      render();
    }

    it('keeps the fuzzy hit out of review until confirmed, then adds only on Add', fakeAsync(() => {
      const { search, fuzzy } = camera();
      take();
      expect(status()).toEqual(['Read as “Lightnig Bolt”. Best guess: Lightning Bolt']);
      expect(el.textContent).not.toContain('Identified');
      expect(search).toHaveBeenCalledOnceWith('Lightnig Bolt', 13);
      expect(fuzzy).toHaveBeenCalledOnceWith('Lightnig Bolt');
      expect(field().value).toBe('Lightnig Bolt');
      expect(button('Add to')).toBeUndefined();
      fixture.componentInstance.confirm();
      pressKey('Enter');
      tick(10000);
      expect(found).toEqual([]);
      button('Use this card').click();
      render();
      expect(document.activeElement).toBe(el.querySelector('.scanner-modal'));
      expect(el.textContent).not.toContain('Identified');
      expect(el.querySelector('.result-name')!.textContent).toBe(card.name);
      expect(found).toEqual([]);
      add();
      expect(found.map((s) => s.oracleId)).toEqual([card.oracleId]);
    }));

    const rows = () =>
      Array.from(el.querySelectorAll('.guess-options .guess-name')).map((n) =>
        n.firstChild!.textContent!.trim(),
      );
    const searchFor = (name: string) => {
      edit(name);
      button('Search').click();
      render();
    };

    it('says a miss by the name searched, and lists what the person searched without a best guess', fakeAsync(() => {
      const { search, fuzzy } = camera();
      fuzzy.and.returnValue(failure(404));
      take();
      expect(status()).toEqual([
        'Read as “Lightnig Bolt”. No card is called “Lightnig Bolt”. Correct the name and search.',
      ]);
      expect(el.textContent).toContain('Correct the name and search.');
      expect(field().value).toBe('Lightnig Bolt');
      edit('  ');
      expect(button('Search').disabled).toBeTrue();
      search.and.returnValue(of([other, card]));
      searchFor(' Lightning ');
      expect(search.calls.mostRecent().args).toEqual(['Lightning', 13]);
      expect(fuzzy).toHaveBeenCalledTimes(1);
      expect(status()).toEqual(['2 cards found']);
      expect(el.textContent).not.toContain('Best guess');
      expect(button('Use this card')).toBeUndefined();
      expect(rows()).toEqual(['Lightning Strike', 'Lightning Bolt']);
      pressKey('Enter');
      tick(10000);
      expect(el.querySelector('.result-info')).toBeNull();
      button(other.name).click();
      render();
      expect(document.activeElement).toBe(el.querySelector('.scanner-modal'));
      expect(el.querySelector('.result-name')!.textContent).toBe(other.name);
      expect(found).toEqual([]);
      add();
      expect(found.map((s) => s.oracleId)).toEqual(['strike']);
    }));

    it('counts one card and takes a press on Search with the read text as the person’s own search', fakeAsync(() => {
      const { fuzzy } = camera();
      take();
      button('Search').click();
      render();
      expect(status()).toEqual(['1 card found']);
      expect(button('Use this card')).toBeUndefined();
      expect(rows()).toEqual(['Lightning Bolt']);
      fuzzy.and.returnValue(failure(404));
      searchFor('Lghtnig Bxxlt');
      expect(status()).toEqual(['No card is called “Lghtnig Bxxlt”. Correct the name and search.']);
      expect(rows()).toEqual([]);
    }));

    it('shows twelve rows and asks for more of the name when there are more', fakeAsync(() => {
      const { search } = camera();
      take();
      const many = (n: number) =>
        Array.from({ length: n }, (_, i) => ({ ...card, name: 'Card ' + i, oracleId: 'o' + i }));
      search.and.returnValue(of(many(12)));
      searchFor('Card');
      expect(status()).toEqual(['12 cards found']);
      expect(rows().length).toBe(12);
      search.and.returnValue(of(many(13)));
      searchFor('Car');
      expect(status()).toEqual(['First 12 cards shown. Type more of the name.']);
      expect(rows().length).toBe(12);
    }));

    for (const [why, online, code, message] of [
      ['a server fault', true, 503, 'The search failed.'],
      ['no answer', true, 0, 'Can’t reach the server.'],
      ['no network', false, 0, 'You’re offline.'],
    ] as const) {
      it(`says “${message}” for ${why} and retries the text without another upload`, fakeAsync(() => {
        const { identify, search } = camera();
        spyOnProperty(navigator, 'onLine').and.returnValue(online);
        const headers = new HttpHeaders({ 'Content-Type': 'application/problem+json' });
        search.and.returnValue(throwError(() => new HttpErrorResponse({ status: code, headers })));
        take();
        expect(status()).toEqual(['Read as “Lightnig Bolt”. ' + message]);
        expect(field().value).toBe('Lightnig Bolt');
        expect(button('Use this card')).toBeUndefined();
        search.and.returnValue(of([card]));
        button('Try again').click();
        render();
        expect(status()).toEqual(['Read as “Lightnig Bolt”. Best guess: Lightning Bolt']);
        expect(button('Use this card')).toBeDefined();
        expect(identify).toHaveBeenCalledOnceWith('shrunk-frame');
      }));
    }

    it('keeps the list form when the person’s own search is tried again', fakeAsync(() => {
      const { search } = camera();
      take();
      search.and.returnValue(failure(503));
      searchFor('Lightning');
      expect(status()).toEqual(['The search failed.']);
      search.and.returnValue(of([other]));
      button('Try again').click();
      render();
      expect(status()).toEqual(['1 card found']);
      expect(button('Use this card')).toBeUndefined();
    }));

    for (const verified of [true, undefined]) {
      it(`replaces a pending search with the next identified review (verified ${verified})`, fakeAsync(() => {
        const { identify, search } = camera();
        const old = new Subject<CardDto[]>();
        search.and.returnValue(old);
        take();
        expect(status()).toEqual(['Read as “Lightnig Bolt”. Searching…']);
        button('Scan again').click();
        render();
        const next = { ...IDENTIFIED };
        if (verified === undefined) delete next.verified;
        identify.and.returnValue(of(next));
        take();
        old.next([other]);
        render();
        expect(status()).toEqual([]);
        expect(el.querySelector('.result-detected')!.textContent!.trim()).toBe(
          'Identified: "Lightning Bolt"',
        );
        expect(el.querySelector('.result-name')!.textContent).toBe(card.name);
        expect(search).toHaveBeenCalledTimes(1);
        add();
        expect(found.map((s) => s.scryfallId)).toEqual(['scry-m11']);
      }));
    }

    it('ignores an older identification even while the new one is still pending', fakeAsync(() => {
      const { identify } = camera();
      const old = new Subject<CardVisionResult>();
      const next = new Subject<CardVisionResult>();
      identify.and.returnValues(old, next);
      take();
      button('Scan again').click();
      render();
      take();
      old.next(IDENTIFIED);
      render();
      expect(el.textContent).toContain('Analyzing');
      expect(el.textContent).not.toContain('Identified');
      next.next(read);
      render();
      expect(status()).toEqual(['Read as “Lightnig Bolt”. Best guess: Lightning Bolt']);
    }));

    it('discards an old search when editing, including a late failure after the new hit', fakeAsync(() => {
      const { search } = camera();
      const old = new Subject<CardDto[]>();
      search.and.returnValues(old, of([other]));
      take();
      expect(status()).toEqual(['Read as “Lightnig Bolt”. Searching…']);
      edit(other.name);
      button('Search').click();
      render();
      old.error(new HttpErrorResponse({ status: 503 }));
      render();
      expect(status()).toEqual(['1 card found']);
      expect(rows()).toEqual(['Lightning Strike']);
      expect(found).toEqual([]);
    }));

    /** A pointer press: `detail` is the click count the browser reports, 0 from the keyboard. */
    const press = (target: Element, detail: number, clientX = 100, clientY = 100) => {
      const init = { bubbles: true, cancelable: true, detail, clientX, clientY };
      const event = new MouseEvent('click', init);
      target.dispatchEvent(event);
      fixture.detectChanges();
      return event.defaultPrevented;
    };
    /** Takes the guess with a pointer at (100, 100). */
    const tap = () => {
      press(button('Use this card'), 1);
      render();
    };
    const use = () => {
      button('Use this card').click();
      render();
    };
    const review = () => el.querySelector('.result-info');

    it('ignores the rest of a double press on the review and the backdrop, not the keyboard', fakeAsync(() => {
      camera();
      let closed = 0;
      fixture.componentInstance.closed.subscribe(() => closed++);
      take();
      tap(); // 60 ms have passed
      const overlay = el.querySelector('.scanner-overlay')!;
      for (const detail of [1, 2]) {
        press(button('Add to'), detail);
        press(button('Scan again'), detail);
        press(button('Foil'), detail);
        press(overlay, detail);
      }
      tick(339); // 399 ms: only the original 24 px rule still protects the backdrop.
      expect(press(overlay, 1, 124)).toBeTrue();
      tick(351);
      // A slow double press: the browser still counts it as one.
      press(button('Add to'), 2);
      press(overlay, 2);
      expect(found).toEqual([]);
      expect(closed).toBe(0);
      expect(review()).not.toBeNull();
      expect(button('Regular').getAttribute('aria-checked')).toBe('true');
      press(button('Add to'), 1);
      tick(60);
      expect(found.map((s) => [s.oracleId, s.finish])).toEqual([[card.oracleId, 'nonfoil']]);
    }));

    it('guards only Add at the same place for a slow second tap, including its icon', fakeAsync(() => {
      camera();
      take();
      tap();
      const add = button('Add to');
      tick(540);
      expect(press(add.querySelector('i')!, 1)).toBeTrue();
      tick(149);
      expect(press(add, 1, 124)).toBeTrue();
      expect(found).toEqual([]);
      tick(1);
      expect(press(add, 1)).toBeFalse();
      expect(found.length).toBe(1);
      tick(60);
    }));

    it('lets repeated taps on Add act once the wait is over, though the browser counts them on', fakeAsync(() => {
      camera();
      take();
      tap();
      tick(340); // 400 ms: a new press, still on the waiting Add
      expect(press(button('Add to'), 1)).toBeTrue();
      tick(350);
      expect(press(button('Add to'), 2)).toBeFalse();
      expect(found.length).toBe(1);
      tick(60);
    }));

    for (const [api, note] of [
      [read, 'No printings found. The card will be added without a printing.'],
      [IDENTIFIED, 'No printings found.'],
    ] as const) {
      it(`shows and announces “${note}” for an empty list of printings`, fakeAsync(() => {
        const { identify } = camera(() => of([]));
        identify.and.returnValue(of(api));
        take();
        if (api === read) use();
        expect(el.textContent).not.toContain('Select your printing');
        expect(el.querySelector('.printing-section')!.textContent!.trim()).toBe(note);
        expect(status()).toEqual([note]);
      }));
    }

    it('does not hold the next Add past the double press when no choice came between', fakeAsync(() => {
      const { identify } = camera();
      identify.and.returnValue(of(IDENTIFIED));
      take();
      press(button('Add to'), 1);
      tick(60); // the camera comes back
      take(); // a certain answer: Add is there again, with no result to choose
      tick(280); // 400 ms after the first Add
      expect(press(button('Add to'), 1)).toBeFalse();
      expect(found.length).toBe(2);
      tick(60);
    }));

    it('takes a keyboard press at once after a card is taken', fakeAsync(() => {
      camera();
      take();
      tap();
      press(button('Add to'), 0);
      tick(60);
      expect(found.length).toBe(1);
    }));

    it('lets a later double press through again once a single press has been made', fakeAsync(() => {
      camera();
      take();
      tap();
      tick(340); // At 400 ms only Add still waits here.
      press(button('Foil'), 1);
      press(button('Etched'), 2);
      expect(button('Etched').getAttribute('aria-checked')).toBe('true');
    }));

    for (const way of ['guess', 'certain'] as const) {
      it(`keeps the scanner open on a double press on Add, after a ${way} answer`, fakeAsync(() => {
        const { identify } = camera();
        if (way === 'certain') identify.and.returnValue(of(IDENTIFIED));
        let closed = 0;
        fixture.componentInstance.closed.subscribe(() => closed++);
        take();
        if (way === 'guess') tap();
        tick(690);
        const overlay = el.querySelector('.scanner-overlay')!;
        press(button('Add to'), 1);
        press(overlay, 1);
        press(overlay, 2);
        expect(found.length).toBe(1);
        expect(closed).toBe(0);
        tick(400);
        press(overlay, 1);
        expect(closed).toBe(1);
      }));
    }

    for (const [where, x, y] of [
      ['60 px to the side', 160, 100],
      ['60 px below', 100, 160],
      ['just past the reach of a double press', 118, 118],
    ] as const) {
      it(`ignores a second press ${where} only for the first 300 ms after a choice`, fakeAsync(() => {
        camera();
        take();
        tap();
        tick(239);
        expect(press(button('Foil'), 1, x, y)).toBeTrue();
        expect(button('Regular').getAttribute('aria-checked')).toBe('true');
        tick(1);
        press(button('Foil'), 1, x, y);
        expect(button('Foil').getAttribute('aria-checked')).toBe('true');
      }));
    }

    it('closes on a press on Close straight after Add', fakeAsync(() => {
      camera();
      let closed = 0;
      fixture.componentInstance.closed.subscribe(() => closed++);
      take();
      tap();
      tick(240);
      press(button('Add to'), 1, 125);
      press(el.querySelector('.scanner-close')!, 1, 150);
      tick(60); // the camera comes back
      expect(found.length).toBe(1);
      expect(closed).toBe(1);
    }));

    it('takes a pointer press where a keyboard press took the card, at once', fakeAsync(() => {
      camera();
      take();
      use();
      press(button('Foil'), 1, 0, 0);
      expect(button('Foil').getAttribute('aria-checked')).toBe('true');
    }));

    it('ignores a second keyboard click on the control that took the card', fakeAsync(() => {
      camera();
      take();
      let closed = 0;
      fixture.componentInstance.closed.subscribe(() => closed++);
      const taken = button('Use this card');
      press(taken, 0, 0, 0);
      // The same element, put back where the event can reach the scanner.
      el.querySelector('.scanner-modal')!.appendChild(taken);
      const reached = jasmine.createSpy('reached');
      taken.addEventListener('click', reached);
      press(taken, 0, 0, 0);
      expect(reached).not.toHaveBeenCalled();
      tick(400);
      press(taken, 0, 0, 0);
      expect(reached).toHaveBeenCalledTimes(1);
    }));

    it('does not let a held Enter press anything again, and leaves Escape alone', fakeAsync(() => {
      camera();
      take();
      tap();
      const key = (name: string, repeat: boolean) => {
        const event = new KeyboardEvent('keydown', {
          key: name,
          repeat,
          bubbles: true,
          cancelable: true,
        });
        button('Add to').dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(key('Enter', true)).toBeTrue();
      expect(key('Enter', false)).toBeFalse();
      expect(key('Escape', true)).toBeFalse();
    }));

    const panel = () => el.querySelector('app-load-error');
    const printingsFail = () =>
      defer(() => {
        failed = { message: 'Server said no.' };
        return of([] as PrintingDto[]);
      });

    it('says that printings did not load, adds without one, and tries again', fakeAsync(() => {
      const retried = new Subject<PrintingDto[]>();
      const answers = [printingsFail(), retried];
      camera(() => answers.shift()!);
      take();
      use();
      expect(panel()!.textContent).toContain("Printings didn't load");
      expect(panel()!.textContent).toContain('Server said no.');
      expect(el.textContent).toContain('The card will be added without a printing.');
      expect(el.textContent).not.toContain('Select your printing');
      expect((button('Add to') as HTMLButtonElement).disabled).toBeFalse();
      button('Try again').click();
      render();
      expect(panel()!.textContent).toContain('Trying again…');
      failed = null;
      retried.next(PRINTINGS);
      retried.complete();
      render();
      expect(panel()).toBeNull();
      expect(el.textContent).toContain('Select your printing');
      expect(el.querySelectorAll('.printing-thumb').length).toBe(PRINTINGS.length);
    }));

    it('adds nothing to the offline line about printings that did not load', fakeAsync(() => {
      camera(() => printingsFail());
      TestBed.inject(OfflineNoticeService).serverUnreachable();
      take();
      use();
      expect(panel()!.textContent).toContain("Printings didn't load");
      expect(panel()!.textContent).not.toContain('Server said no.');
      expect(el.textContent).not.toContain('without a printing');
    }));

    it('does not say "without a printing" when the API had named one', fakeAsync(() => {
      const { identify } = camera(() => printingsFail());
      identify.and.returnValue(of(IDENTIFIED));
      take();
      expect(panel()).not.toBeNull();
      expect(el.textContent).not.toContain('without a printing');
    }));

    it('holds Add until the printings of a taken card are in', fakeAsync(() => {
      const printings = new Subject<PrintingDto[]>();
      camera(() => printings);
      take();
      use();
      const addButton = button('Add to') as HTMLButtonElement;
      expect(addButton.disabled).toBeTrue();
      fixture.componentInstance.confirm();
      expect(found).toEqual([]);
      printings.next(PRINTINGS);
      printings.complete();
      render();
      expect(addButton.disabled).toBeFalse();
      add();
      expect(found.map((s) => s.scryfallId)).toEqual(['scry-msc']);
    }));

    it('picks the printing with the collector number that was read', fakeAsync(() => {
      const numbered = (scryfallId: string, collectorNumber: string) =>
        ({ ...printing(scryfallId, scryfallId), collectorNumber }) as PrintingDto;
      const { identify } = camera(() => of([numbered('p777', '777'), numbered('p149', '149')]));
      identify.and.returnValue(of({ ...read, collectorNumber: '0149' }));
      take();
      use();
      add();
      expect(found.map((s) => s.scryfallId)).toEqual(['p149']);
    }));

    it('leaves focus where it is when a guess arrives, and holds it in the dialog when lost', fakeAsync(() => {
      const { identify } = camera();
      const answer = new Subject<CardVisionResult>();
      identify.and.returnValue(answer);
      take();
      const close = el.querySelector<HTMLButtonElement>('.scanner-close')!;
      close.focus();
      answer.next(read);
      render();
      expect(document.activeElement).toBe(close);
      button('Scan again').click();
      render();
      take();
      const scanning = button('Scan again');
      scanning.focus();
      answer.next(read);
      render();
      expect(document.activeElement).toBe(el.querySelector('.scanner-modal'));
    }));

    it('opens a guess at the top though focus never left the dialog', fakeAsync(() => {
      const { identify } = camera();
      const answer = new Subject<CardVisionResult>();
      identify.and.returnValue(answer);
      take();
      const modal = el.querySelector<HTMLElement>('.scanner-modal')!;
      modal.style.height = '120px';
      modal.focus({ preventScroll: true });
      modal.scrollTop = 40;
      expect(modal.scrollTop).toBe(40);
      answer.next(read);
      render();
      expect(el.querySelector('.guess-card')).not.toBeNull();
      expect(modal.scrollTop).toBe(0);
    }));

    it('lists several hits for the read text with their count and no best guess', fakeAsync(() => {
      const { search } = camera();
      search.and.returnValue(of([card, other]));
      take();
      expect(status()).toEqual(['Read as “Lightnig Bolt”. 2 cards found']);
      expect(el.textContent).not.toContain('Best guess');
      expect(button('Use this card')).toBeUndefined();
      expect(rows()).toEqual(['Lightning Bolt', 'Lightning Strike']);
    }));

    it('drops the printings of a card left behind', fakeAsync(() => {
      const old = new Subject<PrintingDto[]>();
      const next = new Subject<PrintingDto[]>();
      const answers = [old, next];
      camera(() => answers.shift()!);
      take();
      use();
      tick(400);
      button('Scan again').click();
      render();
      take();
      use();
      old.next(PRINTINGS);
      render();
      expect(el.querySelectorAll('.printing-thumb').length).toBe(0);
      expect((button('Add to') as HTMLButtonElement).disabled).toBeTrue();
    }));

    it('starts no search for an answer that arrives after the scanner was closed', fakeAsync(() => {
      let answer!: (frame: string) => void;
      const { identify, search } = camera(undefined, () => new Promise((r) => (answer = r)));
      take();
      fixture.componentInstance.close();
      answer('late-frame');
      render();
      expect(identify).not.toHaveBeenCalled();
      expect(search).not.toHaveBeenCalled();
    }));

    it('says nothing about a scan that failed after it was left', fakeAsync(() => {
      let fail!: (err: Error) => void;
      camera(undefined, () => new Promise((_, reject) => (fail = reject)));
      take();
      button('Scan again').click();
      render();
      const logged = spyOn(console, 'error');
      fail(new Error('late'));
      flushMicrotasks();
      // The camera's next change (a card found) redraws the step.
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      render();
      expect(el.querySelector('.scan-status')).toBeNull();
      expect(logged).not.toHaveBeenCalled();
    }));

    for (const how of ['Scan again', 'close'] as const) {
      it(`says it is reading the card, and ends the upload on ${how}`, fakeAsync(() => {
        const { identify } = camera();
        let ended = false;
        identify.and.returnValue(new Observable(() => () => (ended = true)));
        take();
        expect(el.querySelector('.preview-actions')!.textContent).toContain('Reading the card…');
        expect(ended).toBeFalse();
        if (how === 'close') fixture.componentInstance.close();
        else button(how).click();
        render();
        expect(ended).toBeTrue();
      }));
    }

    it('does not start a second search while one is running', fakeAsync(() => {
      const { search } = camera();
      search.and.returnValue(new Subject<CardDto[]>());
      take();
      button('Search').click();
      button('Search').click();
      render();
      expect(search).toHaveBeenCalledTimes(1);
    }));

    it('keeps a card-shaped place for art that is not there yet', fakeAsync(() => {
      const { search } = camera();
      search.and.returnValue(of([card, other]));
      take();
      const thumb = el.querySelector<HTMLElement>('.guess-thumb')!;
      const box = thumb.getBoundingClientRect();
      expect(box.height / box.width).toBeCloseTo(1.4, 1);
      expect(getComputedStyle(thumb).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
      search.and.returnValue(of([{ ...card, imageUriNormal: '/no-such-art.jpg' }]));
      button('Scan again').click();
      render();
      take();
      const art = el.querySelector<HTMLElement>('.guess-card app-tile-art')!;
      expect(getComputedStyle(art).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
      art.querySelector('img')!.dispatchEvent(new Event('load'));
    }));
  });

  it('opens above a late printing and leaves a reader scroll alone when it arrives', fakeAsync(() => {
    const list = new Subject<PrintingDto[]>();
    setup(() => list);
    const modal = el.querySelector<HTMLElement>('.scanner-modal')!;
    modal.style.height = '120px';
    modal.scrollTop = 40;
    expect(modal.scrollTop).toBe(40);
    scan();
    expect(modal.scrollTop).toBe(0);
    modal.scrollTop = 50;
    const reveal = spyOn(HTMLElement.prototype, 'scrollIntoView').and.callThrough();
    list.next(PRINTINGS);
    flushMicrotasks();
    fixture.detectChanges();
    tick(60);
    expect(el.querySelector('.printing-thumb.selected')!.textContent).toContain('M11');
    expect(reveal).not.toHaveBeenCalled();
    expect(modal.scrollTop).toBe(50);
  }));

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
    const picture = thumb.querySelector('app-tile-art img')!;
    expect(picture.getAttribute('alt')).toBe('');
    picture.dispatchEvent(new Event('load'));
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
