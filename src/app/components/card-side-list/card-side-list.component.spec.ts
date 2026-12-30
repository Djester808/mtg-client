import { BreakpointsService } from '../../shared/breakpoints.service';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { CardSideListComponent } from './card-side-list.component';
import { CollectionCardDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';

function makeEntry(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'entry-1',
    oracleId: 'oracle-1',
    scryfallId: 'scry-1',
    quantity: 2,
    quantityFoil: 0,
    notes: null,
    board: 'main',
    addedAt: '2026-01-01T00:00:00Z',
    cardDetails: makeCard({ oracleId: 'oracle-1', name: 'Krenko, Mob Boss' }),
    ...overrides,
  };
}

describe('CardSideListComponent', () => {
  let fixture: ComponentFixture<CardSideListComponent>;
  let component: CardSideListComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CardSideListComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(CardSideListComponent);
    component = fixture.componentInstance;
  });

  it('renders one row per entry with total quantity and name', () => {
    fixture.componentRef.setInput('cards', [makeEntry({ quantity: 2, quantityFoil: 1 })]);
    fixture.detectChanges();

    const row = fixture.nativeElement.querySelector('.side-list-row');
    expect(row).toBeTruthy();
    expect(row.getAttribute('data-oracle-id')).toBe('oracle-1');
    expect(row.querySelector('.row-qty').textContent.trim()).toBe('3x');
    expect(row.querySelector('.row-name').textContent).toContain('Krenko, Mob Boss');
  });

  it('shows separate normal and foil counts in foil mode', () => {
    fixture.componentRef.setInput('foilMode', true);
    fixture.componentRef.setInput('cards', [makeEntry({ quantity: 2, quantityFoil: 1 })]);
    fixture.detectChanges();

    const pills = fixture.nativeElement.querySelectorAll('.row-qty');
    expect(pills.length).toBe(2);
    expect(pills[0].textContent.trim()).toBe('2x');
    expect(pills[1].textContent.trim()).toBe('✦1 foil');
  });

  it('hides the foil glyph from a screen reader and speaks the finish word instead', () => {
    fixture.componentRef.setInput('foilMode', true);
    fixture.componentRef.setInput('cards', [makeEntry({ quantity: 0, quantityFoil: 1 })]);
    fixture.detectChanges();

    const pill: HTMLElement = fixture.nativeElement.querySelector('.row-qty--foil');
    expect(pill.querySelector('[aria-hidden="true"]')!.textContent).toBe('✦');
    expect(pill.querySelector('.sr-only')!.textContent!.trim()).toBe('foil');
    const sep: HTMLElement = fixture.nativeElement.querySelector('.row-ctrl-sep');
    expect(sep.getAttribute('aria-hidden')).toBe('true');
  });

  it('turns off the foil minus at 0 and says why', () => {
    fixture.componentRef.setInput('foilMode', true);
    fixture.componentRef.setInput('cards', [makeEntry({ quantity: 2, quantityFoil: 0 })]);
    fixture.detectChanges();
    const minus: HTMLButtonElement = fixture.nativeElement.querySelector('.row-dec.row-foil');
    const removed = jasmine.createSpy();
    component.rowDecFoil.subscribe(removed);
    expect(minus.getAttribute('aria-disabled')).toBe('true');
    expect(minus.getAttribute('aria-label')).toBe('Remove one foil Krenko, Mob Boss: none owned');
    expect(minus.disabled).toBeFalse();
    minus.click();
    expect(removed).not.toHaveBeenCalled();
  });

  it('turns off the regular minus on a foil-only card, says why and keeps the total', () => {
    const show = (quantity: number, quantityFoil: number) => {
      fixture.componentRef.setInput('foilMode', true);
      fixture.componentRef.setInput('cards', [makeEntry({ quantity, quantityFoil })]);
      fixture.detectChanges();
      const row = fixture.nativeElement.querySelector('.side-list-row');
      const minus: HTMLButtonElement = row.querySelector('.row-dec');
      return [
        minus.getAttribute('aria-disabled'),
        minus.getAttribute('aria-label'),
        row.querySelector('app-count-tab').getAttribute('aria-label'),
      ];
    };
    expect(show(1, 2)).toEqual([null, 'Remove one regular Krenko, Mob Boss', '1 regular · 2 foil']);
    expect(show(0, 2)).toEqual([
      'true',
      'Remove one regular Krenko, Mob Boss: none owned',
      '2 foil',
    ]);
    // Off, but still focusable: a minus that reaches zero keeps focus, and a press does nothing.
    const minus: HTMLButtonElement = fixture.nativeElement.querySelector('.row-dec');
    const removed = jasmine.createSpy();
    component.rowDec.subscribe(removed);
    expect(minus.disabled).toBeFalse();
    minus.click();
    expect(removed).not.toHaveBeenCalled();
  });

  it('gives a finger on a hover device the sheet instead of a count or a preview', () => {
    const cards = [makeEntry()];
    fixture.componentRef.setInput('cards', cards);
    fixture.detectChanges();
    spyOn(TestBed.inject(BreakpointsService), 'isTouch').and.returnValue(false);
    const counts = jasmine.createSpy('counts');
    const added = jasmine.createSpy('added');
    component.rowCounts.subscribe(counts);
    component.rowInc.subscribe(added);
    const row: HTMLElement = fixture.nativeElement.querySelector('.side-list-row');
    const tap = (el: Element, pointerType: string) =>
      el.dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType }));
    tap(row, 'touch');
    tap(row.querySelector('.row-inc')!, 'touch');
    expect(counts.calls.allArgs()).toEqual([[cards[0]], [cards[0]]]);
    expect(added).not.toHaveBeenCalled();
    expect(component.expandedId).toBeNull();
    tap(row.querySelector('.row-inc')!, 'mouse');
    expect(added).toHaveBeenCalledOnceWith(cards[0]);
  });

  it('requests counts for the chosen narrow row without expanding a preview', () => {
    const cards = [makeEntry(), makeEntry({ id: 'second' })];
    fixture.componentRef.setInput('cards', cards);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('[data-tile-key="second"] .card-open');
    expect(button).withContext('quantity sheet trigger').not.toBeNull();
    const counts = jasmine.createSpy();
    component.rowCounts.subscribe(counts);
    button.click();
    expect(counts).toHaveBeenCalledOnceWith(cards[1]);
    expect(component.expandedId).toBeNull();
  });

  it('allows a tap only when it ends over the same count button, including its icon', () => {
    fixture.componentRef.setInput('cards', [makeEntry()]);
    fixture.detectChanges();
    const row = fixture.nativeElement.querySelector('.side-list-row');
    const plus = row.querySelector('.row-inc');
    const icon = plus.querySelector('i');
    const hit = spyOn(document, 'elementFromPoint');
    for (const [start, end, allowed] of [
      [plus, icon, true],
      [icon, plus, true],
      [plus, row.querySelector('.row-dec'), false],
      [plus, row.querySelector('.row-ctrls'), false],
      [plus, null, false],
    ]) {
      hit.and.returnValue(end);
      const finger = new Touch({ identifier: 1, target: start, clientX: 32, clientY: 47 });
      const tap = new TouchEvent('touchend', {
        bubbles: true,
        cancelable: true,
        changedTouches: [finger],
      });
      expect(start.dispatchEvent(tap))
        .withContext(end?.className ?? 'outside')
        .toBe(allowed);
      expect(hit).toHaveBeenCalledWith(32, 47);
    }
  });

  it('expands the card preview on a single click, not the modal', fakeAsync(() => {
    // tick() does not advance performance.now(), so drive the click clock directly.
    let clock = 1000;
    spyOn(performance, 'now').and.callFake(() => clock);
    fixture.componentRef.setInput('cards', [makeEntry()]);
    fixture.detectChanges();
    const opened: CollectionCardDto[] = [];
    component.rowOpen.subscribe((c) => opened.push(c));

    fixture.nativeElement.querySelector('.side-list-row').click();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.row-card-preview app-tile-art')?.textContent,
    ).toContain('Krenko, Mob Boss');
    expect(opened.length).toBe(0);

    // A later, unhurried click plays the exit animation, then removes the preview.
    clock = 2000;
    fixture.nativeElement.querySelector('.side-list-row').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.row-card-preview.is-closing')).toBeTruthy();
    tick(300);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.row-card-preview')).toBeFalsy();
    expect(opened.length).toBe(0);
  }));

  it('emits rowOpen on a quick double click and collapses the preview', fakeAsync(() => {
    fixture.componentRef.setInput('cards', [makeEntry()]);
    fixture.detectChanges();
    const opened: CollectionCardDto[] = [];
    component.rowOpen.subscribe((c) => opened.push(c));

    const row = fixture.nativeElement.querySelector('.side-list-row');
    row.click();
    row.click();
    fixture.detectChanges();
    expect(opened.length).toBe(1);
    expect(opened[0].oracleId).toBe('oracle-1');
    tick(300);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.row-card-preview')).toBeFalsy();
  }));

  it('never expands or opens from the quantity controls', () => {
    fixture.componentRef.setInput('cards', [makeEntry()]);
    fixture.detectChanges();
    const opened: CollectionCardDto[] = [];
    component.rowOpen.subscribe((c) => opened.push(c));

    fixture.nativeElement.querySelector('.row-ctrls').click();
    fixture.detectChanges();
    expect(opened.length).toBe(0);
    expect(fixture.nativeElement.querySelector('.row-card-preview')).toBeFalsy();
  });

  it('emits inc/dec for the plain pair and the foil pair', () => {
    fixture.componentRef.setInput('foilMode', true);
    fixture.componentRef.setInput('cards', [makeEntry({ quantity: 1, quantityFoil: 1 })]);
    fixture.detectChanges();
    const events: string[] = [];
    component.rowInc.subscribe(() => events.push('inc'));
    component.rowDec.subscribe(() => events.push('dec'));
    component.rowIncFoil.subscribe(() => events.push('incFoil'));
    component.rowDecFoil.subscribe(() => events.push('decFoil'));

    const btns = fixture.nativeElement.querySelectorAll('.row-btn');
    expect(btns.length).toBe(4);
    btns.forEach((b: HTMLButtonElement) => b.click());
    expect(events).toEqual(['dec', 'inc', 'decFoil', 'incFoil']);
  });

  it('pulses a row by oracle id and clears the pulse afterwards', fakeAsync(() => {
    fixture.componentRef.setInput('cards', [makeEntry()]);
    fixture.detectChanges();

    component.pulse('oracle-1');
    tick();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.side-list-row.is-pulsed')).toBeTruthy();

    tick(700);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.side-list-row.is-pulsed')).toBeFalsy();
  }));

  it('shows the empty text when there are no cards', () => {
    fixture.componentRef.setInput('emptyText', 'Nothing here');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.side-list-empty').textContent).toContain(
      'Nothing here',
    );
  });
});
