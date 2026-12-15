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

  describe('footprint', () => {
    // The ResizeObserver reports on the next frame or two.
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    };

    it('tells the service where the stack sits, and that it is empty, as toasts come and go', async () => {
      const fixture = TestBed.createComponent(ToastContainerComponent);
      const toasts = TestBed.inject(ToastService);
      fixture.detectChanges();
      await settle();
      expect(toasts.footprint()).toBeNull();

      const id = toasts.show('Created “Delta”.', 'success', 0);
      fixture.detectChanges();
      await settle();
      const rect = fixture.nativeElement.querySelector('.toast').getBoundingClientRect();
      const seen = toasts.footprint()!;
      expect(seen.top).toBeLessThanOrEqual(rect.top);
      expect(seen.bottom).toBeGreaterThanOrEqual(rect.bottom);
      expect(seen.left).toBeLessThanOrEqual(rect.left);
      expect(seen.right).toBeGreaterThanOrEqual(rect.right);

      toasts.dismiss(id);
      fixture.detectChanges();
      await settle();
      expect(toasts.footprint()).toBeNull();
      fixture.destroy();
    });

    it('on a phone draws only the newest toast and reads every one as it arrives', async () => {
      TestBed.overrideProvider(BreakpointsService, { useValue: { isPhone: signal(true) } });
      const fixture = TestBed.createComponent(ToastContainerComponent);
      const toasts = TestBed.inject(ToastService);
      fixture.detectChanges();
      await settle();
      toasts.error('Could not save the deck');
      fixture.detectChanges();
      await settle();
      const one = toasts.footprint()!;
      toasts.show('Copied', 'info', 0);
      toasts.show('Deck renamed', 'success', 0);
      fixture.detectChanges();
      await settle();

      const stack: HTMLElement = fixture.nativeElement.querySelector('.toast-stack');
      const drawn = Array.from(stack.querySelectorAll<HTMLElement>('.toast:not(.is-queued)'));
      expect(drawn.map((t) => t.querySelector('.toast-msg')!.textContent)).toEqual([
        'Deck renamed',
      ]);
      // Still in the live region, so each was read when it came, the error included.
      expect(stack.textContent).toContain('Could not save the deck');
      expect(stack.textContent).toContain('Copied');
      // The waiting toasts take no room, so the stack is one toast tall.
      expect(toasts.footprint()!.top).toBeCloseTo(one.top, 0);
      fixture.destroy();
    });

    it('forgets the footprint when the container is destroyed', async () => {
      const fixture = TestBed.createComponent(ToastContainerComponent);
      const toasts = TestBed.inject(ToastService);
      toasts.show('You are offline', 'warn', 0);
      fixture.detectChanges();
      await settle();
      expect(toasts.footprint()).not.toBeNull();
      fixture.destroy();
      expect(toasts.footprint()).toBeNull();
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
