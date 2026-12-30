import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { FinishChange, FinishCounterComponent } from './finish-counter.component';
import { FinishCounts } from '../../models/card-finishes';
import { CardFinish } from '../../models/collection.models';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { NEEDS_CONNECTION } from '../../shared/needs-connection.directive';

/** The page's side: it holds the counts and writes each press back, as the card modal does. */
@Component({
  standalone: true,
  imports: [FinishCounterComponent],
  template: `<app-finish-counter
    [row]="row"
    [finishes]="finishes"
    [busy]="busy"
    (countChange)="pressed.push($event)"
  />`,
})
class HostComponent {
  row: FinishCounts | null = null;
  finishes: readonly CardFinish[] | null = ['nonfoil', 'foil', 'etched'];
  busy: readonly CardFinish[] = [];
  pressed: FinishChange[] = [];
}

const counts = (quantity: number, quantityFoil: number, quantityEtched = 0): FinishCounts => ({
  quantity,
  quantityFoil,
  quantityEtched,
});

describe('FinishCounterComponent', () => {
  const offline = signal(false);
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let el: HTMLElement;

  beforeEach(() => {
    offline.set(false);
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideNoopAnimations(),
        { provide: OfflineNoticeService, useValue: { offline, answered: () => false } },
      ],
    });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
    document.body.appendChild(el);
  });

  afterEach(() => {
    fixture.destroy();
    el.remove();
    document.querySelectorAll('.asm-menu').forEach((m) => m.remove());
  });

  function show(row: FinishCounts | null, finishes: readonly CardFinish[] | null = host.finishes) {
    host.row = row;
    host.finishes = finishes;
    fixture.detectChanges();
  }

  /** Each owned row as read: its label text and the count drawn. */
  const rows = () =>
    Array.from(el.querySelectorAll('.fc-row')).map((r) => ({
      label: r.querySelector('.fc-label')!.textContent!.trim(),
      count: r.querySelector('.fc-num')!.textContent!.trim(),
    }));
  const addRow = () => el.querySelector<HTMLElement>('.fc-add-row');
  const addButton = () => el.querySelector<HTMLButtonElement>('.fc-add')!;
  const select = () => el.querySelector<HTMLButtonElement>('app-select-menu .asm-btn');
  const button = (name: string) =>
    el.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;

  function menuOptions(): string[] {
    select()!.click();
    fixture.detectChanges();
    const labels = Array.from(document.querySelectorAll('.asm-menu [role=option]')).map((o) =>
      o.textContent!.trim(),
    );
    select()!.click();
    fixture.detectChanges();
    return labels;
  }

  it('shows one row per owned finish, in registry order, and no add row when all are owned', () => {
    show({ quantityEtched: 2, quantityFoil: 1, quantity: 2 });
    expect(rows()).toEqual([
      { label: 'Regular', count: '2' },
      { label: '✦Foil', count: '1' },
      { label: '◆Etched', count: '2' },
    ]);
    expect(addRow()).toBeNull();
    expect(el.querySelector('.fc-empty')).toBeNull();
  });

  it('draws the glyph hidden from assistive tech, the label carrying the finish', () => {
    show(counts(0, 1));
    const glyph = el.querySelector('.fc-row .fc-glyph')!;
    expect(glyph.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('.fc-row .fc-stepper')!.getAttribute('aria-label')).toBe('Foil');
  });

  it('offers only the finishes the printing comes in that are not owned, the first chosen', () => {
    show(counts(3, 0));
    expect(rows()).toEqual([{ label: 'Regular', count: '3' }]);
    expect(menuOptions()).toEqual(['Foil', 'Etched']);
    expect(select()!.getAttribute('aria-label')).toBe('Finish to add: Foil');
    expect(addButton().textContent!.trim()).toBe('Add');
    // Its name says which copy it adds, starting with the word it shows (WCAG 2.5.3).
    expect(addButton().getAttribute('aria-label')).toBe('Add a foil copy');
    addButton().click();
    expect(host.pressed).toEqual([{ finish: 'foil', delta: 1 }]);
  });

  it('adds the finish picked in the select', () => {
    show(counts(3, 0));
    select()!.click();
    fixture.detectChanges();
    (document.querySelectorAll('.asm-menu [role=option]')[1] as HTMLElement).click();
    fixture.detectChanges();
    expect(select()!.getAttribute('aria-label')).toBe('Finish to add: Etched');
    expect(addButton().getAttribute('aria-label')).toBe('Add an etched copy');
    addButton().click();
    expect(host.pressed).toEqual([{ finish: 'etched', delta: 1 }]);
  });

  it('with one finish left to add names it on the button and draws no select', () => {
    show(counts(3, 0), ['nonfoil', 'foil']);
    expect(select()).toBeNull();
    expect(addButton().textContent!.trim()).toBe('Add foil');
    addButton().click();
    expect(host.pressed).toEqual([{ finish: 'foil', delta: 1 }]);
  });

  it('offers a nonfoil-only printing neither foil nor etched', () => {
    show(counts(4, 0), ['nonfoil']);
    expect(addRow()).toBeNull();
    show(null, ['nonfoil']);
    expect(addButton().textContent!.trim()).toBe('Add regular');
    expect(addButton().getAttribute('aria-label')).toBe('Add a regular copy');
  });

  it('offers every finish while the printing has not said which it comes in', () => {
    show(null, null);
    expect(menuOptions()).toEqual(['Regular', 'Foil', 'Etched']);
  });

  it('says the card is not in the binder yet, over the add row, when nothing is owned', () => {
    show(null);
    expect(rows()).toEqual([]);
    expect(el.querySelector('.fc-empty')!.textContent!.trim()).toBe('Not in this binder yet');
    expect(addRow()).not.toBeNull();
    show(counts(0, 0, 0));
    expect(el.querySelector('.fc-empty')).not.toBeNull();
  });

  it('keeps an owned finish the printing lacks, but offers it no add', () => {
    show(counts(0, 0, 1), ['nonfoil', 'foil']);
    expect(rows()).toEqual([{ label: '◆Etched', count: '1' }]);
    expect(menuOptions()).toEqual(['Regular', 'Foil']);
  });

  it('names each step by action and finish, and reports it', () => {
    show(counts(1, 2, 1));
    button('Remove a foil copy').click();
    button('Add an etched copy').click();
    button('Add a regular copy').click();
    expect(host.pressed).toEqual([
      { finish: 'foil', delta: -1 },
      { finish: 'etched', delta: 1 },
      { finish: 'nonfoil', delta: 1 },
    ]);
  });

  it('keeps − on at one copy, so the last copy of a finish can go', () => {
    show(counts(0, 1));
    const remove = button('Remove a foil copy');
    expect(remove.disabled).toBeFalse();
    remove.click();
    expect(host.pressed).toEqual([{ finish: 'foil', delta: -1 }]);
  });

  it('reads each count politely as finish and copies', () => {
    show(counts(1, 2));
    const spoken = Array.from(el.querySelectorAll('.fc-count')).map((c) => ({
      live: c.getAttribute('aria-live'),
      text: c.querySelector('.sr-only')!.textContent,
      drawn: c.querySelector('.fc-num')!.getAttribute('aria-hidden'),
    }));
    expect(spoken).toEqual([
      { live: 'polite', text: 'Regular, 1 copy', drawn: 'true' },
      { live: 'polite', text: 'Foil, 2 copies', drawn: 'true' },
    ]);
  });

  it('draws a busy finish as a spinner and makes its steps inert', () => {
    host.busy = ['foil'];
    show(counts(1, 1));
    const foil = el.querySelector('.fc-row[data-finish="foil"]')!;
    expect(foil.querySelector('.fc-count')!.classList).toContain('is-busy');
    expect(el.querySelector('.fc-row[data-finish="nonfoil"] .fc-count')!.classList).not.toContain(
      'is-busy',
    );
    expect(button('Add a foil copy').disabled).toBeTrue();
    expect(button('Remove a foil copy').disabled).toBeTrue();
    expect(button('Add a regular copy').disabled).toBeFalse();
    fixture.componentInstance.pressed = [];
    // A press the browser still delivers (a script, an old event) writes nothing either.
    fixture.debugElement
      .query((d) => d.componentInstance instanceof FinishCounterComponent)
      .componentInstance.step('foil', 1);
    expect(host.pressed).toEqual([]);
  });

  it('turns every write off offline, and says why', () => {
    show(counts(1, 0));
    offline.set(true);
    fixture.detectChanges();
    for (const b of [button('Add a regular copy'), button('Remove a regular copy'), addButton()]) {
      expect(b.disabled).withContext(b.textContent!).toBeTrue();
      expect(b.title).toBe(NEEDS_CONNECTION);
    }
    offline.set(false);
    fixture.detectChanges();
    expect(addButton().disabled).toBeFalse();
  });

  it('moves focus to the new row’s + once the added finish shows', () => {
    show(counts(2, 0));
    addButton().focus();
    addButton().click();
    show(counts(2, 1));
    expect(document.activeElement).toBe(button('Add a foil copy'));
  });

  it('waits to move focus until the added finish can take it', () => {
    show(counts(2, 0));
    addButton().click();
    host.busy = ['foil'];
    show(counts(2, 1));
    expect(document.activeElement).not.toBe(button('Add a foil copy'));
    host.busy = [];
    show(counts(2, 1));
    expect(document.activeElement).toBe(button('Add a foil copy'));
  });

  it('moves focus to the add row when the last copy of a finish goes', () => {
    show(counts(2, 1), ['nonfoil', 'foil']);
    button('Remove a foil copy').click();
    show(counts(2, 0), ['nonfoil', 'foil']);
    expect(document.activeElement).toBe(addButton());
  });

  it('turns the collapse off under the app’s reduced-motion setting', () => {
    show(counts(1, 0));
    const counter = fixture.debugElement.children[0].componentInstance as FinishCounterComponent;
    document.documentElement.classList.remove('reduce-motion');
    const before = counter.reducedMotion;
    document.documentElement.classList.add('reduce-motion');
    try {
      expect(counter.reducedMotion).toBeTrue();
    } finally {
      document.documentElement.classList.remove('reduce-motion');
    }
    expect(before).toBe(matchMedia('(prefers-reduced-motion: reduce)').matches);
  });

  it('sends focus to the add row when the server refuses a first copy', () => {
    show(counts(2, 0));
    addButton().focus();
    addButton().click();
    host.busy = ['foil'];
    show(counts(2, 1));
    host.busy = [];
    show(counts(2, 0));
    // The add row's first control: its select, foil and etched being on offer again.
    expect(document.activeElement).toBe(select());
  });

  it('sends focus to the add row when a row it is on is taken back', () => {
    show(counts(2, 0));
    addButton().click();
    show(counts(2, 1));
    expect(document.activeElement).toBe(button('Add a foil copy'));
    show(counts(2, 0));
    expect(document.activeElement).toBe(select());
  });

  it('leaves focus in another counter alone when a row goes here', () => {
    const elsewhere = document.createElement('div');
    elsewhere.className = 'fc-row';
    elsewhere.dataset['finish'] = 'foil';
    elsewhere.innerHTML = '<button type="button">+</button>';
    document.body.appendChild(elsewhere);
    try {
      show(counts(2, 1));
      elsewhere.querySelector('button')!.focus();
      show(counts(2, 0));
      expect(document.activeElement).toBe(elsewhere.querySelector('button'));
    } finally {
      elsewhere.remove();
    }
  });

  it('leaves focus on another row when a row it is not on goes', () => {
    show(counts(2, 1));
    const regular = button('Add a regular copy');
    regular.focus();
    show(counts(2, 0));
    expect(document.activeElement).toBe(regular);
  });

  it('leaves focus where it is when a step keeps the row', () => {
    show(counts(2, 2));
    const remove = button('Remove a foil copy');
    remove.focus();
    remove.click();
    show(counts(2, 1));
    expect(document.activeElement).toBe(remove);
  });

  it('follows the finishes left to add when the chosen one is taken', () => {
    show(counts(1, 0));
    select()!.click();
    fixture.detectChanges();
    (document.querySelectorAll('.asm-menu [role=option]')[1] as HTMLElement).click();
    fixture.detectChanges();
    show(counts(1, 0, 1));
    expect(addButton().textContent!.trim()).toBe('Add foil');
    addButton().click();
    expect(host.pressed).toEqual([{ finish: 'foil', delta: 1 }]);
  });

  it('keeps the chosen finish while it is still on offer', () => {
    show(null);
    select()!.click();
    fixture.detectChanges();
    (document.querySelectorAll('.asm-menu [role=option]')[2] as HTMLElement).click();
    fixture.detectChanges();
    show(counts(1, 0));
    expect(select()!.getAttribute('aria-label')).toBe('Finish to add: Etched');
  });
});

