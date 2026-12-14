import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MenuKeysDirective } from './menu-keys.directive';

@Component({
  standalone: true,
  imports: [MenuKeysDirective],
  template: `
    <button class="trigger">Options</button>
    @if (open) {
      <div role="menu" appMenuKeys (menuClose)="close()">
        <!-- Radio and checkbox items are menu items too (the deck format menu uses radios). -->
        <button role="menuitem">Rename</button>
        <button role="menuitemradio" aria-checked="true">Cover</button>
        <button role="menuitem" disabled>Unavailable</button>
        <button role="menuitemcheckbox" aria-checked="false">Delete</button>
      </div>
    }
  `,
})
class MenuHostComponent {
  open = true;
  closes = 0;
  close(): void {
    this.closes++;
  }
}

describe('MenuKeysDirective', () => {
  let fixture: ComponentFixture<MenuHostComponent>;
  let menu: HTMLElement;
  let items: HTMLButtonElement[];

  const press = (key: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    (document.activeElement ?? menu).dispatchEvent(event);
    return event;
  };
  const focused = (): string => (document.activeElement as HTMLElement).textContent!.trim();

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MenuHostComponent] });
    fixture = TestBed.createComponent(MenuHostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    menu = fixture.nativeElement.querySelector('[role="menu"]');
    items = Array.from(menu.querySelectorAll('button'));
  });

  afterEach(() => {
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });

  it('moves focus to the first item when the menu opens', () => {
    expect(document.activeElement).toBe(items[0]);
  });

  it('ArrowDown steps to the next enabled item and wraps from the last to the first', () => {
    expect(press('ArrowDown').defaultPrevented).toBeTrue();
    expect(focused()).toBe('Cover');
    press('ArrowDown');
    expect(focused()).toBe('Delete');
    press('ArrowDown');
    expect(focused()).toBe('Rename');
  });

  it('ArrowUp steps back and wraps from the first item to the last', () => {
    expect(press('ArrowUp').defaultPrevented).toBeTrue();
    expect(focused()).toBe('Delete');
    press('ArrowUp');
    expect(focused()).toBe('Cover');
  });

  it('Home and End jump to the first and last enabled items', () => {
    items[1].focus();
    press('End');
    expect(focused()).toBe('Delete');
    press('Home');
    expect(focused()).toBe('Rename');
  });

  it('ArrowDown from outside the items starts at the first, ArrowUp at the last', () => {
    menu.setAttribute('tabindex', '-1');
    menu.focus();
    press('ArrowDown');
    expect(focused()).toBe('Rename');
    menu.focus();
    press('ArrowUp');
    expect(focused()).toBe('Delete');
  });

  it('Escape asks to close once, and the key stops at the menu', () => {
    const outside = jasmine.createSpy('outside keydown');
    document.addEventListener('keydown', outside);
    const event = press('Escape');
    document.removeEventListener('keydown', outside);
    expect(fixture.componentInstance.closes).toBe(1);
    expect(event.defaultPrevented).toBeTrue();
    expect(outside).not.toHaveBeenCalled();
  });

  it('Tab asks to close once and lets the browser move focus on', () => {
    const event = press('Tab');
    expect(fixture.componentInstance.closes).toBe(1);
    expect(event.defaultPrevented).toBeFalse();
  });

  it('other keys neither move focus nor close the menu', () => {
    const event = press('a');
    expect(document.activeElement).toBe(items[0]);
    expect(event.defaultPrevented).toBeFalse();
    expect(fixture.componentInstance.closes).toBe(0);
  });
});
