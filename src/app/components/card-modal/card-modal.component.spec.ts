import { provideRouter } from '@angular/router';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ChangeDetectorRef, NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { of, Subject, throwError } from 'rxjs';
import { CardModalComponent } from './card-modal.component';
import { CardType, CollectionCardDto, PrintingDto, RulingDto } from '../../models/card.models';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { makeCard } from '../../testing/test-factories';
import { mountStyled, setPointer, StyledFrame, styledFrame } from '../../testing/styled-frame';
import { SelectMenuComponent } from '../select-menu/select-menu.component';
import { By } from '@angular/platform-browser';
import { InViewDirective } from '../../shared/in-view.directive';
import { cardArtWindow } from '../../shared/fly-card';

function makePrinting(overrides: Partial<PrintingDto> = {}): PrintingDto {
  return {
    scryfallId: 'scryfall-1',
    setCode: 'm21',
    setName: 'Core Set 2021',
    collectorNumber: '123',
    imageUriSmall: null,
    imageUriNormal: null,
    imageUriLarge: null,
    imageUriNormalBack: null,
    oracleText: null,
    flavorText: null,
    artist: null,
    manaCost: null,
    ...overrides,
  };
}

describe('Card window load failures', () => {
  it('lines up both explanations and retry buttons with the information panel', () => {
    TestBed.configureTestingModule({
      imports: [CardModalComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const oracleId = '3c304eaa-09e9-4439-b35d-4b05a54c2fa7';
    TestBed.inject(PrintingsService).get(oracleId).subscribe();
    const fixture = TestBed.createComponent(CardModalComponent);
    fixture.componentRef.setInput('card', makeCard({ oracleId }));
    fixture.detectChanges();
    for (const list of ['printings', 'rulings']) {
      http
        .expectOne({ method: 'GET', url: `/api/cards/${oracleId}/${list}` })
        .flush({}, { status: 500, statusText: 'Server Error' });
    }
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLButtonElement>('[role=tab][id$="-rulings"]')!.click();
    fixture.detectChanges();
    const left = root.querySelector('[role=tabpanel]')!.getBoundingClientRect().left;
    const parts = root.querySelectorAll('app-load-error :is(.empty-title, .empty-sub, button)');
    expect(parts.length).toBe(6);
    for (const part of Array.from(parts)) {
      const range = document.createRange();
      range.selectNodeContents(part);
      const box = part.matches('button') ? part : range;
      expect(box.getBoundingClientRect().left).withContext(part.textContent!).toBeCloseTo(left, 0);
    }
  });
});

describe('CardModalComponent', () => {
  const short = signal(false);
  const touch = signal(true);
  let component: CardModalComponent;
  let fixture: ComponentFixture<CardModalComponent>;

  it('keeps a refused scan retryable and clears the failure on the other face', () => {
    fixture.componentRef.setInput(
      'card',
      makeCard({ imageUriNormal: '/broken.jpg', imageUriNormalBack: '/back.jpg' }),
    );
    fixture.detectChanges();
    const art = fixture.nativeElement.querySelector('.modal-art');
    art.querySelector('img').dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(art.textContent).toContain("Picture didn't load");
    expect(component.modalImage).toBe('/broken.jpg');
    fixture.componentRef.setInput('flipped', true);
    fixture.detectChanges();
    expect(art.querySelector('img').getAttribute('src')).toBe('/back.jpg');
    expect(art.textContent).not.toContain("Picture didn't load");
  });

  beforeEach(async () => {
    const gameApi = jasmine.createSpyObj<CardApiService>('CardApiService', [
      'getCardRulings',
      'getPriceHistory',
    ]);
    gameApi.getCardRulings.and.returnValue(of([]));
    gameApi.getPriceHistory.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [CardModalComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CardApiService, useValue: gameApi },
      ],
    }).compileComponents();

    short.set(false);
    touch.set(true);
    Object.assign(TestBed.inject(BreakpointsService), { isShortLandscape: short, isTouch: touch });
    fixture = TestBed.createComponent(CardModalComponent);
    component = fixture.componentInstance;
    component.card = makeCard();
    fixture.detectChanges();
  });

  // Below $bp-nav the modal is the whole screen, above the bar. A desktop browser has no
  // notch, so the --safe-* tokens stand in for env(safe-area-inset-*) on a phone.
  it('keeps the full-screen close button below the island and its foot above the indicator', () => {
    expect(window.innerWidth)
      .withContext('the full-screen layout is the one under test (below $bp-nav)')
      .toBeLessThan(900);
    const root = document.documentElement;
    root.style.setProperty('--safe-top', '59px');
    root.style.setProperty('--safe-bottom', '34px');
    document.body.appendChild(fixture.nativeElement);
    try {
      const host: HTMLElement = fixture.nativeElement;
      // Measure where it rests, not mid-entry.
      host.querySelector<HTMLElement>('.card-modal')!.style.animation = 'none';
      const close = host.querySelector('.modal-close-btn')!.getBoundingClientRect();
      expect(close.top).withContext('close button clears the inset').toBeGreaterThanOrEqual(59);
      expect(getComputedStyle(host.querySelector('.card-modal')!).paddingBottom).toBe('34px');
    } finally {
      fixture.nativeElement.remove();
      root.style.removeProperty('--safe-top');
      root.style.removeProperty('--safe-bottom');
    }
  });

  // The add-to-deck flight starts from the card's slot, whatever its picture is doing.
  it('measures the art of a refused scan as the slot, not the hidden image in it', () => {
    fixture.componentRef.setInput('card', makeCard({ imageUriNormal: '/refused.jpg' }));
    document.body.appendChild(fixture.nativeElement);
    try {
      fixture.detectChanges();
      const slot = () =>
        (fixture.nativeElement as HTMLElement).querySelector('.modal-scan') as HTMLElement;
      slot().querySelector('img')!.dispatchEvent(new Event('error'));
      fixture.detectChanges();
      const box = slot().getBoundingClientRect();
      expect(box.width).toBeGreaterThan(100);
      expect(component.artRect()!.toJSON()).toEqual(cardArtWindow(box).toJSON());
    } finally {
      fixture.nativeElement.remove();
    }
  });

  // MtgEngine#740: the lens is placed on the screen, so it must go whenever the art under it
  // moves or changes, and nothing may go on listening for that once it has.
  describe('the magnifier lens', () => {
    const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
    /** The document's scroll listeners now, with the phase each was added for. */
    let listening: string[];
    const root = (): HTMLElement => fixture.nativeElement;
    const art = () => root().querySelector('.modal-card-img')!;
    const lens = () => {
      fixture.detectChanges();
      return root().querySelector<HTMLElement>('.img-magnifier-lens');
    };
    const pointer = (type: string, pointerType: string) =>
      art().dispatchEvent(
        new PointerEvent(type, { pointerType, clientX: 300, clientY: 300, bubbles: true }),
      );

    beforeEach(() => {
      listening = [];
      const [add, remove] = [document.addEventListener, document.removeEventListener];
      spyOn(document, 'addEventListener').and.callFake((...a: Parameters<typeof add>) => {
        const key = `${a[0]} ${a[2]}`;
        if (a[0] === 'scroll' && !listening.includes(key)) listening.push(key);
        add.apply(document, a);
      });
      spyOn(document, 'removeEventListener').and.callFake((...a: Parameters<typeof remove>) => {
        listening = listening.filter((key) => key !== `${a[0]} ${a[2]}`);
        remove.apply(document, a);
      });
      document.body.appendChild(root());
      fixture.componentRef.setInput(
        'card',
        makeCard({ imageUriNormal: PIXEL, imageUriNormalBack: PIXEL + '#back' }),
      );
      fixture.detectChanges();
    });
    afterEach(() => root().remove());

    it('is outside the window, which clips, and draws the picture on show', () => {
      pointer('pointermove', 'mouse');
      expect(lens()!.closest('.card-modal')).toBeNull();
      expect(lens()!.querySelector('img')?.src).toBe(PIXEL);
    });

    it('does not come up for a finger', () => {
      pointer('pointermove', 'touch');
      expect(lens()).toBeNull();
      expect(listening).toEqual([]);
    });

    // Dragged small, the window brings the art under the pointer while its box still changes.
    it('stays away while the window is resized by its corner, and comes up after', () => {
      root()
        .querySelector('.modal-resize-handle')!
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      pointer('pointermove', 'mouse');
      expect(lens()).toBeNull();
      expect(listening).toEqual([]);
      document.dispatchEvent(new MouseEvent('mouseup'));
      pointer('pointermove', 'mouse');
      expect(lens()).not.toBeNull();
    });

    const gone: [string, () => void][] = [
      ['the pointer leaves the art', () => pointer('pointerleave', 'mouse')],
      // Scroll does not bubble: the column's own event has to be heard.
      [
        'the art column scrolls',
        () => root().querySelector('.modal-art-col')!.dispatchEvent(new Event('scroll')),
      ],
      ['the browser window is resized', () => window.dispatchEvent(new Event('resize'))],
      ['the picture fails to load', () => art().dispatchEvent(new Event('error'))],
      [
        'another card is shown',
        () => fixture.componentRef.setInput('card', makeCard({ imageUriNormal: PIXEL })),
      ],
      ['another printing is shown', () => fixture.componentRef.setInput('viewedScryfallId', 's2')],
      ['the card is turned over', () => fixture.componentRef.setInput('flipped', true)],
    ];
    for (const [when, act] of gone) {
      it(`goes when ${when}`, () => {
        pointer('pointermove', 'mouse');
        expect(lens()).withContext('up first').not.toBeNull();
        expect(listening).toEqual(['scroll true']);
        act();
        expect(lens()).toBeNull();
        expect(listening).withContext('listeners left behind').toEqual([]);
      });
    }

    it('stays while the host changes something that is not the picture', () => {
      pointer('pointermove', 'mouse');
      fixture.componentRef.setInput('countRow', { quantity: 2, quantityFoil: 0 });
      expect(lens()).not.toBeNull();
    });

    it('stays while the information column scrolls: the art does not move with it', () => {
      pointer('pointermove', 'mouse');
      root().querySelector('.modal-info-col')!.dispatchEvent(new Event('scroll'));
      expect(lens()).not.toBeNull();
    });

    it('goes at once when the window starts to close, and a move does not bring it back', () => {
      pointer('pointermove', 'mouse');
      expect(lens()).not.toBeNull();
      root().querySelector<HTMLElement>('.modal-close-btn')!.click();
      expect(lens()).toBeNull();
      pointer('pointermove', 'mouse');
      expect(lens()).toBeNull();
    });

    it('stops listening when the window is taken away under it', () => {
      pointer('pointermove', 'mouse');
      expect(listening).toEqual(['scroll true']);
      fixture.destroy();
      expect(listening).toEqual([]);
    });
  });

  // MtgEngine#423: the window re-fits when the browser window changes size, so its close
  // button never ends up past the edge of the glass.
  describe('when the browser window is resized', () => {
    let viewport = { width: 1280, height: 800 };
    const box = () => {
      const s = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        '.card-modal',
      )!.style;
      return [s.left, s.top, s.width, s.height];
    };
    const resizeTo = (width: number, height: number) => {
      viewport = { width, height };
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
    };
    const mouse = (type: string, clientX: number, clientY: number) =>
      new MouseEvent(type, { clientX, clientY });
    const drag = (dx: number, dy: number) => {
      component.onDragStart(mouse('mousedown', 300, 100));
      if (dx || dy) document.dispatchEvent(mouse('mousemove', 300 + dx, 100 + dy));
      document.dispatchEvent(mouse('mouseup', 300 + dx, 100 + dy));
      fixture.detectChanges();
    };

    beforeEach(() => {
      spyOnProperty(window, 'innerWidth').and.callFake(() => viewport.width);
      spyOnProperty(window, 'innerHeight').and.callFake(() => viewport.height);
      resizeTo(1280, 800);
    });

    it('takes the opening size for the new window and centres itself again', () => {
      expect(box()).toEqual(['190px', '60px', '900px', '680px']);
      resizeTo(900, 800);
      expect(box()).toEqual(['36px', '60px', '828px', '680px']);
      resizeTo(1000, 500);
      expect(box())
        .withContext('centred within 94% even below the usual opening height')
        .toEqual(['50px', '15px', '900px', '470px']);
    });

    it('caps even the smallest corner drag on a short screen and restores its saved height', () => {
      component.onResizeStart(mouse('mousedown', 1000, 700));
      document.dispatchEvent(mouse('mousemove', 800, 500));
      document.dispatchEvent(mouse('mouseup', 800, 500));
      fixture.detectChanges();
      expect(box()).toEqual(['190px', '60px', '700px', '520px']);
      resizeTo(915, 412);
      expect(box()).toEqual(['107.5px', '12.5px', '700px', '387px']);
      resizeTo(1280, 800);
      expect(box()).toEqual(['290px', '140px', '700px', '520px']);
    });

    it('keeps a dragged window where the user put it while it still fits', () => {
      drag(-100, 40);
      expect(box()).toEqual(['90px', '100px', '900px', '680px']);
      resizeTo(1200, 800);
      expect(box()).toEqual(['90px', '100px', '900px', '680px']);
    });

    it('pulls a dragged window back inside a narrower or shorter window', () => {
      drag(200, 0);
      resizeTo(1000, 800);
      expect(box()).toEqual(['100px', '60px', '900px', '680px']);
      resizeTo(1000, 600);
      expect(box())
        .withContext('bottom edge on the glass')
        .toEqual(['100px', '40px', '900px', '560px']);
    });

    it('returns a dragged window to where the user put it once the window is wide again', () => {
      drag(100, 40);
      resizeTo(1000, 800);
      expect(box()).toEqual(['100px', '100px', '900px', '680px']);
      resizeTo(1280, 800);
      expect(box())
        .withContext('back at the place the user chose')
        .toEqual(['290px', '100px', '900px', '680px']);
    });

    it('stays centred after a press on the title bar that does not move it', () => {
      drag(0, 0);
      resizeTo(900, 800);
      expect(box()).toEqual(['36px', '60px', '828px', '680px']);
    });

    it('keeps the size the user dragged it to, within the window, and centres it', () => {
      component.onResizeStart(mouse('mousedown', 1000, 700));
      document.dispatchEvent(mouse('mousemove', 1100, 800));
      document.dispatchEvent(mouse('mouseup', 1100, 800));
      fixture.detectChanges();
      expect(box()).toEqual(['190px', '60px', '1000px', '752px']);
      resizeTo(1100, 900);
      expect(box()).toEqual(['50px', '74px', '1000px', '752px']);
      resizeTo(1000, 700);
      expect(box())
        .withContext('96% x 94% of the window')
        .toEqual(['20px', '21px', '960px', '658px']);
      resizeTo(1280, 800);
      expect(box())
        .withContext('the size the user chose, not the squeezed one')
        .toEqual(['140px', '24px', '1000px', '752px']);
    });
  });

  it('retries rulings for the current card without leaving the tab', () => {
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    api.getCardRulings.and.returnValues(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 429,
            error: { detail: 'Too many requests. Try again in 37 seconds.' },
          }),
      ),
      of([]),
    );
    jasmine.clock().install();
    fixture.componentRef.setInput('card', makeCard({ oracleId: 'bolt' }));
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    host.querySelectorAll<HTMLButtonElement>('.modal-info-tabs [role=tab]')[1].click();
    fixture.detectChanges();
    jasmine.clock().tick(37000);
    jasmine.clock().uninstall();
    fixture.detectChanges();
    expect(host.textContent).toContain("Rulings didn't load");
    expect(host.querySelector('app-load-error .empty-sub')?.textContent).toBe(
      'Too many requests. You can try again now.',
    );
    expect(host.textContent).not.toContain('No rulings');
    host.querySelector<HTMLButtonElement>('app-load-error button')!.click();
    fixture.detectChanges();
    expect(api.getCardRulings.calls.allArgs()).toEqual([['bolt'], ['bolt']]);
    expect(host.textContent).toContain('No rulings for this card.');
  });

  it('cancels stale rulings when switching cards and resets loading for a cleared card', () => {
    const first = new Subject<RulingDto[]>();
    const second = new Subject<RulingDto[]>();
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    api.getCardRulings.and.returnValues(first, second);
    fixture.componentRef.setInput('card', makeCard({ oracleId: 'first' }));
    fixture.detectChanges();
    expect(first.observed).toBeTrue();
    fixture.componentRef.setInput('card', makeCard({ oracleId: 'second' }));
    fixture.detectChanges();
    expect(first.observed).toBeFalse();
    expect(component.rulingsLoading).toBeTrue();
    fixture.componentRef.setInput('card', null);
    fixture.detectChanges();
    expect(second.observed).toBeFalse();
    expect(component.rulingsLoading).toBeFalse();
    expect(component.rulings).toEqual([]);
  });

  it('cancels rulings when the modal is destroyed', () => {
    const response = new Subject<RulingDto[]>();
    const api = TestBed.inject(CardApiService) as jasmine.SpyObj<CardApiService>;
    api.getCardRulings.and.returnValue(response);
    fixture.componentRef.setInput('card', makeCard({ oracleId: 'pending' }));
    fixture.detectChanges();
    fixture.destroy();
    expect(response.observed).toBeFalse();
  });

  it('embeds the community information with the card details', () => {
    expect(fixture.nativeElement.querySelector('app-card-community')).not.toBeNull();
  });
  it('creates the component', () => {
    expect(component).toBeTruthy();
  });

  // ---- displayName ----------------------------------------

  // A long name wraps its last word down with the count tab, never the tab alone (MtgEngine#635).
  it('draws the count tab on one unbroken line with the last word of the name', () => {
    fixture.componentRef.setInput('card', makeCard({ name: "Atraxa, Praetors' Voice" }));
    fixture.componentRef.setInput('countRow', { quantity: 1, quantityFoil: 0 });
    fixture.detectChanges();
    const doc = (fixture.nativeElement as HTMLElement).ownerDocument;
    const name = doc.querySelector('.modal-card-name')!;
    const tail = name.querySelector('.modal-name-tail')!;
    expect(name.firstChild!.textContent).toBe("Atraxa, Praetors' ");
    expect(tail.firstChild!.textContent).toBe('Voice');
    // Squeezed until the tab no longer fits after "Voice": the word goes down with it.
    const tab = tail.querySelector('app-count-tab')!;
    (name as HTMLElement).style.display = 'block';
    for (const width of [180, 220, 260]) {
      (name as HTMLElement).style.width = `${width}px`;
      const word = document.createRange();
      word.selectNodeContents(tail.firstChild!);
      const [w, t] = [word.getBoundingClientRect(), tab.getBoundingClientRect()];
      expect(w.width * t.width)
        .withContext('both drawn')
        .toBeGreaterThan(0);
      expect(Math.abs((w.top + w.bottom) / 2 - (t.top + t.bottom) / 2))
        .withContext(`${width} px: the tab shares the last word's line`)
        .toBeLessThan(4);
    }
  });

  it('keeps a one-word name whole beside the count tab', () => {
    component.card = makeCard({ name: 'Ornithopter' });
    expect([component.nameLead, component.nameTail]).toEqual(['', 'Ornithopter']);
  });

  it('displayName returns full name for non-DFC card', () => {
    component.card = makeCard({ name: 'Lightning Bolt' });
    expect(component.displayName).toBe('Lightning Bolt');
  });

  it('displayName returns front name for DFC when not flipped', () => {
    component.card = makeCard({
      name: 'Delver of Secrets // Insectile Aberration',
      imageUriNormalBack: 'back.jpg',
    });
    component.printings = [makePrinting({ scryfallId: 's1', imageUriNormalBack: 'back.jpg' })];
    component.viewedScryfallId = 's1';
    component.flipped = false;
    expect(component.displayName).toBe('Delver of Secrets');
  });

  it('displayName returns back name for DFC when flipped', () => {
    component.card = makeCard({
      name: 'Delver of Secrets // Insectile Aberration',
      imageUriNormalBack: 'back.jpg',
    });
    component.printings = [makePrinting({ scryfallId: 's1', imageUriNormalBack: 'back.jpg' })];
    component.viewedScryfallId = 's1';
    component.flipped = true;
    expect(component.displayName).toBe('Insectile Aberration');
  });

  // ---- displayOracleText ----------------------------------------

  it('displayOracleText returns full oracle text for single-faced card', () => {
    component.card = makeCard({ oracleText: 'Flying' });
    expect(component.displayOracleText).toBe('Flying');
  });

  it('displayOracleText returns front oracle text for DFC when not flipped', () => {
    component.card = makeCard({
      name: 'Front // Back',
      oracleText: 'Front text\n//\nBack text',
      imageUriNormalBack: 'back.jpg',
    });
    component.printings = [makePrinting({ scryfallId: 's1', imageUriNormalBack: 'back.jpg' })];
    component.viewedScryfallId = 's1';
    component.flipped = false;
    expect(component.displayOracleText).toBe('Front text');
  });

  it('displayOracleText returns back oracle text for DFC when flipped', () => {
    component.card = makeCard({
      name: 'Front // Back',
      oracleText: 'Front text\n//\nBack text',
      imageUriNormalBack: 'back.jpg',
    });
    component.printings = [makePrinting({ scryfallId: 's1', imageUriNormalBack: 'back.jpg' })];
    component.viewedScryfallId = 's1';
    component.flipped = true;
    expect(component.displayOracleText).toBe('Back text');
  });

  // ---- typeLine ----------------------------------------

  it('typeLine returns card type for simple card', () => {
    component.card = makeCard({ cardTypes: [CardType.Instant], subtypes: [], supertypes: [] });
    expect(component.typeLine).toBe('Instant');
  });

  it('typeLine includes em dash and subtypes', () => {
    component.card = makeCard({
      cardTypes: [CardType.Creature],
      subtypes: ['Human', 'Wizard'],
      supertypes: [],
    });
    expect(component.typeLine).toBe('Creature — Human Wizard');
  });

  it('typeLine includes supertype prefix', () => {
    component.card = makeCard({
      cardTypes: [CardType.Land],
      subtypes: ['Forest'],
      supertypes: ['Basic'],
    });
    expect(component.typeLine).toBe('Basic Land — Forest');
  });

  // ---- isLand ----------------------------------------

  it('isLand returns true for Land card', () => {
    component.card = makeCard({ cardTypes: [CardType.Land] });
    expect(component.isLand).toBeTrue();
  });

  it('isLand returns false for Creature card', () => {
    component.card = makeCard({ cardTypes: [CardType.Creature] });
    expect(component.isLand).toBeFalse();
  });

  // ---- hasLegalities ----------------------------------------

  it('hasLegalities returns false when legalities is empty', () => {
    component.card = makeCard({ legalities: {} });
    expect(component.hasLegalities).toBeFalse();
  });

  it('hasLegalities returns true when legalities has entries', () => {
    component.card = makeCard({ legalities: { modern: 'legal', standard: 'not_legal' } });
    expect(component.hasLegalities).toBeTrue();
  });

  // ---- legalFormats ----------------------------------------

  it('shows Lightning Bolt as legal only in the 100-card Arena pool of the two Brawls', () => {
    component.card = makeCard({
      name: 'Lightning Bolt',
      legalities: { standardbrawl: 'not_legal', brawl: 'legal' },
    });
    expect(component.legalFormats).toEqual([
      { label: 'Brawl (Arena, 100 cards)', status: 'legal' },
    ]);
    expect(component.illegalFormats).toContain({ label: 'Brawl', status: 'not_legal' });
  });

  it('shows Brawl from standardbrawl even when the Arena legality is missing', () => {
    component.card = makeCard({ legalities: { standardbrawl: 'legal' } });
    expect(component.legalFormats).toEqual([{ label: 'Brawl', status: 'legal' }]);
    expect(component.illegalFormats).toContain({
      label: 'Brawl (Arena, 100 cards)',
      status: 'not_legal',
    });
  });

  it('legalFormats includes legal formats', () => {
    component.card = makeCard({
      legalities: { modern: 'legal', legacy: 'legal', standard: 'not_legal' },
    });
    const labels = component.legalFormats.map((f) => f.label);
    expect(labels).toContain('Modern');
    expect(labels).toContain('Legacy');
    expect(labels).not.toContain('Standard');
  });

  it('legalFormats includes restricted formats', () => {
    component.card = makeCard({ legalities: { vintage: 'restricted', modern: 'not_legal' } });
    const labels = component.legalFormats.map((f) => f.label);
    expect(labels).toContain('Vintage');
  });

  it('legalFormats excludes not_legal formats', () => {
    component.card = makeCard({ legalities: { standard: 'not_legal', modern: 'legal' } });
    const labels = component.legalFormats.map((f) => f.label);
    expect(labels).not.toContain('Standard');
  });

  // ---- illegalFormats ----------------------------------------

  it('illegalFormats includes not_legal formats', () => {
    component.card = makeCard({ legalities: { standard: 'not_legal', modern: 'legal' } });
    const labels = component.illegalFormats.map((f) => f.label);
    expect(labels).toContain('Standard');
    expect(labels).not.toContain('Modern');
  });

  it('illegalFormats excludes legal and restricted formats', () => {
    component.card = makeCard({
      legalities: { modern: 'legal', vintage: 'restricted', standard: 'not_legal' },
    });
    const labels = component.illegalFormats.map((f) => f.label);
    expect(labels).not.toContain('Modern');
    expect(labels).not.toContain('Vintage');
    expect(labels).toContain('Standard');
  });

  // ---- close ----------------------------------------

  it('close emits the closed event after the exit animation', fakeAsync(() => {
    spyOn(component.closed, 'emit');
    component.close();
    // The emit is deferred until the exit animation finishes, so the parent unmounts only
    // after it plays. It has not fired synchronously...
    expect(component.closed.emit).not.toHaveBeenCalled();
    tick(250); // ...but does once the close duration elapses.
    expect(component.closed.emit).toHaveBeenCalled();
  }));

  // A select menu in the modal (Language of these copies) is the inner layer: Escape closes
  // the menu and returns focus to it, and the modal stays open.
  it('leaves an Escape a select menu used, or heard while one is open, to the menu', fakeAsync(() => {
    spyOn(component.closed, 'emit');
    const escape = (handled: boolean) => {
      const e = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      if (handled) e.preventDefault();
      document.dispatchEvent(e);
      tick(250);
    };
    escape(true);
    expect(component.closed.emit).not.toHaveBeenCalled();
    const open = spyOn(SelectMenuComponent, 'isAnyOpen').and.returnValue(true);
    escape(false);
    expect(component.closed.emit).not.toHaveBeenCalled();
    open.and.returnValue(false);
    escape(false);
    expect(component.closed.emit).toHaveBeenCalledTimes(1);
  }));

  // ---- toggleFlip ----------------------------------------

  it('toggleFlip flips from false to true', () => {
    component.flipped = false;
    spyOn(component.flippedChange, 'emit');
    component.toggleFlip();
    expect(component.flipped).toBeTrue();
    expect(component.flippedChange.emit).toHaveBeenCalledWith(true);
  });

  it('toggleFlip flips from true to false', () => {
    component.flipped = true;
    spyOn(component.flippedChange, 'emit');
    component.toggleFlip();
    expect(component.flipped).toBeFalse();
    expect(component.flippedChange.emit).toHaveBeenCalledWith(false);
  });

  // ---- selectPrinting ----------------------------------------

  it('selectPrinting updates viewedScryfallId and resets flip', () => {
    const printing = makePrinting({ scryfallId: 'neo-123' });
    component.flipped = true;
    spyOn(component.viewedScryfallIdChange, 'emit');
    spyOn(component.flippedChange, 'emit');

    component.selectPrinting(printing);

    expect(component.viewedScryfallId).toBe('neo-123');
    expect(component.viewedScryfallIdChange.emit).toHaveBeenCalledWith('neo-123');
    expect(component.flipped).toBeFalse();
    expect(component.flippedChange.emit).toHaveBeenCalledWith(false);
  });

  // ---- flipToPrintingBack ----------------------------------------

  it('flipToPrintingBack sets flipped=true when switching to a new printing', () => {
    const p1 = makePrinting({ scryfallId: 's1', imageUriNormalBack: 'back.jpg' });
    const p2 = makePrinting({ scryfallId: 's2', imageUriNormalBack: 'back2.jpg' });
    component.printings = [p1, p2];
    component.viewedScryfallId = 's1';
    component.flipped = false;
    spyOn(component.viewedScryfallIdChange, 'emit');
    spyOn(component.flippedChange, 'emit');

    component.flipToPrintingBack(p2);

    expect(component.viewedScryfallId).toBe('s2');
    expect(component.viewedScryfallIdChange.emit).toHaveBeenCalledWith('s2');
    expect(component.flipped).toBeTrue();
    expect(component.flippedChange.emit).toHaveBeenCalledWith(true);
  });

  it('flipToPrintingBack toggles flipped when chip is already the viewed printing (false → true)', () => {
    const p = makePrinting({ scryfallId: 's1', imageUriNormalBack: 'back.jpg' });
    component.printings = [p];
    component.viewedScryfallId = 's1';
    component.flipped = false;
    spyOn(component.viewedScryfallIdChange, 'emit');
    spyOn(component.flippedChange, 'emit');

    component.flipToPrintingBack(p);

    expect(component.flipped).toBeTrue();
    expect(component.flippedChange.emit).toHaveBeenCalledWith(true);
    expect(component.viewedScryfallIdChange.emit).not.toHaveBeenCalled();
  });

  it('flipToPrintingBack toggles flipped when chip is already the viewed printing (true → false)', () => {
    const p = makePrinting({ scryfallId: 's1', imageUriNormalBack: 'back.jpg' });
    component.printings = [p];
    component.viewedScryfallId = 's1';
    component.flipped = true;
    spyOn(component.flippedChange, 'emit');

    component.flipToPrintingBack(p);

    expect(component.flipped).toBeFalse();
    expect(component.flippedChange.emit).toHaveBeenCalledWith(false);
  });

  it('flipToPrintingBack does not change viewedScryfallId when toggling current printing', () => {
    const p = makePrinting({ scryfallId: 's1', imageUriNormalBack: 'back.jpg' });
    component.printings = [p];
    component.viewedScryfallId = 's1';
    component.flipped = true;
    spyOn(component.viewedScryfallIdChange, 'emit');

    component.flipToPrintingBack(p);

    expect(component.viewedScryfallId).toBe('s1');
    expect(component.viewedScryfallIdChange.emit).not.toHaveBeenCalled();
  });

  // ---- prices ----------------------------------------

  const prices = (
    usd: number | null,
    usdFoil: number | null = null,
    tcgplayerId: number | null = null,
  ) => ({
    usd,
    usdFoil,
    usdEtched: null,
    eur: null,
    eurFoil: null,
    tix: null,
    tcgplayerId,
    cardmarketId: null,
    mtgoId: null,
  });

  // ---- price movement since add ----------------------------------

  const owned = (overrides: Partial<CollectionCardDto> = {}): CollectionCardDto => ({
    id: 'entry-1',
    oracleId: 'oracle-1',
    scryfallId: 's1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '2026-01-05T14:30:00Z',
    priceUsdAtAdd: 2,
    cardDetails: null,
    ...overrides,
  });

  function withCurrentUsd(usd: number): void {
    component.printings = [makePrinting({ scryfallId: 's1', prices: prices(usd) })];
    component.viewedScryfallId = 's1';
  }

  const titlePrice = () => {
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('.modal-price')?.textContent.trim();
  };

  it('shows a dash and no delta on selecting an unpriced printing', () => {
    short.set(true);
    component.card = makeCard({ prices: prices(5) });
    component.ownedEntry = owned({ scryfallId: 's2' });
    component.printings = [makePrinting({ scryfallId: 's2', prices: null })];
    expect(titlePrice()).toBe('$5.00');
    component.viewedScryfallId = 's2';
    expect(titlePrice()).toBe('—No price');
    expect(component.priceDelta).toBeNull();
    component.infoTab = 'prices';
    expect(titlePrice()).toBe('—No price');
    const now = fixture.nativeElement.querySelector('.owned-row--missing');
    expect(now.textContent).toContain('Price now');
    expect(now.textContent).toContain('—');
  });

  it('quotes an owned finish, and dashes it rather than borrowing another price', () => {
    short.set(true);
    component.viewedScryfallId = 's1';
    for (const [quantity, quantityFoil, quantityEtched, usdFoil, expected] of [
      [0, 1, 0, 3, 'Foil $3.00'],
      [0, 0, 1, 3, 'Etched $4.00'],
      [0, 1, 1, 0, 'Foil $0.00'],
      [0, 1, 1, null, 'Etched $4.00'],
      [0, 1, 0, null, 'Foil —No price'],
      [1, 1, 1, 3, '$2.00'],
      [0, 0, 0, 3, '$2.00'],
    ] as const) {
      component.ownedEntry = owned({ quantity, quantityFoil, quantityEtched });
      component.card = makeCard({ prices: { ...prices(2, usdFoil), usdEtched: 4 } });
      expect(titlePrice()).withContext(expected).toBe(expected);
    }
    component.ownedEntry = owned({ quantity: 1, quantityFoil: 0 });
    component.card = makeCard({ prices: prices(null, 3) });
    expect(titlePrice()).toBe('—No price');
    component.ownedEntry = null;
    expect(titlePrice()).toBe('Foil $3.00');
  });

  it('keeps deck copies and their acquisition price with their own printing', () => {
    short.set(true);
    component.infoTab = 'prices';
    component.primaryScryfallId = 's1';
    const regular = makePrinting({ scryfallId: 'regular', prices: prices(2) });
    const foil = makePrinting({ scryfallId: 'foil', prices: prices(null, 7) });
    const both = makePrinting({ scryfallId: 's1', prices: prices(2, 7) });
    component.printings = [both, regular, foil];
    for (const [quantity, quantityFoil, other, here, there] of [
      [1, 0, foil, '$2.00', 'Foil $7.00'],
      [0, 1, regular, 'Foil $7.00', '$2.00'],
    ] as const) {
      const row = owned({ quantity, quantityFoil, priceUsdAtAdd: 1, priceUsdFoilAtAdd: 3 });
      component.ownedEntry = row;
      component.countRow = row;
      component.selectPrinting(both);
      expect(titlePrice()).toBe(here);
      expect(component.priceDelta?.diff).toBe(quantity ? 1 : 4);
      component.selectPrinting(other);
      expect(titlePrice()).toBe(there);
      expect(component.priceAtAdd).toBeNull();
      expect(component.priceDelta).toBeNull();
      expect(fixture.nativeElement.querySelector('.modal-owned-box')).toBeNull();
      expect(
        fixture.nativeElement
          .querySelector('.price-row.is-viewed .price-row-usd')
          .textContent.trim(),
      ).toBe(quantity ? '—' : '$2.00');
    }
  });

  it('does not compare two printings even when they have identical prices', () => {
    component.ownedEntry = owned();
    const same = prices(3);
    component.printings = ['s1', 's2'].map((scryfallId) =>
      makePrinting({ scryfallId, prices: same }),
    );
    component.viewedScryfallId = 's1';
    expect(component.priceDelta?.diff).toBe(1);
    component.viewedScryfallId = 's2';
    expect(component.priceDelta).toBeNull();
    component.viewedScryfallId = 's1';
    expect(component.priceDelta?.diff).toBe(1);
  });

  it('opens Prices on the first held finish even when another finish is cheaper or priced', () => {
    component.infoTab = 'prices';
    component.viewedScryfallId = 's1';
    component.card = makeCard({ prices: { ...prices(1), usdEtched: 4 } });
    for (const [quantity, quantityFoil, quantityEtched, label] of [
      [0, 1, 0, 'Foil'],
      [0, 0, 1, 'Etched'],
      [0, 1, 1, 'Foil'],
      [1, 1, 1, 'Regular'],
    ] as const) {
      component.ownedEntry = owned({ quantity, quantityFoil, quantityEtched });
      titlePrice();
      expect(
        fixture.nativeElement
          .querySelector('[aria-label^="Price finish:"]')
          .getAttribute('aria-label'),
      ).toBe('Price finish: ' + label);
    }
  });

  it('uses the first priced finish without copies and keeps an explicit choice only where offered', () => {
    component.ownedEntry = owned({ quantity: 0 });
    const foil = makePrinting({
      scryfallId: 's1',
      finishes: ['foil', 'etched'],
      prices: { ...prices(null, 0), usdEtched: 5 },
    });
    const etched = makePrinting({
      scryfallId: 's2',
      finishes: ['etched'],
      prices: { ...prices(null), usdEtched: 4 },
    });
    const both = makePrinting({
      scryfallId: 's3',
      finishes: ['nonfoil', 'foil'],
      prices: prices(2, 3),
    });
    component.printings = [foil, etched, both];
    component.selectPrinting(foil);
    expect(component.priceFinish).toBe('foil');
    component.selectPrinting(etched);
    expect(component.priceFinish).toBe('etched');
    component.selectPrinting(both);
    expect(component.priceFinish).toBe('nonfoil');
    component.priceFinish = 'foil';
    component.selectPrinting(foil);
    expect(component.priceFinish).toBe('foil');
    component.selectPrinting(both);
    expect(component.priceFinish).toBe('foil');
    component.selectPrinting(etched);
    expect(component.priceFinish).toBe('etched');
  });

  const finishMenu = (): string[] => {
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    const trigger = fixture.nativeElement.querySelector('[aria-label^="Price finish:"]');
    // One finish is plain text, not a menu (MtgEngine#1012).
    if (!trigger)
      return [fixture.nativeElement.querySelector('.owned-row .owned-value').textContent.trim()];
    trigger.click();
    fixture.detectChanges();
    const options = Array.from(document.querySelectorAll('[role="option"]')).map((o) =>
      o.textContent!.trim(),
    );
    trigger.click();
    fixture.detectChanges();
    return options;
  };

  it('offers in the finish menu the finishes of the viewed printing and any held of it', () => {
    component.infoTab = 'prices';
    component.viewedScryfallId = 's1';
    for (const [finishes, quantityFoil, quantityEtched, expected] of [
      [['nonfoil'], 0, 0, ['Regular']],
      [['foil'], 0, 0, ['Foil']],
      [['nonfoil'], 1, 0, ['Regular', 'Foil']],
      [['nonfoil'], 0, 1, ['Regular', 'Etched']],
      [undefined, 0, 0, ['Regular', 'Foil', 'Etched']],
    ] as const) {
      component.printings = [
        makePrinting({ scryfallId: 's1', finishes: finishes && [...finishes] }),
      ];
      component.ownedEntry = owned({ quantity: 0, quantityFoil, quantityEtched });
      expect(finishMenu())
        .withContext(`${finishes} ${quantityFoil}`)
        .toEqual([...expected]);
    }
  });

  it('counts a deck row with no printing for the default printing only', () => {
    component.infoTab = 'prices';
    component.unpinnedIsDefault = true;
    component.card = makeCard({ setCode: 'm3c', collectorNumber: '283', prices: prices(3) });
    component.ownedEntry = owned({ scryfallId: null, priceUsdAtAdd: 1 });
    component.printings = [
      makePrinting({
        scryfallId: 'default',
        setCode: 'm3c',
        collectorNumber: '283',
        prices: prices(3),
      }),
      makePrinting({
        scryfallId: 'number',
        setCode: 'm3c',
        collectorNumber: '1',
        prices: prices(9),
      }),
      makePrinting({
        scryfallId: 'set',
        setCode: 'sld',
        collectorNumber: '283',
        finishes: ['foil'],
        prices: prices(null, 7),
      }),
    ];
    // Before the printings land the card's own prices are the default's.
    component.viewedScryfallId = null;
    expect(component.priceDelta?.diff).toBe(2);
    component.viewedScryfallId = 'default';
    expect(component.priceDelta?.diff).toBe(2);
    for (const other of ['number', 'set', 'not-listed']) {
      component.viewedScryfallId = other;
      expect(component.priceDelta).withContext(other).toBeNull();
      expect(component.priceAtAdd).withContext(other).toBeNull();
    }
    // Priced by its own first finish, not by the finish held of the default printing.
    component.viewedScryfallId = 'set';
    expect(component.priceFinish).toBe('foil');
  });

  it('counts a binder row with no printing for whichever is viewed', () => {
    component.ownedEntry = owned({ scryfallId: null, priceUsdAtAdd: 1 });
    withCurrentUsd(3);
    component.card = makeCard({ setCode: 'm3c', collectorNumber: '283' });
    expect(component.priceDelta?.diff).toBe(2);
  });

  it('centres the reading tab only in its scroller and only on a layout change', fakeAsync(() => {
    component.infoTab = 'rulings';
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    const tab = fixture.nativeElement.querySelector('[role="tab"][aria-selected="true"]');
    const info = fixture.nativeElement.querySelector('.modal-info-col');
    const body = fixture.nativeElement.querySelector('.modal-body');
    const scroll = spyOn(tab, 'scrollIntoView');
    spyOn(tab, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 300, 80, 40));
    for (const el of [info, body]) {
      spyOn(el, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 50, 320, 200));
      Object.defineProperty(el, 'scrollTop', { writable: true, value: 0 });
    }
    function resize(sideways: boolean) {
      component.onWindowResize();
      short.set(sideways);
      info.style.overflowY = sideways ? 'auto' : 'visible';
      body.style.overflowY = sideways ? 'hidden' : 'auto';
      fixture.detectChanges();
      tick(16);
    }
    resize(true);
    expect([info.scrollTop, body.scrollTop]).toEqual([170, 0]);
    resize(true);
    expect(info.scrollTop).toBe(170);
    resize(false);
    expect([info.scrollTop, body.scrollTop]).toEqual([170, 170]);
    expect(scroll).not.toHaveBeenCalled();
  }));

  it('leaves the columns where they are on a layout change while Details is up', fakeAsync(() => {
    fixture.detectChanges();
    const tab = fixture.nativeElement.querySelector('[role="tab"][aria-selected="true"]');
    const info = fixture.nativeElement.querySelector('.modal-info-col');
    spyOn(tab, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 300, 80, 40));
    spyOn(info, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 50, 320, 200));
    Object.defineProperty(info, 'scrollTop', { writable: true, value: 0 });
    component.onWindowResize();
    short.set(true);
    info.style.overflowY = 'auto';
    fixture.detectChanges();
    tick(16);
    expect(info.scrollTop).toBe(0);
  }));

  it('has no prices without a card or a printing', () => {
    component.card = null;
    component.printings = [];
    expect(component.currentPrices).toBeNull();
  });

  it('skips the wrapping title in the sideways tab order only', () => {
    Object.assign(component.breakpoints, { isNavCollapsed: signal(true) });
    short.set(true);
    const title = fixture.nativeElement.querySelector('.modal-drag-name');
    fixture.detectChanges();
    expect(title.tabIndex).toBe(-1);
    touch.set(false);
    fixture.detectChanges();
    expect(title.tabIndex).toBe(0);
  });

  it('shows the viewed price only on a short landscape touch screen, including a zero price', () => {
    withCurrentUsd(1.55);
    expect(titlePrice()).toBeUndefined();
    short.set(true);
    expect(titlePrice()).toBe('$1.55');
    touch.set(false);
    expect(titlePrice()).toBeUndefined();
    touch.set(true);
    withCurrentUsd(0);
    expect(titlePrice()).toBe('$0.00');
    component.printings = [makePrinting({ scryfallId: 's1', prices: prices(null, 4) })];
    expect(titlePrice()).toBe('Foil $4.00');
    component.printings = [
      makePrinting({ scryfallId: 's1', prices: { ...prices(null), usdEtched: 9 } }),
    ];
    expect(titlePrice()).toBe('Etched $9.00');
    component.printings = [makePrinting({ scryfallId: 's1', prices: prices(null) })];
    expect(titlePrice()).toBe('—No price');
  });

  it('priceDelta reports a gain when the price has risen since the card was added', () => {
    component.ownedEntry = owned({ priceUsdAtAdd: 2 });
    withCurrentUsd(3);

    const d = component.priceDelta!;
    expect(d.direction).toBe('up');
    expect(d.diff).toBe(1);
    expect(d.percent).toBe(50);
  });

  it("priceDelta compares today's price for the finish chosen", () => {
    component.ownedEntry = owned({
      priceUsdAtAdd: 1,
      priceUsdFoilAtAdd: 1,
      priceUsdEtchedAtAdd: 1,
    });
    component.printings = [
      makePrinting({
        scryfallId: 's1',
        prices: { ...prices(2, 3), usdEtched: 4 },
      }),
    ];
    component.viewedScryfallId = 's1';
    const nowFor = (finish: 'nonfoil' | 'foil' | 'etched') => {
      component.priceFinish = finish;
      return component.priceDelta?.now;
    };
    expect([nowFor('nonfoil'), nowFor('foil'), nowFor('etched')]).toEqual([2, 3, 4]);
  });

  it('names each price finish by its registry label', () => {
    component.ownedEntry = owned({ priceUsdAtAdd: 1 });
    component.infoTab = 'prices';
    component.viewedScryfallId = 's1';
    const finishName = (finish: 'nonfoil' | 'foil' | 'etched') => {
      component.priceFinish = finish;
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      return fixture.nativeElement
        .querySelector('[aria-label^="Price finish:"]')
        ?.getAttribute('aria-label');
    };
    expect([finishName('nonfoil'), finishName('foil'), finishName('etched')]).toEqual([
      'Price finish: Regular',
      'Price finish: Foil',
      'Price finish: Etched',
    ]);
  });

  // MtgEngine#1012: a choice of one is not a dropdown.
  it('shows the finish of a one-finish printing as plain text', () => {
    component.ownedEntry = owned({ priceUsdAtAdd: 1, quantity: 0, quantityFoil: 1 });
    component.infoTab = 'prices';
    component.printings = [makePrinting({ scryfallId: 's1', finishes: ['foil'] })];
    component.viewedScryfallId = 's1';
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    const box: HTMLElement = fixture.nativeElement.querySelector('.modal-owned-box');
    expect(box.querySelector('[aria-label^="Price finish"]')).toBeNull();
    expect(box.querySelector('.owned-row .owned-value')?.textContent?.trim()).toBe('Foil');
  });

  it('priceDelta reports a loss when the price has fallen', () => {
    component.ownedEntry = owned({ priceUsdAtAdd: 4 });
    withCurrentUsd(3);

    const d = component.priceDelta!;
    expect(d.direction).toBe('down');
    expect(d.diff).toBe(-1);
  });

  it('priceDelta is flat when the price has not moved', () => {
    component.ownedEntry = owned({ priceUsdAtAdd: 3 });
    withCurrentUsd(3);
    expect(component.priceDelta!.direction).toBe('flat');
  });

  it('priceDelta is null without an owned entry or an add-time price', () => {
    withCurrentUsd(3);
    component.ownedEntry = null;
    expect(component.priceDelta).toBeNull();

    component.ownedEntry = owned({ priceUsdAtAdd: null });
    expect(component.priceDelta).toBeNull();
  });

  it('priceDelta omits a percentage when the add-time price was zero', () => {
    component.ownedEntry = owned({ priceUsdAtAdd: 0 });
    withCurrentUsd(3);

    const d = component.priceDelta!;
    expect(d.percent).toBeNull();
    expect(d.direction).toBe('up');
  });

  it('currentPrices returns the viewed printing prices', () => {
    component.card = makeCard({ prices: prices(9.99) });
    component.printings = [makePrinting({ scryfallId: 's1', prices: prices(1.55) })];
    component.viewedScryfallId = 's1';
    expect(component.currentPrices?.usd).toBe(1.55);
  });

  it('currentPrices falls back to the base card when no printing is viewed', () => {
    component.card = makeCard({ prices: prices(9.99) });
    component.printings = [];
    component.viewedScryfallId = null;
    expect(component.currentPrices?.usd).toBe(9.99);
  });

  it('currentPrices is null when neither printing nor card has price data', () => {
    component.card = makeCard();
    component.printings = [makePrinting({ scryfallId: 's1' })];
    component.viewedScryfallId = 's1';
    expect(component.currentPrices).toBeNull();
  });

  it('changing card snaps the info tab back to details', () => {
    component.infoTab = 'prices';
    component.card = makeCard({ oracleId: 'other-oracle' });
    component.ngOnChanges({
      card: {
        currentValue: component.card,
        previousValue: null,
        firstChange: false,
        isFirstChange: () => false,
      },
    });
    expect(component.infoTab).toBe('details');
  });

  // ---- history reload key ------------------------------
  // The History tab is open while the modal's own +/- controls are usable, so this key is
  // the only thing that tells it a change happened.

  it('historyReloadKey changes when the copy count changes', () => {
    component.countRow = { quantity: 2, quantityFoil: 0 };
    const before = component.historyReloadKey;
    component.countRow = { quantity: 3, quantityFoil: 0 };
    expect(component.historyReloadKey).not.toBe(before);
  });

  it('historyReloadKey changes when the foil count changes', () => {
    component.countRow = { quantity: 2, quantityFoil: 0 };
    const before = component.historyReloadKey;
    component.countRow = { quantity: 2, quantityFoil: 1 };
    expect(component.historyReloadKey).not.toBe(before);
  });

  it('historyReloadKey changes when the pinned printing changes', () => {
    component.ownedEntry = { scryfallId: 's1' } as never;
    const before = component.historyReloadKey;
    component.ownedEntry = { scryfallId: 's2' } as never;
    expect(component.historyReloadKey).not.toBe(before);
  });

  it('historyReloadKey is stable while nothing about the card moves', () => {
    component.countRow = { quantity: 2, quantityFoil: 1 };
    // Must be value-equal across reads, or the child would refetch every change detection.
    expect(component.historyReloadKey).toBe(component.historyReloadKey);
  });

  // MtgEngine#490: the art column's in-view report (an IntersectionObserver, the boundary)
  // drives the class the stylesheet shows the compact title bar under.
  it('opens with the art in place: no compact bar before the observer first reports', () => {
    const fresh = TestBed.createComponent(CardModalComponent);
    fresh.componentInstance.card = makeCard();
    fresh.detectChanges();
    expect(fresh.nativeElement.querySelector('.card-modal').classList).not.toContain(
      'is-title-out',
    );
    fresh.destroy();
  });

  // MtgEngine#1013: the bar takes over from the title bar's name, not from the art.
  it('marks the sheet title-out while its title name is out of view, and clears it on return', () => {
    const name = fixture.debugElement.query(By.directive(InViewDirective));
    expect(name.nativeElement.classList).toContain('modal-drag-name');
    const inView = name.injector.get(InViewDirective).inViewChange;
    const sheet: HTMLElement = fixture.nativeElement.querySelector('.card-modal');

    inView.emit(false);
    fixture.detectChanges();
    expect(sheet.classList).toContain('is-title-out');

    inView.emit(true);
    fixture.detectChanges();
    expect(sheet.classList).not.toContain('is-title-out');
  });

  it('hands focus to the title bar when the bar holding it goes away', () => {
    const inView = fixture.debugElement
      .query(By.directive(InViewDirective))
      .injector.get(InViewDirective).inViewChange;
    const root: HTMLElement = fixture.nativeElement;
    document.body.appendChild(root);
    inView.emit(false);
    fixture.detectChanges();
    const barClose = root.ownerDocument.querySelector<HTMLElement>('.modal-compact-close')!;
    barClose.style.cssText = 'visibility: visible; display: block';
    (barClose.closest('.modal-compact') as HTMLElement).style.display = 'block';
    barClose.focus();
    expect(document.activeElement).toBe(barClose);

    inView.emit(true);
    expect(document.activeElement).toBe(root.ownerDocument.querySelector('.modal-close-btn'));
    // Left in the page it would push another spec's scroller out of the window.
    root.remove();
  });

  /** The window in the page with the compact bar drawn, and the title name's in-view output. */
  function drawnBar() {
    const inView = fixture.debugElement
      .query(By.directive(InViewDirective))
      .injector.get(InViewDirective).inViewChange;
    const root: HTMLElement = fixture.nativeElement;
    document.body.appendChild(root);
    fixture.detectChanges();
    const find = (selector: string) => root.ownerDocument.querySelector<HTMLElement>(selector)!;
    find('.modal-compact').style.display = 'block';
    return { inView, root, titleClose: find('.modal-close-btn'), find };
  }

  it('hands focus to the bar, without scrolling, when the title bar holding it leaves', () => {
    const { inView, root, titleClose, find } = drawnBar();
    const barClose = find('.modal-compact-close');
    const focus = spyOn(barClose, 'focus').and.callThrough();
    titleClose.focus();

    inView.emit(false);

    expect(document.activeElement).toBe(barClose);
    expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
    root.remove();
  });

  it('leaves focus where it is when the control holding it does not go away', () => {
    const { inView, root, find } = drawnBar();
    const outside = document.body.appendChild(document.createElement('input'));
    const focus = spyOn(find('.modal-compact-close'), 'focus');
    outside.focus();

    inView.emit(false);

    expect(document.activeElement).toBe(outside);
    expect(focus).not.toHaveBeenCalled();
    outside.remove();
    root.remove();
  });

  it('closes from the compact bar', () => {
    const closed = spyOn(component, 'close');
    (document.querySelector('.modal-compact-close') as HTMLButtonElement).click();
    expect(closed).toHaveBeenCalled();
  });
});

