import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { BinderSearchComponent } from './binder-search.component';

describe('Binder name suggestions', () => {
  let fixture: ComponentFixture<BinderSearchComponent>;
  let box: HTMLInputElement;
  const edited = jasmine.createSpy('edited');
  function key(name: string, isComposing = false): boolean {
    const event = new KeyboardEvent('keydown', { key: name, cancelable: true, isComposing });
    box.dispatchEvent(event);
    fixture.detectChanges();
    return event.defaultPrevented;
  }
  function type(value: string): void {
    box.value = value;
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
  function selected(): string | null {
    const row = fixture.nativeElement.querySelector('[aria-selected="true"]');
    expect(box.getAttribute('aria-activedescendant')).toBe(row?.id ?? null);
    return row?.textContent.trim() ?? null;
  }
  beforeEach(() => {
    edited.calls.reset();
    fixture = TestBed.createComponent(BinderSearchComponent);
    fixture.componentRef.setInput('cards', [
      { cardDetails: null },
      ...['Ice', 'Arc', 'Fire', 'Rock'].map((name) => ({
        cardDetails: { name, setCode: '', manaCost: '' },
      })),
    ]);
    fixture.componentRef.setInput('query', '');
    fixture.componentRef.setInput('error', '');
    fixture.componentInstance.edited.subscribe((value) => {
      edited(value);
      fixture.componentRef.setInput('query', value);
    });
    fixture.detectChanges();
    box = fixture.nativeElement.querySelector('input');
  });

  it('starts closed before focus and keeps the active option in view on reopen', fakeAsync(() => {
    expect(box.getAttribute('aria-expanded')).toBe('false');
    box.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(selected()).toBeNull();
    expect(box.getAttribute('aria-controls')).toMatch(/^binder-matches-\d+$/);
    key('Escape');
    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
    key('ArrowUp');
    tick(17);
    expect(selected()).toBe('Rock');
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
  }));

  it('scrolls once for rapid navigation and drops stale requests when editing or closing', fakeAsync(() => {
    type('c');
    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
    key('ArrowDown');
    key('ArrowDown');
    tick(17);
    expect(selected()).toBe('Ice');
    expect(scroll).toHaveBeenCalledTimes(1);
    key('ArrowUp');
    type('zz');
    tick(17);
    expect(scroll).toHaveBeenCalledTimes(1);
    type('c');
    key('ArrowDown');
    key('Escape');
    tick(17);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(box.getAttribute('aria-expanded')).toBe('false');
  }));

  it('cancels pending navigation on dismissal or destruction', fakeAsync(() => {
    const cancel = spyOn(window, 'cancelAnimationFrame').and.callThrough();
    type('c');
    key('ArrowUp');
    cancel.calls.reset();
    key('Escape');
    expect(cancel).toHaveBeenCalled();
    key('ArrowDown');
    cancel.calls.reset();
    fixture.destroy();
    expect(cancel).toHaveBeenCalled();
    tick(17);
  }));

  it('limits the popup to the available room and flips when the bottom edge is close', () => {
    const height = window.innerHeight;
    const rect = spyOn(box, 'getBoundingClientRect');
    rect.and.returnValue(new DOMRect(0, height - 150, 320, 44));
    type('c');
    const list: HTMLElement = fixture.nativeElement.querySelector('[role=listbox]');
    expect(list.classList.contains('above')).toBeTrue();
    expect(list.matches(':popover-open')).toBeTrue();
    expect(list.style.getPropertyValue('--anchor')).toBe('156px');
    expect(list.style.getPropertyValue('--width')).toBe('320px');
    expect(list.style.getPropertyValue('--left')).toBe('0px');
    expect(list.style.getPropertyValue('--space')).toBe(height - 164 + 'px');
    rect.and.returnValue(new DOMRect(0, 22, 320, 44));
    window.dispatchEvent(new Event('resize'));
    expect(list.classList.contains('above')).toBeFalse();
    expect(list.style.getPropertyValue('--anchor')).toBe('72px');
    expect(list.style.getPropertyValue('--space')).toBe(height - 80 + 'px');
    rect.and.returnValue(new DOMRect(0, height - 188, 320, 44));
    window.dispatchEvent(new Event('resize'));
    expect(list.classList.contains('above')).toBeFalse();
    rect.and.returnValue(new DOMRect(0, 40, 320, height - 80));
    window.dispatchEvent(new Event('resize'));
    expect(list.classList.contains('above')).toBeFalse();
  });

  it('spends Escape on an open list only, so Select mode under it stays on', () => {
    type('c');
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(key('Escape')).toBeTrue();
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(key('Escape')).toBeFalse();
  });

  it('wraps either way, reopens after Escape, and confirms the selected row', () => {
    type(' c ');
    expect(selected()).toBeNull();
    expect(key('ArrowUp')).toBeTrue();
    expect(selected()).toBe('Rock');
    key('ArrowDown');
    expect(selected()).toBe('Arc');
    key('ArrowUp');
    expect(selected()).toBe('Rock');
    key('ArrowUp');
    expect(selected()).toBe('Ice');
    key('Escape');
    expect(box.value).toBe(' c ');
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(key('ArrowDown')).toBeTrue();
    expect(selected()).toBe('Arc');
    key('ArrowDown');
    expect(selected()).toBe('Ice');
    expect(key('Enter')).toBeTrue();
    expect(edited).toHaveBeenCalledWith('Ice');
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(selected()).toBeNull();
  });

  it('leaves composition, blank text and nonmatching input alone', () => {
    type('   ');
    expect(key('Enter')).toBeFalse();
    type('C');
    expect(key('ArrowDown', true)).toBeFalse();
    expect(key('Enter', true)).toBeFalse();
    expect(key('Home')).toBeFalse();
    expect(selected()).toBeNull();
    expect(box.getAttribute('aria-expanded')).toBe('true');
    key('ArrowDown');
    type('Arc');
    expect(selected()).toBeNull();
    type('zz');
    expect(key('ArrowUp')).toBeFalse();
    expect(key('Enter')).toBeFalse();
    expect(edited.calls.allArgs()).toEqual([['   '], ['C'], ['Arc'], ['zz']]);
  });

  it('dismisses on blur and suppresses options during a query error', () => {
    type('c');
    key('ArrowDown');
    box.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(selected()).toBeNull();
    expect(box.getAttribute('aria-expanded')).toBe('false');
    box.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(box.getAttribute('aria-expanded')).toBe('true');
    fixture.componentRef.setInput('error', 'Bad pattern');
    fixture.detectChanges();
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain(
      'Bad pattern',
    );
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(key('Enter')).toBeFalse();
  });
});
