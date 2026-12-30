import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { setPointer, styledFrame } from '../../testing/styled-frame';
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
    box.focus();
    box.click();
    fixture.detectChanges();
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(box.hasAttribute('aria-controls')).toBeFalse();
    expect(key('ArrowDown')).toBeTrue();
    expect(selected()).toBe('Arc');
    key('Escape');
    type('c');
    expect(selected()).toBeNull();
    expect(box.getAttribute('aria-controls')).toMatch(/^binder-matches-\d+$/);
    key('Escape');
    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
    key('ArrowUp');
    tick(17);
    expect(selected()).toBe('Rock');
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
  }));

  it('opens on the first non-blank edit and closes on deletion or whitespace', () => {
    for (const value of [' ', 'c', '', 'c', '   ']) {
      type(value);
      expect(box.getAttribute('aria-expanded'))
        .withContext(value)
        .toBe(value === 'c' ? 'true' : 'false');
    }
  });

  it('clears the query and returns the caret without reopening', () => {
    const clear = () => fixture.nativeElement.querySelector('app-search-clear button');
    expect(clear()).toBeNull();
    type('c');
    key('ArrowDown');
    clear().focus();
    clear().click();
    fixture.detectChanges();
    expect(edited.calls.allArgs()).toEqual([['c'], ['']]);
    expect(box.value).toBe('');
    expect(document.activeElement).toBe(box);
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(clear()).toBeNull();
    key('ArrowDown');
    expect(selected()).toBe('Arc');
  });

  it('emphasizes only the trimmed match, in the original case, without splitting the spoken name', () => {
    type(' iC ');
    const name = () => fixture.nativeElement.querySelector('.name');
    expect(name().textContent).toBe('Ice');
    expect(name().querySelector('strong')?.textContent).toBe('Ic');
    type('OC');
    expect(name().textContent).toBe('Rock');
    expect(name().querySelector('strong')?.textContent).toBe('oc');
    type('');
    key('ArrowDown');
    expect(name().textContent).toBe('Arc');
    expect(name().querySelector('strong')).toBeNull();
  });

  it('keeps names aligned after an art failure and shows the set code if its symbol fails', () => {
    fixture.componentRef.setInput(
      'cards',
      ['Arc', 'Ice'].map((name) => ({
        cardDetails: {
          name,
          imageUriSmall: '/assets/favicon.ico',
          setCode: 'm10',
          manaCost: '{R}',
        },
      })),
    );
    type('c');
    const [first, last] = fixture.nativeElement.querySelectorAll('[role=option]');
    const left = (row: HTMLElement, part: string) =>
      row.querySelector(part)!.getBoundingClientRect().left;
    const art = last.querySelector('.art img');
    art.dispatchEvent(new Event('error'));
    last.querySelector('app-set-icon img').dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(last.querySelector('.art .bi-image')).not.toBeNull();
    expect(left(last, '.name')).toBe(left(first, '.name'));
    expect(left(last, 'app-mana-cost')).toBe(left(first, 'app-mana-cost'));
    expect(first.querySelector('.sr-only').textContent).toBe('m10');
    expect(last.querySelector('.set-code:not(.sr-only)')?.textContent).toBe('m10');
    expect(last.querySelector('.art').getBoundingClientRect().height).toBe(30);
  });

  for (const pointer of ['mouse', 'touch'] as const) {
    it(`measures text room after resizing the host and changing only the text size, ${pointer}`, async () => {
      const f = await styledFrame(1280, 800);
      try {
        setPointer(f, pointer);
        const host = fixture.nativeElement;
        f.doc.body.appendChild(host);
        host.style.cssText =
          'display: block; --font-body: "DejaVu Sans"; --font-display: "DejaVu Sans"';
        // Reserve the three inline toggles and their gap even in a short Karma window.
        box.style.paddingInlineEnd = '90px';
        const resize = async (width: number, scale: number) => {
          host.style.width = width + 'px';
          host.style.setProperty('--text-scale', String(scale));
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          fixture.detectChanges();
          return box.placeholder;
        };
        expect(await resize(480, 1)).toBe('Search this collection');
        expect(await resize(220, 1)).toBe('Search');
        expect(await resize(350, 1)).toBe('Search this collection');
        expect(await resize(350, 2)).toBe('Search');
        // Exactly enough room for the sample, then a fraction too little.
        const sample = host.querySelector('[aria-hidden=true].measure span') as HTMLElement;
        sample.style.width = f.win.getComputedStyle(box).width;
        box.style.padding = '0';
        box.style.border = '0';
        await resize(350, 2);
        expect(box.placeholder).toBe('Search this collection');
        sample.style.width = '350.5px';
        expect(await resize(350, 2)).toBe('Search');
        const disconnect = spyOn(ResizeObserver.prototype, 'disconnect').and.callThrough();
        fixture.destroy();
        expect(disconnect).toHaveBeenCalled();
      } finally {
        f.frame.remove();
      }
    });
  }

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
    expect(list.style.getPropertyValue('--available')).toBe(
      document.documentElement.clientWidth - 8 + 'px',
    );
    expect(list.style.getPropertyValue('--space')).toBe(height - 164 + 'px');
    rect.and.returnValue(new DOMRect(42, 22, 320, 44));
    window.dispatchEvent(new Event('resize'));
    expect(list.classList.contains('above')).toBeFalse();
    expect(list.style.getPropertyValue('--anchor')).toBe('72px');
    expect(list.style.getPropertyValue('--available')).toBe(
      document.documentElement.clientWidth - 50 + 'px',
    );
    expect(list.style.getPropertyValue('--space')).toBe(height - 80 + 'px');
    rect.and.returnValue(new DOMRect(0, height - 188, 320, 44));
    window.dispatchEvent(new Event('resize'));
    expect(list.classList.contains('above')).toBeFalse();
    rect.and.returnValue(new DOMRect(0, 40, 320, height - 80));
    window.dispatchEvent(new Event('resize'));
    expect(list.classList.contains('above')).toBeFalse();
  });

  it('follows a scrolling binder pane only while open and ignores scrolling inside the list', () => {
    const host = fixture.nativeElement;
    const rect = spyOn(box, 'getBoundingClientRect');
    rect.and.returnValue(new DOMRect(16, 100, 288, 44));
    type('c');
    const list = host.querySelector('[role=listbox]');
    const fit = spyOn(fixture.componentInstance, 'fit').and.callThrough();
    rect.and.returnValue(new DOMRect(16, 60, 288, 44));
    list.dispatchEvent(new Event('scroll'));
    expect(fit).not.toHaveBeenCalled();
    host.dispatchEvent(new Event('scroll'));
    expect(list.style.getPropertyValue('--anchor')).toBe('110px');
    expect(fit).toHaveBeenCalledTimes(1);
    key('Escape');
    fit.calls.reset();
    host.dispatchEvent(new Event('scroll'));
    expect(fit).not.toHaveBeenCalled();
    key('ArrowDown');
    fit.calls.reset();
    fixture.destroy();
    document.dispatchEvent(new Event('scroll'));
    expect(fit).not.toHaveBeenCalled();
  });

  it('keeps the open list anchored when the text grows without a window resize', async () => {
    const host = fixture.nativeElement;
    host.style.cssText = 'position:fixed;top:1em;left:10px;width:310px;font-size:20px';
    type('c');
    const list: HTMLElement = host.querySelector('[role=listbox]');
    const gap = () => list.getBoundingClientRect().top - box.getBoundingClientRect().bottom;
    const frames = () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    await frames();
    expect(gap()).toBeCloseTo(6, 0);
    host.style.setProperty('--text-scale', '2');
    host.style.fontSize = '40px';
    await frames();
    expect(gap()).toBeCloseTo(6, 0);
    key('Escape');
    const fit = spyOn(fixture.componentInstance, 'fit');
    host.style.width = '360px';
    await frames();
    expect(fit).not.toHaveBeenCalled();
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
    box.focus();
    box.click();
    fixture.detectChanges();
    expect(box.getAttribute('aria-expanded')).toBe('false');
    key('ArrowDown');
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

  it('drops its scroll listener when the list closes', () => {
    const add = spyOn(document, 'addEventListener').and.callThrough();
    const remove = spyOn(document, 'removeEventListener').and.callThrough();
    type('c');
    const listener = add.calls.all().find((call) => call.args[0] === 'scroll')!.args[1];
    expect(remove).not.toHaveBeenCalledWith('scroll', listener, true);
    key('Escape');
    expect(remove).toHaveBeenCalledWith('scroll', listener, true);
  });
});