/** MtgEngine#258: the modal a tile opens by keyboard is a named dialog that gives focus back. */
describe('CardModalComponent — dialog semantics', () => {
  const navCollapsed = signal(true);

  function render(card = makeCard({ name: 'Asmoranomardicadaistinaculdacar' })) {
    const cardApi = jasmine.createSpyObj<CardApiService>('CardApiService', [
      'getCardRulings',
      'getPriceHistory',
    ]);
    cardApi.getCardRulings.and.returnValue(of([]));
    cardApi.getPriceHistory.and.returnValue(of([]));
    TestBed.configureTestingModule({
      imports: [CardModalComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CardApiService, useValue: cardApi },
        {
          provide: BreakpointsService,
          useValue: { isNavCollapsed: navCollapsed, isShortLandscape: signal(false) },
        },
      ],
    });
    const fixture = TestBed.createComponent(CardModalComponent);
    fixture.componentInstance.card = card;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const dialog = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '.card-modal',
    )!;
    return { fixture, dialog };
  }

  afterEach(() => {
    navCollapsed.set(true);
    TestBed.resetTestingModule();
  });

  it('is a modal dialog named by the card', () => {
    const { dialog } = render();
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = document.getElementById(dialog.getAttribute('aria-labelledby')!);
    expect(title?.textContent?.trim()).toBe('Asmoranomardicadaistinaculdacar');
  });

  it('gives each open modal its own title id', () => {
    const a = render().dialog.getAttribute('aria-labelledby');
    TestBed.resetTestingModule();
    const b = render().dialog.getAttribute('aria-labelledby');
    expect(a).not.toBe(b);
  });

  it('is not modal when it is shown without its overlay', () => {
    const { fixture, dialog } = render();
    fixture.componentRef.setInput('showOverlay', false);
    fixture.detectChanges();
    expect(dialog.hasAttribute('aria-modal')).toBeFalse();
  });

  // The search panel's floating preview sits beside the results, not over a scrim: Tab
  // has to be able to leave it for the page.
  it('lets Tab leave when it is shown without its overlay, and holds it when modal', () => {
    const { fixture, dialog } = render();
    const tabFromLast = () => {
      const controls = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex="0"]',
        ),
      ).filter((b) => b.getClientRects().length > 0);
      controls[controls.length - 1].focus();
      const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(tab);
      return tab.defaultPrevented;
    };
    expect(tabFromLast()).withContext('modal: Tab wraps to the first control').toBeTrue();

    fixture.componentRef.setInput('showOverlay', false);
    fixture.detectChanges();
    expect(tabFromLast()).withContext('preview: Tab moves on to the page').toBeFalse();
  });

  it('names its icon-only close button', () => {
    const { dialog } = render();
    const close = dialog.querySelector<HTMLButtonElement>('.modal-close-btn')!;
    expect(close.getAttribute('aria-label')).toBe('Close');
    expect(close.type).toBe('button');
    expect(close.querySelector('i')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('takes focus on open and returns it to the control that opened it', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    try {
      const { fixture, dialog } = render();
      expect(dialog.contains(document.activeElement)).withContext('focus moved in').toBeTrue();
      fixture.destroy();
      expect(document.activeElement).withContext('focus came back').toBe(opener);
    } finally {
      opener.remove();
    }
  });

  // A name too long for the full-screen bar pans sideways; a key has to be able to pan it.
  it('makes the panning title a focus stop on a phone, and only there', () => {
    let title = render().dialog.querySelector<HTMLElement>('.modal-drag-name')!;
    expect(title.getAttribute('tabindex')).toBe('0');

    TestBed.resetTestingModule();
    navCollapsed.set(false);
    title = render().dialog.querySelector<HTMLElement>('.modal-drag-name')!;
    expect(title.hasAttribute('tabindex')).withContext('wide: the title ellipsizes').toBeFalse();
  });
});

