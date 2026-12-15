import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { Toast, ToastService } from '../services/toast.service';
import { OfflineNoticeService } from './offline-notice.service';

describe('OfflineNoticeService', () => {
  let onLine: jasmine.Spy<() => boolean>;
  let toasts: ToastService;

  const visible = (): Promise<Toast[]> => firstValueFrom(toasts.toasts$);

  function start(): void {
    toasts = TestBed.inject(ToastService);
    TestBed.inject(OfflineNoticeService).watch();
  }

  /** A real event on the real window, as the browser sends it. */
  const send = (type: 'online' | 'offline') => window.dispatchEvent(new Event(type));

  beforeEach(() => {
    onLine = spyOnProperty(Navigator.prototype, 'onLine', 'get').and.returnValue(true);
  });

  it('says nothing while the connection is up', async () => {
    start();

    expect(await visible()).toEqual([]);
  });

  it('keeps a notice up for as long as the connection is down', async () => {
    jasmine.clock().install();
    try {
      start();
      send('offline');
      jasmine.clock().tick(60_000);

      const shown = await visible();
      expect(shown.map((t) => t.message)).toEqual([
        'You’re offline. Changes won’t save until you reconnect.',
      ]);
      expect(shown[0].kind).toBe('warn');
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('does not stack a second notice when the browser repeats the event', async () => {
    start();
    send('offline');
    send('offline');

    expect((await visible()).length).toBe(1);
  });

  it('swaps the notice for "Back online." when the connection returns', async () => {
    start();
    send('offline');

    send('online');

    const shown = await visible();
    expect(shown.map((t) => t.message)).toEqual(['Back online.']);
    expect(shown[0].kind).toBe('success');
  });

  it('does not claim to be back online when it never said it was offline', async () => {
    start();

    send('online');

    expect(await visible()).toEqual([]);
  });

  it('shows the notice at start-up when the app opens without a connection', async () => {
    onLine.and.returnValue(false);

    start();

    expect((await visible()).length).toBe(1);
  });
});

describe('OfflineNoticeService teardown', () => {
  const shown = async (toasts: ToastService) =>
    (await firstValueFrom(toasts.toasts$)).map((t) => t.message);

  it('stops hearing the connection drop once the app is torn down', async () => {
    TestBed.inject(OfflineNoticeService).watch();
    const toasts = TestBed.inject(ToastService);
    TestBed.resetTestingModule();

    window.dispatchEvent(new Event('offline'));

    expect(await shown(toasts)).toEqual([]);
  });

  it('stops hearing the connection return once the app is torn down', async () => {
    TestBed.inject(OfflineNoticeService).watch();
    const toasts = TestBed.inject(ToastService);
    window.dispatchEvent(new Event('offline'));
    TestBed.resetTestingModule();

    window.dispatchEvent(new Event('online'));

    expect(await shown(toasts)).toEqual([
      'You’re offline. Changes won’t save until you reconnect.',
    ]);
  });

  it('turns the offline notice into one that says when the lists on screen were saved', async () => {
    const savedAt = new Date(2026, 11, 14, 9, 30).getTime();
    const time = new Date(savedAt).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    const notice = TestBed.inject(OfflineNoticeService);
    notice.watch();
    const toasts = TestBed.inject(ToastService);
    window.dispatchEvent(new Event('offline'));

    notice.showingSaved(savedAt);
    notice.showingSaved(savedAt);

    const up = await firstValueFrom(toasts.toasts$);
    expect(up.map((t) => [t.message, t.kind, t.durationMs])).toEqual([
      [`You’re offline. Showing lists saved ${time}. Changes won’t save.`, 'warn', 0],
    ]);
    window.dispatchEvent(new Event('online'));
    expect(await shown(toasts)).toEqual(['Back online.']);
  });

  it('keeps one notice when a newer saved copy comes on screen', async () => {
    const notice = TestBed.inject(OfflineNoticeService);
    const toasts = TestBed.inject(ToastService);

    notice.showingSaved(new Date(2026, 0, 1).getTime());
    const first = (await firstValueFrom(toasts.toasts$))[0].id;
    notice.showingSaved(new Date(2026, 0, 1).getTime());
    expect((await firstValueFrom(toasts.toasts$))[0].id).toBe(first);
    notice.showingSaved(new Date(2026, 5, 1).getTime());

    const up = await shown(toasts);
    expect(up.length).toBe(1);
    expect(up[0]).toContain('Jun 1, 2026');
  });
});
