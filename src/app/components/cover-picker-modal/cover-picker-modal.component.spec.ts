import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import { CoverPickerModalComponent } from './cover-picker-modal.component';
import { CardApiService } from '../../services/card-api.service';
import { CardDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';
import { checkedAt, pressKey, radioGroup, radioStates, radios } from '../../testing/radio-group';

function makeCardDto(overrides: Partial<CardDto> = {}): CardDto {
  return makeCard({
    imageUriNormal: 'normal.jpg',
    imageUriSmall: 'small.jpg',
    imageUriArtCrop: 'art.jpg',
    ...overrides,
  });
}

async function setup(currentCoverUri: string | null = null) {
  const gameApi = jasmine.createSpyObj<CardApiService>('CardApiService', ['searchCards']);
  gameApi.searchCards.and.returnValue(of([]));

  await TestBed.configureTestingModule({
    imports: [CoverPickerModalComponent],
    schemas: [NO_ERRORS_SCHEMA],
    providers: [{ provide: CardApiService, useValue: gameApi }],
  }).compileComponents();

  const fixture = TestBed.createComponent(CoverPickerModalComponent);
  const component = fixture.componentInstance;
  component.currentCoverUri = currentCoverUri;
  fixture.detectChanges();
  return { component, fixture, gameApi };
}

describe('CoverPickerModalComponent — initial state', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('creates the component', async () => {
    const { component } = await setup();
    expect(component).toBeTruthy();
  });

  it('loading is false by default', async () => {
    const { component } = await setup();
    expect(component.loading).toBeFalse();
  });

  it('searched is false by default', async () => {
    const { component } = await setup();
    expect(component.searched).toBeFalse();
  });

  it('results is empty by default', async () => {
    const { component } = await setup();
    expect(component.results).toHaveSize(0);
  });
});

describe('CoverPickerModalComponent — safe area', () => {
  afterEach(() => TestBed.resetTestingModule());

  // The overlay is the dialog layer, over the bar (MtgEngine#700), so a full modal only has to
  // stay clear of the notch and the home indicator. --safe-top and --safe-bottom stand in for
  // env(safe-area-inset-*).
  it('keeps even a full modal clear of the notch and the home indicator', async () => {
    const root = document.documentElement;
    root.style.setProperty('--safe-top', '59px');
    root.style.setProperty('--safe-bottom', '34px');
    const { fixture } = await setup();
    document.body.appendChild(fixture.nativeElement);
    try {
      const modal = fixture.nativeElement.querySelector('.cp-modal') as HTMLElement;
      // Content taller than any screen, so the height cap is what decides where it sits.
      modal.style.height = '5000px';
      modal.style.animation = 'none'; // measure where it rests, not mid-entry

      const box = modal.getBoundingClientRect();
      expect(box.top).withContext('top below the 59px notch').toBeGreaterThanOrEqual(59);
      expect(box.bottom)
        .withContext('bottom above the 34px home indicator')
        .toBeLessThanOrEqual(window.innerHeight - 34);
    } finally {
      fixture.nativeElement.remove();
      root.style.removeProperty('--safe-top');
      root.style.removeProperty('--safe-bottom');
    }
  });
});

describe('CoverPickerModalComponent — cardImageUri', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('previews the supplied art even when scans are available', async () => {
    const { component } = await setup();
    const card = makeCardDto({ imageUriNormal: 'n.jpg', imageUriSmall: 's.jpg' });
    expect(component.cardImageUri(card)).toBe('art.jpg');
  });

  it('previews and saves the same crop even for a small scan alone', async () => {
    const { component } = await setup();
    const small = 'https://cards.scryfall.io/small/front/a/b/card.jpg';
    const art = 'https://cards.scryfall.io/art_crop/front/a/b/card.jpg';
    const card = makeCardDto({ imageUriArtCrop: null, imageUriNormal: null, imageUriSmall: small });
    component.results = [card];
    component.choose(0);
    const emitted = spyOn(component.coverSelected, 'emit');
    component.confirm();
    expect(component.cardImageUri(card)).toBe(art);
    expect(emitted).toHaveBeenCalledOnceWith(art);
  });

  it('recognises the saved crop and an older scan of the same printing', async () => {
    const { component } = await setup('https://cards.scryfall.io/large/front/a/b/card.jpg');
    const card = makeCardDto({
      imageUriArtCrop: null,
      imageUriNormal: 'https://cards.scryfall.io/normal/front/a/b/card.jpg',
    });
    expect(component.isSelected(card)).toBeTrue();
    component.currentCoverUri = 'https://cards.scryfall.io/art_crop/front/a/b/card.jpg';
    expect(component.isSelected(card)).toBeTrue();
    component.currentCoverUri = 'https://cards.scryfall.io/art_crop/back/a/b/card.jpg';
    expect(component.isSelected(card)).toBeFalse();
  });
});

