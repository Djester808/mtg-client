import { TestBed } from '@angular/core/testing';
import { CardTileComponent } from './card-tile.component';
import { TileArtComponent } from '../tile-art/tile-art.component';
import { CollectionCardDto, CardType } from '../../models/card.models';

function card(details: Record<string, unknown> | null = {}): CollectionCardDto {
  return {
    id: 'r1',
    oracleId: 'o1',
    scryfallId: 's1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '',
    cardDetails:
      details === null
        ? null
        : ({ name: 'Card', cardTypes: [], subtypes: [], supertypes: [], ...details } as never),
  } as CollectionCardDto;
}

/** No TestBed: what the tile owns beyond markup is the type line and the flip guard. */
describe('CardTileComponent', () => {
  let c: CardTileComponent;
  beforeEach(() => (c = new CardTileComponent()));

  it('builds the overlay type line from the card', () => {
    c.card = card({ cardTypes: [CardType.Creature], subtypes: ['Wolf'] });
    expect(c.typeLine).toContain('Creature');
    expect(c.typeLine).toContain('Wolf');
  });

  it('reads as empty for a card whose details have not loaded', () => {
    c.card = card(null);
    expect(c.typeLine).toBe('');
  });

  it('memoizes the type line on card identity — the overlay binds it every pass', () => {
    c.card = card({ cardTypes: [CardType.Instant] });
    const first = c.typeLine;
    expect(c.typeLine).toBe(first);

    c.card = card({ cardTypes: [CardType.Land] });
    expect(c.typeLine).not.toBe(first);
  });

  it('flipping does not reach the tile underneath, which would open the modal', () => {
    c.card = card();
    let stopped = false;
    const seen: MouseEvent[] = [];
    c.flip.subscribe((e) => seen.push(e));
    const e = {
      stopPropagation: () => {
        stopped = true;
      },
    } as unknown as MouseEvent;

    c.onFlip(e);
    expect(stopped).toBeTrue();
    expect(seen).toEqual([e]);
  });
});

