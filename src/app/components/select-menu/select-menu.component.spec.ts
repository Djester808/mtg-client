import { Component, signal } from '@angular/core';
import { FormControl, FormsModule, NgModel, ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { BreakpointsService, PHONE_QUERY } from '../../shared/breakpoints.service';
import { ErrorHandler } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { ComponentFixture, fakeAsync, tick, TestBed } from '@angular/core/testing';
import { setPointer, styledFrame } from '../../testing/styled-frame';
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

  it('can open and close when the rendered menu is unavailable to lift', () => {
    const host: HTMLElement = fixture.nativeElement;
    const query = host.querySelector.bind(host);
    spyOn(host, 'querySelector').and.callFake((selector: string) =>
      selector === '.asm-menu' ? null : query(selector),
    );
    component.toggle(new Event('click'));
    expect(component.open).toBeTrue();
    component.toggle(new Event('click'));
    expect(component.open).toBeFalse();
  });

  it('gives 8 px above and below only once its words wrap', async () => {
    const label: HTMLElement = fixture.nativeElement.querySelector('.asm-label');
    // The observer reports after layout, and the class follows it.
    const drawn = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    document.body.append(fixture.nativeElement);
    label.style.lineHeight = '20px';
    await drawn();
    expect(button().classList).not.toContain('is-wrapped');
    expect(getComputedStyle(button()).paddingTop).toBe('1px');
    label.style.height = '40px';
    await drawn();
    expect(getComputedStyle(button()).paddingTop).toBe('8px');
    fixture.nativeElement.remove();
  });

  it('can be destroyed without opening', () => {
    expect(() => fixture.destroy()).not.toThrow();
  });

  function button(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.asm-btn');
  }

  function menuItems(): HTMLButtonElement[] {
    // The open menu is re-parented to <body> so a transformed ancestor cannot capture
    // its position: fixed, so it is no longer inside the fixture's host element.
    return Array.from(document.querySelectorAll('[role=listbox] .app-menu-item'));
  }

  it('prefixes only the closed label and keeps the full board choice for speech and the list', () => {
    fixture.componentRef.setInput('options', [
      { value: 'main', label: 'Main (10)', buttonPrefix: 'To', buttonLabel: 'Main' },
      { value: 'side', label: 'Side (2)' },
    ]);
    fixture.componentRef.setInput('value', 'main');
    fixture.componentRef.setInput('ariaLabel', 'Board');
    fixture.detectChanges();
    expect(button().textContent?.trim().replace(/\s+/g, ' ')).toBe('To Main');
    expect(button().getAttribute('aria-label')).toBe('Board: Main (10)');
    button().click();
    fixture.detectChanges();
    expect(menuItems().map((item) => item.textContent?.trim())).toEqual(['Main (10)', 'Side (2)']);
  });

  it('opens its menu above a modal it sits in, and never below the page menu layer', () => {
    const host = fixture.nativeElement as HTMLElement,
      modal = document.createElement('div'),
      tile = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    modal.style.cssText = 'position: fixed; z-index: 1450';
    tile.style.cssText = 'position: relative; z-index: 2';
    document.body.appendChild(modal);
    modal.appendChild(tile);
    tile.appendChild(host);

    button().click();
    fixture.detectChanges();
    expect(modal.querySelector(':scope > .asm-menu')).toBeTruthy();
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
    const menu = () => document.querySelector<HTMLElement>('.asm-menu:not([data-leaving])')!;
    const width = menu().offsetWidth;
    expect(width).toBeGreaterThanOrEqual(button().offsetWidth);
    expect(menu().offsetLeft).toBe(document.documentElement.clientWidth - width - 8);
    button().click();

    host.style.left = '-300px';
    button().click();
    expect(menu().offsetLeft).toBe(8);
    expect(menu().style.maxWidth).toBe(document.documentElement.clientWidth - 16 + 'px');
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

  it('keeps a full-width button and its list one width, however long a label', () => {
    fixture.componentRef.setInput('options', [{ value: 'x', label: 'W'.repeat(200) }]);
    fixture.componentInstance.value = 'y';
    fixture.nativeElement.style.cssText = '--owner-full-width: 100%; width: 300px';
    fixture.detectChanges();
    button().click();
    const menu = document.querySelector('.asm-menu') as HTMLElement;
    expect(menu.offsetWidth).toBe(button().offsetWidth);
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
    expect(button().getAttribute('aria-haspopup')).toBe('listbox');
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

  // ---- A screen reader's listbox (mtg-client#98 review) ----------------------------------
  // Focus stays on the trigger; aria-activedescendant names the highlighted option, so the
  // reader announces each option as the arrows reach it.

  function key(k: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const e = new KeyboardEvent('keydown', { key: k, cancelable: true, bubbles: true, ...init });
    button().dispatchEvent(e);
    fixture.detectChanges();
    return e;
  }

  function highlighted(): string | null {
    const id = button().getAttribute('aria-activedescendant');
    return id ? document.getElementById(id)!.textContent!.trim() : null;
  }

  it('opens a listbox of options, named like the trigger, with the current one selected', () => {
    fixture.componentRef.setInput('ariaLabel', 'Language');
    fixture.componentRef.setInput('value', 'b');
    fixture.detectChanges();
    expect(button().hasAttribute('aria-controls')).toBeFalse();
    expect(button().hasAttribute('aria-activedescendant')).toBeFalse();

    button().click();
    fixture.detectChanges();

    const list = document.querySelector('.asm-menu [role=listbox]')!;
    expect(list.getAttribute('role')).toBe('listbox');
    expect(button().getAttribute('role')).toBe('combobox');
    expect(list.getAttribute('aria-label')).toBe('Language');
    expect(button().getAttribute('aria-controls')).toBe(list.id);
    expect(list.id).not.toBe('');
    expect(menuItems().map((o) => o.getAttribute('role'))).toEqual(['option', 'option', 'option']);
    expect(menuItems().map((o) => o.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(menuItems().map((o) => o.tabIndex)).toEqual([-1, -1, -1]);
    expect(highlighted()).toBe('Beta');
  });

  // Headless Chrome may report a touch pointer even at desktop width.
  for (const [width, pointer, height] of [
    [1280, 'mouse', 36],
    [1280, 'touch', 44],
    [375, 'mouse', 44],
  ] as const) {
    it(`sizes every option to ${height}px at ${width}px with a ${pointer} pointer`, async () => {
      button().click();
      fixture.detectChanges();
      const f = await styledFrame(width, 667);
      try {
        setPointer(f, pointer);
        f.doc.body.innerHTML = document.querySelector('.asm-menu')!.outerHTML;
        const options = f.doc.querySelectorAll<HTMLElement>('.app-menu-item');
        expect(Array.from(options, (o) => o.offsetHeight)).toEqual([height, height, height]);
      } finally {
        f.frame.remove();
      }
    });
  }

  it('gives each menu its own option ids', () => {
    const listId = (b: HTMLButtonElement, f: { detectChanges(): void }) => {
      b.click();
      f.detectChanges();
      const id = b.getAttribute('aria-controls');
      b.click();
      f.detectChanges();
      return id;
    };
    const other = TestBed.createComponent(SelectMenuComponent);
    other.componentInstance.options = OPTIONS;
    other.detectChanges();
    const first = listId(button(), fixture);
    const second = listId(other.nativeElement.querySelector('.asm-btn'), other);
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    other.destroy();
  });

  it('moves the active option with the arrows, Home and End, and keeps it on the list', () => {
    expect(key('ArrowDown').defaultPrevented).toBeTrue();
    expect(highlighted()).toBeNull();
    key('ArrowDown');
    expect(highlighted()).toBe('Alpha');
    key('ArrowDown');
    expect(highlighted()).toBe('Beta');
    expect(key('End').defaultPrevented).toBeTrue();
    expect(highlighted()).toBe('Gamma');
    key('ArrowDown');
    expect(highlighted()).toBe('Gamma');
    expect(key('Home').defaultPrevented).toBeTrue();
    expect(highlighted()).toBe('Alpha');
    key('ArrowUp');
    expect(highlighted()).toBe('Alpha');
    key('End');
    key('ArrowUp');
    expect(highlighted()).toBe('Beta');
  });

  // The View panel is a scrolling popover, and its opening transform makes it the containing
  // block of the fixed menu parked inside it. scrollIntoView scrolled that panel as well,
  // which moved the trigger and closed the menu (MtgEngine#470).
  it('scrolls only its option list to the option it reaches, never a panel around it', () => {
    component.options = Array.from({ length: 20 }, (_, i) => ({
      value: 'v' + i,
      label: 'Option ' + i,
    }));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const panel = document.createElement('div');
    panel.setAttribute('popover', 'manual');
    panel.style.cssText =
      'transform: translateZ(0); overflow: auto; inset: 0 auto auto 0; margin: 0; width: 300px; height: 120px;';
    host.before(panel);
    panel.append(host);
    panel.showPopover();
    try {
      button().click();
      fixture.detectChanges();
      const list = panel.querySelector('.asm-menu .choices') as HTMLElement;
      const shown = (i: number) => {
        const l = list.getBoundingClientRect();
        const r = menuItems()[i].getBoundingClientRect();
        return r.top >= l.top - 0.5 && r.bottom <= l.bottom + 0.5;
      };
      expect(shown(19)).toBeFalse();
      const items = menuItems();

      key('ArrowDown');
      key('ArrowDown');
      expect(list.scrollTop).withContext('an option already in view').toBe(0);
      // An option the bottom fade would cover comes up clear of its 24px, not further
      // (MtgEngine#1018).
      const next = items.findIndex((o) => o.offsetTop + o.offsetHeight > list.clientHeight - 24);
      while (component.activeIdx < next) key('ArrowDown');
      expect(list.scrollTop).toBe(
        items[next].offsetTop + items[next].offsetHeight + 24 - list.clientHeight,
      );
      // And back up, clear of the top one.
      key('End');
      while (component.activeIdx > 3) key('ArrowUp');
      expect(list.scrollTop).toBe(items[3].offsetTop - 24);
      key('Home');

      // A list too short for two whole fades shares what room it has: the row is centred.
      list.style.maxHeight = items[0].offsetHeight + 22 + 'px';
      list.scrollTop = 0;
      while (component.activeIdx < 5) key('ArrowDown');
      const spare = list.clientHeight - items[5].offsetHeight;
      expect(list.scrollTop).toBe(items[5].offsetTop - spare / 2);

      // Shorter than a row, it shows the row's end, as a list with no fade would.
      list.style.maxHeight = items[0].offsetHeight - 8 + 'px';
      key('ArrowDown');
      expect(list.scrollTop).toBe(items[6].offsetTop + items[6].offsetHeight - list.clientHeight);
      list.style.maxHeight = '';

      key('End');
      expect(shown(19)).toBeTrue();
      expect(panel.scrollTop).toBe(0);
      const end = list.scrollTop;
      key('ArrowUp');
      expect(list.scrollTop).withContext('an option already in view').toBe(end);

      key('Home');
      expect(shown(0)).toBeTrue();
      expect(list.scrollTop).toBe(0);
      expect(panel.scrollTop).toBe(0);
    } finally {
      panel.hidePopover();
      panel.replaceWith(host);
    }
  });

  it('takes Home and End quietly in an open menu that has no options yet', () => {
    component.options = [];
    fixture.detectChanges();
    button().click();
    fixture.detectChanges();
    // A throw inside a key listener reaches Angular's ErrorHandler, not the dispatcher.
    const reported = spyOn(TestBed.inject(ErrorHandler), 'handleError');
    key('End');
    key('Home');
    expect(reported).not.toHaveBeenCalled();
    expect(component.open).toBeTrue();
  });

  it('leaves Home and End alone while closed', () => {
    expect(key('Home').defaultPrevented).toBeFalse();
    expect(key('End').defaultPrevented).toBeFalse();
    expect(component.open).toBeFalse();
  });

  it('jumps to the next option starting with a typed letter, and builds a word from quick typing', () => {
    component.options = [
      { value: 'en', label: 'English' },
      { value: 'de', label: 'German' },
      { value: 'el', label: 'Greek' },
      { value: 'ja', label: 'Japanese' },
    ];
    button().click();
    fixture.detectChanges();
    const at = (t: number) => ({ value: t });
    const type = (k: string, t: number, init: KeyboardEventInit = {}) => {
      const e = new KeyboardEvent('keydown', { key: k, cancelable: true, bubbles: true, ...init });
      Object.defineProperty(e, 'timeStamp', at(t));
      button().dispatchEvent(e);
      fixture.detectChanges();
      return e;
    };

    expect(type('g', 1000).defaultPrevented).toBeTrue();
    expect(highlighted()).toBe('German');
    type('g', 1100);
    expect(highlighted()).toBe('Greek');
    type('g', 1200);
    expect(highlighted()).toBe('German');
    // A second later the letters start a new word.
    type('J', 2200);
    expect(highlighted()).toBe('Japanese');
    type('g', 3400);
    type('r', 3500);
    expect(highlighted()).toBe('Greek');
    type('e', 3600);
    expect(highlighted()).toBe('Greek');
    // A letter nothing starts with leaves the highlight where it is.
    type('x', 5000);
    expect(highlighted()).toBe('Greek');
    // Shortcuts and Space are not typing.
    expect(type('e', 6000, { ctrlKey: true }).defaultPrevented).toBeFalse();
    expect(type('e', 6100, { metaKey: true }).defaultPrevented).toBeFalse();
    expect(type('e', 6200, { altKey: true }).defaultPrevented).toBeFalse();
    expect(type(' ', 6300).defaultPrevented).toBeFalse();
    expect(highlighted()).toBe('Greek');
    type('e', 7500);
    expect(highlighted()).toBe('English');
  });

  it('dismisses the listbox on Tab in either direction without trapping focus or selecting', () => {
    fixture.componentRef.setInput('value', 'a');
    fixture.detectChanges();
    for (const shiftKey of [false, true]) {
      button().click();
      fixture.detectChanges();
      key('End');
      expect(highlighted()).toBe('Gamma');
      expect(key('Tab', { shiftKey }).defaultPrevented).toBeFalse();
      expect(menuItems()).toEqual([]);
      expect(button().getAttribute('aria-expanded')).toBe('false');
      expect(button().textContent).toContain('Alpha');
    }
  });

  it('ignores named keys between two letters of a search', () => {
    component.options = [
      { value: 'a', label: 'Alpha' },
      { value: 'b', label: 'Bravo' },
      { value: 'c', label: 'Beta' },
      { value: 'd', label: 'Bingo' },
    ];
    button().click();
    key('b');
    expect(highlighted()).toBe('Bravo');
    expect(key('Shift').defaultPrevented).toBeFalse();
    key('i');
    expect(highlighted()).toBe('Bingo');
  });

  it('starts a fresh search after reopening within the previous prefix timeout', () => {
    button().click();
    key('b');
    expect(highlighted()).toBe('Beta');
    key('Escape');
    button().click();
    key('g');
    expect(highlighted()).toBe('Gamma');
  });

  it('keeps the current prefix match when several labels share its first two letters', () => {
    fixture.componentRef.setInput('options', [
      { value: '1', label: 'Alpha' },
      { value: '2', label: 'Alpine' },
      { value: '3', label: 'Arctic' },
    ]);
    fixture.componentRef.setInput('value', '3');
    button().click();
    key('a');
    key('l');
    expect(highlighted()).toBe('Alpha');
    key('p');
    key('i');
    expect(highlighted()).toBe('Alpine');
  });

  it('picks the highlighted option with Enter and hands focus back to the trigger', () => {
    const changed = jasmine.createSpy('valueChange');
    component.valueChange.subscribe(changed);
    button().click();
    fixture.detectChanges();
    key('End');
    (
      document.getElementById(button().getAttribute('aria-activedescendant')!) as HTMLElement
    ).focus();

    expect(key('Enter').defaultPrevented).toBeTrue();
    expect(changed).toHaveBeenCalledOnceWith('c');
    expect(component.open).toBeFalse();
    expect(document.activeElement).toBe(button());
  });

  it('hands focus back to the trigger after a click on an option', () => {
    button().click();
    fixture.detectChanges();
    menuItems()[1].focus();
    menuItems()[1].click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(button());
  });

  it('keeps the leaving list in its open popover', () => {
    const host = fixture.nativeElement as HTMLElement;
    const panel = document.createElement('div');
    panel.popover = 'manual';
    host.before(panel);
    panel.append(host);
    panel.showPopover();
    try {
      button().click();
      fixture.detectChanges();
      expect(panel.querySelector('.asm-menu')).not.toBeNull();
      key('Escape');
      fixture.detectChanges();
      expect(panel.querySelector(':scope > .asm-menu[data-leaving="menu"]')).not.toBeNull();
    } finally {
      panel.before(host);
      panel.remove();
    }
  });

  it('closes on Escape and hands focus back to the trigger', () => {
    button().click();
    fixture.detectChanges();
    menuItems()[0].focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(
      document.querySelector('[data-leaving="menu"].asm-menu')?.getAttribute('aria-hidden'),
    ).toBe('true');
    fixture.detectChanges();
    expect(component.open).toBeFalse();
    expect(document.activeElement).toBe(button());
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

  it('ignores a pending ancestor scroll until the trigger actually moves', () => {
    const host = fixture.nativeElement as HTMLElement;
    const pane = document.createElement('div');
    pane.style.cssText = 'width:240px;height:100px;overflow:auto;';
    host.before(pane);
    pane.append(host);
    host.style.cssText = 'display:block;width:480px;max-width:none;height:500px;padding-top:150px;';
    try {
      pane.scrollTop = 120;
      button().click();
      pane.dispatchEvent(new Event('scroll'));
      expect(component.open).toBeTrue();
      pane.scrollTop = 140;
      pane.dispatchEvent(new Event('scroll'));
      expect(component.open).toBeFalse();
      button().click();
      pane.scrollLeft = 30;
      pane.dispatchEvent(new Event('scroll'));
      expect(component.open).toBeFalse();
    } finally {
      pane.replaceWith(host);
    }
  });

  it('stays open for a late page scroll that left the trigger where it was, and closes once it moves', () => {
    const host = fixture.nativeElement as HTMLElement;
    const spacer = document.createElement('div');
    spacer.style.height = '10px';
    host.before(spacer);
    try {
      button().click();
      fixture.detectChanges();
      expect(component.open).toBeTrue();

      document.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
      expect(component.open).toBeTrue();

      spacer.style.height = '40px';
      document.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
      expect(component.open).toBeFalse();
    } finally {
      spacer.remove();
    }
  });

  // A panel still opening moves its button with no scroll (MtgEngine#1198).
  describe('pressed while a panel round it is still opening', () => {
    let pane: HTMLElement;
    let entrance: Animation;

    beforeEach(() => {
      const host = fixture.nativeElement as HTMLElement;
      pane = document.createElement('div');
      pane.style.cssText =
        'position:fixed;top:20px;left:40px;width:240px;height:100px;overflow:auto';
      host.before(pane);
      pane.append(host);
      host.style.cssText = 'display:block;height:500px;padding-top:150px';
      pane.scrollTop = 120;
      entrance = pane.animate(
        [{ transform: 'translateY(30px)' }, { transform: 'none' }],
        1_000_000,
      );
    });

    afterEach(() => pane.remove());

    const list = () => document.querySelector<HTMLElement>('.asm-menu:not([data-leaving])')!;
    const ended = async () => {
      entrance.finish();
      await entrance.finished;
      await new Promise((resolve) => setTimeout(resolve));
    };
    const scroll = (el: Element | Document) => el.dispatchEvent(new Event('scroll'));

    it('stays open for the late scroll, and stands at its button at the end', async () => {
      button().click();
      list().style.animation = 'none';
      const early = button().getBoundingClientRect().bottom;
      entrance.currentTime = 500_000;
      expect(button().getBoundingClientRect().bottom).toBeLessThan(early);
      scroll(pane);
      scroll(document);
      expect(component.open).toBeTrue();

      await ended();
      expect(list().getBoundingClientRect().top).toBeCloseTo(
        button().getBoundingClientRect().bottom + 6,
        0,
      );
      // The button is where it was placed: a late scroll now leaves the list too.
      scroll(pane);
      expect(component.open).toBeTrue();
    });

    for (const side of ['scrollTop', 'scrollLeft'] as const)
      it(`closes for a ${side} made under the open list`, () => {
        fixture.nativeElement.style.cssText += ';width:600px;max-width:none';
        button().click();
        entrance.currentTime = 500_000;
        const before = pane[side];
        pane[side] += 20;
        expect(pane[side]).toBe(before + 20);
        scroll(pane);
        expect(component.open).toBeFalse();
      });

    it('keeps the place in a long list it had scrolled', async () => {
      component.options = Array.from({ length: 40 }, (_, i) => ({
        value: 'v' + i,
        label: 'Value ' + i,
      }));
      fixture.detectChanges();
      button().click();
      const choices = list().querySelector<HTMLElement>('.choices')!;
      choices.style.cssText = 'max-height:100px;overflow:auto';
      choices.scrollTop = 60;
      await ended();
      expect(choices.scrollTop).toBe(60);
    });

    it('leaves a list that closed before the end alone', async () => {
      button().click();
      const menu = list();
      component.dismiss();
      menu.style.left = '1px';
      await ended();
      expect(menu.style.left).toBe('1px');
    });

    it('does not wait for motion that never ends, or for motion beside it', () => {
      entrance.cancel();
      const beside = document.body.appendChild(document.createElement('div'));
      const other = beside.animate([{ opacity: 0 }, { opacity: 1 }], 1_000_000);
      const spinner = pane.animate([{ opacity: 0.5 }, { opacity: 1 }], {
        duration: 1000,
        iterations: Infinity,
      });
      try {
        button().click();
        pane.style.top = '40px';
        scroll(pane);
        expect(component.open).toBeFalse();
      } finally {
        other.cancel();
        spinner.cancel();
        beside.remove();
      }
    });
  });

  // Only a scroll of something that holds the trigger can be the late scroll that revealed it.
  // Any other list scrolling while the menu is open is the user moving on, so the menu closes
  // even though its trigger stayed put.
  it('closes when a scroll container that does not hold the trigger scrolls', () => {
    const other = document.createElement('div');
    other.style.cssText = 'width:120px;height:40px;overflow:auto;';
    other.innerHTML = '<div style="height:400px"></div>';
    document.body.append(other);
    try {
      button().click();
      fixture.detectChanges();
      expect(component.open).toBeTrue();

      other.scrollTop = 100;
      other.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();

      expect(component.open).toBeFalse();
    } finally {
      other.remove();
    }
  });

  it('shows the empty label when there are no options yet', () => {
    component.options = [];
    component.emptyLabel = 'Loading…';
    fixture.detectChanges();

    button().click();
    fixture.detectChanges();

    expect(document.querySelector('.app-menu-empty')!.textContent).toContain('Loading…');
    const changed = jasmine.createSpy('valueChange');
    component.valueChange.subscribe(changed);
    key('ArrowDown');
    key('Enter');
    expect(component.open).toBeTrue();
    expect(changed).not.toHaveBeenCalled();
  });

  // ---- The safe area (MtgEngine#259) ----------------------------------------------------
  // A desktop browser has no notch, so --safe-* stand in for env(safe-area-inset-*), which is
  // all they read on a phone. The menu must stay off the glass, not merely on the viewport.

  describe('on a notched screen', () => {
    const root = document.documentElement;
    const host = (): HTMLElement => fixture.nativeElement;
    /** The menu's box where it settles: ctl-popover-in starts it scaled to .98. */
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
      // Three control-height rows, ten frame pixels and a six-pixel gap.
      const height = parseFloat(getComputedStyle(document.body).getPropertyValue('--ctl-h'));
      expect(Math.abs(trigger.top - menu().top - (3 * height + 16))).toBeLessThan(1);
      const gap = trigger.top - menu().bottom;
      expect(gap).toBeGreaterThanOrEqual(6);
      expect(gap).toBeLessThan(4 + height);
    });

    it('opens upward when taller rows leave no room below, rather than cut an option off', () => {
      // Two control-height rows (74 px) fit in the ~100 px below; wrapped labels (~180) do not.
      component.options = ['Alpha', 'Beta'].map((value) => ({
        value,
        label: value + ' long label'.repeat(34),
      }));
      fixture.detectChanges();
      parkTrigger(innerHeight - 30 - 112);

      button().click();
      fixture.detectChanges();

      const el = document.querySelector<HTMLElement>('.asm-menu')!;
      expect(el.scrollHeight).toBeLessThanOrEqual(el.clientHeight);
      // It hugs the trigger at the height it really has (6 px gap), not at a guess.
      const gap = button().getBoundingClientRect().top - menu().bottom;
      expect(gap).toBeGreaterThanOrEqual(6);
      expect(gap).toBeLessThan(7);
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

@Component({
  standalone: true,
  imports: [FormsModule, SelectMenuComponent],
  template:
    '<app-select-menu ariaLabel="Set" [(ngModel)]="choice" [options]="options" [disabled]="off" />',
})
class FormHostComponent {
  choice = '3';
  off = false;
  options = Array.from({ length: 11 }, (_, i) => ({
    value: String(i),
    label: 'Set ' + i,
    detail: i * 100,
  }));
}

describe('Shared dropdown', () => {
  const phone = signal(false);
  const touch = signal(false);
  beforeEach(() => {
    phone.set(false);
    touch.set(false);
    TestBed.configureTestingModule({
      imports: [FormHostComponent],
      providers: [
        provideRouter([{ path: 'chosen', component: FormHostComponent }]),
        { provide: BreakpointsService, useValue: { isPhone: phone, isTouch: touch } },
      ],
    });
  });
  const find = () =>
    document.querySelector<HTMLInputElement>('.asm-menu:not([data-leaving]) input')!;
  const options = () => Array.from(document.querySelectorAll('.asm-menu [role=option]'));
  const press = (key: string) =>
    find().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  function dropdown(customFind = '') {
    const f = TestBed.createComponent(SelectMenuComponent);
    const c = f.componentInstance;
    c.options = new FormHostComponent().options;
    c.customFind = customFind;
    f.detectChanges();
    const btn: HTMLButtonElement = f.nativeElement.querySelector('button');
    btn.focus();
    return { f, c, btn };
  }

  function sheetHistory() {
    phone.set(true);
    touch.set(true);
    let state = {};
    spyOn(history, 'pushState').and.callFake((data) => {
      state = data;
    });
    spyOnProperty(history, 'state').and.callFake(() => state);
    return spyOn(history, 'back');
  }

  for (const isTouch of [false, true]) {
    it(`uses the space below the navbar only for page lists (touch=${isTouch})`, () => {
      touch.set(isTouch);
      const { f, btn } = dropdown();
      const layer = document.createElement('div');
      const bar = document.createElement('nav');
      bar.className = 'top-bar';
      bar.style.cssText = 'position:fixed;z-index:1000';
      document.body.appendChild(bar);
      const style = document.body.style;
      const previous = style.cssText;
      style.setProperty('--nav-top', '60px');
      style.setProperty('--safe-top', '12px');
      style.setProperty('--safe-bottom', 'calc(100vh - 400px)');
      const openAt = (y: number) => {
        btn.style.cssText = 'position:fixed;left:50px;top:' + y + 'px';
        btn.click();
        const menu = find().closest<HTMLElement>('.asm-menu')!;
        menu.style.animation = 'none';
        const box = menu.getBoundingClientRect();
        btn.click();
        f.detectChanges();
        return box;
      };
      try {
        expect(openAt(260).top).toBe(68);
        // More room below only after excluding the bar.
        expect(openAt(200).top).toBe(btn.getBoundingClientRect().bottom + 6);
        style.setProperty('--safe-top', '80px');
        expect(openAt(260).top).toBe(88);
        style.setProperty('--safe-top', '12px');
        document.body.appendChild(layer);
        layer.appendChild(f.nativeElement);
        layer.setAttribute('aria-modal', 'true');
        expect(openAt(260).top).toBe(20);
        layer.removeAttribute('aria-modal');
        layer.style.cssText = 'position:relative;z-index:999';
        expect(openAt(260).top).toBe(20);
      } finally {
        style.cssText = previous;
        layer.remove();
        bar.remove();
      }
    });
  }

  for (const initial of ['loading', 'empty', 'custom']) {
    it('reserves room for eight rows and Find above an initially ' + initial + ' list', () => {
      const { f, c, btn } = dropdown(initial === 'custom' ? 'Location' : '');
      c.loading = initial === 'loading';
      if (!c.loading) c.options = initial === 'custom' ? c.options.slice(0, 1) : [];
      const below = initial === 'custom' ? 125 : 80;
      btn.style.cssText = 'position:fixed;bottom:' + below + 'px;left:50px';
      // Give the safe box an 800px height even in Karma's short CI window.
      const style = document.body.style;
      const previous = style.getPropertyValue('--safe-top');
      style.setProperty('--safe-top', 'calc(100vh - 800px)');
      try {
        btn.click();
      } finally {
        style.setProperty('--safe-top', previous);
      }
      const menu = document.querySelector<HTMLElement>('.asm-menu:not([data-leaving])')!;
      const foot = btn.getBoundingClientRect().top - 6;
      expect(menu.offsetTop + menu.offsetHeight).toBeCloseTo(foot, 0);
      f.componentRef.setInput('loading', false);
      f.componentRef.setInput('options', new FormHostComponent().options);
      f.detectChanges();
      const list = menu.querySelector<HTMLElement>('.choices')!;
      expect(list.children.length).toBe(11);
      // At its full height: the max height, less the two 1px edge lines.
      expect(list.clientHeight).toBe(parseFloat(getComputedStyle(list).maxHeight) - 2);
      expect(menu.offsetTop + menu.offsetHeight).toBeCloseTo(foot, 0);
    });
  }

  it('spends a sheet backdrop click before it reaches an outer panel', () => {
    sheetHistory();
    const { c, btn } = dropdown();
    btn.click();
    const outside = jasmine.createSpy();
    document.addEventListener('click', outside);
    try {
      document.querySelector<HTMLElement>('.asm-menu.sheet:not([data-leaving])')!.click();
      expect(c.open).toBeFalse();
      expect(document.activeElement).toBe(btn);
      expect(outside).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('click', outside);
    }
  });

  it('waits for Back before the empty action navigates', fakeAsync(() => {
    const back = sheetHistory();
    const { c, btn } = dropdown();
    c.options = [];
    c.emptyAction = 'Add';
    const action = jasmine.createSpy();
    c.action.subscribe(action);
    btn.click();
    document
      .querySelector<HTMLButtonElement>('.asm-menu:not([data-leaving]) .app-menu-empty button')!
      .click();
    expect(back).toHaveBeenCalledTimes(1);
    expect(c.open).toBeFalse();
    expect(document.activeElement).toBe(btn);
    tick(0);
    expect(action).not.toHaveBeenCalled();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(action).not.toHaveBeenCalled();
    tick(0);
    expect(action).toHaveBeenCalledTimes(1);
    tick(500);
    expect(action).toHaveBeenCalledTimes(1);
  }));

  it('keeps the keyboard inset through pinch zoom and clears it when the keyboard closes', () => {
    sheetHistory();
    const viewport = window.visualViewport!;
    spyOnProperty(window, 'innerHeight').and.returnValue(800);
    const height = spyOnProperty(viewport, 'height').and.returnValue(560);
    spyOnProperty(viewport, 'offsetTop').and.returnValue(10);
    const scale = spyOnProperty(viewport, 'scale').and.returnValue(1);
    const { c, btn } = dropdown();
    btn.click();
    expect(c.keyboardInset).toBe(230);
    scale.and.returnValue(2);
    height.and.returnValue(280);
    viewport.dispatchEvent(new Event('resize'));
    expect(c.keyboardInset).toBe(230);
    height.and.returnValue(400);
    viewport.dispatchEvent(new Event('resize'));
    expect(c.keyboardInset).toBe(0);
  });

  it('keeps Find through height-only touch resizes at 640px and closes on rotation or mouse resize', () => {
    const width = spyOnProperty(window, 'innerWidth').and.returnValue(640);
    const height = spyOnProperty(window, 'innerHeight').and.returnValue(800);
    for (const [isTouch, focused] of [
      [true, true],
      [false, true],
      [true, false],
    ]) {
      touch.set(isTouch);
      const { c, btn, f } = dropdown();
      width.and.returnValue(640);
      height.and.returnValue(800);
      btn.click();
      if (focused) find().focus();
      height.and.returnValue(500);
      c.onResize();
      expect(c.open).toBe(isTouch && focused);
      if (isTouch && focused) {
        expect(document.activeElement).toBe(find());
        width.and.returnValue(800);
        c.onResize();
        expect(c.open).toBeFalse();
        expect(document.activeElement).toBe(btn);
      }
      f.destroy();
    }
  });

  for (const [side, top] of [
    ['below', 60],
    ['above', 300],
  ] as const) {
    it(
      'moves a touch list opened ' + side + ' back above a keyboard that resizes the window',
      async () => {
        touch.set(true);
        const { f, c, btn } = dropdown();
        btn.style.cssText = 'position:fixed;left:50px;top:' + top + 'px';
        const style = document.body.style;
        const previous = [
          style.getPropertyValue('--safe-top'),
          style.getPropertyValue('--safe-bottom'),
        ];
        // Pin both edges so the opening side is independent of Karma's window height.
        style.setProperty('--safe-top', '0px');
        style.setProperty(
          '--safe-bottom',
          side === 'above' ? 'calc(100vh - 420px)' : 'calc(100vh - 800px)',
        );
        // A late scroll, as of an earlier spec, would close the list once its button has moved.
        // This spec is about resizing: no scroll reaches the menu's listener on the document.
        const hush = (e: Event) => e.stopImmediatePropagation();
        window.addEventListener('scroll', hush, true);
        try {
          btn.click();
          const menu = document.querySelector<HTMLElement>('.asm-menu:not([data-leaving])')!;
          const box = () => menu.getBoundingClientRect();
          expect(menu.style.top === 'auto').toBe(side === 'above');
          find().focus();
          style.setProperty('--safe-bottom', 'calc(100vh - 260px)');
          c.onResize();
          // The host moves its button after the resize event, as the View panel does.
          btn.style.top = top - 20 + 'px';
          await new Promise((resolve) => setTimeout(resolve));
          expect(c.open).toBeTrue();
          expect(document.activeElement).toBe(find());
          expect(box().top).toBeGreaterThanOrEqual(7.5);
          expect(box().bottom).toBeLessThanOrEqual(252.5);
          // Above the button when it opened above, or wherever the room now is: still attached.
          const at = btn.getBoundingClientRect();
          const gap = Math.max(at.top - box().bottom, box().top - at.bottom);
          if (at.top < 252.5) expect(gap).toBeCloseTo(6, 0);
        } finally {
          window.removeEventListener('scroll', hush, true);
          style.setProperty('--safe-top', previous[0]);
          style.setProperty('--safe-bottom', previous[1]);
          f.destroy();
        }
      },
    );
  }

  for (const sibling of [true, false]) {
    it(
      'returns focus after an outside press on a ' + (sibling ? 'sibling' : 'parent') + ' overlay',
      () => {
        const { f, c, btn } = dropdown();
        const dialog = document.createElement('div');
        dialog.setAttribute('aria-modal', 'true');
        const overlay = document.createElement('div');
        const close = jasmine.createSpy();
        overlay.onclick = close;
        document.body.append(overlay);
        (sibling ? document.body : overlay).append(dialog);
        dialog.append(f.nativeElement);
        try {
          btn.focus();
          btn.click();
          find().blur();
          const press = new MouseEvent('click', { bubbles: true, cancelable: true });
          overlay.dispatchEvent(press);
          expect(press.defaultPrevented).toBeTrue();
          expect(c.open).toBeFalse();
          expect(close).not.toHaveBeenCalled();
          expect(document.activeElement).toBe(btn);
        } finally {
          document.body.append(f.nativeElement);
          dialog.remove();
          overlay.remove();
        }
      },
    );
  }

  it('keeps the width of the loaded list when Find narrows the results', async () => {
    const { f, c, btn } = dropdown();
    c.options[0].label = 'The Lost Caverns of Ixalan - Collector Edition';
    c.loading = true;
    btn.style.cssText = 'position:fixed;bottom:0;left:50px';
    btn.click();
    const menu = document.querySelector<HTMLElement>('.asm-menu:not([data-leaving])')!;
    const height = menu.offsetHeight;
    expect(menu.textContent).toContain('Loading');
    f.componentRef.setInput('loading', false);
    f.detectChanges();
    expect(menu.offsetHeight).toBeGreaterThan(height + 72);
    expect(menu.offsetTop + menu.offsetHeight).toBeCloseTo(btn.getBoundingClientRect().top - 6, 0);
    await new Promise<void>((resolve) => {
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        resolve();
      });
      observer.observe(menu);
    });
    const width = menu.offsetWidth;
    find().value = 'Set 10';
    find().dispatchEvent(new Event('input'));
    f.detectChanges();
    expect(menu.querySelectorAll('[role=option]').length).toBe(1);
    expect(menu.offsetWidth).toBe(width);
  });

  for (const [side, edge] of [
    ['above', 'bottom:40px'],
    ['below', 'top:40px'],
  ] as const) {
    it(`keeps a host's find field still when its rows go, in a list ${side} the button`, () => {
      const { f, btn } = dropdown('Exact tag');
      btn.style.cssText = `position:fixed;left:50px;${edge}`;
      btn.click();
      const menu = document.querySelector<HTMLElement>('.asm-menu:not([data-leaving])')!;
      menu.style.animation = 'none';
      const field = find().getBoundingClientRect().top;
      const height = menu.offsetHeight;
      find().value = 'x';
      find().dispatchEvent(new Event('input'));
      f.componentRef.setInput('options', []);
      f.detectChanges();
      expect(find().getBoundingClientRect().top).toBe(field);
      // Only a list above its button has to hold its height; one below may close up.
      if (side === 'above') expect(menu.offsetHeight).toBe(height);
      else expect(menu.offsetHeight).toBeLessThan(height);
    });
  }

  it("follows its button when a box scrolls under the person typing, until it's out of view", () => {
    const { f, btn } = dropdown('Exact tag');
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;top:40px;left:50px;height:120px;overflow:auto';
    box.innerHTML = '<div style="height:600px;padding-top:60px"></div>';
    box.firstElementChild!.appendChild(f.nativeElement);
    document.body.appendChild(box);
    const list = () => document.querySelector<HTMLElement>('.asm-menu:not([data-leaving])');
    try {
      btn.click();
      find().focus();
      list()!.style.animation = 'none';
      const scroll = (by: number) => {
        const top = btn.getBoundingClientRect().top;
        box.scrollTop += by;
        // The button has to move, or the test says nothing.
        expect(btn.getBoundingClientRect().top).toBe(top - by);
        box.dispatchEvent(new Event('scroll'));
        f.detectChanges();
      };
      scroll(30);
      expect(list()!.getBoundingClientRect().top).toBeCloseTo(
        btn.getBoundingClientRect().bottom + 6,
        0,
      );
      // The button is scrolled out of its box: the list has nothing to hang from.
      scroll(100);
      expect(list()).toBeNull();
      expect(document.activeElement).toBe(btn);
      // Nobody is typing: a scroll closes it as before.
      box.scrollTop = 0;
      btn.click();
      find().blur();
      scroll(30);
      expect(list()).toBeNull();
    } finally {
      box.remove();
    }
  });

  it('keeps its button text while a find list is open, and takes the new one on close', () => {
    const { f, c, btn } = dropdown('Exact tag');
    const before = btn.textContent;
    btn.click();
    f.componentRef.setInput('value', c.options[1].value);
    f.detectChanges();
    expect(btn.textContent).toBe(before);
    c.dismiss();
    f.detectChanges();
    expect(btn.textContent).toContain(c.options[1].label);
  });

  it('follows its button when its box changes without a scroll', async () => {
    const { f, btn } = dropdown('Exact tag');
    const box = document.createElement('div');
    box.setAttribute('aria-modal', 'true');
    box.style.cssText = 'position:fixed;top:40px;left:50px';
    box.innerHTML = '<div style="height:90px"></div>';
    box.appendChild(f.nativeElement);
    document.body.appendChild(box);
    const frames = async () => {
      for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
    };
    try {
      btn.click();
      const list = document.querySelector<HTMLElement>('.asm-menu:not([data-leaving])')!;
      list.style.animation = 'none';
      await frames();
      // A row above the button goes, as one does when the choices narrow.
      (box.firstElementChild as HTMLElement).style.height = '40px';
      await frames();
      expect(list.getBoundingClientRect().top).toBeCloseTo(
        btn.getBoundingClientRect().bottom + 6,
        0,
      );
    } finally {
      box.remove();
    }
  });

  it('matches a title or a label and picks only a single match on Enter', () => {
    const { f, c, btn } = dropdown();
    c.options[0] = { value: 's', label: 'SLD #589', title: 'Secret Lair' };
    const change = jasmine.createSpy();
    c.valueChange.subscribe(change);
    btn.click();
    expect(find().closest('section')!.hasAttribute('aria-label')).toBeFalse();
    c.filter('Set 1');
    press('Enter');
    expect(change).not.toHaveBeenCalled();
    c.filter('589');
    expect(c.rows.map((o) => o.value)).toEqual(['s']);
    c.filter(' SEcret laIR ');
    f.detectChanges();
    expect(options().map((o) => o.textContent?.trim())).toEqual(['SLD #589']);
    press('Enter');
    expect(change).toHaveBeenCalledOnceWith('s');
    expect(document.activeElement).toBe(btn);
  });

  for (const custom of ['', 'Location']) {
    it(
      'closes ' +
        (custom || 'ordinary') +
        ' inside a dialog that stops clicks without taking the next field',
      () => {
        const { f, c, btn } = dropdown(custom);
        const dialog = document.createElement('div');
        dialog.setAttribute('aria-modal', 'true');
        dialog.onclick = (e) => e.stopPropagation();
        const field = document.createElement('input');
        document.body.append(dialog);
        dialog.append(f.nativeElement, field);
        try {
          btn.focus();
          btn.click();
          find().click();
          expect(c.open).toBeTrue();
          field.focus();
          field.click();
          f.detectChanges();
          expect(c.open).toBeFalse();
          expect(document.activeElement).toBe(field);
        } finally {
          dialog.replaceWith(f.nativeElement);
        }
      },
    );
    it(
      'keeps the keyboard down on wide touch screens for ' + (custom || 'ordinary') + ' lists',
      () => {
        touch.set(true);
        const { btn } = dropdown(custom);
        const focused = jasmine.createSpy();
        document.addEventListener('focusin', focused);
        try {
          btn.click();
          expect(find()).toBeTruthy();
          expect(focused.calls.allArgs().some(([e]) => e.target === find())).toBeFalse();
          expect(document.activeElement).not.toBe(find());
        } finally {
          document.removeEventListener('focusin', focused);
        }
      },
    );
  }

  it('takes Tab to the empty action and returns focus after activating it', () => {
    const { c, btn } = dropdown();
    c.options = [];
    c.emptyAction = 'Add';
    const act = jasmine.createSpy();
    c.action.subscribe(act);
    btn.click();
    const add = document.querySelector<HTMLButtonElement>(
      '.asm-menu:not([data-leaving]) .app-menu-empty button',
    )!;
    btn.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(add);
    expect(c.open).toBeTrue();
    add.click();
    expect(act).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(btn);
  });

  it('respects a paused location picker and the live media query on resize', () => {
    const { f, c, btn } = dropdown('Location');
    btn.click();
    c.suspended = true;
    c.onResize();
    expect(c.open).toBeTrue();
    c.suspended = false;
    c.dismiss();
    f.detectChanges();
    sheetHistory();
    btn.click();
    const media = spyOn(window, 'matchMedia').and.returnValue({ matches: true } as MediaQueryList);
    phone.set(false);
    c.onResize();
    expect(c.open).toBeTrue();
    expect(media).toHaveBeenCalledWith(PHONE_QUERY);
    phone.set(true);
    media.and.returnValue({ matches: false } as MediaQueryList);
    c.onResize();
    expect(c.open).toBeFalse();
  });

  it('moves from Close to Find on the first arrow and removes the viewport hooks on destroy', () => {
    const back = sheetHistory();
    const remove = spyOn(window.visualViewport!, 'removeEventListener').and.callThrough();
    const { f, btn } = dropdown();
    btn.click();
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    expect(document.activeElement).toBe(find());
    f.destroy();
    expect(back).toHaveBeenCalledTimes(1);
    for (const event of ['resize', 'scroll'])
      expect(remove).toHaveBeenCalledWith(event, jasmine.any(Function));
  });

  it('lets a Router host navigate only after Back has left the sheet', fakeAsync(() => {
    const back = sheetHistory();
    const router = TestBed.inject(Router);
    const { c, btn } = dropdown();
    const values: string[] = [];
    c.valueChange.subscribe((v) => {
      values.push(v);
      void router.navigateByUrl('/chosen');
    });
    btn.click();
    (options()[2] as HTMLElement).click();
    tick(0);
    expect(back).toHaveBeenCalledTimes(1);
    expect(router.url).toBe('/');
    expect(values).toEqual([]);
    window.dispatchEvent(new PopStateEvent('popstate'));
    tick(1000);
    expect(router.url).toBe('/chosen');
    expect(values).toEqual(['2']);
  }));

  it('delivers once after 500ms when Back has no popstate', fakeAsync(() => {
    sheetHistory();
    const { c, btn } = dropdown();
    const change = jasmine.createSpy();
    c.valueChange.subscribe(change);
    btn.click();
    (options()[1] as HTMLElement).click();
    tick(499);
    expect(change).not.toHaveBeenCalled();
    tick(1);
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(change).toHaveBeenCalledOnceWith('1');
  }));

  it('finds substrings above ten choices, resets on reopen and returns the chosen value and focus', () => {
    const f = TestBed.createComponent(SelectMenuComponent);
    const c = f.componentInstance;
    c.options = new FormHostComponent().options.slice(0, 10);
    c.value = '3';
    f.detectChanges();
    const btn = f.nativeElement.querySelector('button');
    btn.click();
    expect(find()).toBeNull();
    expect(options()[3].querySelector('.bi-check-lg')).not.toBeNull();
    expect(options()[3].textContent).toContain('300');
    btn.click();
    f.detectChanges();
    f.componentRef.setInput('options', new FormHostComponent().options);
    f.detectChanges();
    btn.click();
    expect(document.activeElement).toBe(find());
    const type = (s: string) => {
      find().value = s;
      find().dispatchEvent(new Event('input'));
      f.detectChanges();
    };
    type('missing');
    expect(options().length).toBe(0);
    expect(document.querySelector('.asm-menu:not([data-leaving])')?.textContent).toContain(
      'No match',
    );
    press('Enter');
    expect(c.open).toBeTrue();
    type('eT 1');
    expect(options().length).toBe(2);
    press('ArrowDown');
    f.detectChanges();
    expect(find().getAttribute('aria-activedescendant')).toBe(options()[0].id);
    press('ArrowDown');
    press('ArrowUp');
    press('ArrowDown');
    const changes: string[] = [];
    c.valueChange.subscribe((v) => changes.push(v));
    press('Enter');
    f.detectChanges();
    expect(changes).toEqual(['10']);
    expect(document.activeElement).toBe(btn);
    btn.click();
    expect(find().value).toBe('');
    press('Escape');
    f.detectChanges();
    expect(document.activeElement).toBe(btn);
    expect(c.open).toBeFalse();
  });
  it('opens a named phone dialog without focusing the keyboard and returns from Close', () => {
    sheetHistory();
    const f = TestBed.createComponent(SelectMenuComponent);
    f.componentInstance.options = new FormHostComponent().options;
    f.componentInstance.ariaLabel = 'Set';
    f.detectChanges();
    const btn = f.nativeElement.querySelector('button');
    btn.focus();
    btn.click();
    f.detectChanges();
    const close = document.querySelector<HTMLButtonElement>('.asm-menu [aria-label="Close"]');
    expect(document.querySelector('.asm-menu [role=dialog]')?.getAttribute('aria-label')).toBe(
      'Set',
    );
    expect(document.activeElement).toBe(close);
    close?.click();
    f.detectChanges();
    expect(document.activeElement).toBe(btn);
    expect(f.componentInstance.open).toBeFalse();
  });
  it('writes, touches and disables through ngModel', async () => {
    const f = TestBed.createComponent(FormHostComponent);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    const btn = f.nativeElement.querySelector('button');
    expect(btn.textContent).toContain('Set 3');
    btn.click();
    (options()[7] as HTMLElement).click();
    f.detectChanges();
    expect(f.componentInstance.choice).toBe('7');
    expect(btn.textContent).toContain('Set 7');
    expect(f.debugElement.query(By.directive(NgModel)).injector.get(NgModel).touched).toBeTrue();
    f.componentInstance.off = true;
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    expect(btn.disabled).toBeTrue();
  });
  it('keeps the value and describes error, disabled, loading, failed and empty states', () => {
    const f = TestBed.createComponent(SelectMenuComponent);
    const c = f.componentInstance;
    c.options = new FormHostComponent().options;
    c.value = '2';
    const set = (changes: object) => {
      for (const [name, value] of Object.entries(changes)) f.componentRef.setInput(name, value);
      f.detectChanges();
    };
    set({ error: 'Choose a valid set.' });
    const btn = f.nativeElement.querySelector('button');
    expect(btn.getAttribute('aria-invalid')).toBe('true');
    expect(btn.textContent).toContain('Set 2');
    expect(f.nativeElement.textContent).toContain('Choose a valid set.');
    set({ error: '', disabled: true, disabledReason: 'Offline' });
    expect(f.nativeElement.textContent).toContain('Offline');
    set({ disabled: false, loading: true });
    btn.click();
    f.detectChanges();
    const message = () => document.querySelector('.asm-menu .app-menu-empty')?.textContent?.trim();
    expect(message()).toBe('Loading…');
    expect(options().length).toBe(0);
    set({ loading: false, failed: 'Try later.' });
    expect(message()).toBe('Try later.');
    set({ failed: '', options: [], emptyLabel: 'No sets yet.' });
    expect(message()).toBe('No sets yet.');
  });
});

@Component({
  standalone: true,
  imports: [ReactiveFormsModule, SelectMenuComponent],
  template: '<app-select-menu ariaLabel="Set" [formControl]="control" [options]="options" />',
})
class ReactiveHostComponent {
  control = new FormControl('a', { nonNullable: true });
  options: SelectMenuOption[] = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
  ];
}

// MtgEngine#1003: the rules of opening, closing, keys, search and placement, as a person or
// the component's parent sees them.
describe('Shared dropdown rules', () => {
  const phone = signal(false);
  const touch = signal(false);
  let made: ComponentFixture<unknown>[];
  let restore: (() => void)[];
  const many = (count: number, word = 'Set ') =>
    Array.from({ length: count }, (_, i) => ({ value: String(i), label: word + i }));

  beforeEach(() => {
    phone.set(false);
    touch.set(false);
    made = [];
    restore = [];
    TestBed.configureTestingModule({
      providers: [{ provide: BreakpointsService, useValue: { isPhone: phone, isTouch: touch } }],
    });
  });
  afterEach(() => {
    made.forEach((f) => f.destroy());
    restore.reverse().forEach((undo) => undo());
  });

  /** A rendered dropdown with three choices, unless the test says otherwise. */
  function make(inputs: Record<string, unknown> = {}) {
    const f = TestBed.createComponent(SelectMenuComponent);
    made.push(f);
    for (const [name, value] of Object.entries({ options: many(3), ...inputs }))
      f.componentRef.setInput(name, value);
    f.detectChanges();
    const host: HTMLElement = f.nativeElement;
    const btn = host.querySelector<HTMLButtonElement>('.asm-btn')!;
    const c = f.componentInstance;
    const open = () => {
      btn.focus();
      btn.click();
      f.detectChanges();
    };
    return { f, c, btn, host, open };
  }
  const menu = () => document.querySelector<HTMLElement>('.asm-menu:not([data-leaving])')!;
  const panel = () => menu().querySelector('section')!;
  const list = () => menu().querySelector<HTMLElement>('.choices')!;
  const find = () => menu().querySelector<HTMLInputElement>('input')!;
  const rows = () => Array.from(menu().querySelectorAll<HTMLElement>('[role=option]'));
  const names = () => rows().map((o) => o.textContent!.trim());
  const ringed = () => menu().querySelector('.is-key-active')?.textContent?.trim() ?? null;
  function press(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);
    return e;
  }
  function type(f: ComponentFixture<unknown>, text: string): void {
    find().value = text;
    find().dispatchEvent(new Event('input'));
    f.detectChanges();
  }
  /** A phone whose history answers as a browser's would, with nothing really navigating. */
  function onPhone(): void {
    phone.set(true);
    touch.set(true);
    let state = {};
    spyOn(history, 'pushState').and.callFake((data) => {
      state = data;
    });
    spyOnProperty(history, 'state').and.callFake(() => state);
    spyOn(history, 'back').and.callFake(() => {
      state = {};
    });
  }
  const back = () => window.dispatchEvent(new PopStateEvent('popstate'));
  function token(name: string, value: string): void {
    const style = document.body.style;
    const previous = style.getPropertyValue(name);
    style.setProperty(name, value);
    restore.push(() => style.setProperty(name, previous));
  }
  /** A button at a set place, with the safe area set round it, so no window size decides. */
  function park(btn: HTMLElement, at: string): DOMRect {
    btn.style.cssText = 'position:fixed;left:50px;' + at;
    return btn.getBoundingClientRect();
  }
  function roomBelow(btn: HTMLElement, pixels: number): void {
    const foot = btn.getBoundingClientRect().bottom + 6 + 8 + pixels;
    token('--safe-bottom', document.documentElement.clientHeight - foot + 'px');
  }
  /** Long enough for a ResizeObserver to have answered a change of size. */
  const frames = async () => {
    for (let i = 0; i < 4; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  };

  it('says "No options" when its host gave no other words for an empty list', () => {
    make({ options: [] }).open();
    expect(menu().querySelector('.app-menu-empty')!.textContent!.trim()).toBe('No options');
  });

  it('shows no note and keeps its own name as the hint when it is off without a reason', () => {
    const { btn, host } = make({ disabled: true, value: '1' });
    expect(host.querySelector('small')).toBeNull();
    expect(btn.hasAttribute('aria-describedby')).toBeFalse();
    expect(btn.title).toBe('Set 1');
  });

  it('hides its list while the host suspends it, then shows it again with Find ready', () => {
    const { c, open } = make({ options: many(12) });
    open();
    c.suspended = true;
    expect(getComputedStyle(menu()).visibility).toBe('hidden');
    (document.activeElement as HTMLElement).blur();
    c.suspended = false;
    expect(getComputedStyle(menu()).visibility).toBe('visible');
    expect(document.activeElement).toBe(find());
  });

  it('shows its list again after a suspension when the list has no Find', () => {
    const { c, open } = make();
    open();
    c.suspended = true;
    expect(() => (c.suspended = false)).not.toThrow();
    expect(getComputedStyle(menu()).visibility).toBe('visible');
  });

  it("leaves a host's own list whole, whatever was typed", () => {
    const { f, open } = make({ customFind: 'Exact tag' });
    open();
    type(f, 'nothing like these');
    expect(names()).toEqual(['Set 0', 'Set 1', 'Set 2']);
  });

  it('filters new options by the text already typed', () => {
    const { f, open } = make({ options: many(12) });
    open();
    type(f, '1');
    f.componentRef.setInput('options', many(22, 'Deck '));
    f.detectChanges();
    expect(names()).toEqual(['Deck 1', ...many(10, 'Deck 1').map((o) => o.label), 'Deck 21']);
  });

  it('shows the matches from the first one after the list was scrolled', () => {
    const { f, open } = make({ options: many(30) });
    open();
    list().scrollTop = 200;
    expect(list().scrollTop).toBe(200);
    type(f, 'Set');
    expect(list().scrollTop).toBe(0);
  });

  it('leaves Enter to the Clear button once the search text changed', () => {
    onPhone();
    const { f, c, open } = make({ options: many(12) });
    const chosen: string[] = [];
    c.valueChange.subscribe((v) => chosen.push(v));
    open();
    press(find(), 'ArrowDown');
    type(f, 'Set 11');
    const clear = menu().querySelector('[aria-label="Clear"]')!;
    expect(press(clear, 'Enter').defaultPrevented).toBeFalse();
    expect(c.open).toBeTrue();
    expect(chosen).toEqual([]);
  });

  it('shows a value its form writes later', () => {
    const f = TestBed.createComponent(ReactiveHostComponent);
    made.push(f);
    f.detectChanges();
    const btn: HTMLButtonElement = f.nativeElement.querySelector('button');
    f.componentInstance.control.setValue('b');
    f.detectChanges();
    expect(btn.textContent!.trim()).toBe('Beta');
  });

  it('closes its open list and turns off when its form disables it', () => {
    const f = TestBed.createComponent(ReactiveHostComponent);
    made.push(f);
    f.detectChanges();
    const btn: HTMLButtonElement = f.nativeElement.querySelector('button');
    btn.click();
    f.detectChanges();
    f.componentInstance.control.disable();
    f.detectChanges();
    expect(menu()).toBeNull();
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.disabled).toBeTrue();
  });

  it('does not count being disabled or enabled while closed as a touch', () => {
    const f = TestBed.createComponent(ReactiveHostComponent);
    made.push(f);
    f.detectChanges();
    const control = f.componentInstance.control;
    control.disable();
    control.enable();
    expect(control.touched).toBeFalse();
  });

  it('stays open when its form enables a list that is already open', () => {
    const f = TestBed.createComponent(ReactiveHostComponent);
    made.push(f);
    f.detectChanges();
    f.nativeElement.querySelector('button').click();
    f.detectChanges();
    f.componentInstance.control.enable();
    f.detectChanges();
    expect(menu()).not.toBeNull();
  });

  it('opens with no keyboard ring after a keyboard session', () => {
    const { btn, open } = make({ value: '1' });
    open();
    press(btn, 'ArrowDown');
    press(btn, 'Escape');
    open();
    expect(ringed()).toBeNull();
  });

  for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 's']) {
    it(`draws the keyboard ring on the row that "${key}" reaches`, () => {
      const { f, btn, open } = make({ value: '1' });
      open();
      press(btn, key);
      f.detectChanges();
      const reached = { ArrowDown: 'Set 2', ArrowUp: 'Set 0', Home: 'Set 0', End: 'Set 2' }[key];
      expect(ringed()).toBe(reached ?? 'Set 2');
    });
  }

  it('closes the phone sheet on Back and returns focus to its button', () => {
    onPhone();
    const { c, btn, open } = make();
    open();
    back();
    expect(c.open).toBeFalse();
    expect(document.activeElement).toBe(btn);
  });

  it('leaves a desktop list open on Back', () => {
    const { c, open } = make();
    open();
    back();
    expect(c.open).toBeTrue();
  });

  it('keeps a suspended sheet on Back, tells its host, and closes on the next one', () => {
    onPhone();
    const { c, open } = make();
    let told = 0;
    c.suspendedBack.subscribe(() => told++);
    open();
    c.suspended = true;
    history.back();
    back();
    expect(c.open).toBeTrue();
    expect(told).toBe(1);
    expect(history.state).toEqual(jasmine.objectContaining({ dropdown: jasmine.any(String) }));
    c.suspended = false;
    history.back();
    back();
    expect(c.open).toBeFalse();
  });

  it('commits a choice once, however many times history moves afterwards', fakeAsync(() => {
    onPhone();
    const { c, open } = make();
    const chosen: string[] = [];
    c.valueChange.subscribe((v) => chosen.push(v));
    open();
    rows()[1].click();
    back();
    tick(0);
    back();
    tick(500);
    expect(chosen).toEqual(['1']);
  }));

  it("holds the sheet's height while Find narrows its rows", () => {
    onPhone();
    const { f, open } = make({ options: many(40) });
    open();
    panel().style.animation = 'none';
    const height = panel().offsetHeight;
    type(f, 'Set 39');
    expect(rows().length).toBe(1);
    expect(panel().offsetHeight).toBe(height);
  });

  for (const event of ['resize', 'scroll']) {
    it(`lifts the sheet above the keyboard on a visual viewport ${event}`, () => {
      onPhone();
      const viewport = window.visualViewport!;
      spyOnProperty(window, 'innerHeight').and.returnValue(800);
      const height = spyOnProperty(viewport, 'height').and.returnValue(800);
      spyOnProperty(viewport, 'offsetTop').and.returnValue(0);
      spyOnProperty(viewport, 'scale').and.returnValue(1);
      const { f, open } = make();
      open();
      height.and.returnValue(500);
      viewport.dispatchEvent(new Event(event));
      f.detectChanges();
      expect(getComputedStyle(menu()).paddingBottom).toBe('300px');
    });
  }

  it('opens, lifts nothing and closes where there is no visual viewport', () => {
    onPhone();
    spyOnProperty(window, 'visualViewport').and.returnValue(null);
    const { c, open } = make();
    const errors = spyOn(TestBed.inject(ErrorHandler), 'handleError');
    let opened = 0;
    c.opened.subscribe(() => opened++);
    open();
    expect(c.keyboardInset).toBe(0);
    expect(opened).toBe(1);
    c.dismiss();
    expect(c.open).toBeFalse();
    expect(errors).not.toHaveBeenCalled();
  });

  it('leaves with the sheet motion on a phone', () => {
    onPhone();
    const { f, c, open } = make();
    open();
    c.dismiss();
    f.detectChanges();
    expect(document.querySelector('[data-leaving="sheet"]')).not.toBeNull();
  });

  it('opens the phone sheet in the top layer, and a page list in the page', () => {
    make().open();
    expect(menu().matches(':popover-open')).toBeFalse();
    onPhone();
    make().open();
    expect(menu().matches(':popover-open')).toBeTrue();
  });

  it('reports opening a short list with a mouse, which has no Find to focus', () => {
    const { c, open } = make();
    let opened = 0;
    c.opened.subscribe(() => opened++);
    open();
    expect(opened).toBe(1);
  });

  it('opens with a current choice far down the list in view', () => {
    const { open } = make({ options: many(40), value: '35' });
    open();
    const box = list().getBoundingClientRect();
    const row = rows()[35].getBoundingClientRect();
    expect(row.top).toBeGreaterThanOrEqual(box.top - 0.5);
    expect(row.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
  });

  it('is at least as wide as a wide button', () => {
    const { btn, open } = make();
    btn.style.cssText = 'width:300px;max-width:none';
    open();
    expect(menu().offsetWidth).toBeGreaterThanOrEqual(300);
  });

  it('is only as wide as its rows for a narrow button', () => {
    const { btn, open } = make();
    btn.style.width = '80px';
    open();
    expect(menu().offsetWidth).toBeLessThan(200);
  });

  it('opens a short list below its button when its own rows fit there', () => {
    const { btn, open } = make();
    park(btn, 'top:300px');
    token('--safe-top', '-2000px');
    roomBelow(btn, 200);
    open();
    expect(menu().getBoundingClientRect().top).toBeGreaterThan(btn.getBoundingClientRect().bottom);
  });

  for (const [short, side] of [
    [0, 'below'],
    [1, 'above'],
  ] as const) {
    it(`opens a find list ${side} with ${short}px less room than eight rows and Find need`, () => {
      // Measure the full height on a throwaway opening: the scroll area, a control and 16px.
      const first = make({ customFind: 'Exact tag' });
      first.open();
      const style = getComputedStyle(list());
      const full = parseFloat(style.maxHeight) + parseFloat(style.getPropertyValue('--ctl-h')) + 16;
      first.c.dismiss();
      const { btn, open } = make({ customFind: 'Exact tag' });
      park(btn, 'top:300px');
      token('--safe-top', '-2000px');
      roomBelow(btn, full - short);
      open();
      menu().style.animation = 'none';
      const up = menu().getBoundingClientRect().bottom < btn.getBoundingClientRect().top;
      expect(up ? 'above' : 'below').toBe(side);
    });
  }

  it('stops a list above its button short of the safe top, growing from its foot', () => {
    const { btn, open } = make({ options: many(30) });
    const at = park(btn, 'top:300px');
    token('--safe-top', '100px');
    roomBelow(btn, 0);
    open();
    menu().style.animation = 'none';
    const box = menu().getBoundingClientRect();
    expect(box.top).toBeCloseTo(108, 0);
    expect(box.bottom).toBeCloseTo(at.top - 6, 0);
    const origin = parseFloat(getComputedStyle(menu()).transformOrigin.split(' ')[1]);
    expect(origin).toBeCloseTo(menu().offsetHeight, 0);
  });

  it('measures its full height again, and moves above when it no longer fits below', async () => {
    touch.set(true);
    const { btn, open } = make({ options: many(30) });
    const at = park(btn, 'top:400px');
    token('--safe-top', at.top - 20 + 'px');
    roomBelow(btn, 150);
    open();
    menu().style.animation = 'none';
    expect(menu().offsetHeight).toBeLessThanOrEqual(150);
    find().focus();
    token('--safe-top', '-2000px');
    roomBelow(btn, 200);
    window.dispatchEvent(new Event('resize'));
    await new Promise((resolve) => setTimeout(resolve));
    expect(menu().getBoundingClientRect().bottom).toBeCloseTo(at.top - 6, 0);
  });

  it('drops its upward anchoring when it moves below its button', async () => {
    touch.set(true);
    const { btn, open } = make({ options: many(12) });
    park(btn, 'top:400px');
    token('--safe-top', '0px');
    roomBelow(btn, 0);
    open();
    menu().style.animation = 'none';
    expect(menu().getBoundingClientRect().bottom).toBeLessThan(btn.getBoundingClientRect().top);
    const height = menu().offsetHeight;
    find().focus();
    park(btn, 'top:20px');
    roomBelow(btn, 900);
    window.dispatchEvent(new Event('resize'));
    await new Promise((resolve) => setTimeout(resolve));
    const box = menu().getBoundingClientRect();
    expect(box.top).toBeCloseTo(btn.getBoundingClientRect().bottom + 6, 0);
    expect(menu().offsetHeight).toBeGreaterThanOrEqual(height);
    expect(menu().offsetHeight).toBeLessThan(600);
    expect(parseFloat(getComputedStyle(menu()).transformOrigin.split(' ')[1])).toBe(0);
  });

  it('stays inside the screen when its options widen it after it opened', async () => {
    const { f, btn, open } = make({ loading: true });
    btn.style.cssText = 'position:fixed;right:0;top:10px';
    open();
    menu().style.animation = 'none';
    await frames();
    const width = menu().offsetWidth;
    f.componentRef.setInput('options', many(3, 'A much longer name of a set that arrives late '));
    f.componentRef.setInput('loading', false);
    f.detectChanges();
    await frames();
    expect(menu().offsetWidth).toBeGreaterThan(width);
    expect(menu().getBoundingClientRect().right).toBeLessThanOrEqual(
      document.documentElement.clientWidth - 8 + 0.5,
    );
  });

  it('keeps a phone sheet open when something behind it scrolls', () => {
    onPhone();
    const { c, open } = make();
    open();
    const behind = document.body.appendChild(document.createElement('div'));
    restore.push(() => behind.remove());
    behind.dispatchEvent(new Event('scroll'));
    expect(c.open).toBeTrue();
  });

  it('keeps a suspended list open through a scroll and an Escape', () => {
    const { c, open } = make();
    open();
    c.suspended = true;
    const behind = document.body.appendChild(document.createElement('div'));
    restore.push(() => behind.remove());
    behind.dispatchEvent(new Event('scroll'));
    press(document.body, 'Escape');
    expect(c.open).toBeTrue();
  });

  it('does nothing when told to dismiss while closed', () => {
    const { c, btn } = make();
    let dismissed = 0;
    c.dismissed.subscribe(() => dismissed++);
    btn.blur();
    c.dismiss();
    expect(dismissed).toBe(0);
    expect(document.activeElement).not.toBe(btn);
  });

  it('returns focus to its button without scrolling the panel it sits in', () => {
    const { c, btn, host, open } = make();
    const box = document.createElement('div');
    box.style.cssText = 'height:40px;overflow:auto';
    box.innerHTML = '<div style="height:200px"></div><div style="height:200px"></div>';
    box.firstElementChild!.after(host);
    document.body.appendChild(box);
    restore.push(() => box.remove());
    open();
    box.scrollTop = 0;
    (document.activeElement as HTMLElement).blur();
    c.dismiss();
    expect(document.activeElement).toBe(btn);
    expect(box.scrollTop).toBe(0);
  });

  it('keeps the Escape that closes it from the panel around it', () => {
    const { c, btn, host, open } = make();
    const around = document.createElement('div');
    let heard = 0;
    around.addEventListener('keydown', () => heard++);
    around.appendChild(host);
    document.body.appendChild(around);
    restore.push(() => around.remove());
    open();
    press(btn, 'Escape');
    expect(c.open).toBeFalse();
    expect(heard).toBe(0);
  });

  for (const [name, inputs, sheet] of [
    ['a phone sheet', {}, true],
    ["a host's own list", { customFind: 'Exact tag' }, false],
  ] as const) {
    it(`keeps ${name} open on Tab and drops the keyboard ring`, () => {
      if (sheet) onPhone();
      const { f, c, btn, open } = make(inputs);
      open();
      press(btn, 'ArrowDown');
      f.detectChanges();
      expect(ringed()).not.toBeNull();
      expect(press(btn, 'Tab').defaultPrevented).toBeFalse();
      f.detectChanges();
      expect(c.open).toBeTrue();
      expect(ringed()).toBeNull();
    });
  }

  const emptyAction = () => menu().querySelector<HTMLButtonElement>('.app-menu-empty button')!;

  it('closes on Shift+Tab rather than go to the empty action', () => {
    const { c, btn, open } = make({ options: [], emptyAction: 'Add' });
    open();
    expect(press(btn, 'Tab', { shiftKey: true }).defaultPrevented).toBeFalse();
    expect(c.open).toBeFalse();
  });

  it('closes on a second Tab, from the empty action itself', () => {
    const { c, btn, open } = make({ options: [], emptyAction: 'Add' });
    open();
    expect(press(btn, 'Tab').defaultPrevented).toBeTrue();
    expect(press(emptyAction(), 'Tab').defaultPrevented).toBeFalse();
    expect(c.open).toBeFalse();
  });

  it('hears no scroll once it was destroyed while open', () => {
    const { f, c, open } = make();
    let touched = 0;
    let dismissed = 0;
    c.registerOnTouched(() => touched++);
    c.dismissed.subscribe(() => dismissed++);
    open();
    f.destroy();
    const behind = document.body.appendChild(document.createElement('div'));
    restore.push(() => behind.remove());
    behind.dispatchEvent(new Event('scroll'));
    expect([touched, dismissed]).toEqual([0, 0]);
  });

  it('stops watching the box round it once it was destroyed while open', async () => {
    const { f, c, host, open } = make({ customFind: 'Exact tag' });
    let dismissed = 0;
    c.dismissed.subscribe(() => dismissed++);
    const box = document.createElement('div');
    box.setAttribute('aria-modal', 'true');
    box.style.cssText = 'position:fixed;top:40px;left:50px';
    box.innerHTML = '<div style="height:90px"></div>';
    box.appendChild(host);
    document.body.appendChild(box);
    restore.push(() => box.remove());
    open();
    await frames();
    f.destroy();
    (box.firstElementChild as HTMLElement).style.height = '20px';
    await frames();
    expect(dismissed).toBe(0);
  });

  it('shows the end of a row taller than the list when it is reached again from its start', () => {
    const { btn, open } = make({ options: many(12) });
    open();
    press(btn, 'End');
    const row = rows()[11];
    list().style.maxHeight = row.offsetHeight - 8 + 'px';
    list().scrollTop = row.offsetTop;
    press(btn, 'End');
    expect(list().scrollTop).toBe(row.offsetTop + row.offsetHeight - list().clientHeight);
  });

  it("opens a host's own list with no row active, even when one holds the value", () => {
    const { f, c, open } = make({ customFind: 'Exact tag', value: '1' });
    const chosen: string[] = [];
    c.valueChange.subscribe((v) => chosen.push(v));
    open();
    expect(find().hasAttribute('aria-activedescendant')).toBeFalse();
    press(find(), 'Enter');
    f.detectChanges();
    expect(chosen).toEqual([]);
    expect(c.open).toBeTrue();
  });

  it('leaves the keys of a word still being composed to the input method', () => {
    const { f, c, open } = make({ options: many(12), value: '1' });
    const chosen: string[] = [];
    c.valueChange.subscribe((v) => chosen.push(v));
    open();
    press(find(), 'ArrowDown');
    f.detectChanges();
    expect(press(find(), 'ArrowDown', { isComposing: true }).defaultPrevented).toBeFalse();
    press(find(), 'Enter', { isComposing: true });
    f.detectChanges();
    expect(ringed()).toBe('Set 2');
    expect(c.open).toBeTrue();
    expect(chosen).toEqual([]);
  });

  it('takes the height of its new rows when it opened without Find', () => {
    onPhone();
    const { f, open } = make({ options: many(10, 'A very long name '.repeat(8)) });
    token('--safe-top', '0px');
    // A home indicator's room takes the sheet past the floor a sheet with Find keeps.
    token('--safe-bottom', '40px');
    open();
    panel().style.animation = 'none';
    // The height a sheet with Find keeps at least, as this window resolves it.
    const probe = document.body.appendChild(document.createElement('div'));
    restore.push(() => probe.remove());
    probe.style.height = 'min(460px, 88dvh)';
    const limit = probe.offsetHeight;
    expect(panel().offsetHeight).toBeGreaterThan(limit + 1);
    f.componentRef.setInput('options', many(12));
    f.detectChanges();
    type(f, 'Set 11');
    expect(panel().offsetHeight).toBeLessThanOrEqual(limit + 1);
  });

  it('leaves a typed letter to the Find field', () => {
    const { f, open } = make({ options: many(12) });
    open();
    expect(press(find(), 's').defaultPrevented).toBeFalse();
    f.detectChanges();
    expect(ringed()).toBeNull();
  });

  for (const [key, row] of [
    ['Home', 'Set 0'],
    ['End', 'Set 11'],
  ] as const) {
    it(`moves the highlight to ${row} with ${key} from Find`, () => {
      const { f, open } = make({ options: many(12), value: '5' });
      open();
      expect(press(find(), key).defaultPrevented).toBeTrue();
      f.detectChanges();
      expect(ringed()).toBe(row);
    });
  }

  it('leaves Enter to the Close button until an arrow has moved the highlight', () => {
    onPhone();
    const { c, open } = make({ value: '1' });
    open();
    const close = menu().querySelector('[aria-label="Close"]')!;
    expect(press(close, 'Enter').defaultPrevented).toBeFalse();
    const chosen: string[] = [];
    c.valueChange.subscribe((v) => chosen.push(v));
    press(close, 'ArrowDown');
    expect(press(close, 'Enter').defaultPrevented).toBeTrue();
    back();
    expect(c.open).toBeFalse();
  });

  it("lets the arrows pass when a host's own list is empty, and still takes Enter", () => {
    const { btn, open } = make({ options: [], customFind: 'Exact tag' });
    open();
    expect(press(btn, 'ArrowDown').defaultPrevented).toBeFalse();
    expect(press(btn, 'Enter').defaultPrevented).toBeTrue();
  });

  it('keeps the keyboard down on a touch screen while the arrows move', () => {
    touch.set(true);
    const { btn, open } = make({ options: many(12) });
    open();
    press(btn, 'ArrowDown');
    expect(document.activeElement).toBe(btn);
  });

  it("moves focus to a short sheet's list on an arrow, and names the row it reaches", () => {
    onPhone();
    const { f, open } = make({ value: '0' });
    open();
    const close = menu().querySelector('[aria-label="Close"]')!;
    expect(document.activeElement).toBe(close);
    press(close, 'ArrowDown');
    f.detectChanges();
    expect(document.activeElement).toBe(list());
    expect(list().getAttribute('aria-activedescendant')).toBe(rows()[1].id);
  });

  it("wraps from each end of a host's own list to the other", () => {
    const { f, btn, open } = make({ customFind: 'Exact tag' });
    open();
    const at = (key: string) => {
      press(btn, key);
      f.detectChanges();
      return ringed();
    };
    expect(at('ArrowUp')).toBe('Set 2');
    expect(at('ArrowDown')).toBe('Set 0');
    expect(at('ArrowUp')).toBe('Set 2');
  });

  it('does nothing on Enter when no row is highlighted among several', () => {
    const { c, btn, open } = make();
    const errors = spyOn(TestBed.inject(ErrorHandler), 'handleError');
    open();
    press(btn, 'Enter');
    expect(c.open).toBeTrue();
    expect(errors).not.toHaveBeenCalled();
  });
});
