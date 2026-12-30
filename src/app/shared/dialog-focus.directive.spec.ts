import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogFocusDirective } from './dialog-focus.directive';
@Component({
  standalone: true,
  imports: [DialogFocusDirective],
  template: '<div appDialogFocus><button>First</button><button>Last</button></div>',
})
class DialogHostComponent {}
@Component({
  standalone: true,
  imports: [DialogFocusDirective],
  template:
    '<div appDialogFocus><button>Close</button><input class="name" autofocus /><button>Save</button></div>',
})
class AutofocusDialogHostComponent {}
@Component({
  standalone: true,
  imports: [DialogFocusDirective],
  template: '<div appDialogFocus><p>Nothing to focus yet</p></div>',
})
class EmptyDialogHostComponent {}
@Component({
  standalone: true,
  imports: [DialogFocusDirective],
  template:
    '<div appDialogFocus><ul inert><li><button>Off</button></li></ul><button>Only</button></div>',
})
class InertDialogHostComponent {}
describe('DialogFocusDirective', () => {
  // MtgEngine#1048: a send turns the rows off with inert, so they are no stop of the loop.
  it('takes no inert control for an end of the Tab loop', () => {
    TestBed.configureTestingModule({ imports: [InertDialogHostComponent] });
    const fixture = TestBed.createComponent(InertDialogHostComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement.querySelector('div');
    const only = root.querySelectorAll('button')[1];
    expect(document.activeElement).toBe(only);
    const key = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    only.dispatchEvent(key);
    expect(key.defaultPrevented).withContext('Shift+Tab kept in').toBeTrue();
    expect(document.activeElement).toBe(only);
    fixture.destroy();
  });

  it('restores the opener after a backdrop press focuses the former page ancestor', () => {
    const page = document.createElement('main');
    page.tabIndex = -1;
    const opener = document.createElement('button');
    document.body.append(page);
    page.append(opener);
    try {
      opener.focus();
      const f = TestBed.createComponent(DialogHostComponent);
      page.append(f.nativeElement);
      f.detectChanges();
      page.focus();
      f.nativeElement.remove();
      f.destroy();
      expect(document.activeElement).toBe(opener);
    } finally {
      page.remove();
    }
  });

  it('keeps focus on a field the user moved to before the dialog closed', () => {
    const opener = document.createElement('button');
    const next = document.createElement('input');
    document.body.append(opener, next);
    try {
      opener.focus();
      const f = TestBed.createComponent(DialogHostComponent);
      f.detectChanges();
      next.focus();
      f.destroy();
      expect(document.activeElement).toBe(next);
    } finally {
      opener.remove();
      next.remove();
    }
  });
  it('contains Tab focus and restores the opener when closed', () => {
    TestBed.configureTestingModule({ imports: [DialogHostComponent] });
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const fixture = TestBed.createComponent(DialogHostComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement.querySelector('div');
    const buttons = root.querySelectorAll('button');
    expect(document.activeElement).toBe(buttons[0]);
    buttons[1].focus();
    root.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(buttons[0]);
    root.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(buttons[1]);
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.destroy();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  // MtgEngine#1084: a click on a window's words leaves focus on the page.
  describe('with focus on the page', () => {
    const made: { destroy(): void; nativeElement: HTMLElement }[] = [];
    const openWindow = () => {
      const fixture = TestBed.createComponent(WordsDialogHostComponent);
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      made.push(fixture);
      const el: HTMLElement = fixture.nativeElement;
      return {
        fixture,
        root: el.querySelector<HTMLElement>('div')!,
        words: el.querySelector<HTMLElement>('p')!,
        buttons: Array.from(el.querySelectorAll('button')),
      };
    };
    const lose = () => (document.activeElement as HTMLElement).blur();
    const key = (name: string, shiftKey = false) => {
      const event = new KeyboardEvent('keydown', {
        key: name,
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      return event;
    };
    const press = (on: HTMLElement, clientY = 0) =>
      on.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientY }));

    afterEach(() => {
      for (const fixture of made.splice(0)) {
        fixture.destroy();
        fixture.nativeElement.remove();
      }
    });

    it('leaves the window unfocusable, so a click does not take the scroll keys', () => {
      expect(openWindow().root.hasAttribute('tabindex')).toBeFalse();
    });

    it('goes on from the words pressed, both ways', () => {
      const { words, buttons } = openWindow();
      press(words);
      lose();
      expect(key('Tab').defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(buttons[1]);
      lose();
      key('Tab', true);
      expect(document.activeElement).toBe(buttons[0]);
    });

    it('goes by place for a press on the box that holds the controls', () => {
      const { root, buttons } = openWindow();
      const gap = buttons[1].getBoundingClientRect().bottom + 2;
      press(root, gap);
      lose();
      key('Tab');
      expect(document.activeElement).toBe(buttons[2]);
      press(root, gap);
      lose();
      key('Tab', true);
      expect(document.activeElement).toBe(buttons[1]);
    });

    it('starts at an end with no press, and wraps past the last control', () => {
      const { buttons } = openWindow();
      lose();
      key('Tab', true);
      expect(document.activeElement).toBe(buttons[2]);
      press(buttons[2]);
      lose();
      key('Tab');
      expect(document.activeElement).toBe(buttons[0]);
    });

    it('is heard by the top window only, and by none once closed', () => {
      const under = openWindow();
      const over = openWindow();
      // TestBed takes the first root out of the page to put in the second.
      document.body.prepend(under.fixture.nativeElement);
      lose();
      key('Tab');
      expect(document.activeElement).toBe(over.buttons[0]);
      over.fixture.destroy();
      lose();
      key('Tab');
      expect(document.activeElement).toBe(under.buttons[0]);
      under.fixture.destroy();
      lose();
      expect(key('Tab').defaultPrevented).toBeFalse();
    });

    // MtgEngine#1094: Build's filters sheet focuses its `<dialog>`, inside the Build window.
    it('takes Tab and Escape from a box that holds it inside another window', () => {
      const fixture = TestBed.createComponent(NestedDialogHostComponent);
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      made.push(fixture);
      const el: HTMLElement = fixture.nativeElement;
      const holder = el.querySelector<HTMLElement>('.holder')!;
      const [out, one, two] = Array.from(el.querySelectorAll('button'));
      const inner = el.querySelector<HTMLElement>('.inner')!;
      const from = (name: string, shiftKey = false) => {
        press(inner.querySelector('p')!);
        holder.focus();
        const event = new KeyboardEvent('keydown', {
          key: name,
          shiftKey,
          bubbles: true,
          cancelable: true,
        });
        holder.dispatchEvent(event);
        return event;
      };
      expect(from('Tab', true).defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(one);
      from('Tab');
      expect(document.activeElement).toBe(two);
      let heard = 0;
      inner.addEventListener('keydown', () => heard++);
      from('Escape');
      expect(heard).withContext('the inner window hears Escape').toBe(1);
      // A control of the outer window keeps its own keys.
      out.focus();
      const tab = key('Tab');
      expect(tab.defaultPrevented).toBeFalse();
      expect(document.activeElement).toBe(out);
    });

    // A list's title inside Filters: the click focuses the Filters popover around the list.
    it('takes Tab from a popover that holds it', () => {
      const fixture = TestBed.createComponent(NestedDialogHostComponent);
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      made.push(fixture);
      const el: HTMLElement = fixture.nativeElement;
      const holder = el.querySelector<HTMLElement>('.holder')!;
      holder.setAttribute('popover', 'manual');
      holder.showPopover();
      holder.focus();
      let heard = 0;
      holder.addEventListener('keydown', () => heard++);
      const event = new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      holder.dispatchEvent(event);
      expect(event.defaultPrevented).toBeTrue();
      expect(document.activeElement!.textContent).toBe('Two');
      expect(heard).withContext('the popover does not move it again').toBe(0);
    });

    it('leaves a radio that Tab skips out of the loop', () => {
      const fixture = TestBed.createComponent(WordsDialogHostComponent);
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      made.push(fixture);
      const el: HTMLElement = fixture.nativeElement;
      const buttons = Array.from(el.querySelectorAll('button'));
      const last = buttons[buttons.length - 1];
      last.setAttribute('tabindex', '-1');
      const box = el.querySelector('div')!;
      box.setAttribute('tabindex', '-1');
      box.focus();
      box.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Tab',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(document.activeElement).toBe(buttons[buttons.length - 2]);
    });

    it('sends Escape to the window once, and leaves it to a control outside', () => {
      const { root } = openWindow();
      let heard = 0;
      let page = 0;
      const count = () => page++;
      root.addEventListener('keydown', () => heard++);
      document.addEventListener('keydown', count);
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      try {
        outside.focus();
        key('Escape');
        expect([heard, page]).withContext('a toast keeps its own Escape').toEqual([0, 1]);
        outside.blur();
        key('Escape');
        expect([heard, page]).toEqual([1, 2]);
      } finally {
        outside.remove();
        document.removeEventListener('keydown', count);
      }
    });
  });

  // MtgEngine#438: the scanner focuses itself when the step that held focus goes.
  it('sends Shift+Tab from the dialog itself to its last control, and Tab to its first', () => {
    TestBed.configureTestingModule({ imports: [DialogHostComponent] });
    const fixture = TestBed.createComponent(DialogHostComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement.querySelector('div');
    root.tabIndex = -1;
    const buttons = root.querySelectorAll('button');
    const press = (shiftKey: boolean) => {
      root.focus();
      const key = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });
      root.dispatchEvent(key);
      return key.defaultPrevented;
    };
    expect(press(true)).withContext('Shift+Tab kept in').toBeTrue();
    expect(document.activeElement).toBe(buttons[1]);
    // Left to the browser, Tab would stop on a body that scrolls (MtgEngine#1084).
    expect(press(false)).withContext('Tab kept in').toBeTrue();
    expect(document.activeElement).toBe(buttons[0]);
    fixture.destroy();
  });

  it('leaves Shift+Tab from a middle control to the browser', () => {
    TestBed.configureTestingModule({ imports: [AutofocusDialogHostComponent] });
    const fixture = TestBed.createComponent(AutofocusDialogHostComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement.querySelector('div');
    root.querySelector<HTMLInputElement>('input.name')!.focus();
    const key = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true });
    root.dispatchEvent(key);
    expect(key.defaultPrevented).toBeFalse();
    fixture.destroy();
  });

  it('starts on the [autofocus] control instead of the first one', () => {
    TestBed.configureTestingModule({ imports: [AutofocusDialogHostComponent] });
    const fixture = TestBed.createComponent(AutofocusDialogHostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('input.name'));
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });

  it('opens a dialog with nothing focusable in it without moving or losing focus', () => {
    TestBed.configureTestingModule({ imports: [EmptyDialogHostComponent] });
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const fixture = TestBed.createComponent(EmptyDialogHostComponent);
    expect(() => fixture.detectChanges()).not.toThrow();
    expect(document.activeElement).toBe(opener);
    fixture.destroy();
    opener.remove();
  });

  // The opener can be rebuilt while the dialog is open (a touch sheet's edit re-renders the
  // tile): the selector finds its replacement at close.
  it('returns focus to what returnFocusTo names at close, over a stale opener', () => {
    TestBed.configureTestingModule({ imports: [ReturnToDialogHostComponent] });
    const page = document.createElement('div');
    page.innerHTML = '<button class="old">Old</button>';
    document.body.appendChild(page);
    page.querySelector<HTMLElement>('.old')!.focus();
    const fixture = TestBed.createComponent(ReturnToDialogHostComponent);
    fixture.detectChanges();
    try {
      page.innerHTML = '<div data-tile="b"><button class="new">New</button></div>';
      const fresh = page.querySelector<HTMLElement>('.new')!;
      const focus = spyOn(fresh, 'focus').and.callThrough();
      fixture.destroy();
      expect(document.activeElement).toBe(fresh);
      // The card is already where the finger is: returning focus must not scroll the page.
      expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
    } finally {
      page.remove();
    }
  });

  it('falls back to the opener when returnFocusTo matches nothing', () => {
    TestBed.configureTestingModule({ imports: [ReturnToDialogHostComponent] });
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const fixture = TestBed.createComponent(ReturnToDialogHostComponent);
    fixture.detectChanges();
    fixture.destroy();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('lets Tab leave a dialog that does not trap focus', () => {
    TestBed.configureTestingModule({ imports: [UntrappedDialogHostComponent] });
    const fixture = TestBed.createComponent(UntrappedDialogHostComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement.querySelector('div');
    const buttons = root.querySelectorAll<HTMLElement>('button');
    expect(document.activeElement).withContext('focus still goes in').toBe(buttons[0]);
    buttons[1].focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    root.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBeFalse();
    expect(document.activeElement).toBe(buttons[1]);
    fixture.destroy();
  });

  it('leaves keys other than Tab alone, even on the last control of a trap', () => {
    TestBed.configureTestingModule({ imports: [DialogHostComponent] });
    const fixture = TestBed.createComponent(DialogHostComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement.querySelector('div');
    const last = root.querySelectorAll<HTMLElement>('button')[1];
    last.focus();
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    root.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBeFalse();
    expect(document.activeElement).toBe(last);
    fixture.destroy();
  });
});

@Component({
  standalone: true,
  imports: [DialogFocusDirective],
  template:
    '<div appDialogFocus><button style="display:block">One</button><p>words</p>' +
    '<button style="display:block;margin-bottom:8px">Two</button>' +
    '<button style="display:block">Three</button></div>',
})
class WordsDialogHostComponent {}

@Component({
  standalone: true,
  imports: [DialogFocusDirective],
  template:
    '<div appDialogFocus="inline" [trapFocus]="false"><button>Out</button>' +
    '<div class="holder" tabindex="-1"><div class="inner" appDialogFocus>' +
    '<button style="display:block">One</button><p>words</p>' +
    '<button style="display:block">Two</button></div></div></div>',
})
class NestedDialogHostComponent {}

@Component({
  standalone: true,
  imports: [DialogFocusDirective],
  template: '<div appDialogFocus returnFocusTo="[data-tile=b] .new"><button>Close</button></div>',
})
class ReturnToDialogHostComponent {}

@Component({
  standalone: true,
  imports: [DialogFocusDirective],
  template: '<div appDialogFocus [trapFocus]="false"><button>A</button><button>B</button></div>',
})
class UntrappedDialogHostComponent {}