/** Rendered: the tile's keyboard stop is markup, and where it sits is the point. */
describe('CardTileComponent — keyboard open', () => {
  function render(c: CollectionCardDto, hasBack = false) {
    TestBed.configureTestingModule({ imports: [CardTileComponent] });
    const fixture = TestBed.createComponent(CardTileComponent);
    fixture.componentRef.setInput('card', c);
    fixture.componentRef.setInput('hasBack', hasBack);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, open: el.querySelector<HTMLButtonElement>('button.card-open') };
  }

  it('identifies missing or failed art and retries when the face changes', () => {
    const { fixture, el, open } = render(card({ name: 'Delver of Secrets' }), true);
    const label = () => el.querySelector('.ct-placeholder')?.textContent;
    const image = () => el.querySelector<HTMLImageElement>('.ct-art img');
    const art = el.querySelector('app-tile-art')!;
    expect(art.getAttribute('aria-hidden')).toBe('true');
    expect(art.classList.contains('no-cover')).toBeTrue();
    expect(label()).toContain('Delver of Secrets');
    fixture.componentRef.setInput('image', '/front.jpg');
    fixture.detectChanges();
    expect(image()?.getAttribute('src')).toBe('/front.jpg');
    expect(art.classList.contains('no-cover')).toBeFalse();
    expect(label()).toBeUndefined();
    image()?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(label()).toContain("Picture didn't load");
    // The picture is hidden from screen readers, so the tile says it outside the picture too.
    expect(el.querySelector('.ct-art > .sr-only')?.textContent).toBe("Picture didn't load");
    expect(art.classList.contains('no-cover')).toBeTrue();
    expect(label()).toContain('Delver of Secrets');
    expect(image()).toBeNull();
    expect(open?.getAttribute('aria-label')).toBe('Delver of Secrets');

    fixture.componentRef.setInput('image', '/back.jpg');
    fixture.detectChanges();
    expect(image()?.getAttribute('src')).toBe('/back.jpg');
    expect(label()).toBeUndefined();
    fixture.componentRef.setInput('image', null);
    fixture.detectChanges();
    expect(image()).toBeNull();
    expect(label()).toContain('Delver of Secrets');
  });

  it('words a failed picture the way the Build screen does, from the top left', () => {
    const { fixture, el } = render(card({ name: 'Sol Ring' }));
    const build = TestBed.createComponent(TileArtComponent);
    build.componentRef.setInput('name', 'Sol Ring');
    document.body.append(el, build.nativeElement);
    const fail = (host: HTMLElement) => {
      host.querySelector('img')!.dispatchEvent(new Event('error'));
      fixture.detectChanges();
      build.detectChanges();
    };
    fixture.componentRef.setInput('image', '/gone.jpg');
    build.componentRef.setInput('src', '/gone.jpg');
    fixture.detectChanges();
    build.detectChanges();
    fail(el);
    fail(build.nativeElement);

    const look = (node: Element) => {
      const s = getComputedStyle(node);
      return [s.textAlign, s.fontSize, s.fontWeight, s.color, s.lineHeight];
    };
    const [name, note] = Array.from(el.querySelectorAll('.ct-placeholder > span'));
    const message = build.nativeElement.querySelector('.message');
    // The name keeps the 13 px a binder tile gave it: larger, a long word breaks in two.
    const [align, , weight, color] = look(message.querySelector('b'));
    expect(look(name)).toEqual([align, '13px', weight, color, '17.55px']);
    expect(look(note)).toEqual(look(message.querySelector('span')));
    // It starts at the leading edge, not centred in the tile.
    const range = document.createRange();
    range.selectNodeContents(note);
    const from = range.getBoundingClientRect().left - el.getBoundingClientRect().left;
    expect(Math.round(from)).toBe(5);
    expect(name.getBoundingClientRect().top - el.getBoundingClientRect().top).toBeLessThan(30);
    el.remove();
    build.nativeElement.remove();
  });

  it('gives the art one button named by the card, with nothing inside it', () => {
    const { el, open } = render(card({ name: 'Asmoranomardicadaistinaculdacar' }));
    expect(open).withContext('a keyboard stop on the art').not.toBeNull();
    expect(open!.parentElement).toBe(el.querySelector<HTMLElement>('.ct-art'));
    expect(open!.getAttribute('aria-label')).toBe('Asmoranomardicadaistinaculdacar');
    expect(open!.children.length).toBe(0);
  });

  it('falls back to the oracle id for a card whose details have not loaded', () => {
    const { open } = render(card(null));
    expect(open!.getAttribute('aria-label')).toBe('o1');
  });

  it('emits details on a key, and the art does not hear it', () => {
    const { fixture, open } = render(card());
    const details = jasmine.createSpy('details');
    const artClick = jasmine.createSpy('artClick');
    fixture.componentInstance.details.subscribe(details);
    fixture.componentInstance.artClick.subscribe(artClick);

    open!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    expect(details).toHaveBeenCalledTimes(1);
    expect(artClick).not.toHaveBeenCalled();

    open!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(details).withContext('a mouse click is the art’s').toHaveBeenCalledTimes(1);
    expect(artClick).toHaveBeenCalledTimes(1);
  });

  // The flip button is its own stop, after the card in Tab order, and sits above the
  // stretched open button so a click on it still flips.
  it('keeps the flip button a separate stop after it', () => {
    const { el, open } = render(card(), true);
    const flip = el.querySelector<HTMLButtonElement>('.ct-flip')!;
    expect(open!.compareDocumentPosition(flip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(open!.contains(flip)).toBeFalse();
  });

  // Grids style a two-faced tile by this class instead of `:has(.ct-flip)` (MtgEngine#552).
  it('marks its host has-back exactly when it draws a flip button', () => {
    const { fixture, el } = render(card(), true);
    expect(el.classList).toContain('has-back');
    fixture.componentRef.setInput('hasBack', false);
    fixture.detectChanges();
    expect(el.classList).not.toContain('has-back');
    expect(el.querySelector('.ct-flip')).toBeNull();
  });
});
