import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ToastContainerComponent } from '../components/toast/toast-container.component';
import { serverReachInterceptor } from '../interceptors/server-reach.interceptor';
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
