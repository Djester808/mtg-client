import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { FinishChange, FinishCounterComponent } from './finish-counter.component';
import { FinishCounts } from '../../models/card-finishes';
import { CardFinish } from '../../models/collection.models';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { PHONE_QUERY } from '../../shared/breakpoints.service';

/** A tile's hover strip: the counter at strip density, in a strip as wide as a test sets. */
@Component({
  standalone: true,
  imports: [FinishCounterComponent],
  template: `<div class="strip" [style.width.px]="width">
    <app-finish-counter
      density="strip"
      subject="Arcane Signet"
      [row]="row"
      [finishes]="finishes"
      [busy]="busy"
      (countChange)="pressed.push($event)"
    />
  </div>`,
})
class StripHostComponent {
  width = 300;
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

describe('FinishCounterComponent at strip density (MtgEngine#637)', () => {
  const offline = signal(false);
  let fixture: ComponentFixture<StripHostComponent>;
  let host: StripHostComponent;
  let el: HTMLElement;

  beforeEach(() => {
    offline.set(false);
    TestBed.configureTestingModule({
      imports: [StripHostComponent],
      providers: [
        provideNoopAnimations(),
        { provide: OfflineNoticeService, useValue: { offline } },
      ],
    });
    fixture = TestBed.createComponent(StripHostComponent);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
    document.body.appendChild(el);
  });

  afterEach(() => {
    fixture.destroy();
    el.remove();
    document.querySelectorAll('.tile-menu').forEach((m) => m.remove());
  });

  function show(row: FinishCounts | null, finishes: readonly CardFinish[] | null = host.finishes) {
    host.row = row;
    host.finishes = finishes;
    fixture.detectChanges();
  }

  const counter = () => el.querySelector<HTMLElement>('app-finish-counter')!;
  const trigger = () => el.querySelector<HTMLButtonElement>('.fc-add-trigger');
  const menu = () => document.querySelector<HTMLElement>('.tile-menu');
  const menuRows = () => Array.from(menu()?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
  const button = (name: string) =>
    el.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  const steppers = () =>
    Array.from(el.querySelectorAll('.fc-row .fc-stepper')).map((s) => s.getAttribute('aria-label'));

  function openMenu(): HTMLElement {
    trigger()!.focus();
    trigger()!.click();
    fixture.detectChanges();
    return menu()!;
  }

  function escape(): void {
    menuRows()[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
  }

  it('shows the owned finishes, then one + named for the card, and no select or empty note', () => {
    show(counts(2, 0, 1));
    expect(steppers()).toEqual(['Regular', 'Etched']);
    expect(counter().classList).toContain('fc-strip');
    expect(trigger()!.getAttribute('aria-label')).toBe('Add a copy of Arcane Signet');
    expect(trigger()!.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger()!.getAttribute('aria-expanded')).toBe('false');
    expect(trigger()!.getAttribute('aria-controls')).toBeNull();
    expect(el.querySelector('app-select-menu')).toBeNull();
    expect(el.querySelector('.fc-add')).toBeNull();
    show(null);
    expect(el.querySelector('.fc-empty')).toBeNull();
    expect(trigger()).not.toBeNull();
  });

  it('names each step for its finish and the card', () => {
    show(counts(2, 0, 1));
    expect(button('Add a regular copy of Arcane Signet')).not.toBeNull();
    expect(button('Remove an etched copy of Arcane Signet')).not.toBeNull();
  });

  it('opens a menu of only the finishes left to add, each with its glyph', () => {
    show(counts(2, 0, 1));
    const opened = openMenu();
    expect(opened.getAttribute('aria-label')).toBe('Finish to add');
    expect(menuRows().map((r) => r.textContent!.trim())).toEqual(['✦Foil']);
    expect(trigger()!.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(trigger()!.getAttribute('aria-controls')!)).toBe(opened);
    expect(counter().classList).toContain('fc-menu-open');
  });

  it('keeps the menu open while a step leaves a finish to add', () => {
    show(counts(2, 0, 1));
    openMenu();
    show(counts(3, 0, 1));
    expect(menuRows().map((r) => r.textContent!.trim())).toEqual(['✦Foil']);
    expect(trigger()!.getAttribute('aria-expanded')).toBe('true');
  });

  it('offers a regular copy with an empty glyph slot when only foil is owned', () => {
    show(counts(0, 1), ['nonfoil', 'foil']);
    openMenu();
    expect(menuRows().map((r) => r.querySelector('.menu-glyph')?.textContent)).toEqual(['']);
    expect(menuRows().map((r) => r.textContent!.trim())).toEqual(['Regular']);
  });

  it('closes the menu on a second press of +', () => {
    show(counts(1, 0));
    openMenu();
    trigger()!.click();
    fixture.detectChanges();
    expect(menu()).toBeNull();
    expect(trigger()!.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on Escape, onto its trigger, and lets the strip go', () => {
    show(counts(1, 0));
    openMenu();
    escape();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(counter().classList).not.toContain('fc-menu-open');
  });

  it('reports the finish picked, closes, and moves focus to its + once it shows', () => {
    show(counts(2, 0, 1));
    openMenu();
    menuRows()[0].click();
    fixture.detectChanges();
    expect(host.pressed).toEqual([{ finish: 'foil', delta: 1 }]);
    expect(menu()).toBeNull();
    show(counts(2, 1, 1));
    expect(document.activeElement).toBe(button('Add a foil copy of Arcane Signet'));
  });

  it('moves focus to + when the last copy of a finish goes', () => {
    show(counts(2, 0, 1));
    button('Remove an etched copy of Arcane Signet').click();
    show(counts(2, 0, 0));
    expect(document.activeElement).toBe(trigger());
  });

  it('sends focus to + when the server refuses a first copy', () => {
    show(counts(2, 0));
    openMenu();
    menuRows()[0].click();
    host.busy = ['foil'];
    show(counts(2, 1));
    host.busy = [];
    show(counts(2, 0));
    expect(document.activeElement).toBe(trigger());
  });

  it('leaves focus where it is when a step keeps the row', () => {
    show(counts(2, 0));
    const add = button('Add a regular copy of Arcane Signet');
    add.focus();
    add.click();
    show(counts(3, 0));
    expect(document.activeElement).toBe(add);
    expect(host.pressed).toEqual([{ finish: 'nonfoil', delta: 1 }]);
  });

  it('takes the menu and its + away once nothing is left to add', () => {
    show(counts(1, 0), ['nonfoil', 'foil']);
    openMenu();
    show(counts(1, 1), ['nonfoil', 'foil']);
    expect(menu()).toBeNull();
    expect(trigger()).toBeNull();
    expect(counter().classList).not.toContain('fc-menu-open');
  });

  it('draws the finish name from 14 text widths, the glyph alone below, the name kept', () => {
    show(counts(2, 1));
    const name = () => getComputedStyle(el.querySelector('.fc-row[data-finish=foil] .fc-name')!);
    const glyph = () => getComputedStyle(el.querySelector('.fc-row[data-finish=foil] .fc-glyph')!);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    host.width = 14 * rem;
    fixture.detectChanges();
    expect(name().display).not.toBe('none');
    host.width = 14 * rem - 2;
    fixture.detectChanges();
    expect(name().display).toBe('none');
    expect(glyph().display).not.toBe('none');
    // The name stays the stepper's, for a screen reader and for voice control.
    expect(steppers()).toEqual(['Regular', 'Foil']);
  });

  it('too narrow for a label, draws each glyph over its count, as a picture only', () => {
    show(counts(2, 1));
    const over = (finish: string) =>
      getComputedStyle(el.querySelector(`.fc-row[data-finish=${finish}] .fc-count`)!, '::before');
    // On a phone or a touch screen the 124 px shape starts 16 px wider, for 44 px targets.
    // The Karma window picks which: CI's headless Chrome on Linux cannot hover.
    const tap = window.matchMedia(`${PHONE_QUERY}, (hover: none)`).matches;
    host.width = tap ? 140 : 124;
    fixture.detectChanges();
    expect(over('foil').content).toBe('none');
    host.width = 100;
    fixture.detectChanges();
    expect(getComputedStyle(el.querySelector('.fc-label')!).display).toBe('none');
    // The glyph, with empty alt text: the label stays the name a screen reader hears.
    expect(over('foil').content).toBe('"✦" / ""');
    // Regular has no glyph, so nothing is drawn over its count.
    expect(over('nonfoil').content).toBe('none');
  });

  it('keeps every target a whole control: − and + and the add button --ctl-h square', () => {
    show(counts(2, 1));
    const ctl = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctl-h'));
    const sizes = [
      button('Remove a foil copy of Arcane Signet'),
      button('Add a foil copy of Arcane Signet'),
      trigger()!,
    ].map((b) => b.getBoundingClientRect().height);
    expect(ctl).toBeGreaterThan(0);
    sizes.forEach((h) => expect(h).toBeGreaterThanOrEqual(ctl));
  });
});