describe('CoverPickerModalComponent — isSelected', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns true when currentCoverUri matches imageUriArtCrop', async () => {
    const { component } = await setup('art.jpg');
    const card = makeCardDto({ imageUriArtCrop: 'art.jpg', imageUriNormal: 'normal.jpg' });
    expect(component.isSelected(card)).toBeTrue();
  });

  it('returns true when currentCoverUri matches imageUriNormal', async () => {
    const { component } = await setup('normal.jpg');
    const card = makeCardDto({ imageUriArtCrop: 'art.jpg', imageUriNormal: 'normal.jpg' });
    expect(component.isSelected(card)).toBeTrue();
  });

  it('returns false when currentCoverUri matches neither', async () => {
    const { component } = await setup('other.jpg');
    const card = makeCardDto({ imageUriArtCrop: 'art.jpg', imageUriNormal: 'normal.jpg' });
    expect(component.isSelected(card)).toBeFalse();
  });

  it('returns false when currentCoverUri is null', async () => {
    const { component } = await setup(null);
    const card = makeCardDto({ imageUriArtCrop: 'art.jpg', imageUriNormal: 'normal.jpg' });
    expect(component.isSelected(card)).toBeFalse();
  });

  // MtgEngine#648: the current cover opens checked, so "no cover" must not match a card
  // that has no picture either.
  it('returns false with no cover for a card that has no picture', async () => {
    const { component } = await setup(null);
    const card = makeCardDto({ imageUriArtCrop: null, imageUriNormal: null, imageUriSmall: null });
    expect(component.isSelected(card)).toBeFalse();
  });
});

// ── Choosing a cover: a radio group, then Set cover (MtgEngine#648) ──────────