// MtgEngine#1080: a tile whose printings did not load says so in its menu, not "Loading…".
describe('FinishCounterComponent bar with no printings', () => {
  for (const [failed, loaded, value] of [
    [true, false, "Didn't load"],
    [false, false, 'Loading…'],
    [false, true, 'None found'],
  ] as const) {
    it(`says ${value} in the Printing row`, () => {
      TestBed.configureTestingModule({
        imports: [FinishCounterComponent],
        providers: [provideNoopAnimations()],
      });
      const fixture = TestBed.createComponent(FinishCounterComponent);
      fixture.componentRef.setInput('density', 'strip');
      fixture.componentRef.setInput('card', 'o');
      fixture.componentRef.setInput('subject', 'Arcane Signet');
      fixture.componentRef.setInput('row', null);
      fixture.componentRef.setInput('printings', []);
      fixture.componentRef.setInput('printingsFailed', failed);
      if (loaded) fixture.componentRef.setInput('printingsLoaded', true);
      fixture.detectChanges();
      fixture.componentInstance.toggleMenu();
      fixture.detectChanges();
      const row = document.querySelector('.tile-menu [data-id="printing"]')!;
      expect(row.getAttribute('aria-label')).toBe(`Printing: ${value}`);
      fixture.destroy();
    });
  }
});
