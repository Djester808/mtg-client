import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, flush, TestBed, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { EffectsRunner, provideEffects } from '@ngrx/effects';
import { provideStore } from '@ngrx/store';
import { DeckEffects } from '../../store/deck/deck.effects';
import { deckReducer } from '../../store/deck/deck.reducer';
import { makeCard } from '../../testing/test-factories';
import { styledFrame } from '../../testing/styled-frame';
import { DeckListComponent } from './deck-list.component';

const auto = 'https://cards.scryfall.io/art_crop/front/a/b/auto.jpg';
const chosen = 'https://cards.scryfall.io/art_crop/front/c/d/chosen.jpg';
const deck = {
  id: 'a',
  name: 'Burn',
  coverUri: null,
  format: 'modern',
  commanderOracleId: null,
  cardCount: 60,
  isPublished: false,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-02',
  folderId: null,
};
const row = { ...deck, autoCoverUri: auto };
const detail = { ...deck, cards: [], notes: null, tags: [] };

function openList(rows: unknown[]) {
  localStorage.setItem('deck-sort', 'manual');
  localStorage.removeItem('deck-folder');
  TestBed.configureTestingModule({
    imports: [DeckListComponent],
    providers: [
      provideStore({ deck: deckReducer }),
      provideEffects(DeckEffects),
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
    ],
  });
  const fixture = TestBed.createComponent(DeckListComponent);
  const http = TestBed.inject(HttpTestingController);
  const draw = () => fixture.detectChanges();
  const list = (data: unknown[]) => {
    http.expectOne({ method: 'GET', url: '/api/decks' }).flush(data);
    draw();
  };
  draw();
  http.expectOne('/api/decks/folders').flush([{ id: 'f', name: 'Friday' }]);
  list(rows);
  const root = fixture.nativeElement as HTMLElement;
  const find = (s: string) => root.querySelector<HTMLElement>(s)!;
  const click = (s: string) => {
    document.querySelector<HTMLElement>(s)!.click();
    draw();
  };
  const pick = (id: string) => {
    click('[data-deck-id=a] .menu-btn');
    click('[data-id=' + id + ']');
  };
  const art = (id = 'a') =>
    root.querySelector('[data-deck-id=' + id + '] .deck-cover img')?.getAttribute('src');
  const save = (patch: object) => {
    const req = http.expectOne({ method: 'PUT', url: '/api/decks/a' });
    expect(req.request.body).toEqual(patch);
    req.flush({ ...detail, ...patch });
    draw();
  };
  return { art, find, click, pick, save, list, draw, http };
}