describe('CoverPickerModalComponent — choosing a cover', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** `setup` without the await, so the debounce runs on the fakeAsync clock. */
  function make(currentCoverUri: string | null = null) {
    const gameApi = jasmine.createSpyObj<CardApiService>('CardApiService', ['searchCards']);
    TestBed.configureTestingModule({
      imports: [CoverPickerModalComponent],
      providers: [{ provide: CardApiService, useValue: gameApi }],
    });
    const fixture = TestBed.createComponent(CoverPickerModalComponent);
    fixture.componentInstance.currentCoverUri = currentCoverUri;
    fixture.detectChanges();
    return { component: fixture.componentInstance, fixture, gameApi };
  }

  /** Types a name and lets the debounced search answer with `cards`. */
  function search(ctx: ReturnType<typeof make>, cards: CardDto[], query = 'elves'): HTMLElement {
    ctx.gameApi.searchCards.and.returnValue(of(cards));
    ctx.component.searchText = query;
    ctx.component.onInput();
    tick(350);
    ctx.fixture.detectChanges();
    // Each result's picture words itself as loading after this long.
    tick(120);
    return ctx.fixture.nativeElement as HTMLElement;
  }
  const group = (el: HTMLElement) => radioGroup(el, 'Cards found');
  const setCover = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent!.trim() === 'Set cover',
    )!;
  const ELVES = makeCardDto({ name: 'Llanowar Elves' });
  const FOREST = makeCardDto({ name: 'Forest', imageUriArtCrop: 'forest.jpg' });
  const SWAMP = makeCardDto({ name: 'Swamp', imageUriArtCrop: 'swamp.jpg' });

  it('says how long to wait after a 429', fakeAsync(() => {
    const ctx = make();
    const el = search(ctx, [ELVES]);
    const error = new HttpErrorResponse({
      status: 429,
      error: { detail: 'Too many requests. Try again in 37 seconds.' },
    });
    ctx.gameApi.searchCards.and.returnValue(throwError(() => error));
    const input = el.querySelector('input')!;
    input.value = ' forest ';
    input.dispatchEvent(new Event('input'));
    tick(350);
    ctx.fixture.detectChanges();
    expect(el.querySelector('app-load-error .empty-sub')!.textContent!.trim()).toBe(
      'Too many requests. Try again in 37 seconds.',
    );
    ctx.fixture.destroy();
    flush();
  }));

  it('announces a failed search, retries the same name and only then reports an empty answer', fakeAsync(() => {
    const ctx = make();
    const el = search(ctx, [ELVES]);
    const status = el.querySelector<HTMLElement>('[role="status"]')!;
    const input = el.querySelector('input')!;
    const retry = new Subject<CardDto[]>();
    ctx.gameApi.searchCards.and.returnValues(
      throwError(() => new Error('offline')),
      retry,
    );
    input.value = ' forest ';
    input.dispatchEvent(new Event('input'));
    tick(350);
    ctx.fixture.detectChanges();
    const error = el.querySelector('app-load-error');
    expect(error?.querySelector('.empty-title')?.textContent).toBe("Search didn't work");
    expect(status.contains(error)).toBeFalse();
    expect(status.textContent).not.toContain('No results');
    expect(el.querySelector('[role="radio"]')).toBeNull();
    const button = el.querySelector<HTMLButtonElement>('app-load-error button')!;
    expect(button?.textContent?.trim()).toBe('Try again');
    button.focus();
    button.click();
    tick(350);
    ctx.fixture.detectChanges();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(status.textContent!.trim()).toBe('Searching…');
    // Spoken only: drawn above the error row it pushed Try again down.
    expect(status.querySelector('.cp-loading')).toBeNull();
    expect(status.querySelector('.sr-only')?.textContent).toBe('Searching…');
    expect(ctx.gameApi.searchCards.calls.allArgs().slice(1)).toEqual([
      ['name:"forest"', 40],
      ['name:"forest"', 40],
    ]);
    retry.next([]);
    ctx.fixture.detectChanges();
    expect(status.textContent!.trim()).toBe('No results found.');
    tick();
    expect(el.querySelector('app-load-error')).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('.cp-body'));
  }));

  it('checks the current cover among the results; the arrows choose without closing', fakeAsync(() => {
    const ctx = make('art.jpg');
    const el = search(ctx, [ELVES, FOREST, SWAMP]);
    document.body.appendChild(el);
    const emitted = spyOn(ctx.component.coverSelected, 'emit');
    try {
      expect(
        radios(group(el)).map((r) => r.querySelector('.cp-name')!.textContent!.trim()),
      ).toEqual(['Llanowar Elves', 'Forest', 'Swamp']);
      expect(radioStates(group(el))).toEqual(checkedAt(0, 3));
      radios(group(el))[0].focus();
      for (const [key, at] of [
        ['ArrowLeft', 2],
        ['ArrowRight', 0],
        ['ArrowDown', 1],
      ] as const) {
        pressKey(key);
        ctx.fixture.detectChanges();
        expect(document.activeElement)
          .withContext(key)
          .toBe(radios(group(el))[at]);
        expect(radioStates(group(el)))
          .withContext(key)
          .toEqual(checkedAt(at, 3));
      }
      // The check mark follows the choice.
      expect(radios(group(el)).map((r) => r.querySelector('.cp-check') !== null)).toEqual([
        false,
        true,
        false,
      ]);
      expect(emitted).not.toHaveBeenCalled();

      setCover(el).click();
      expect(emitted).toHaveBeenCalledOnceWith('forest.jpg');
    } finally {
      el.remove();
    }
  }));

  it('a click chooses, and Set cover sets the normal image when the card has no art crop', fakeAsync(() => {
    const ctx = make();
    const el = search(ctx, [ELVES, makeCardDto({ name: 'Plains', imageUriArtCrop: null })]);
    const emitted = spyOn(ctx.component.coverSelected, 'emit');
    radios(group(el))[1].click();
    ctx.fixture.detectChanges();
    expect(radioStates(group(el))).toEqual(checkedAt(1, 2));
    setCover(el).click();
    expect(emitted).toHaveBeenCalledOnceWith('normal.jpg');
  }));

  it('with no cover among the results, the first card is the Tab stop and Set cover waits for a choice', fakeAsync(() => {
    const ctx = make('other.jpg');
    const el = search(ctx, [ELVES, FOREST]);
    const emitted = spyOn(ctx.component.coverSelected, 'emit');
    expect(radioStates(group(el))).toEqual([
      { checked: 'false', tabStop: true },
      { checked: 'false', tabStop: false },
    ]);
    expect(setCover(el).disabled).toBeTrue();
    ctx.component.confirm();
    expect(emitted).not.toHaveBeenCalled();
  }));

  it('a new search starts the choice again from the current cover', fakeAsync(() => {
    const ctx = make('art.jpg');
    let el = search(ctx, [ELVES, FOREST]);
    radios(group(el))[1].click();
    ctx.fixture.detectChanges();
    el = search(ctx, [SWAMP, ELVES], 'land');
    expect(radioStates(group(el))).toEqual(checkedAt(1, 2));
    el = search(ctx, [], '');
    expect(el.querySelector('[role="radiogroup"]')).toBeNull();
    expect(setCover(el)).toBeUndefined();
  }));

  // #234 review: the keyboard path is the arrows then Enter, as in a form of native radios.
  it('Enter on a card sets that card as the cover at once', fakeAsync(() => {
    const ctx = make('art.jpg');
    const el = search(ctx, [ELVES, FOREST, SWAMP]);
    document.body.appendChild(el);
    const emitted = spyOn(ctx.component.coverSelected, 'emit');
    try {
      radios(group(el))[0].focus();
      pressKey('ArrowLeft');
      ctx.fixture.detectChanges();
      expect(emitted).not.toHaveBeenCalled();
      const enter = pressKey('Enter');
      expect(enter.defaultPrevented)
        .withContext('the default would only click the card')
        .toBeTrue();
      expect(emitted).toHaveBeenCalledOnceWith('swamp.jpg');
    } finally {
      el.remove();
    }
  }));

  it('Cancel closes without setting a cover', fakeAsync(() => {
    const ctx = make('art.jpg');
    const el = search(ctx, [ELVES, FOREST]);
    const emitted = spyOn(ctx.component.coverSelected, 'emit');
    const closed = spyOn(ctx.component.closed, 'emit');
    radios(group(el))[1].click();
    Array.from(el.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent!.trim() === 'Cancel')!
      .click();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(emitted).not.toHaveBeenCalled();
  }));
});

