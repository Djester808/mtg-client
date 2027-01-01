import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SuggestFieldComponent } from './suggest-field.component';

describe('SuggestFieldComponent', () => {
  let fixture: ComponentFixture<SuggestFieldComponent>;
  let typed: string[];

  const set = (inputs: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };
  const field = () => fixture.nativeElement.querySelector('input') as HTMLInputElement;
  const rows = () =>
    Array.from(fixture.nativeElement.querySelectorAll('[role=option]'), (el) =>
      (el as HTMLElement).textContent!.trim(),
    );
  const type = (value: string) => {
    field().value = value;
    field().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  /** Whether the field took the key for itself: the form and the dialog then never act on it. */
  const press = (key: string): boolean => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    field().dispatchEvent(event);
    fixture.detectChanges();
    return event.defaultPrevented;
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(SuggestFieldComponent);
    document.body.appendChild(fixture.nativeElement);
    typed = [];
    fixture.componentInstance.valueChange.subscribe((value) => typed.push(value));
    set({ options: ['Trade', 'Ramp', 'Card draw'] });
  });
  afterEach(() => {
    fixture.nativeElement.remove();
    fixture.destroy();
  });

  const marked = () => {
    const id = field().getAttribute('aria-activedescendant');
    return id ? document.getElementById(id)!.textContent!.trim() : null;
  };
  const list = () => fixture.nativeElement.querySelector('[role=listbox]');

  it('opens on what is typed, with the rows that start with it, as the server answers', () => {
    expect(rows()).toEqual([]);
    type('RA');
    expect(rows()).toEqual(['Ramp']);
    type('c');
    expect(rows()).toEqual(['Card draw']);
    type('  ');
    expect(rows()).toEqual([]);
    expect(typed).toEqual(['RA', 'c', '  ']);
  });

  it('keeps the mark on its name when the answer moves the rows', () => {
    set({ options: ['Rally', 'Ramp', 'Rat'] });
    type('ra');
    press('ArrowDown');
    press('ArrowDown');
    set({ options: ['Ramp', 'Rat'] });
    expect(marked()).toBe('Ramp');
    expect(press('Enter')).toBeTrue();
    expect(field().value).toBe('Ramp');
  });

  it('drops the mark when its name has gone, and holds the next Enter once', () => {
    set({ options: ['Rally', 'Ramp', 'Rat'] });
    type('ra');
    press('ArrowDown');
    set({ options: ['Ramp', 'Rat'] });
    expect(marked()).toBeNull();
    expect(press('Enter')).toBeTrue();
    expect(field().value).toBe('ra');
    expect(press('Enter')).toBeFalse();
  });

  it('keeps Escape for itself while an answer is on its way', () => {
    set({ options: [], loading: true });
    type('zo');
    expect(press('Escape')).toBeTrue();
    expect(field().value).toBe('zo');
    expect(press('Escape')).toBeFalse();
  });

  it('draws no list while it has nothing to offer', () => {
    set({ options: [], loading: true });
    type('zo');
    expect(list()).toBeNull();
    expect(field().getAttribute('aria-expanded')).toBe('false');
    set({ options: ['Ramp'], loading: false });
    type('ramp');
    expect(list()).toBeNull();
    type('ram');
    expect(rows()).toEqual(['Ramp']);
    // A longer name beside the typed one is still an offer.
    set({ options: ['Ramp', 'Rampage'] });
    type('ramp');
    expect(rows()).toEqual(['Ramp', 'Rampage']);
  });

  it('keeps the failed line while the next letters are looked up', () => {
    const failed = () => fixture.nativeElement.querySelector('.line')?.textContent ?? null;
    set({ options: [], failed: 'Could not load tags.' });
    type('zz');
    set({ failed: '', loading: true });
    expect(failed()).toBe('Could not load tags.');
    set({ loading: false });
    expect(failed()).toBe('No match');
  });

  it('walks the rows with the arrows, round both ends, and takes one with Enter', () => {
    expect(press('ArrowDown')).toBeTrue();
    expect(rows().length).toBe(3);
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    expect(field().getAttribute('aria-activedescendant')).toMatch(/-0$/);
    press('ArrowUp');
    expect(field().getAttribute('aria-activedescendant')).toMatch(/-2$/);
    expect(press('Enter')).toBeTrue();
    expect(field().value).toBe('Card draw');
    expect(typed).toEqual(['Card draw']);
    expect(rows()).toEqual([]);
  });

  it('starts at the last row on Arrow Up', () => {
    press('ArrowUp');
    expect(field().getAttribute('aria-activedescendant')).toMatch(/-2$/);
  });

  it('leaves Enter to the form when no row is marked, and Escape when no list is open', () => {
    type('tra');
    expect(press('Enter')).toBeFalse();
    expect(rows()).toEqual([]);
    expect(press('Escape')).toBeFalse();
    type('trad');
    expect(press('Escape')).toBeTrue();
    expect(rows()).toEqual([]);
    expect(field().value).toBe('trad');
  });

  it('keeps the rows last shown while more are on their way', () => {
    type('r');
    set({ options: [], loading: true });
    expect(rows()).toEqual(['Ramp']);
    set({ loading: false });
    expect(rows()).toEqual([]);
  });

  it('keeps its rows between reads, and builds them again only when something changed', () => {
    type('r');
    const first = fixture.componentInstance.rows;
    fixture.detectChanges();
    expect(fixture.componentInstance.rows).toBe(first);
    set({ options: ['Ramp', 'Rat'] });
    expect(rows()).toEqual(['Ramp', 'Rat']);
  });

  const line = () => fixture.nativeElement.querySelector('.line')?.textContent ?? null;
  const blur = () => {
    field().dispatchEvent(new Event('blur'));
    fixture.detectChanges();
  };
  const said = () => fixture.nativeElement.querySelector('[role=status]').textContent;

  it('says in one line that it is loading, that nothing matches, or why it failed', () => {
    set({ options: [], loading: true, loadingText: 'Loading tags…' });
    type('zo');
    expect(line()).toBe('Loading tags…');
    expect(said()).toBe('Loading tags…');
    expect(field().getAttribute('aria-expanded')).toBe('false');
    set({ loading: false, emptyText: 'No saved tag. Add tag makes it.' });
    expect(line()).toBe('No saved tag. Add tag makes it.');
    set({ failed: 'Could not load tags.' });
    expect(line()).toBe('Could not load tags.');
    // Enter is the form's: the tag is made. A failed line is not Escape's to take.
    expect(press('Enter')).toBeFalse();
    expect(press('Escape')).toBeFalse();
    set({ failed: '' });
    type('zor');
    expect(press('Escape')).toBeTrue();
    expect(line()).toBeNull();
    expect(said()).toBe('');
    expect(press('Escape')).toBeFalse();
  });

  it('keeps the line when the field is left, so the button under it does not move', () => {
    set({ options: [], emptyText: 'No saved tag.' });
    type('zz');
    blur();
    expect(line()).toBe('No saved tag.');
  });

  it('says nothing when the only saved name is the one typed, or when nothing is asked', () => {
    set({ emptyText: 'No saved tag.' });
    expect(line()).toBeNull();
    type('ramp');
    expect(line()).toBeNull();
    type('   ');
    expect(line()).toBeNull();
    // A value the host set was not asked for.
    set({ value: 'zz' });
    expect(line()).toBeNull();
  });

  it('closes when it is left or turned off', () => {
    type('r');
    field().dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(rows()).toEqual([]);
    type('ra');
    set({ disabled: true });
    expect(rows()).toEqual([]);
  });
});
