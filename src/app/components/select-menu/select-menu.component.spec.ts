import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SelectMenuComponent, SelectMenuOption } from './select-menu.component';

describe('SelectMenuComponent', () => {
  let fixture: ComponentFixture<SelectMenuComponent>;
  let component: SelectMenuComponent;

  const OPTIONS: SelectMenuOption[] = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta', title: 'Beta set' },
    { value: 'c', label: 'Gamma' },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [SelectMenuComponent] }).compileComponents();
    fixture = TestBed.createComponent(SelectMenuComponent);
    component = fixture.componentInstance;
    component.options = OPTIONS;
    fixture.detectChanges();
  });

  afterEach(() => TestBed.resetTestingModule());

  function button(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.asm-btn');
  }

  function menuItems(): HTMLButtonElement[] {
    // The open menu is re-parented to <body> so a transformed ancestor cannot capture
    // its position: fixed, so it is no longer inside the fixture's host element.
    return Array.from(document.querySelectorAll('.app-menu-item'));
  }

  it('opens its menu above a modal it sits in, and never below the page menu layer', () => {
    const host = fixture.nativeElement as HTMLElement,
      modal = document.createElement('div'),
      tile = document.createElement('div');
    modal.style.cssText = 'position: fixed; z-index: 1450';
    tile.style.cssText = 'position: relative; z-index: 2';
    document.body.appendChild(modal);
    modal.appendChild(tile);
    tile.appendChild(host);

    button().click();
    fixture.detectChanges();
    expect((document.querySelector('.asm-menu') as HTMLElement).style.zIndex).toBe('1451');
    button().click();
    fixture.detectChanges();

    modal.style.zIndex = '5';
    button().click();
    fixture.detectChanges();
    expect((document.querySelector('.asm-menu') as HTMLElement).style.zIndex).toBe('');
    expect(getComputedStyle(document.querySelector('.asm-menu')!).zIndex).toBe('400');
    button().click();
    modal.remove();
  });

  it('rises above the highest layered ancestor, counting only positioned ones', () => {
    const host = fixture.nativeElement as HTMLElement,
      outer = document.createElement('div'),
      inner = document.createElement('div'),
      flat = document.createElement('div');
    outer.style.cssText = 'position: fixed; z-index: 1000';
    inner.style.cssText = 'position: relative; z-index: 1450';
    // z-index on an unpositioned element creates no layer, so it must not lift the menu.
    flat.style.cssText = 'z-index: 9000';
    document.body.appendChild(outer);
    outer.appendChild(inner);
    inner.appendChild(flat);
    flat.appendChild(host);
    expect(SelectMenuComponent.layerOf(host)).toBe(1450);

    inner.style.zIndex = '400';
    outer.style.zIndex = '3';
    button().click();
    fixture.detectChanges();
    expect((document.querySelector('.asm-menu') as HTMLElement).style.zIndex).toBe('401');
    button().click();
    outer.remove();
    expect(SelectMenuComponent.layerOf(host)).toBeNull();
  });

  it('leaves the page menu layer alone when nothing around it is layered', () => {
    expect(SelectMenuComponent.layerOf(fixture.nativeElement)).toBeNull();
    button().click();
    fixture.detectChanges();
    expect((document.querySelector('.asm-menu') as HTMLElement).style.zIndex).toBe('');
    button().click();
  });

  it('pins a menu opened near the right edge 8 px short of it', () => {
    const host = fixture.nativeElement as HTMLElement;
    host.style.cssText = `position: fixed; top: 10px; left: ${window.innerWidth - 50}px; width: 200px`;
    button().click();
    const menu = fixture.componentInstance;
    expect(menu.menuX).toBe(window.innerWidth - menu.menuW - 8);
    expect(menu.menuMaxW).toBe(menu.menuW);
    button().click();

    host.style.left = '-300px';
    button().click();
    expect(menu.menuX).toBe(8);
    expect(menu.menuMaxW).toBe(window.innerWidth - 16);
    button().click();
  });

  it('shows a short button label when the option has one, and the full label in the menu', () => {
    fixture.componentRef.setInput('options', [
      {
        value: 'x',
        label: 'CLB #187 · Commander Legends: Battle for Baldur’s Gate',
        buttonLabel: 'CLB #187',
      },
    ]);
    fixture.componentRef.setInput('value', 'x');
    fixture.detectChanges();
    expect(button().querySelector('.asm-label')?.textContent?.trim()).toBe('CLB #187');

    button().click();
    expect(menuItems()[0].textContent).toContain('Battle for Baldur’s Gate');
    button().click();
  });

  it('keeps the open menu inside the screen, however long its labels', () => {
    fixture.componentRef.setInput('options', [{ value: 'x', label: 'word '.repeat(400) }]);
    fixture.detectChanges();
    button().click();
    const menu = document.querySelector('.asm-menu') as HTMLElement,
      r = menu.getBoundingClientRect();
    expect(r.right).toBeLessThanOrEqual(window.innerWidth - 8 + 0.5);
    expect(r.left).toBeGreaterThanOrEqual(8 - 0.5);
    button().click();
  });

  it('shows the placeholder until a value is selected', () => {
    // setInput, not direct assignment: the component is OnPush and a bare property
    // write would not mark it for check.
    fixture.componentRef.setInput('placeholder', 'SET');
    fixture.detectChanges();
    expect(button().textContent).toContain('SET');

    fixture.componentRef.setInput('value', 'b');
    fixture.detectChanges();
    expect(button().textContent).toContain('Beta');
  });

  it('names itself by its label and the current choice, and says when it is open', () => {
    expect(button().hasAttribute('aria-label')).toBeFalse();
    expect(button().getAttribute('aria-haspopup')).toBe('true');
    expect(button().getAttribute('aria-expanded')).toBe('false');
    fixture.componentRef.setInput('ariaLabel', 'Language');
    fixture.detectChanges();
    expect(button().getAttribute('aria-label')).toBe('Language: Select');
    fixture.componentRef.setInput('value', 'b');
    fixture.detectChanges();
    expect(button().getAttribute('aria-label')).toBe('Language: Beta');
    button().click();
    fixture.detectChanges();
    expect(button().getAttribute('aria-expanded')).toBe('true');
  });

  it('opens the menu with all options on click and emits opened', () => {
    const opened = jasmine.createSpy('opened');
    component.opened.subscribe(opened);

    button().click();
    fixture.detectChanges();

    expect(component.open).toBeTrue();
    expect(opened).toHaveBeenCalledTimes(1);
    expect(menuItems().map((b) => b.textContent!.trim())).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('marks the current value active in the menu', () => {
    component.value = 'c';
    button().click();
    fixture.detectChanges();

    const active = document.querySelectorAll('.app-menu-item.is-active');
    expect(active.length).toBe(1);
    expect(active[0].textContent!.trim()).toBe('Gamma');
  });

  it('picking an option emits valueChange and closes the menu', () => {
    const changed = jasmine.createSpy('valueChange');
    component.valueChange.subscribe(changed);

    button().click();
    fixture.detectChanges();
    menuItems()[1].click();
    fixture.detectChanges();

    expect(changed).toHaveBeenCalledOnceWith('b');
    expect(component.open).toBeFalse();
    expect(menuItems().length).toBe(0);
  });

  it('re-picking the current value closes without emitting', () => {
    const changed = jasmine.createSpy('valueChange');
    component.valueChange.subscribe(changed);
    component.value = 'a';

    button().click();
    fixture.detectChanges();
    menuItems()[0].click();
    fixture.detectChanges();

    expect(changed).not.toHaveBeenCalled();
    expect(component.open).toBeFalse();
  });

  it('does not open when disabled', () => {
    component.disabled = true;
    fixture.detectChanges();

    button().click();
    fixture.detectChanges();

    expect(component.open).toBeFalse();
  });

  it('closes on a click outside the component', () => {
    button().click();
    fixture.detectChanges();
    expect(component.open).toBeTrue();

    document.body.click();
    fixture.detectChanges();

    expect(component.open).toBeFalse();
  });

  it('closes on Escape', () => {
    button().click();
    fixture.detectChanges();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(component.open).toBeFalse();
  });

  // A dialog around the menu also hears Escape on the document. The menu is the innermost
  // layer, so it marks the Escape it used and says it is open; the dialog leaves either alone.
  it('marks an Escape it closes on as handled, and says while any menu is open', () => {
    const escape = () => {
      const e = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(e);
      fixture.detectChanges();
      return e.defaultPrevented;
    };
    expect(SelectMenuComponent.isAnyOpen()).toBeFalse();
    button().click();
    fixture.detectChanges();
    expect(SelectMenuComponent.isAnyOpen()).toBeTrue();

    expect(escape()).toBeTrue();
    expect(SelectMenuComponent.isAnyOpen()).toBeFalse();
    expect(escape()).toBeFalse();
  });

  it('closes when any scroll happens while open', () => {
    button().click();
    fixture.detectChanges();
    expect(component.open).toBeTrue();

    document.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    expect(component.open).toBeFalse();
  });

  it('shows the empty label when there are no options yet', () => {
    component.options = [];
    component.emptyLabel = 'Loading…';
    fixture.detectChanges();

    button().click();
    fixture.detectChanges();

    expect(document.querySelector('.app-menu-empty')!.textContent).toContain('Loading…');
  });

  // ---- The safe area (MtgEngine#259) ----------------------------------------------------
  // A desktop browser has no notch, so --safe-* stand in for env(safe-area-inset-*), which is
  // all they read on a phone. The menu must stay off the glass, not merely on the viewport.

  describe('on a notched screen', () => {
    const root = document.documentElement;
    const host = (): HTMLElement => fixture.nativeElement;
    /** The menu's box where it settles: app-menu-in starts it 4px higher. */
    function menu(): DOMRect {
      const el = document.querySelector<HTMLElement>('.asm-menu')!;
      el.style.animation = 'none';
      return el.getBoundingClientRect();
    }

    /** Pins the trigger, 140 wide and flush with the right edge, at `top`. */
    function parkTrigger(top: number): void {
      Object.assign(host().style, {
        position: 'fixed',
        right: '0',
        width: '140px',
        top: `${top}px`,
      });
    }

    afterEach(() =>
      ['right', 'bottom'].forEach((edge) => root.style.removeProperty(`--safe-${edge}`)),
    );

    it('opens from a bottom-right trigger without crossing the right or bottom inset', () => {
      root.style.setProperty('--safe-right', '40px');
      root.style.setProperty('--safe-bottom', '34px');
      // 130 below the trigger: room for the three options on a bare viewport, not above the
      // home indicator.
      parkTrigger(innerHeight - 130 - 30);

      button().click();
      fixture.detectChanges();

      const trigger = button().getBoundingClientRect();
      expect(menu().right).toBeLessThanOrEqual(root.clientWidth - 40);
      expect(menu().bottom).toBeLessThanOrEqual(root.clientHeight - 34);
      // Flipped above its trigger, and a short menu hugs it rather than floating off: its
      // height is estimated at 33px a row, so it lands within a row of the 4px gap.
      const gap = trigger.top - menu().bottom;
      expect(gap).toBeGreaterThanOrEqual(4);
      expect(gap).toBeLessThan(4 + 33);
    });

    it('scrolls rather than run under the home indicator when it can only open downward', () => {
      component.options = Array.from({ length: 20 }, (_, i) => ({ value: `${i}`, label: `${i}` }));
      fixture.detectChanges();
      parkTrigger(40);
      const bottomInset = innerHeight - 40 - 30 - 150;
      root.style.setProperty('--safe-bottom', `${bottomInset}px`);

      button().click();
      fixture.detectChanges();

      expect(menu().top).toBeGreaterThan(button().getBoundingClientRect().bottom);
      expect(menu().bottom).toBeLessThanOrEqual(root.clientHeight - bottomInset);
    });
  });
});
