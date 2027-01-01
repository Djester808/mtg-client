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

  it('starts empty, under its own ids, and names its list "Suggestions"', () => {
    const other = TestBed.createComponent(SuggestFieldComponent);
    document.body.appendChild(other.nativeElement);
    other.detectChanges();
    const input: HTMLInputElement = other.nativeElement.querySelector('input');
    expect([input.name, input.placeholder, input.value]).toEqual(['', '', '']);
    expect(input.id).toMatch(/^suggest-\d+-input$/);
    expect(input.id).not.toBe(field().id);
    // Nothing was handed to it: no row, and no answer on its way.
    input.value = 'S';
    input.dispatchEvent(new Event('input'));
    other.detectChanges();
    expect(other.nativeElement.querySelector('[role=option]')).toBeNull();
    expect(other.nativeElement.querySelector('.line').textContent).toBe('No match');
    other.nativeElement.remove();
    other.destroy();
    type('r');
    expect(list().getAttribute('aria-label')).toBe('Suggestions');
    expect(field().getAttribute('aria-controls')).toBe(list().id);
    expect(field().id).toBe(list().id + '-input');
  });

  it('keeps a row’s button under its name when an answer moves it', () => {
    type('r');
    set({ options: ['Rat', 'Ramp'] });
    const ramp = () =>
      Array.from(fixture.nativeElement.querySelectorAll('[role=option]') as NodeList).find(
        (el) => el.textContent!.trim() === 'Ramp',
      );
    const first = ramp();
    set({ options: ['Ramp'] });
    expect(ramp()).toBe(first);
  });

  it('leaves a composing key to the input method', () => {
    type('r');
    for (const key of ['Enter', 'Escape', 'ArrowDown']) {
      const event = new KeyboardEvent('keydown', { key, isComposing: true, cancelable: true });
      field().dispatchEvent(event);
      fixture.detectChanges();
      expect(event.defaultPrevented).withContext(key).toBeFalse();
      expect(rows()).withContext(key).toEqual(['Ramp']);
    }
  });

  it('keeps Escape from the dialog only while it has something to dismiss', () => {
    let heard = 0;
    const listen = () => heard++;
    document.body.addEventListener('keydown', listen);
    type('r');
    press('Escape');
    expect(heard).toBe(0);
    press('Escape');
    expect(heard).toBe(1);
    document.body.removeEventListener('keydown', listen);
  });

  /** Marks a row and takes it away with an answer: the next Enter is held. */
  const loseTheMark = () => {
    set({ options: ['Rally', 'Ramp'] });
    type('ra');
    press('ArrowDown');
    set({ options: ['Ramp'] });
  };

  it('hands Enter back to the form after a new letter, or once the field was left', () => {
    loseTheMark();
    type('ram');
    expect(press('Enter')).toBeFalse();
    loseTheMark();
    blur();
    expect(press('Enter')).toBeFalse();
    loseTheMark();
    set({ options: [] });
    press('ArrowDown');
    expect(press('Enter')).toBeFalse();
  });

  it('marks nothing on an arrow with no row to mark', () => {
    set({ options: [], loading: true });
    type('zz');
    expect(press('ArrowDown')).toBeTrue();
    set({ loading: false });
    expect(press('Enter')).toBeFalse();
  });

  it('brings the marked row into a short list, and stops following scrolls when it goes', () => {
    set({ options: Array.from({ length: 20 }, (_, i) => 'Ramp ' + i) });
    type('r');
    expect(list().matches(':popover-open')).toBeTrue();
    Object.assign(list().style, { maxHeight: '60px', overflowY: 'auto' });
    press('ArrowUp');
    expect(list().scrollTop).toBeGreaterThan(0);
    const fit = spyOn(fixture.componentInstance, 'fit');
    document.body.dispatchEvent(new Event('scroll'));
    expect(fit).toHaveBeenCalledTimes(1);
    // The list's own scroll moves nothing.
    list().dispatchEvent(new Event('scroll'));
    expect(fit).toHaveBeenCalledTimes(1);
    fixture.componentInstance.ngOnDestroy();
    document.body.dispatchEvent(new Event('scroll'));
    expect(fit).toHaveBeenCalledTimes(1);
  });

  it('keeps the list as wide as the field where the host asks for it', () => {
    const wide = () => list().getBoundingClientRect().width;
    const input = () => field().getBoundingClientRect().width;
    fixture.nativeElement.style.width = '480px';
    field().style.width = '100%';
    set({ fitField: true });
    type('r');
    expect(wide()).toBeCloseTo(input(), 0);
  });

  it('read only: keeps the focus, shows no list and takes no key for itself', () => {
    field().focus();
    type('r');
    set({ readOnly: true });
    expect(field().readOnly).toBeTrue();
    expect(document.activeElement).toBe(field());
    expect(rows()).toEqual([]);
    expect(press('ArrowDown')).toBeFalse();
    expect(rows()).toEqual([]);
    expect(press('Enter')).toBeFalse();
    set({ readOnly: false });
    expect(field().readOnly).toBeFalse();
    press('ArrowDown');
    expect(rows()).toEqual(['Ramp']);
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
