import { TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of } from 'rxjs';
import { CoverPickerModalComponent } from './cover-picker-modal.component';
import { CardApiService } from '../../services/card-api.service';
import { CardDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';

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

  // The overlay sits under the bar, so the modal must start below the bar's bottom edge,
  // which a notch moves down. --safe-top stands in for env(safe-area-inset-top).
  it('keeps even a full modal clear of a bar made taller by a notch', async () => {
    const root = document.documentElement;
    root.style.setProperty('--safe-top', '59px');
    const { fixture } = await setup();
    document.body.appendChild(fixture.nativeElement);
    try {
      const modal = fixture.nativeElement.querySelector('.cp-modal') as HTMLElement;
      // Content taller than any screen, so the height cap is what decides where it sits.
      modal.style.height = '5000px';
      modal.style.animation = 'none'; // measure where it rests, not mid-entry

      const box = modal.getBoundingClientRect();
      expect(box.top).withContext('top below the 111px bar').toBeGreaterThanOrEqual(111);
      expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
    } finally {
      fixture.nativeElement.remove();
      root.style.removeProperty('--safe-top');
    }
  });
});

describe('CoverPickerModalComponent — cardImageUri', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns imageUriNormal when available', async () => {
    const { component } = await setup();
    const card = makeCardDto({ imageUriNormal: 'n.jpg', imageUriSmall: 's.jpg' });
    expect(component.cardImageUri(card)).toBe('n.jpg');
  });

  it('falls back to imageUriSmall when imageUriNormal is null', async () => {
    const { component } = await setup();
    const card = makeCardDto({ imageUriNormal: null, imageUriSmall: 's.jpg' });
    expect(component.cardImageUri(card)).toBe('s.jpg');
  });

  it('returns null when both image uris are null', async () => {
    const { component } = await setup();
    const card = makeCardDto({ imageUriNormal: null, imageUriSmall: null });
    expect(component.cardImageUri(card)).toBeNull();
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
});

describe('CoverPickerModalComponent — selectCard', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('emits imageUriArtCrop when available', async () => {
    const { component } = await setup();
    spyOn(component.coverSelected, 'emit');
    component.selectCard(makeCardDto({ imageUriArtCrop: 'art.jpg', imageUriNormal: 'normal.jpg' }));
    expect(component.coverSelected.emit).toHaveBeenCalledWith('art.jpg');
  });

  it('emits imageUriNormal when artCrop is null', async () => {
    const { component } = await setup();
    spyOn(component.coverSelected, 'emit');
    component.selectCard(makeCardDto({ imageUriArtCrop: null, imageUriNormal: 'normal.jpg' }));
    expect(component.coverSelected.emit).toHaveBeenCalledWith('normal.jpg');
  });

  it('emits null when both artCrop and imageUriNormal are null', async () => {
    const { component } = await setup();
    spyOn(component.coverSelected, 'emit');
    component.selectCard(makeCardDto({ imageUriArtCrop: null, imageUriNormal: null }));
    expect(component.coverSelected.emit).toHaveBeenCalledWith(null);
  });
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
    const search = el.querySelector<HTMLInputElement>('.cp-search-input')!;
    expect(search.getAttribute('aria-label')).toBe('Search any card by name');
    expect(document.activeElement).toBe(search);
    expect(el.querySelector('.cp-close')!.getAttribute('aria-label')).toBe('Close');
  });

  it('Escape closes it', async () => {
    const { component, fixture } = await setup();
    spyOn(component.closed, 'emit');
    (fixture.nativeElement as HTMLElement)
      .querySelector('.cp-search-input')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(component.closed.emit).toHaveBeenCalledTimes(1);
  });

  it('each result is a button named after its card that says whether it is the cover', async () => {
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
    expect(thumbs.map((t) => t.getAttribute('aria-label'))).toEqual(['Llanowar Elves', 'Forest']);
    expect(thumbs.map((t) => t.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    // The name is the button's; the image inside repeats nothing.
    expect(thumbs[0].querySelector('img')!.getAttribute('alt')).toBe('');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role="status"]')!.textContent!.trim(),
    ).toBe('2 results');

    spyOn(component.coverSelected, 'emit');
    thumbs[1].click();
    expect(component.coverSelected.emit).toHaveBeenCalledOnceWith('forest.jpg');
  });
});