/**
 * The phone title bar (mtg-client#374): the name, the Added chip and the title actions
 * (Move to… is 95 x 44 on touch) share one bar. At 375 px with a one-character-shorter date
 * the chip fitted on the first row and squeezed the name to 3 px. The name keeps at least
 * 120 px whatever the date's length, Move to… and the close button stay on the first row at its
 * right edge, and nothing runs off the screen. Laid out for a finger, as on a phone.
 */
describe('CardModalComponent title bar on a phone', () => {
  const frames: StyledFrame[] = [];
  afterEach(() => {
    frames.splice(0).forEach((f) => f.frame.remove());
    TestBed.resetTestingModule();
  });

  /** The bar as the component renders it for a copy added at `addedAt` (local time). */
  function barHtml(addedAt: string): string {
    TestBed.configureTestingModule({
      imports: [CardModalComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(CardModalComponent);
    fixture.componentInstance.card = makeCard({ name: 'Lightning Bolt' });
    fixture.componentInstance.ownedEntry = { addedAt } as CollectionCardDto;
    fixture.detectChanges();
    const html = fixture.nativeElement.querySelector('.modal-drag').outerHTML;
    fixture.destroy();
    TestBed.resetTestingModule();
    return html;
  }

  // Shortest and longest the 'MMM d, y · h:mm a' date can print.
  const DATES = [
    { addedAt: '2026-05-01T01:07:00', text: 'May 1, 2026 · 1:07 AM' },
    { addedAt: '2026-12-25T12:59:00', text: 'Dec 25, 2026 · 12:59 PM' },
  ];

  for (const width of [320, 375, 414]) {
    for (const date of DATES) {
      it(`keeps 120 px for the name at ${width} px, added ${date.text}`, async () => {
        const html = barHtml(date.addedAt);
        const f = await styledFrame(width, 667);
        frames.push(f);
        f.doc.body.style.margin = '0';
        const host = mountStyled(f, 'app-card-modal', html, CardModalComponent);
        setPointer(f, 'touch');
        // The host's Move to… button at its touch size.
        const move = f.doc.createElement('button');
        move.style.cssText = 'flex: none; width: 95px; height: 44px';
        const actions = host.querySelector('.modal-title-actions')!;
        actions.insertBefore(move, actions.firstChild);

        const box = (s: string) => host.querySelector(s)!.getBoundingClientRect();
        const name = box('.modal-drag-name');
        const close = box('.modal-close-btn');
        const chip = box('.modal-added-chip');
        expect(host.querySelector('.modal-added-chip')!.textContent).toContain(date.text);
        expect(name.width).withContext('name width').toBeGreaterThanOrEqual(120);
        expect(close.top).withContext('close button on the first row').toBeLessThan(name.bottom);
        expect(move.getBoundingClientRect().top)
          .withContext('Move to… on the first row')
          .toBeLessThan(name.bottom);
        // Inside the bar's own right padding, and not pushed left by a squeezed row. Measured
        // from the bar, not from a padding written here: the old `width - 18` passed only while
        // a test-runner scrollbar took 4 px off the frame (MtgEngine#595).
        const bar = host.querySelector<HTMLElement>('.modal-drag')!;
        const barBox = bar.getBoundingClientRect();
        const inner = barBox.right - parseFloat(f.win.getComputedStyle(bar).paddingRight);
        expect(barBox.right).withContext('bar spans the screen').toBe(width);
        expect(close.right).withContext('close button on screen').toBeLessThanOrEqual(inner);
        expect(close.right)
          .withContext('close button at the right')
          .toBeGreaterThan(inner - 12);
        expect(chip.top).withContext('chip below the name').toBeGreaterThanOrEqual(name.bottom);
        expect(chip.right).withContext('chip').toBeLessThanOrEqual(width);
        expect(f.doc.documentElement.scrollWidth).withContext('page width').toBe(width);
      });
    }
  }
});

/**
 * The information tabs are WAI-ARIA tabs (MtgEngine#415): a screen reader hears which one is
 * selected, the arrow keys move along them, and only the selected one is a Tab stop.
 */
describe('CardModalComponent info tabs', () => {
  const navCollapsed = signal(false);

  function render(
    opts: {
      tabLabel?: string | null;
      rulings?: RulingDto[] | Subject<RulingDto[]>;
      printings?: PrintingDto[];
    } = {},
  ) {
    const cardApi = jasmine.createSpyObj<CardApiService>('CardApiService', [
      'getCardRulings',
      'getPriceHistory',
      'getCardHistory',
    ]);
    cardApi.getCardRulings.and.returnValue(
      opts.rulings instanceof Subject ? opts.rulings : of(opts.rulings ?? []),
    );
    cardApi.getPriceHistory.and.returnValue(of([]));
    cardApi.getCardHistory.and.returnValue(of([]));
    TestBed.configureTestingModule({
      imports: [CardModalComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CardApiService, useValue: cardApi },
        {
          provide: BreakpointsService,
          useValue: { isNavCollapsed: navCollapsed, isShortLandscape: signal(false) },
        },
      ],
    });
    const fixture = TestBed.createComponent(CardModalComponent);
    fixture.componentRef.setInput('card', makeCard({ oracleId: 'oracle-tabs' }));
    fixture.componentRef.setInput(
      'infoTabLabel',
      opts.tabLabel === undefined ? 'Owned details' : opts.tabLabel,
    );
    fixture.componentRef.setInput('printings', opts.printings ?? []);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const tabs = () => Array.from(root.querySelectorAll<HTMLElement>('[role="tab"]'));
    return { fixture, root, tabs };
  }

  afterEach(() => {
    navCollapsed.set(false);
    TestBed.resetTestingModule();
  });

  it('is a tablist whose selected tab alone is a Tab stop and names the panel', () => {
    const { root, tabs } = render();
    const list = root.querySelector('.modal-info-tabs')!;
    expect(list.getAttribute('role')).toBe('tablist');
    expect(list.getAttribute('aria-label')).toBe('Card information');
    expect(tabs().map((t) => t.textContent!.trim())).toEqual([
      'Details',
      'Rulings',
      'Prices',
      'History',
      'Owned details',
    ]);
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1', '-1']);
    const panel = root.querySelector('[role="tabpanel"]')!;
    expect(tabs().every((t) => t.getAttribute('aria-controls') === panel.id)).toBeTrue();
    expect(panel.id).toMatch(/^card-modal-title-\d+-panel$/);
    expect(document.getElementById(panel.getAttribute('aria-labelledby')!)).toBe(tabs()[0]);
    // The panel holds what the selected tab shows.
    expect(panel.querySelector('.modal-legalities, .modal-type-line, app-card-community'))
      .withContext('details content inside the panel')
      .not.toBeNull();
  });

  it('gives each open modal its own tab and panel ids', () => {
    const a = render().tabs()[1].id;
    TestBed.resetTestingModule();
    const b = render().tabs()[1].id;
    expect(a).toMatch(/^card-modal-title-\d+-tab-rulings$/);
    expect(a).not.toBe(b);
  });

  it('moves and selects with the arrow keys, Home and End, wrapping at the ends', () => {
    const { fixture, root, tabs } = render();
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(event);
      fixture.detectChanges();
      return event.defaultPrevented;
    };
    const state = () => ({
      focused: document.activeElement!.textContent!.trim(),
      selected: tabs()
        .filter((t) => t.getAttribute('aria-selected') === 'true')
        .map((t) => t.textContent!.trim()),
      stops: tabs()
        .filter((t) => t.getAttribute('tabindex') === '0')
        .map((t) => t.textContent!.trim()),
      panelFor: document
        .getElementById(root.querySelector('[role="tabpanel"]')!.getAttribute('aria-labelledby')!)!
        .textContent!.trim(),
    });
    const at = (name: string) => ({
      focused: name,
      selected: [name],
      stops: [name],
      panelFor: name,
    });

    tabs()[0].focus();
    expect(press('ArrowRight')).toBeTrue();
    expect(state()).toEqual(at('Rulings'));
    press('End');
    expect(state()).toEqual(at('Owned details'));
    expect(root.querySelector('.modal-info-tab-body')!.classList).not.toContain('is-hidden');
    press('ArrowRight');
    expect(state()).withContext('wraps to the first').toEqual(at('Details'));
    press('ArrowLeft');
    expect(state()).withContext('wraps to the last').toEqual(at('Owned details'));
    press('Home');
    expect(state()).toEqual(at('Details'));
    expect(press('a')).withContext('other keys pass through').toBeFalse();
  });

  it('counts the rulings in the Rulings tab and has no host tab without a label', () => {
    const ruling = { source: 'wotc', publishedAt: '2020-01-01', comment: 'x' } as RulingDto;
    const { tabs } = render({ tabLabel: null, rulings: [ruling, ruling] });
    expect(tabs().map((t) => t.textContent!.trim())).toEqual([
      'Details',
      'Rulings (2)',
      'Prices',
      'History',
    ]);
  });

  it('relabels the strip when the rulings land and when the host adds or drops its tab', () => {
    const late = new Subject<RulingDto[]>();
    const { fixture, tabs } = render({ tabLabel: null, rulings: late });
    const labels = () => tabs().map((t) => t.textContent!.trim());
    expect(labels()).toEqual(['Details', 'Rulings', 'Prices', 'History']);

    late.next([{ source: 'wotc', publishedAt: '2020-01-01', comment: 'x' }]);
    fixture.detectChanges();
    expect(labels()).toEqual(['Details', 'Rulings (1)', 'Prices', 'History']);

    fixture.componentRef.setInput('infoTabLabel', 'Owned details');
    fixture.detectChanges();
    expect(labels()).toEqual(['Details', 'Rulings (1)', 'Prices', 'History', 'Owned details']);

    fixture.componentRef.setInput('infoTabLabel', null);
    fixture.detectChanges();
    expect(labels()).toEqual(['Details', 'Rulings (1)', 'Prices', 'History']);
  });

  it('selects Details when the host drops the tab that was selected, so the strip keeps a Tab stop', () => {
    const { fixture, root, tabs } = render();
    tabs()[4].click();
    fixture.detectChanges();
    // Removing the last copy drops the host's tab while it is the one showing.
    fixture.componentRef.setInput('infoTabLabel', null);
    fixture.detectChanges();
    expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1']);
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    const panel = root.querySelector('[role="tabpanel"]')!;
    expect(document.getElementById(panel.getAttribute('aria-labelledby')!)).toBe(tabs()[0]);
  });

  it('keeps the selected card tab when the host drops its own tab', () => {
    const { fixture, tabs } = render();
    tabs()[2].click();
    fixture.detectChanges();
    fixture.componentRef.setInput('infoTabLabel', null);
    fixture.detectChanges();
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual([
      'false',
      'false',
      'true',
      'false',
    ]);
  });

  it('opens each tab’s own panel', () => {
    const { fixture, root, tabs } = render();
    const shows = (i: number, selector: string) => {
      tabs()[i].click();
      fixture.detectChanges();
      expect(tabs()[i].id).toMatch(
        new RegExp(`-tab-${['details', 'rulings', 'prices', 'history', 'extra'][i]}$`),
      );
      return root.querySelector(`[role="tabpanel"] ${selector}`);
    };
    expect(shows(2, 'app-card-prices-panel')).withContext('Prices').not.toBeNull();
    expect(shows(3, 'app-card-history-panel')).withContext('History').not.toBeNull();
    expect(shows(3, 'app-card-prices-panel')).withContext('History hides Prices').toBeNull();
    expect(shows(1, '.modal-rulings')).withContext('Rulings').not.toBeNull();
  });

  it('a click selects the tab and makes it the Tab stop', () => {
    const { fixture, tabs } = render();
    tabs()[2].click();
    fixture.detectChanges();
    expect(tabs()[2].getAttribute('aria-selected')).toBe('true');
    expect(tabs()[2].getAttribute('tabindex')).toBe('0');
    expect(tabs()[0].getAttribute('aria-selected')).toBe('false');
    expect(tabs()[0].getAttribute('tabindex')).toBe('-1');
  });

  // MtgEngine#417: on the full-screen sheet the printings scroll with the selected panel
  // instead of holding a fixed block under it. #462: the window does the same at the foot of
  // its information column, so a lone printing does not take a third of it.
  it('puts the printings in the sheet scroll below $bp-nav and the info column above it', () => {
    navCollapsed.set(true);
    let section = render().root.querySelector('.modal-printings-section')!;
    expect(section.parentElement!.classList).toContain('modal-body');
    expect(section.previousElementSibling!.classList).toContain('modal-info-col');

    TestBed.resetTestingModule();
    navCollapsed.set(false);
    section = render().root.querySelector('.modal-printings-section')!;
    expect(section.parentElement!.classList).toContain('modal-info-col');
    expect(section.previousElementSibling!.classList).toContain('modal-info-panel');
    expect(document.querySelectorAll('.modal-printings-section').length)
      .withContext('one carousel at a time')
      .toBe(1);
  });
});

/**
 * The tab strip as it lays out (MtgEngine#415): the control label type in sentence case, and
 * a tab that wraps onto a row by itself keeps its own width instead of stretching across it.
 */
describe('CardModalComponent info tab layout', () => {
  const frames: StyledFrame[] = [];
  afterEach(() => {
    frames.splice(0).forEach((f) => f.frame.remove());
    TestBed.resetTestingModule();
  });

  function stripHtml(): string {
    TestBed.configureTestingModule({
      imports: [CardModalComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(CardModalComponent);
    fixture.componentInstance.card = makeCard();
    fixture.componentInstance.infoTabLabel = 'Owned details';
    fixture.detectChanges();
    const html = fixture.nativeElement.querySelector('.modal-info-tabs').outerHTML;
    fixture.destroy();
    return html;
  }

  const CASES = [
    { width: 320, pointer: 'touch' as const, label: 14 },
    { width: 375, pointer: 'touch' as const, label: 14 },
    { width: 1280, pointer: 'mouse' as const, label: 13 },
  ];
  for (const c of CASES) {
    for (const scale of [1, 2]) {
      it(`sets ${c.label} px sentence-case labels at their own width at ${c.width} px, text ${scale}x`, async () => {
        const html = stripHtml();
        const f = await styledFrame(c.width, 800);
        frames.push(f);
        f.doc.body.style.margin = '0';
        f.doc.documentElement.style.setProperty('--text-scale', String(scale));
        // The info column's width at this size: the sheet less its 22 px padding each side.
        const column = f.doc.createElement('div');
        column.style.width = `${Math.min(c.width, 560) - 44}px`;
        f.doc.body.appendChild(column);
        const host = mountStyled(f, 'app-card-modal', html, CardModalComponent);
        column.appendChild(host);
        setPointer(f, c.pointer);

        const tabs = Array.from(host.querySelectorAll<HTMLElement>('.modal-info-tab'));
        expect(tabs.length).toBe(5);
        for (const tab of tabs) {
          const name = tab.textContent!.trim();
          const style = f.win.getComputedStyle(tab);
          expect(style.textTransform).withContext(name).toBe('none');
          expect(style.letterSpacing).withContext(name).toBe('normal');
          expect(style.fontWeight).withContext(name).toBe('600');
          expect(parseFloat(style.fontSize))
            .withContext(name + ' label size')
            .toBeCloseTo(c.label * scale, 1);
          expect(tab.getBoundingClientRect().height)
            .withContext(name + ' height')
            .toBeGreaterThanOrEqual(c.pointer === 'touch' ? 44 : 36);
          const range = f.doc.createRange();
          range.selectNodeContents(tab);
          const own =
            range.getBoundingClientRect().width +
            parseFloat(style.paddingLeft) +
            parseFloat(style.paddingRight);
          expect(tab.getBoundingClientRect().width)
            .withContext(name + ' keeps its own width')
            .toBeLessThanOrEqual(own + 1);
          expect(parseFloat(style.paddingLeft))
            .withContext(name + ' padding')
            .toBe(12);
        }
      });
    }
  }
});
