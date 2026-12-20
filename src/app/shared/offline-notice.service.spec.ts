import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ToastService } from '../services/toast.service';
import { OfflineNoticeService } from './offline-notice.service';

const OFFLINE = 'You’re offline. Changes won’t save until you reconnect.';

/** What the toast stack shows: the notice itself is never one of them (MtgEngine#152). */
const toastsUp = async (toasts: ToastService) =>
  (await firstValueFrom(toasts.toasts$)).map((t) => [t.message, t.kind]);

describe('OfflineNoticeService', () => {
  let onLine: jasmine.Spy<() => boolean>;
  let toasts: ToastService;

  function start(): OfflineNoticeService {
    toasts = TestBed.inject(ToastService);
    const notice = TestBed.inject(OfflineNoticeService);
    notice.watch();
    return notice;
  }

  /** A real event on the real window, as the browser sends it. */
  const send = (type: 'online' | 'offline') => window.dispatchEvent(new Event(type));

  beforeEach(() => {
    onLine = spyOnProperty(Navigator.prototype, 'onLine', 'get').and.returnValue(true);
  });

  it('says nothing while the connection is up', async () => {
    const notice = start();

    expect(notice.offline()).toBeFalse();
    expect(toasts.status()).toBeNull();
    expect(await toastsUp(toasts)).toEqual([]);
  });

  it('puts the notice on the status line, not in a toast, for as long as the connection is down', async () => {
    jasmine.clock().install();
    try {
      start();
      send('offline');
      jasmine.clock().tick(60_000);

      expect(toasts.status()).toBe(OFFLINE);
      expect(await toastsUp(toasts)).toEqual([]);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('swaps the notice for a "Back online." toast when the connection returns', async () => {
    start();
    send('offline');

    send('online');

    expect(toasts.status()).toBeNull();
    expect(await toastsUp(toasts)).toEqual([['Back online.', 'success']]);
  });

  it('does not claim to be back online when it never said it was offline', async () => {
    start();

    send('online');

    expect(await toastsUp(toasts)).toEqual([]);
  });

  it('shows the notice at start-up when the app opens without a connection', () => {
    onLine.and.returnValue(false);

    start();

    expect(toasts.status()).toBe(OFFLINE);
  });

  it('says when the lists on screen were saved, and that the device is offline', () => {
    const savedAt = new Date(2026, 11, 14, 9, 30).getTime();
    const time = new Date(savedAt)
      .toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
      .replace(/\s/g, ' ');
    onLine.and.returnValue(false);
    start().showingSaved(savedAt);

    expect(toasts.status()).toBe(
      `You’re offline. Showing lists saved ${time}. Changes won’t save.`,
    );
  });

  it('says the server cannot be reached, not "offline", when the device is online', () => {
    start().showingSaved(new Date(2026, 5, 1).getTime());

    expect(toasts.status()).toMatch(/^Can’t reach the server\. Showing lists saved Jun 1, 2026/);
  });

  it('keeps the saved date and time on one line: no space in them a line could break at', () => {
    start().showingSaved(new Date(2026, 11, 16, 10, 8).getTime());

    const time = /saved (.+)\. Changes/.exec(toasts.status()!)![1];
    expect(time).toContain('2026');
    expect(time).not.toMatch(/[    \t]/);
  });

  it('says the server cannot be reached when a request never got there', () => {
    const notice = start();

    notice.serverUnreachable();

    expect(notice.offline()).toBeTrue();
    expect(toasts.status()).toBe('Can’t reach the server. Changes won’t save until it’s back.');
  });

  it('says the device is offline, not that the server is down, when a request fails with no connection', () => {
    const notice = start();
    onLine.and.returnValue(false);

    notice.serverUnreachable();

    expect(toasts.status()).toBe(OFFLINE);
  });

  it('leaves a notice already up in place when a request then fails to reach the server', () => {
    onLine.and.returnValue(false);
    const notice = start();

    notice.serverUnreachable();

    expect(toasts.status()).toBe(OFFLINE);
  });

  it('keeps the saved-copy notice when the browser then reports the drop', () => {
    const notice = start();
    notice.showingSaved(new Date(2026, 5, 1).getTime());

    send('offline');

    expect(toasts.status()).toContain('Showing lists saved');
  });

  it('takes the notice down when the server answers again, with no online event', async () => {
    const notice = start();
    notice.showingSaved(new Date(2026, 5, 1).getTime());
    expect(notice.offline()).toBeTrue();

    notice.reachedServer();

    expect(notice.offline()).toBeFalse();
    expect(toasts.status()).toBeNull();
    expect(await toastsUp(toasts)).toEqual([['Back online.', 'success']]);
  });

  it('says nothing when the server answers and no notice was up', async () => {
    start().reachedServer();

    expect(await toastsUp(toasts)).toEqual([]);
  });
});

describe('OfflineNoticeService teardown', () => {
  it('stops hearing the connection drop once the app is torn down', () => {
    TestBed.inject(OfflineNoticeService).watch();
    const toasts = TestBed.inject(ToastService);
    TestBed.resetTestingModule();

    window.dispatchEvent(new Event('offline'));

    expect(toasts.status()).toBeNull();
  });

  it('stops hearing the connection return once the app is torn down', () => {
    TestBed.inject(OfflineNoticeService).watch();
    const toasts = TestBed.inject(ToastService);
    window.dispatchEvent(new Event('offline'));
    TestBed.resetTestingModule();

    window.dispatchEvent(new Event('online'));

    expect(toasts.status()).toBe(OFFLINE);
  });
});
