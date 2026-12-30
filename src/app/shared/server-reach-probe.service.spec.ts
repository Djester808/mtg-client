import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ToastContainerComponent } from '../components/toast/toast-container.component';
import { serverReachInterceptor } from '../interceptors/server-reach.interceptor';
import { ToastService } from '../services/toast.service';
import { answerUnparsable } from '../../testing/unparsable-answer';
import { OfflineNoticeService } from './offline-notice.service';
import { ServerReachProbe } from './server-reach-probe.service';

describe('ServerReachProbe (MtgEngine#1110)', () => {
  let backend: HttpTestingController;
  let notice: OfflineNoticeService;
  let hidden: boolean;
  let online: boolean;
  const url = '/api/rules/meta';
  const ask = () => backend.expectOne({ method: 'GET', url });
  const none = () => backend.expectNone(() => true);
  const visibility = (value: boolean) => {
    hidden = value;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const away = () => {
    notice.showingSaved(123);
    TestBed.flushEffects();
  };

  beforeEach(() => {
    hidden = false;
    online = true;
    spyOnProperty(Document.prototype, 'hidden', 'get').and.callFake(() => hidden);
    spyOnProperty(Navigator.prototype, 'onLine', 'get').and.callFake(() => online);
    spyOn(Math, 'random').and.returnValue(0.5);
    TestBed.configureTestingModule({
      imports: [NoopAnimationsModule],
      providers: [
        provideHttpClient(
          withInterceptors([
            serverReachInterceptor,
            (req, next) => next(req.clone({ setHeaders: { Authorization: 'session' } })),
          ]),
        ),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    notice = TestBed.inject(OfflineNoticeService);
    notice.watch();
    TestBed.inject(ServerReachProbe).start();
  });

  it('backs off from each failure, caps the delay and stops on a 401 outside auth', fakeAsync(() => {
    away();
    for (const delay of [5000, 10000, 20000, 30000, 30000]) {
      tick(delay - 1);
      none();
      tick(1);
      const pending = ask();
      expect(pending.request.headers.has('Authorization')).toBeFalse();
      expect(pending.request.headers.get('Cache-Control')).toBe('no-cache');
      pending.error(new ProgressEvent('error'));
    }
    tick(30000);
    ask().flush(null, { status: 401, statusText: 'Unauthorized' });
    TestBed.flushEffects();
    expect(notice.offline()).toBeFalse();
    tick(60000);
    none();
  }));

  it('spreads retries, distinguishing a proxy page from a server fault', fakeAsync(() => {
    (Math.random as jasmine.Spy).and.returnValue(0);
    away();
    tick(4499);
    none();
    tick(1);
    ask().flush('gateway', {
      status: 502,
      statusText: 'Bad gateway',
      headers: { 'Content-Type': 'text/html' },
    });
    expect(notice.offline()).toBeTrue();
    tick(9000);
    ask().flush(
      {},
      { status: 500, statusText: 'Error', headers: { 'Content-Type': 'application/problem+json' } },
    );
    TestBed.flushEffects();
    expect(notice.offline()).toBeFalse();
    tick(60000);
    none();
  }));

  it('waits while hidden, tries immediately when shown and cancels on hiding again', fakeAsync(() => {
    away();
    visibility(true);
    tick(60000);
    none();
    visibility(false);
    const request = ask();
    visibility(true);
    expect(request.cancelled).toBeTrue();
    visibility(false);
    ask().flush({});
    TestBed.flushEffects();
    tick(60000);
    none();
  }));

  it('asks immediately on online and leaves held rows locked without more probes', fakeAsync(() => {
    online = false;
    away();
    notice.hold();
    tick(60000);
    none();
    online = true;
    window.dispatchEvent(new Event('online'));
    expect(notice.answered()).toBeFalse();
    ask().flush({});
    TestBed.flushEffects();
    expect(notice.answered()).toBeTrue();
    expect(notice.offline()).toBeTrue();
    tick(60000);
    none();
    notice.release();
    expect(notice.offline()).toBeFalse();
    // The "Back online." the rows were waited for, and its time on screen.
    tick(60000);
  }));

  it('lets a keyboard retry interrupt the wait, join one slow check and return focus', fakeAsync(() => {
    const fixture = TestBed.createComponent(ToastContainerComponent);
    const input = document.createElement('input');
    fixture.nativeElement.append(input);
    away();
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.status-line button');
    expect(button?.textContent?.trim()).toBe('Try again');
    input.focus();
    button.focus();
    tick(1000);
    button.click();
    fixture.detectChanges();
    const pending = ask();
    expect(button.getAttribute('aria-busy')).toBe('true');
    button.click();
    tick(5000);
    none();
    pending.error(new ProgressEvent('error'));
    fixture.detectChanges();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-busy')).toBe('false');
    button.click();
    ask().flush({});
    fixture.detectChanges();
    expect(document.activeElement).toBe(input);
    expect(fixture.nativeElement.querySelector('.status-line button')).toBeNull();
    fixture.destroy();
    tick(60000);
    none();
  }));

  it('bounds a stalled probe and cancels its replacement when another call answers', fakeAsync(() => {
    away();
    tick(5000);
    const stalled = ask();
    tick(10000);
    expect(stalled.cancelled).toBeTrue();
    tick(10000);
    const pending = ask();
    notice.reachedServer();
    TestBed.flushEffects();
    expect(pending.cancelled).toBeTrue();
    tick(60000);
    none();
  }));

  const gateway = () =>
    [
      'gateway',
      { status: 502, statusText: 'Bad gateway', headers: { 'Content-Type': 'text/html' } },
    ] as const;
  /** A page's two reads: one broken, one well. Returns how many pairs went out. */
  function pageWithOneBrokenRead(brokenFirst: boolean) {
    const http = TestBed.inject(HttpClient);
    let pairs = 0;
    const read = () => {
      pairs++;
      for (const path of brokenFirst ? ['/api/broken', '/api/well'] : ['/api/well', '/api/broken'])
        http.get(path).subscribe({ error: () => undefined });
      for (const request of backend.match((r) => r.url !== url)) {
        if (request.request.url === '/api/broken') request.flush(...gateway());
        else request.flush({});
      }
    };
    const sub = notice.restored.subscribe(read);
    return { read, sub, pairs: () => pairs };
  }
  /** Fake time in seconds, the server answering every probe. */
  function answerProbes(seconds: number): number[] {
    const at: number[] = [];
    for (let second = 1; second <= seconds; second++) {
      tick(1000);
      TestBed.flushEffects();
      for (const probe of backend.match(url)) {
        at.push(second);
        probe.flush({});
        TestBed.flushEffects();
      }
    }
    return at;
  }

  for (const brokenFirst of [true, false])
    it(
      'does not loop when one of two reads stays broken, broken one first: ' + brokenFirst,
      fakeAsync(() => {
        const toast = spyOn(TestBed.inject(ToastService), 'show');
        const page = pageWithOneBrokenRead(brokenFirst);
        page.read();
        TestBed.flushEffects();
        const at = answerProbes(300);
        // Each return waits longer. Then the line stops coming back for the one read, and the
        // server is asked once. A broken read that lands first is raised straight after its
        // companion's answer, so its first pause is already the second one.
        const pauses = at.map((s, i) => s - (at[i - 1] ?? 0));
        expect(pauses).toEqual(brokenFirst ? [10, 20, 30, 1] : [5, 10, 20, 30, 1]);
        expect(page.pairs()).toBeLessThanOrEqual(6);
        expect(toast.calls.count()).toBeLessThanOrEqual(1);
        expect(notice.offline()).toBeFalse();
        page.sub.unsubscribe();
      }),
    );

  it('still raises the line for a real outage after giving up on one broken read', fakeAsync(() => {
    const page = pageWithOneBrokenRead(true);
    page.read();
    TestBed.flushEffects();
    answerProbes(80);
    expect(notice.answeringElsewhere()).toBeTrue();
    TestBed.inject(HttpClient)
      .get('/api/broken')
      .subscribe({ error: () => undefined });
    backend.expectOne('/api/broken').error(new ProgressEvent('error'));
    ask().error(new ProgressEvent('error'));
    TestBed.flushEffects();
    expect(notice.offline()).toBeTrue();
    page.sub.unsubscribe();
    notice.release();
    TestBed.resetTestingModule();
  }));

  it('takes a 200 that is not the API’s answer as no server at all', fakeAsync(() => {
    away();
    tick(5000);
    answerUnparsable(ask());
    TestBed.flushEffects();
    expect(notice.offline()).toBeTrue();
    tick(10000);
    ask().flush({});
    TestBed.flushEffects();
    expect(notice.offline()).toBeFalse();
    tick(60000);
  }));

  it('starts asking again when the line returns before anything saw it go', fakeAsync(() => {
    away();
    notice.reachedServer();
    away();
    tick(5000);
    ask().flush({});
    TestBed.flushEffects();
    tick(60000);
    none();
  }));

  it('keeps a focused Try again when the network drops under it', fakeAsync(() => {
    const fixture = TestBed.createComponent(ToastContainerComponent);
    document.body.append(fixture.nativeElement);
    away();
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.status-line button');
    button.focus();
    online = false;
    window.dispatchEvent(new Event('offline'));
    TestBed.flushEffects();
    fixture.detectChanges();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    const retried = jasmine.createSpy('retry');
    const sub = notice.retry.subscribe(retried);
    button.click();
    expect(retried).not.toHaveBeenCalled();
    button.blur();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.status-line button')).toBeNull();
    sub.unsubscribe();
    fixture.nativeElement.remove();
    fixture.destroy();
    TestBed.resetTestingModule();
  }));

  it('starts nothing while healthy and cancels a scheduled retry on teardown', fakeAsync(() => {
    TestBed.flushEffects();
    tick(60000);
    none();
    away();
    TestBed.resetTestingModule();
    tick(60000);
    none();
  }));
});
