import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { signal } from '@angular/core';
import { BreakpointsService } from '../shared/breakpoints.service';
import { ERROR_TOAST_MS, ToastService } from './toast.service';

describe('ToastService one at a time on a phone', () => {
  const isPhone = signal(true);

  beforeEach(() => {
    isPhone.set(true);
    TestBed.configureTestingModule({
      providers: [{ provide: BreakpointsService, useValue: { isPhone } }],
    });
  });

  const messages = (service: ToastService): string[] => {
    let out: string[] = [];
    service.toasts$.subscribe((ts) => (out = ts.map((t) => t.message))).unsubscribe();
    return out;
  };

  it('shows the newest toast and keeps the rest waiting', () => {
    const service = TestBed.inject(ToastService);
    expect(service.isQueued(0, 3)).toBeTrue();
    expect(service.isQueued(1, 3)).toBeTrue();
    expect(service.isQueued(2, 3)).toBeFalse();
    expect(service.isQueued(0, 1)).toBeFalse();
  });

  it('gives a waiting error its full time once it shows, so it is never timed out unseen', fakeAsync(() => {
    const service = TestBed.inject(ToastService);
    const offline = service.show('You are offline', 'warn', 0);
    service.error('Could not save the deck');
    tick(1000);
    service.show('Copied', 'info', 3000);
    // The error waits behind the newer toast; its clock is stopped.
    tick(3000);
    expect(messages(service)).toEqual(['You are offline', 'Could not save the deck']);
    tick(ERROR_TOAST_MS - 1);
    expect(messages(service)).toEqual(['You are offline', 'Could not save the deck']);
    tick(1);
    // A persistent toast that waited its turn stays until it is dismissed.
    tick(60_000);
    expect(messages(service)).toEqual(['You are offline']);
    service.dismiss(offline);
    expect(messages(service)).toEqual([]);
  }));

  it('stops the clock of a toast dismissed before its time is up', fakeAsync(() => {
    // fakeAsync fails the test if a timer is still queued at the end.
    const service = TestBed.inject(ToastService);
    service.dismiss(service.show('Copied', 'info', 3000));
    expect(messages(service)).toEqual([]);
  }));

  it('shows the waiting toasts together and starts their clocks once the screen is wide', fakeAsync(() => {
    const service = TestBed.inject(ToastService);
    service.show('First', 'info', 3000);
    service.show('Second', 'info', 3000);
    tick(1000);
    isPhone.set(false);
    TestBed.flushEffects();
    expect(service.isQueued(0, 2)).toBeFalse();
    tick(2000);
    // Second ran its full 3 s; First only got its clock back at the flip.
    expect(messages(service)).toEqual(['First']);
    tick(1000);
    expect(messages(service)).toEqual([]);
  }));
});

describe('ToastService on a short screen (MtgEngine#1066)', () => {
  it('shows one toast at a time on a phone held sideways, so none runs off the top', () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BreakpointsService,
          useValue: { isPhone: signal(false), isShortViewport: signal(true) },
        },
      ],
    });
    const service = TestBed.inject(ToastService);
    expect(service.isQueued(0, 3)).toBeTrue();
    expect(service.isQueued(2, 3)).toBeFalse();
  });
});
