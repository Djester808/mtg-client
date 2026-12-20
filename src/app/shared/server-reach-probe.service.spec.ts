import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { discardPeriodicTasks, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { serverReachInterceptor } from '../interceptors/server-reach.interceptor';
import { ToastService } from '../services/toast.service';
import { OfflineNoticeService } from './offline-notice.service';
import { ServerReachProbe } from './server-reach-probe.service';

describe('ServerReachProbe (MtgEngine#444)', () => {
  let backend: HttpTestingController;
  let toasts: ToastService;
  let online: boolean;
  const EVERY = ServerReachProbe.EVERY_MS;

  beforeEach(() => {
    online = true;
    spyOnProperty(Navigator.prototype, 'onLine', 'get').and.callFake(() => online);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([serverReachInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    toasts = TestBed.inject(ToastService);
    TestBed.inject(ServerReachProbe).start();
  });

  /** The server stops answering: what the interceptor does on a request that got nowhere. */
  function serverGoesAway(): void {
    TestBed.inject(OfflineNoticeService).serverUnreachable();
    TestBed.flushEffects();
  }
  const asks = () => backend.match('/api/account');

  it('asks the server again after a while, and the answer takes the line down', fakeAsync(() => {
    serverGoesAway();
    tick(EVERY - 1);
    expect(asks().length).toBe(0);

    tick(1);
    const [ask] = asks();
    ask.flush({});
    TestBed.flushEffects();

    expect(toasts.status()).toBeNull();
    tick(EVERY * 3);
    expect(asks().length).toBe(0);
  }));

  it('keeps asking once a period while the server stays away', fakeAsync(() => {
    serverGoesAway();
    for (let period = 0; period < 3; period++) {
      tick(EVERY);
      const pending = asks();
      expect(pending.length).toBe(1);
      pending[0].error(new ProgressEvent('error'), { status: 0 });
    }
    expect(toasts.status()).not.toBeNull();
    discardPeriodicTasks();
  }));

  it('does not ask over a question still waiting for its answer', fakeAsync(() => {
    serverGoesAway();
    tick(EVERY);
    expect(asks().length).toBe(1);

    tick(EVERY);
    expect(backend.match('/api/account').length).toBe(0);
    discardPeriodicTasks();
  }));

  it('leaves an offline device to the browser: nothing to ask over no connection', fakeAsync(() => {
    online = false;
    serverGoesAway();
    tick(EVERY * 3);

    expect(asks().length).toBe(0);
    discardPeriodicTasks();
  }));

  it('asks nothing while the server can be reached', fakeAsync(() => {
    TestBed.flushEffects();
    tick(EVERY * 3);

    expect(asks().length).toBe(0);
  }));
});
