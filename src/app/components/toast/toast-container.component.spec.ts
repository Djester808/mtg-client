import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { navBarBottom } from '../../shared/shell-metrics';
import {
  BrowserAnimationsModule,
  NoopAnimationsModule,
} from '@angular/platform-browser/animations';
import { ToastService } from '../../services/toast.service';
import { ToastContainerComponent } from './toast-container.component';
import { NEEDS_CONNECTION, NEEDS_CONNECTION_ID } from '../../shared/needs-connection.directive';

describe('ToastContainerComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ToastContainerComponent, NoopAnimationsModule] });
  });

  it('is a live region before any toast arrives, so screen readers hear the toasts', () => {
    // A region created together with its text is not announced; it has to be in the page
    // first and then change.
    const fixture = TestBed.createComponent(ToastContainerComponent);
    fixture.detectChanges();
    const stack: HTMLElement = fixture.nativeElement.querySelector('.toast-stack');
    expect(stack.getAttribute('role')).toBe('status');

    TestBed.inject(ToastService).show('Deck saved', 'success');
    fixture.detectChanges();

    const toast: HTMLElement = stack.querySelector('.toast')!;
    expect(toast.textContent).toContain('Deck saved');
    expect(toast.hasAttribute('role'))
      .withContext('a second, nested live region would announce it twice')
      .toBeFalse();
    fixture.destroy();
  });

  it('reads only the toast just added, not every toast still up', () => {
    // role="status" is atomic by default: a persistent offline notice would be read again
    // with every toast after it.
    const fixture = TestBed.createComponent(ToastContainerComponent);
    fixture.detectChanges();
    const stack: HTMLElement = fixture.nativeElement.querySelector('.toast-stack');

    expect(stack.getAttribute('aria-atomic')).toBe('false');
    expect(stack.getAttribute('aria-relevant')).toBe('additions');
    fixture.destroy();
  });

  for (const room of [true, false])
    it(`${room ? 'takes' : 'keeps its'} small padding over a window ${room ? 'that asks for room' : 'that does not ask'}`, () => {
      const window = document.body.appendChild(document.createElement('div'));
      window.setAttribute('aria-modal', 'true');
      window.style.height = '10px';
      if (room) window.setAttribute('data-toast-room', '');
      const fixture = TestBed.createComponent(ToastContainerComponent);
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();

      TestBed.inject(ToastService).show('Could not save', 'error', 0);
      fixture.detectChanges();

      const toast: HTMLElement = fixture.nativeElement.querySelector('.toast');
      expect(getComputedStyle(toast).paddingTop).toBe(room ? '4px' : '8px');
      fixture.destroy();
      window.remove();
    });

  it('keeps the decorative glyph out of what is read', () => {
    const fixture = TestBed.createComponent(ToastContainerComponent);
    TestBed.inject(ToastService).show('You are offline', 'warn', 0);
    fixture.detectChanges();

    const icon: HTMLElement = fixture.nativeElement.querySelector('.toast-icon');
    expect(icon.textContent!.trim()).not.toBe('');
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    fixture.destroy();
  });

  describe('placement', () => {
    // The app shell's insets, which the bare test page does not have.
    const insets: Record<string, string> = {
      '--nav-top': '52px',
      '--safe-top': '0px',
      '--safe-right': '0px',
      '--safe-bottom': '0px',
      '--safe-left': '0px',
    };
    const root = document.documentElement.style;
    beforeEach(() => Object.entries(insets).forEach(([k, v]) => root.setProperty(k, v)));
    afterEach(() => Object.keys(insets).forEach((k) => root.removeProperty(k)));

    const mount = (phone: boolean) => {
      TestBed.overrideProvider(BreakpointsService, { useValue: { isPhone: signal(phone) } });
      const fixture = TestBed.createComponent(ToastContainerComponent);
      fixture.detectChanges();
      return fixture;
    };
    const toastRect = (fixture: ReturnType<typeof mount>): DOMRect =>
      fixture.nativeElement.querySelector('.toast:not(.is-queued)').getBoundingClientRect();

    it('on a phone shows the toast just under the navbar, centred, clear of the bottom edge', () => {
      const fixture = mount(true);
      TestBed.inject(ToastService).show('Could not load your collections', 'error', 0);
      fixture.detectChanges();

      const toast = toastRect(fixture);
      expect(toast.top).toBe(52 + 8);
      const centre = toast.left + toast.width / 2;
      expect(Math.abs(centre - window.innerWidth / 2)).toBeLessThanOrEqual(1);
      fixture.destroy();
    });

    it('on a wider screen keeps the stack in the bottom-right corner', () => {
      const fixture = mount(false);
      TestBed.inject(ToastService).show('Deck saved', 'success', 0);
      fixture.detectChanges();

      const toast = toastRect(fixture);
      expect(window.innerHeight - toast.bottom).toBe(130);
      expect(window.innerWidth - toast.right).toBe(16);
      fixture.destroy();
    });

    it('on a phone draws only the newest toast and reads every one as it arrives', () => {
      const fixture = mount(true);
      const toasts = TestBed.inject(ToastService);
      toasts.error('Could not save the deck');
      fixture.detectChanges();
      const one = toastRect(fixture);
      toasts.show('Copied', 'info', 0);
      toasts.show('Deck renamed', 'success', 0);
      fixture.detectChanges();

      const stack: HTMLElement = fixture.nativeElement.querySelector('.toast-stack');
      const drawn = Array.from(stack.querySelectorAll<HTMLElement>('.toast:not(.is-queued)'));
      expect(drawn.map((t) => t.querySelector('.toast-msg')!.textContent)).toEqual([
        'Deck renamed',
      ]);
      // Still in the live region, so each was read when it came, the error included.
      expect(stack.textContent).toContain('Could not save the deck');
      expect(stack.textContent).toContain('Copied');
      // The waiting toasts take no room: the newest sits where the first one did.
      expect(toastRect(fixture).top).toBe(one.top);
      fixture.destroy();
    });
  });

  describe('text and placement clear of the page (MtgEngine#1066)', () => {
    const root = document.documentElement.style;
    const added: HTMLElement[] = [];
    const insets = ['--nav-top', '--safe-top', '--safe-right', '--safe-bottom', '--safe-left'];
    beforeEach(() =>
      insets.forEach((k) => root.setProperty(k, k === '--nav-top' ? '52px' : '0px')),
    );
    afterEach(() => {
      [...insets, '--text-scale'].forEach((k) => root.removeProperty(k));
      added.splice(0).forEach((e) => e.remove());
    });

    const LONG = 'Could not save layout. Allow site storage or free up space and try again.';
    /** A box pinned where a page element would be, on the body so focus and queries reach it. */
    const place = (tag: string, css: string, parent: HTMLElement = document.body) => {
      const el = document.createElement(tag);
      el.style.cssText = `position:fixed;${css}`;
      parent.appendChild(el);
      added.push(el);
      return el;
    };
    const atTop = 'top:56px;left:0;right:0;height:120px';
    const atBottom = 'bottom:100px;right:0;width:400px;height:120px';
    const mount = (phone: boolean) => {
      TestBed.overrideProvider(BreakpointsService, { useValue: { isPhone: signal(phone) } });
      const fixture = TestBed.createComponent(ToastContainerComponent);
      document.body.appendChild(fixture.nativeElement);
      added.push(fixture.nativeElement);
      fixture.detectChanges();
      return fixture;
    };
    const show = (fixture: ReturnType<typeof mount>, message = LONG): DOMRect => {
      TestBed.inject(ToastService).show(message, 'error', 0);
      fixture.detectChanges();
      const toasts = fixture.nativeElement.querySelectorAll('.toast:not(.is-queued)');
      return toasts[toasts.length - 1].getBoundingClientRect();
    };
    const low = () => window.innerHeight - 100;

    it('grows its text and close mark with the reader’s text size, 13 px at least', () => {
      const fixture = mount(false);
      show(fixture);
      const size = (selector: string) =>
        parseFloat(getComputedStyle(fixture.nativeElement.querySelector(selector)).fontSize);
      const at100 = ['.toast-msg', '.toast-icon', '.toast-close'].map(size);
      expect(Math.min(...at100)).toBeGreaterThanOrEqual(13);
      root.setProperty('--text-scale', '2');
      expect(['.toast-msg', '.toast-icon', '.toast-close'].map(size)).toEqual(
        at100.map((px) => px * 2),
      );
    });

    it('wraps a long message and an unbroken word inside the toast at 200%', () => {
      root.setProperty('--text-scale', '2');
      const fixture = mount(true);
      show(fixture, `${LONG} ${'x'.repeat(120)}`);
      const toast: HTMLElement = fixture.nativeElement.querySelector('.toast');
      const msg = toast.querySelector<HTMLElement>('.toast-msg')!;
      expect(msg.scrollWidth).toBeLessThanOrEqual(msg.clientWidth);
      expect(toast.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    });

    it('on a phone moves to the bottom when the field in use is under the navbar', () => {
      place('input', atTop).focus();
      const fixture = mount(true);
      expect(show(fixture).top).toBeGreaterThan(window.innerHeight / 2);
    });

    it('on a phone moves to the bottom rather than cover the page title', () => {
      // A few lines only: clipped words still have boxes, and must not reach the bottom edge.
      title('MMMMMMMMMM '.repeat(6));
      const fixture = mount(true);
      expect(show(fixture).top).toBeGreaterThan(window.innerHeight / 2);
    });

    it('on a wider screen moves up rather than cover a comment box', () => {
      place('textarea', atBottom);
      const fixture = mount(false);
      expect(show(fixture).top).toBe(52 + 8);
    });

    it('keeps clear of the field last used once its button has focus', () => {
      const field = place('input', atBottom);
      const fixture = mount(false);
      field.focus();
      place('button', 'top:300px;left:0').focus();
      expect(show(fixture).top).toBe(52 + 8);
    });

    it('returns to its usual corner for the next toast once the way is clear', () => {
      const box = place('textarea', atBottom);
      const fixture = mount(false);
      show(fixture);
      box.remove();
      expect(show(fixture).bottom).toBeGreaterThan(low() - 60);
    });

    it('moves a toast already up when focus lands under it', () => {
      const fixture = mount(false);
      show(fixture);
      place('input', atBottom).focus();
      const toast = fixture.nativeElement.querySelector('.toast').getBoundingClientRect();
      expect(toast.top).toBe(52 + 8);
    });

    it('stays where it was when both places would cover the field', () => {
      place('textarea', 'top:0;bottom:0;right:0;width:400px');
      const fixture = mount(false);
      expect(window.innerHeight - show(fixture).bottom).toBe(130);
    });

    it('ignores the page behind an open dialog, and keeps off what is inside it', () => {
      const main = place('main', 'top:0;left:0');
      place('h1', atTop, main);
      const dialog = place('div', 'top:0;left:0');
      dialog.setAttribute('aria-modal', 'true');
      const fixture = mount(true);
      expect(show(fixture).top).toBe(52 + 8);
      place('textarea', atTop, dialog);
      expect(show(fixture).top).toBeGreaterThan(window.innerHeight / 2);
    });

    const banner = () => {
      const el = place('div', atBottom);
      el.className = 'collection-undo-banner';
      return el;
    };
    const title = (words: string) => {
      const h1 = place('h1', atTop, place('main', 'top:0;left:0'));
      h1.style.cssText += ';margin:0;font:40px/40px monospace;overflow:hidden';
      h1.textContent = words;
    };

    it('leaves the Undo banner free, measuring the title’s words and not its block', () => {
      title('Hi');
      banner();
      const fixture = mount(false);
      expect(show(fixture).top).toBe(52 + 8);
    });

    it('keeps a phone error above Undo when the title occupies the top edge', () => {
      title('MMMMMMMMMM '.repeat(6));
      const undo = banner();
      undo.style.bottom = '16px';
      expect(show(mount(true)).bottom).toBe(undo.getBoundingClientRect().top - 8);
    });

    it('keeps a phone error on the title when the place above Undo covers more', () => {
      title('MMMMMMMMMM '.repeat(6));
      const undo = banner();
      undo.style.bottom = '16px';
      // A field where the toast would go above Undo, clear of the top edge.
      const above = undo.getBoundingClientRect().top - 50;
      place('textarea', `top:${above}px;left:0;width:100%;height:40px`).focus();
      expect(show(mount(true)).top).toBe(52 + 8);
    });

    it('on desktop covers the title’s words before Undo, which runs out', () => {
      title('MMMMMMMMMM '.repeat(6));
      banner();
      const fixture = mount(false);
      expect(show(fixture).top).toBe(52 + 8);
    });

    it('sits directly above the Undo banner when neither edge is free', () => {
      place('textarea', 'top:56px;right:0;width:400px;height:120px').focus();
      const undo = banner();
      const fixture = mount(false);
      expect(show(fixture).bottom).toBe(undo.getBoundingClientRect().top - 8);
      undo.remove();
      expect(window.innerHeight - show(fixture).bottom).toBe(130);
    });

    it('takes a hidden dialog, as the collection screens keep one, as not open', () => {
      place('section', 'display:none').setAttribute('aria-modal', 'true');
      banner();
      const fixture = mount(false);
      expect(show(fixture).top).toBe(52 + 8);
    });

    it('sits directly under the Undo banner when there is no room above it', () => {
      const undo = place('div', 'top:100px;right:0;width:400px;bottom:160px');
      undo.className = 'collection-undo-banner';
      const fixture = mount(false);
      expect(show(fixture).top).toBe(undo.getBoundingClientRect().bottom + 8);
    });

    it('does not move a toast on a later check of the view, only a new one is placed', () => {
      const fixture = mount(false);
      show(fixture);
      place('textarea', atBottom);
      fixture.detectChanges();
      const toast = fixture.nativeElement.querySelector('.toast').getBoundingClientRect();
      expect(window.innerHeight - toast.bottom).toBe(130);
    });

    it('leaves a moved toast at the other edge once the way back is clear', () => {
      const box = place('textarea', atBottom);
      const fixture = mount(false);
      show(fixture);
      box.remove();
      fixture.componentInstance.keepClear();
      const toast = fixture.nativeElement.querySelector('.toast').getBoundingClientRect();
      expect(toast.top).toBe(52 + 8);
    });

    it('still places a toast where the browser has no visual viewport', () => {
      spyOnProperty(window, 'visualViewport', 'get').and.returnValue(null);
      place('textarea', atBottom);
      const fixture = mount(false);
      expect(show(fixture).top).toBe(52 + 8);
    });

    it('looks again a frame after a resize, when the new layout is in place', async () => {
      const fixture = mount(false);
      show(fixture);
      window.dispatchEvent(new Event('resize'));
      place('textarea', atBottom);
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      const toast = fixture.nativeElement.querySelector('.toast').getBoundingClientRect();
      expect(toast.top).toBe(52 + 8);
    });

    it('stays above the part of the screen a keyboard covers', () => {
      place('input', atTop).focus();
      spyOnProperty(window.visualViewport!, 'height', 'get').and.returnValue(
        window.innerHeight / 2,
      );
      const fixture = mount(true);
      expect(show(fixture).top).toBe(52 + 8);
    });
  });

  describe('status line', () => {
    // The shell's tokens as a phone without a notch has them; --nav-top is global.scss's own.
    const root = document.documentElement.style;
    beforeEach(() => {
      root.setProperty('--nav-h', '52px');
      root.setProperty('--safe-top', '0px');
    });
    afterEach(() => ['--nav-h', '--safe-top'].forEach((k) => root.removeProperty(k)));

    const mount = () => {
      TestBed.overrideProvider(BreakpointsService, { useValue: { isPhone: signal(true) } });
      const fixture = TestBed.createComponent(ToastContainerComponent);
      fixture.detectChanges();
      return fixture;
    };
    const line = (fixture: ReturnType<typeof mount>): HTMLElement =>
      fixture.nativeElement.querySelector('.status-line');
    /** ResizeObserver reports after layout, before the next paint. */
    const measured = () =>
      new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    const pageStart = () => navBarBottom(document);

    it('is a polite live region in the page before it has anything to say', () => {
      const fixture = mount();

      const region = line(fixture);
      expect([
        region.getAttribute('role'),
        region.getAttribute('aria-live'),
        region.getAttribute('aria-atomic'),
      ]).toEqual(['status', 'polite', 'true']);
      expect(region.textContent!.trim()).toBe('');
      fixture.destroy();
    });

    it('takes no room while empty, so the page starts at the bar', async () => {
      const fixture = mount();
      await measured();

      expect(line(fixture).getBoundingClientRect().height).toBe(0);
      expect(pageStart()).toBe(52);
      fixture.destroy();
    });

    it('sits under the bar and moves the page start down by its own height', async () => {
      const fixture = mount();
      TestBed.inject(ToastService).setStatus('Can’t reach the server. Changes won’t save.');
      fixture.detectChanges();
      await measured();

      const box = line(fixture).getBoundingClientRect();
      expect(line(fixture).textContent).toContain('Can’t reach the server. Changes won’t save.');
      expect(box.top).toBe(52);
      expect(box.height).toBeGreaterThanOrEqual(32);
      expect(pageStart()).toBe(52 + box.height);
      fixture.destroy();
    });

    // MtgEngine#448: the only sentence that explains the offline state reads as body text.
    it('sets its sentence as body text: 13 px or more, no tracking, 8 px above and below', () => {
      const fixture = mount();
      TestBed.inject(ToastService).setStatus('You’re offline.');
      fixture.detectChanges();

      const msg = getComputedStyle(line(fixture).querySelector('.status-msg')!);
      const box = getComputedStyle(line(fixture));
      expect(parseFloat(msg.fontSize)).toBeGreaterThanOrEqual(13);
      expect(msg.letterSpacing).toBe('normal');
      expect([box.paddingTop, box.paddingBottom]).toEqual(['8px', '8px']);
      expect(
        line(fixture).querySelector('.status-icon.bi-exclamation-triangle-fill'),
      ).not.toBeNull();
      fixture.destroy();
    });

    it('carries the reason every control that needs the server points its description at', () => {
      const fixture = mount();

      const reason = document.getElementById(NEEDS_CONNECTION_ID);
      expect(reason?.textContent).toBe(NEEDS_CONNECTION);
      expect(reason?.hidden).toBeTrue();
      fixture.destroy();
    });

    it('gives the room back when the line is taken down', async () => {
      const fixture = mount();
      const toasts = TestBed.inject(ToastService);
      toasts.setStatus('You’re offline.');
      fixture.detectChanges();
      await measured();
      toasts.setStatus(null);
      fixture.detectChanges();
      await measured();

      expect(pageStart()).toBe(52);
      fixture.destroy();
    });

    it('leaves no height behind once the shell is gone', async () => {
      const fixture = mount();
      TestBed.inject(ToastService).setStatus('You’re offline.');
      fixture.detectChanges();
      await measured();

      fixture.destroy();
      await measured();

      expect(pageStart()).toBe(52);
      // Still observed, the removed line would report 0 px and write the token back.
      expect(document.documentElement.style.getPropertyValue('--status-h')).toBe('');
    });
  });

  describe('motion', () => {
    // Real Web Animations here: the Noop module the rest of the file uses would hide the defect.
    beforeEach(() => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [ToastContainerComponent, BrowserAnimationsModule],
      });
    });
    afterEach(() => document.documentElement.classList.remove('reduce-motion'));

    const slideOf = async (): Promise<Animation[]> => {
      const fixture = TestBed.createComponent(ToastContainerComponent);
      fixture.detectChanges();
      TestBed.inject(ToastService).show('Deck saved', 'success');
      fixture.detectChanges();
      await fixture.whenStable();
      const toast: HTMLElement = fixture.nativeElement.querySelector('.toast');
      const running = toast.getAnimations().filter((a) => {
        const frames = (a.effect as KeyframeEffect).getKeyframes();
        return frames.some((f) => 'transform' in f && f['transform'] !== 'none');
      });
      fixture.destroy();
      return running;
    };

    it('slides a toast in when motion is not reduced', async () => {
      expect((await slideOf()).length).toBeGreaterThan(0);
    });

    it('draws a toast with no slide while reduce motion is on', async () => {
      document.documentElement.classList.add('reduce-motion');
      expect(await slideOf()).toEqual([]);
    });
  });

  describe('closing a persistent toast', () => {
    const mount = (phone = false) => {
      TestBed.overrideProvider(BreakpointsService, { useValue: { isPhone: signal(phone) } });
      const fixture = TestBed.createComponent(ToastContainerComponent);
      fixture.detectChanges();
      return fixture;
    };
    const closeButtons = (fixture: ReturnType<typeof mount>): HTMLButtonElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('.toast-close'));
    const messages = (fixture: ReturnType<typeof mount>): string[] =>
      Array.from(fixture.nativeElement.querySelectorAll('.toast-msg'), (m) =>
        (m as HTMLElement).textContent!.trim(),
      );

    it('gives a persistent toast a named close button of at least 44 px', () => {
      const fixture = mount();
      TestBed.inject(ToastService).show('You are offline', 'warn', 0);
      fixture.detectChanges();

      const [close] = closeButtons(fixture);
      expect(close.getAttribute('aria-label')).toBe('Dismiss notification');
      const box = close.getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      fixture.destroy();
    });

    it('gives a timed toast no close button, because it leaves by itself', () => {
      const fixture = mount();
      TestBed.inject(ToastService).show('Deck saved', 'success', 3000);
      fixture.detectChanges();

      expect(closeButtons(fixture)).toEqual([]);
      fixture.destroy();
    });

    it('dismisses the toast when the close button is activated', async () => {
      const fixture = mount();
      TestBed.inject(ToastService).show('You are offline', 'warn', 0);
      fixture.detectChanges();

      closeButtons(fixture)[0].click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(messages(fixture)).toEqual([]);
      fixture.destroy();
    });

    it('keeps a waiting persistent toast on a phone out of the tab order', () => {
      const fixture = mount(true);
      const toasts = TestBed.inject(ToastService);
      toasts.show('You are offline', 'warn', 0);
      toasts.show('Copied', 'info', 0);
      fixture.detectChanges();

      expect(closeButtons(fixture).length).toBe(1);
      fixture.destroy();
    });

    it('dismisses the newest persistent toast on Escape and leaves timed ones alone', async () => {
      const fixture = mount();
      const toasts = TestBed.inject(ToastService);
      toasts.show('You are offline', 'warn', 0);
      toasts.show('Sync paused', 'info', 0);
      toasts.show('Deck saved', 'success', 3000);
      fixture.detectChanges();

      const stack: HTMLElement = fixture.nativeElement.querySelector('.toast-stack');
      stack.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      await fixture.whenStable();

      expect(messages(fixture)).toEqual(['You are offline', 'Deck saved']);
      fixture.destroy();
    });

    it('does nothing on Escape when only timed toasts are up', () => {
      const fixture = mount();
      TestBed.inject(ToastService).show('Deck saved', 'success', 3000);
      fixture.detectChanges();

      const stack: HTMLElement = fixture.nativeElement.querySelector('.toast-stack');
      stack.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();

      expect(messages(fixture)).toEqual(['Deck saved']);
      fixture.destroy();
    });

    it('closes a lone persistent toast on Escape', async () => {
      const fixture = mount();
      TestBed.inject(ToastService).show('You are offline', 'warn', 0);
      fixture.detectChanges();

      const stack: HTMLElement = fixture.nativeElement.querySelector('.toast-stack');
      stack.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      await fixture.whenStable();

      expect(messages(fixture)).toEqual([]);
      fixture.destroy();
    });

    it('hands focus back to the control it came from, not to a toast it moved between', () => {
      const fixture = mount();
      const before = document.createElement('button');
      document.body.appendChild(before);
      const toasts = TestBed.inject(ToastService);
      toasts.show('You are offline', 'warn', 0);
      toasts.show('Sync paused', 'info', 0);
      fixture.detectChanges();

      const [first, second] = closeButtons(fixture);
      before.focus();
      first.focus();
      second.focus();
      second.click();
      fixture.detectChanges();

      expect(document.activeElement).toBe(before);
      before.remove();
      fixture.destroy();
    });

    it('leaves focus alone when a toast is closed while focus is elsewhere', () => {
      const fixture = mount();
      const before = document.createElement('button');
      const elsewhere = document.createElement('button');
      document.body.append(before, elsewhere);
      TestBed.inject(ToastService).show('You are offline', 'warn', 0);
      fixture.detectChanges();

      before.focus();
      closeButtons(fixture)[0].focus();
      elsewhere.focus();
      closeButtons(fixture)[0].click();
      fixture.detectChanges();

      expect(document.activeElement).toBe(elsewhere);
      before.remove();
      elsewhere.remove();
      fixture.destroy();
    });

    it('closes by keyboard without error when focus arrived from nowhere', () => {
      const fixture = mount();
      TestBed.inject(ToastService).show('You are offline', 'warn', 0);
      fixture.detectChanges();
      (document.activeElement as HTMLElement | null)?.blur();

      closeButtons(fixture)[0].focus();
      expect(() => closeButtons(fixture)[0].click()).not.toThrow();
      fixture.destroy();
    });

    it('returns focus to where it was when the keyboard closes the toast', () => {
      const fixture = mount();
      const before = document.createElement('button');
      document.body.appendChild(before);
      TestBed.inject(ToastService).show('You are offline', 'warn', 0);
      fixture.detectChanges();

      before.focus();
      closeButtons(fixture)[0].focus();
      closeButtons(fixture)[0].click();
      fixture.detectChanges();

      expect(document.activeElement).toBe(before);
      before.remove();
      fixture.destroy();
    });
  });

  it('announces errors politely, in order with the rest of the stack', () => {
    const fixture = TestBed.createComponent(ToastContainerComponent);
    const toasts = TestBed.inject(ToastService);
    toasts.show('You are offline', 'warn', 0);
    toasts.error('Could not save deck.');
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    const messages = Array.from(host.querySelectorAll('.toast-stack .toast-msg'), (m) =>
      m.textContent!.trim(),
    );
    expect(messages).toEqual(['You are offline', 'Could not save deck.']);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    fixture.destroy();
  });
});
