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

  it('waits for a server answer before announcing a returning connection', async () => {
    const notice = start();
    send('offline');

    send('online');

    expect(notice.offline()).toBeTrue();
    expect(await toastsUp(toasts)).toEqual([]);
    notice.reachedServer();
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
    // This year's date, or the line names the year as the next test expects (MtgEngine#1197).
    const savedAt = new Date(new Date().getFullYear(), 11, 14, 9, 30).getTime();
    const time = new Date(savedAt)
      .toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
      .replace(/\s/g, ' ');
    onLine.and.returnValue(false);
    start().showingSaved(savedAt);

    expect(toasts.status()).toBe(`You’re offline. Lists from ${time}. Changes won’t save.`);
  });

  // The saved time drops the year it shares with today, so the line stays short (#1110).
  it('names the year of a saved copy only when it is not this year', () => {
    const notice = start();
    const thisYear = new Date().getFullYear();

    notice.showingSaved(new Date(thisYear, 0, 2, 10, 8).getTime());
    expect(toasts.status()).not.toContain(String(thisYear));

    notice.showingSaved(new Date(thisYear - 1, 0, 2, 10, 8).getTime());
    expect(toasts.status()).toContain(String(thisYear - 1));
  });

  it('changes its words with the state once the browser finds a network again (#1110)', () => {
    const notice = start();
    send('offline');
    onLine.and.returnValue(true);

    send('online');

    expect(toasts.status()).toBe('Can’t reach the server. Changes won’t save until it’s back.');
    expect(notice.canRetry()).toBeTrue();
    send('offline');
    expect(toasts.status()).toBe(OFFLINE);
    expect(notice.canRetry()).toBeFalse();
  });

  it('keeps the saved time while the words of a saved copy follow the state (#1110)', () => {
    onLine.and.returnValue(false);
    const notice = start();
    notice.showingSaved(new Date(2025, 5, 1).getTime());
    const rest = toasts.status()!.replace('You’re offline.', '');
    onLine.and.returnValue(true);

    send('online');
    expect(toasts.status()).toBe('Can’t reach the server.' + rest);

    send('offline');
    expect(toasts.status()).toBe('You’re offline.' + rest);
  });

  it('forgets the saved time once the server has answered', () => {
    const notice = start();
    notice.showingSaved(new Date(2025, 5, 1).getTime());
    notice.reachedServer();

    notice.serverUnreachable();

    expect(toasts.status()).toBe('Can’t reach the server. Changes won’t save until it’s back.');
  });

  it('says the server cannot be reached, not "offline", when the device is online', () => {
    // Read the next year, so the saved time names its year on any day this runs.
    jasmine.clock().withMock(() => {
      jasmine.clock().mockDate(new Date(2027, 0, 1));
      start().showingSaved(new Date(2026, 5, 1).getTime());
    });

    expect(toasts.status()).toMatch(/^Can’t reach the server\. Lists from Jun 1, 2026/);
  });

  it('keeps the saved date and time on one line: no space in them a line could break at', () => {
    start().showingSaved(new Date(2026, 11, 16, 10, 8).getTime());

    const time = /from (.+)\. Changes/.exec(toasts.status()!)![1];
    expect(time).toContain('Dec');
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

    expect(toasts.status()).toContain('Lists from');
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

  it('says "Back online." for a held page only when its rows have arrived', async () => {
    const notice = start();
    notice.showingSaved(1);
    notice.hold();

    notice.reachedServer();
    expect(await toastsUp(toasts)).toEqual([]);

    notice.release();
    expect(await toastsUp(toasts)).toEqual([['Back online.', 'success']]);
  });

  it('takes "Back online." down when the line goes up again', async () => {
    const notice = start();
    notice.showingSaved(1);
    notice.reachedServer();
    toasts.show('Saved.');

    notice.serverUnreachable();

    expect(toasts.status()).toContain('Can’t reach the server.');
    expect(await toastsUp(toasts)).toEqual([['Saved.', 'info']]);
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