describe('CoverPickerModalComponent — close / overlayClick', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('close emits closed event', async () => {
    const { component } = await setup();
    spyOn(component.closed, 'emit');
    component.close();
    expect(component.closed.emit).toHaveBeenCalled();
  });

  it('overlayClick emits closed when target has cp-overlay class', async () => {
    const { component } = await setup();
    spyOn(component.closed, 'emit');
    const div = document.createElement('div');
    div.classList.add('cp-overlay');
    const event = { target: div } as unknown as MouseEvent;
    component.overlayClick(event);
    expect(component.closed.emit).toHaveBeenCalled();
  });

  it('overlayClick does not emit closed when target is inner element', async () => {
    const { component } = await setup();
    spyOn(component.closed, 'emit');
    const div = document.createElement('div');
    div.classList.add('cp-modal');
    const event = { target: div } as unknown as MouseEvent;
    component.overlayClick(event);
    expect(component.closed.emit).not.toHaveBeenCalled();
  });
});

// ── Keyboard and screen readers (MtgEngine#92) ───────────────────────────────

describe('CoverPickerModalComponent — keyboard and screen readers', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('is a labelled modal dialog that starts in the search field', async () => {
    const { fixture } = await setup();
    const el: HTMLElement = fixture.nativeElement;
    const dialog = el.querySelector<HTMLElement>('.cp-modal')!;
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      el.querySelector('#' + dialog.getAttribute('aria-labelledby'))!.textContent!.trim(),
    ).toBe('Set Cover Image');
    const search = el.querySelector<HTMLInputElement>('.cp-search input')!;
    expect(search.getAttribute('aria-label')).toBe('Search any card by name');
    expect(document.activeElement).toBe(search);
    expect(el.querySelector('.modal-close-btn')!.getAttribute('aria-label')).toBe('Close');
  });

  it('Escape closes it', async () => {
    const { component, fixture } = await setup();
    spyOn(component.closed, 'emit');
    (fixture.nativeElement as HTMLElement)
      .querySelector('.cp-search input')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(component.closed.emit).toHaveBeenCalledTimes(1);
  });

  it('the search shows a clear button once typed, which empties it and keeps the caret', async () => {
    const { component, fixture } = await setup();
    const el: HTMLElement = fixture.nativeElement;
    const clear = () => el.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]');
    expect(clear()).toBeNull();
    const search = el.querySelector<HTMLInputElement>('.cp-search input')!;
    search.value = 'forest';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    clear()!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.searchText).toBe('');
    expect(search.value).toBe('');
    expect(document.activeElement).toBe(search);
  });

  it('each result is a button named after its card, and the count is announced', async () => {
    const { component, fixture } = await setup('art.jpg');
    component.results = [
      makeCardDto({ name: 'Llanowar Elves' }),
      makeCardDto({ name: 'Forest', imageUriArtCrop: 'forest.jpg' }),
    ];
    component.searched = true;
    fixture.componentRef.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    const thumbs = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.cp-thumb'),
    );
    expect(thumbs.map((t) => t.tagName)).toEqual(['BUTTON', 'BUTTON']);
    expect(thumbs.map((t) => t.querySelector('.cp-name')!.textContent!.trim())).toEqual([
      'Llanowar Elves',
      'Forest',
    ]);
    // The visible words are the name: a label or a tooltip would have it read a second time.
    expect(thumbs.map((t) => [t.hasAttribute('aria-label'), t.title])).toEqual([
      [false, ''],
      [false, ''],
    ]);
    // The picture and the words it draws when it fails stay out of the name.
    expect(thumbs[0].querySelector('app-tile-art')!.getAttribute('aria-hidden')).toBe('true');
    expect(thumbs[0].querySelector('img')!.getAttribute('alt')).toBe('');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role="status"]')!.textContent!.trim(),
    ).toBe('2 results');
  });
});