describe('Deck list display-only cover', () => {
  afterEach(() => {
    TestBed.inject(EffectsRunner).ngOnDestroy();
    localStorage.removeItem('deck-sort');
    localStorage.removeItem('deck-folder');
    TestBed.inject(HttpTestingController).verify();
  });

  it('prefers the chosen art, uses the automatic art and accepts old and empty rows', () => {
    const t = openList([
      row,
      { ...row, id: 'b', coverUri: chosen },
      { ...deck, id: 'c' },
      { ...deck, id: 'd', autoCoverUri: null, cardCount: 0 },
    ]);
    expect(['a', 'b', 'c', 'd'].map(t.art)).toEqual([auto, chosen, undefined, undefined]);
    expect(t.find('[data-deck-id=a] .deck-cover').getAttribute('aria-hidden')).toBe('true');
  });

  it('says why a tile has no picture, and keeps the icon for a picture that failed', () => {
    const t = openList([
      row,
      { ...deck, id: 'b', cardCount: 0 },
      { ...deck, id: 'c' },
      { ...deck, id: 'd', cardCount: 0, sideboardCount: 3 },
      { ...deck, id: 'e', cardCount: 0, maybeboardCount: 2 },
    ]);
    const words = (id: string) => t.find('[data-deck-id=' + id + '] .no-art')?.textContent?.trim();
    expect(['a', 'b', 'c', 'd', 'e'].map(words)).toEqual([
      undefined,
      'No cards yet',
      'No cover',
      'No cover',
      'No cover',
    ]);
    t.find('.deck-cover img').dispatchEvent(new Event('error'));
    t.draw();
    expect(words('a')).toBeUndefined();
    expect(t.find('[data-deck-id=a] .no-cover-icon')).not.toBeNull();
  });

  // The art is on top from 640 px, as on Collections, and beside the text on a phone.
  for (const [width, direction] of [
    [1280, 'column'],
    [375, 'row'],
  ] as const) {
    it('gives every tile the same art box at ' + width + ' px, on the tile surface', async () => {
      const t = openList([row, { ...deck, id: 'b', cardCount: 0 }]);
      const frame = await styledFrame(width, 800);
      try {
        frame.doc.body.innerHTML = t.find('.deck-grid').outerHTML;
        const cards = Array.from(frame.doc.querySelectorAll<HTMLElement>('.deck-card'));
        expect(cards.length).toBe(2);
        const covers = cards.map((card) => card.querySelector<HTMLElement>('.deck-cover')!);
        for (const card of cards)
          expect(frame.win.getComputedStyle(card).flexDirection).toBe(direction);
        if (direction === 'column') {
          expect(covers.map((cover) => cover.offsetHeight)).toEqual([120, 120]);
          expect(cards[0].offsetHeight).toBe(cards[1].offsetHeight);
        } else expect(covers[0].offsetWidth).toBe(covers[1].offsetWidth);
        expect(frame.win.getComputedStyle(covers[1]).backgroundColor).toBe('rgba(0, 0, 0, 0)');
        const words = covers[1].querySelector<HTMLElement>('.no-art')!;
        expect(words.offsetWidth).toBeGreaterThan(0);
        expect(words.scrollWidth).toBeLessThanOrEqual(covers[1].clientWidth);
      } finally {
        frame.frame.remove();
      }
    });
  }

  it('shows the icon where the words do not fit whole', async () => {
    const t = openList([{ ...deck, cardCount: 0 }]);
    const frame = await styledFrame(375, 800);
    try {
      frame.doc.documentElement.style.setProperty('--text-scale', '2');
      frame.doc.body.innerHTML = t.find('.deck-grid').outerHTML;
      const cover = frame.doc.querySelector<HTMLElement>('.deck-cover')!;
      // Karma has no icon font, so the icon has no width of its own: read what is drawn.
      const display = (selector: string) =>
        frame.win.getComputedStyle(cover.querySelector(selector)!).display;
      expect(display('.no-art')).toBe('none');
      expect(display('.no-art-icon')).not.toBe('none');
    } finally {
      frame.frame.remove();
    }
  });

  it('leaves the automatic result unchecked and writes only an explicit pick', fakeAsync(() => {
    const t = openList([row]);
    expect(t.art()).toBe(auto);
    t.pick('cover');
    expect(t.find('.cp-remove')).toBeNull();
    const input = t.find('.cp-search-input') as HTMLInputElement;
    input.value = 'Bolt';
    input.dispatchEvent(new Event('input'));
    tick(351);
    const search = t.http.expectOne((r) => r.method === 'GET' && r.url === '/api/cards/search');
    expect(search.request.params.toString()).toBe(
      'q=name:%22Bolt%22&limit=40&offset=0&sortBy=name&sortDir=asc&matchCase=false&matchWord=false&useRegex=false',
    );
    search.flush([
      makeCard({ name: 'Bolt', imageUriArtCrop: auto }),
      makeCard({ name: 'Bolt Bend', imageUriArtCrop: chosen }),
    ]);
    t.draw();
    expect(t.find('.cp-thumb').getAttribute('aria-checked')).toBe('false');
    expect(t.find('.cp-check')).toBeNull();
    expect((t.find('.cp-confirm') as HTMLButtonElement).disabled).toBeTrue();
    t.click('.cp-thumb:last-child');
    t.click('.cp-confirm');
    t.save({ coverUri: chosen });
    t.list([{ ...deck, coverUri: chosen, autoCoverUri: null }]);
    expect(t.art()).toBe(chosen);
    flush();
  }));

  it('removes a chosen cover and shows the refreshed list art without reopening', () => {
    const t = openList([{ ...deck, coverUri: chosen, autoCoverUri: null }]);
    const trigger = t.find('.menu-btn');
    trigger.focus();
    t.pick('cover');
    expect(t.find('.cp-remove')?.textContent?.trim()).toBe('Remove cover');
    t.click('.cp-remove');
    expect(document.activeElement).toBe(trigger);
    t.save({ coverUri: null });
    // The save's answer has no automatic cover (only the list has one): words until the reread.
    expect(t.art()).toBeUndefined();
    expect(t.find('.no-art').textContent?.trim()).toBe('No cover');
    t.list([row]);
    expect(t.art()).toBe(auto);
  });

  for (const action of ['rename', 'format', 'folder', 'duplicate']) {
    it('keeps the automatic cover out of ' + action, () => {
      const t = openList([row]);
      expect(t.art()).toBe(auto);
      t.pick(action);
      if (action === 'duplicate') {
        const req = t.http.expectOne({ method: 'POST', url: '/api/decks/a/duplicate' });
        expect(req.request.body).toEqual({});
        req.flush({ id: 'b', name: 'Burn (Copy)', folderId: null });
        t.list([row, { ...row, id: 'b', name: 'Burn (Copy)' }]);
        expect(t.art('b')).toBe(auto);
        return;
      }
      if (action === 'rename') {
        const input = t.find('.rename-input') as HTMLInputElement;
        input.value = 'Fire';
        input.dispatchEvent(new Event('input'));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      } else
        t.click(action === 'format' ? '.modal .submit-btn' : '.folder-options button:last-child');
      const patch =
        action === 'rename'
          ? { name: 'Fire' }
          : action === 'format'
            ? { format: 'modern' }
            : { folderId: 'f' };
      t.save(patch);
      t.list([{ ...row, ...patch }]);
      expect(t.art()).toBe(auto);
    });
  }

  it('drags within a folder using only its id and the two orders', () => {
    const first = { ...row, folderId: 'f' };
    const t = openList([first, { ...first, id: 'b', name: 'Fire' }]);
    const handle = t.find('[data-deck-id=a] .drag-handle');
    spyOn(handle, 'setPointerCapture');
    spyOn(handle, 'hasPointerCapture').and.returnValue(true);
    spyOn(document, 'elementFromPoint').and.returnValue(t.find('[data-deck-id=b]'));
    for (const type of ['pointerdown', 'pointerup'])
      handle.dispatchEvent(new PointerEvent(type, { isPrimary: true, button: 0 }));
    const req = t.http.expectOne({ method: 'PUT', url: '/api/decks/order' });
    expect(req.request.body).toEqual({ folderId: 'f', seen: ['a', 'b'], deckIds: ['b', 'a'] });
    req.flush(null, { status: 204, statusText: 'No Content' });
    t.draw();
    expect(t.find('.deck-card').dataset['deckId']).toBe('b');
    expect(t.art()).toBe(auto);
  });
});
