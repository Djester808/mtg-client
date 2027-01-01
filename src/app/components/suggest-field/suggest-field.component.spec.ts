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

  it('opens on what is typed, with the rows that hold it', () => {
    expect(rows()).toEqual([]);
    type('RA');
    expect(rows()).toEqual(['Trade', 'Ramp', 'Card draw']);
    type('ram');
    expect(rows()).toEqual(['Ramp']);
    type('  ');
    expect(rows()).toEqual([]);
    expect(typed).toEqual(['RA', 'ram', '  ']);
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
    expect(rows().length).toBe(3);
    set({ loading: false });
    expect(rows()).toEqual([]);
  });

  it('says one line while the first rows load', () => {
    set({ options: [] });
    set({ loading: true });
    type('r');
    const line = fixture.nativeElement.querySelector('[role=listbox] p') as HTMLElement;
    expect(line.textContent!.trim()).toBe('Loading…');
  });

  it('says why there are no rows, under the field', () => {
    set({ options: [], failed: 'Could not load tags.' });
    expect(fixture.nativeElement.querySelector('.failed').textContent).toBe('Could not load tags.');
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
