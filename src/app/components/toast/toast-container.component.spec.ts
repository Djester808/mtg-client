import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ToastService } from '../../services/toast.service';
import { ToastContainerComponent } from './toast-container.component';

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
