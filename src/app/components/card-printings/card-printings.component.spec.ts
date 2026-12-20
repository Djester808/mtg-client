import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { PrintingDto } from '../../models/card.models';
import { CollectionOwnershipService } from '../../services/collection-ownership.service';
import { CardPrintingsComponent } from './card-printings.component';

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

const many = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    makePrinting({ scryfallId: `s${i}`, collectorNumber: String(i) }),
  );

/** Two frames: the ResizeObserver reports, and the page it sized is drawn. */
const frames = () =>
  new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

describe('CardPrintingsComponent', () => {
  let fixture: ComponentFixture<CardPrintingsComponent>;
  let component: CardPrintingsComponent;
  let owned: Set<string>;
  const root = () => fixture.nativeElement as HTMLElement;
  const chips = () => Array.from(root().querySelectorAll<HTMLButtonElement>('.chip-select'));
  const arrows = () => Array.from(root().querySelectorAll<HTMLButtonElement>('.carousel-btn'));
  const pageLabel = () => root().querySelector('.carousel-page-label')?.textContent?.trim();

  /** Renders the strip `width` px wide with these printings, and lets it size its page. */
  async function show(printings: PrintingDto[], width = 640, viewed: string | null = 's0') {
    root().style.width = `${width}px`;
    fixture.componentRef.setInput('printings', printings);
    fixture.componentRef.setInput('oracleId', 'card');
    fixture.componentRef.setInput('viewedScryfallId', viewed);
    fixture.detectChanges();
    await frames();
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CardPrintingsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    owned = new Set();
    spyOn(TestBed.inject(CollectionOwnershipService), 'count').and.callFake((_, id) =>
      owned.has(id!) ? { normal: 0, foil: 0, etched: 1 } : null,
    );
    fixture = TestBed.createComponent(CardPrintingsComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  it('shows as many printings as the row fits: five wide, two on a 320 px phone', async () => {
    await show(many(12), 640);
    expect(chips().length).toBe(5);
    expect(pageLabel()).toBe('1–5 of 12');
    root().style.width = '320px';
    await frames();
    fixture.detectChanges();
    expect(chips().length).toBe(2);
    expect(pageLabel()).toBe('1–2 of 12');
    const row = root().querySelector('ul')!.getBoundingClientRect();
    for (const chip of Array.from(root().querySelectorAll('.modal-printing-chip'))) {
      const box = chip.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(row.left);
      expect(box.right).toBeLessThanOrEqual(row.right);
    }
  });

  it("fits the row's content box: a row one pixel short of three chips plus its padding shows two", async () => {
    await show(many(12), 640);
    const ul = root().querySelector('ul')!;
    const style = getComputedStyle(ul);
    const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    expect(pad).toBeGreaterThan(0);
    const chip = root().querySelector('.modal-printing-chip')!.getBoundingClientRect().width;
    const three = 3 * chip + 2 * parseFloat(style.columnGap);
    // The host is wider than the row by whatever surrounds it; set the row's own width.
    const extra = root().getBoundingClientRect().width - ul.clientWidth;
    root().style.width = `${three + pad + extra}px`;
    await frames();
    fixture.detectChanges();
    expect(chips().length).toBe(3);
    root().style.width = `${three + pad + extra - 1}px`;
    await frames();
    fixture.detectChanges();
    expect(chips().length).toBe(2);
  });

  it('keeps the page size when the next page holds only narrower chips', async () => {
    // Page one carries a long code that widens its chips; the rest are short.
    const printings = many(12).map((p, i) =>
      i < 2 ? { ...p, setCode: 'plistxxxx' } : { ...p, setCode: 'x' },
    );
    await show(printings, 640);
    root().style.setProperty('--text-scale', '2.5');
    await frames();
    fixture.detectChanges();
    const wide = chips().length;
    const width = () => root().querySelector('.modal-printing-chip')!.getBoundingClientRect().width;
    const wideChip = width();
    arrows()[1].click();
    fixture.detectChanges();
    await frames();
    fixture.detectChanges();
    // The premise: this page's chips, counted alone, would fit more to the row.
    const row = root().querySelector('ul')!.clientWidth;
    expect(Math.floor(row / (width() + 8))).toBeGreaterThan(Math.floor(row / (wideChip + 8)));
    expect(chips().length).toBe(wide);
    expect(pageLabel()).toBe(`${wide + 1}–${2 * wide} of 12`);
  });

  it('fits fewer on a page whose set codes are wider, with no chip past the edge', async () => {
    const printings = many(12).map((p, i) => (i >= 3 ? { ...p, setCode: 'plistxx' } : p));
    await show(printings, 414);
    root().style.setProperty('--text-scale', '2.5');
    await frames();
    fixture.detectChanges();
    const narrow = chips().length;
    arrows()[1].click();
    fixture.detectChanges();
    expect(chips().length).toBeLessThan(narrow);
    const row = root().querySelector('ul')!.getBoundingClientRect();
    for (const chip of Array.from(root().querySelectorAll('.modal-printing-chip')))
      expect(chip.getBoundingClientRect().right).toBeLessThanOrEqual(row.right);
  });

  it('shows loading and no chips before the printings arrive', () => {
    fixture.detectChanges();
    expect(root().querySelector('.modal-printings-loading')?.textContent?.trim()).toBe('loading…');
    expect(chips().length).toBe(0);
  });

  it('stops measuring when the strip is destroyed', async () => {
    const disconnect = spyOn(ResizeObserver.prototype, 'disconnect').and.callThrough();
    await show(many(12), 640);
    fixture.destroy();
    expect(disconnect).toHaveBeenCalled();
  });

  it('draws one page from one slice until the printings, the start or the page size change', async () => {
    const printings = many(12);
    await show(printings, 640);
    const first = component.slice;
    expect(component.slice).toBe(first);
    expect(first.map((p) => p.scryfallId)).toEqual(['s0', 's1', 's2', 's3', 's4']);
    arrows()[1].click();
    expect(component.slice.map((p) => p.scryfallId)).toEqual(['s5', 's6', 's7', 's8', 's9']);
    const other = many(12).map((p) => ({ ...p, scryfallId: 'x' + p.scryfallId }));
    fixture.componentRef.setInput('printings', other);
    expect(component.slice[0].scryfallId).toBe('xs5');
    component.perPage = 2;
    expect(component.slice.map((p) => p.scryfallId)).toEqual(['xs5', 'xs6']);
  });

  it('fits fewer, wider chips at large text, and as many as before back at normal text', async () => {
    await show(
      many(12).map((p) => ({ ...p, setCode: 'plist' })),
      414,
    );
    const atOne = chips().length;
    expect(atOne).toBe(3);
    root().style.setProperty('--text-scale', '3');
    await frames();
    fixture.detectChanges();
    expect(chips().length).toBeLessThan(atOne);
    root().style.setProperty('--text-scale', '1');
    await frames();
    fixture.detectChanges();
    expect(chips().length).toBe(atOne);
  });

  it('pulls the page back when fewer fit at the end of the list', async () => {
    await show(many(12), 640);
    arrows()[1].click();
    arrows()[1].click();
    fixture.detectChanges();
    expect(pageLabel()).toBe('8–12 of 12');
    root().style.width = '320px';
    await frames();
    fixture.detectChanges();
    expect(pageLabel()).toBe('8–9 of 12');
  });

  it('has no arrows while every printing fits on one page', async () => {
    await show(many(5), 640);
    expect(arrows().length).toBe(0);
    expect(chips().length).toBe(5);
  });

  it('names the arrows, keeps a spent one focusable and says why it does nothing', async () => {
    await show(many(12), 640);
    const state = () => arrows().map((b) => [b.getAttribute('aria-disabled'), b.title]);
    expect(arrows().map((b) => [b.getAttribute('aria-label'), b.disabled])).toEqual([
      ['Previous printings', false],
      ['Next printings', false],
    ]);
    expect(state()).toEqual([
      ['true', 'Showing the first printings'],
      [null, 'Next printings'],
    ]);
    arrows()[1].click();
    fixture.detectChanges();
    expect(pageLabel()).toBe('6–10 of 12');
    expect(state()).toEqual([
      [null, 'Previous printings'],
      [null, 'Next printings'],
    ]);
    arrows()[1].click();
    fixture.detectChanges();
    expect(pageLabel()).toBe('8–12 of 12');
    expect(state()).toEqual([
      [null, 'Previous printings'],
      ['true', 'Showing the last printings'],
    ]);
    arrows()[1].click();
    fixture.detectChanges();
    expect(pageLabel()).withContext('a spent arrow does nothing').toBe('8–12 of 12');
    arrows()[0].click();
    fixture.detectChanges();
    expect(pageLabel()).toBe('3–7 of 12');
    arrows()[0].click();
    arrows()[0].click();
    fixture.detectChanges();
    expect(pageLabel()).toBe('1–5 of 12');
  });

  it('makes each printing a button named by what it shows, the viewed one current', async () => {
    owned.add('s1');
    await show(many(3), 640, 's2');
    expect(
      chips().map((c) => [c.type, c.getAttribute('aria-label'), c.getAttribute('aria-current')]),
    ).toEqual([
      ['button', 'M21 #0, Core Set 2021', null],
      ['button', 'M21 #1, Core Set 2021, owned', null],
      ['button', 'M21 #2, Core Set 2021', 'true'],
    ]);
    expect(root().querySelector('ul')!.getAttribute('role')).toBe('list');
    expect(root().querySelector('ul')!.getAttribute('aria-label')).toBe('Printings');
  });

  it('views a printing when its chip is pressed', async () => {
    const printings = many(3);
    await show(printings, 640);
    const picked: PrintingDto[] = [];
    component.printingSelect.subscribe((p) => picked.push(p));
    chips()[1].click();
    expect(picked).toEqual([printings[1]]);
  });

  it('badges owned printings, the opened entry in the accent and the others apart', async () => {
    owned.add('s0').add('s1');
    fixture.componentRef.setInput('primaryScryfallId', 's0');
    await show(many(3), 640);
    const items = Array.from(root().querySelectorAll('.modal-printing-chip'));
    expect(
      items.map((li) => [
        li.classList.contains('is-owned'),
        li.classList.contains('is-also-owned'),
        !!li.querySelector('.chip-owned-banner'),
      ]),
    ).toEqual([
      [true, false, true],
      [false, true, true],
      [false, false, false],
    ]);
  });

  it('flips a double-faced printing from its own button, beside the chip and not in it', async () => {
    const dfc = makePrinting({ scryfallId: 's0', imageUriNormalBack: 'back.jpg' });
    await show([dfc, makePrinting({ scryfallId: 's1' })], 640);
    const flips: PrintingDto[] = [];
    const picks: PrintingDto[] = [];
    component.printingFlip.subscribe((x) => flips.push(x));
    component.printingSelect.subscribe((x) => picks.push(x));
    const flip = root().querySelectorAll<HTMLButtonElement>('.chip-dfc-badge');
    expect(flip.length).withContext('only the double-faced printing').toBe(1);
    expect(flip[0].type).toBe('button');
    expect(flip[0].getAttribute('aria-label')).toBe('Flip M21 #123');
    expect(flip[0].getAttribute('aria-pressed')).toBe('false');
    expect(flip[0].parentElement!.closest('button')).toBeNull();
    flip[0].click();
    expect(flips).toEqual([dfc]);
    expect(picks).toEqual([]);
    fixture.componentRef.setInput('flipped', true);
    fixture.detectChanges();
    expect(flip[0].getAttribute('aria-pressed')).toBe('true');
    expect(chips()[0].querySelector('.chip-thumb')!.getAttribute('style')).toContain('back.jpg');
  });

  it('starts again at the first page for another card, and not for the same one', async () => {
    await show(many(12), 640);
    component.next();
    fixture.componentRef.setInput('viewedScryfallId', 's6');
    fixture.detectChanges();
    expect(component.start).toBe(5);
    fixture.componentRef.setInput('oracleId', 'other');
    fixture.detectChanges();
    expect(component.start).toBe(0);
  });

  it('recognizes etched-only ownership of a printing', () => {
    owned.add('etched-printing');
    expect(component.ownsPrinting('etched-printing')).toBeTrue();
    expect(component.ownsPrinting('another')).toBeFalse();
  });

  it('counts any finish as owning a printing: one foil alone is enough', () => {
    (TestBed.inject(CollectionOwnershipService).count as jasmine.Spy).and.returnValue({
      normal: 0,
      foil: 1,
      etched: 0,
    });
    expect(component.ownsPrinting('foil-printing')).toBeTrue();
  });

  it('does not count a row whose every finish is at zero as owned', () => {
    (TestBed.inject(CollectionOwnershipService).count as jasmine.Spy).and.returnValue({
      normal: 0,
      foil: 0,
      etched: 0,
    });
    expect(component.ownsPrinting('emptied')).toBeFalse();
  });

  it("asks about the card's own oracle id, or none before the card is known", () => {
    const count = TestBed.inject(CollectionOwnershipService).count as jasmine.Spy;
    component.oracleId = 'oracle-1';
    component.ownsPrinting('p1');
    expect(count).toHaveBeenCalledWith('oracle-1', 'p1');
    component.oracleId = null;
    component.ownsPrinting('p2');
    expect(count).toHaveBeenCalledWith('', 'p2');
  });
});
