import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ToastService } from '../services/toast.service';
import { serverReachInterceptor } from './server-reach.interceptor';

const UNREACHABLE = 'Can’t reach the server. Changes won’t save until it’s back.';

describe('serverReachInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let toasts: ToastService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([serverReachInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    toasts = TestBed.inject(ToastService);
  });

  /** Sends a request and settles it; resolves to what the caller saw. */
  async function send(
    method: 'GET' | 'PUT',
    url: string,
    answer: { status: number; body?: unknown; type?: string },
  ): Promise<number> {
    const result = firstValueFrom(http.request(method, url, { body: {} })).then(
      () => 200,
      (err: { status: number }) => err.status,
    );
    const req = backend.expectOne(url);
    if (answer.status === 0) req.error(new ProgressEvent('error'), { status: 0 });
    else if (answer.status >= 400)
      req.flush(answer.body ?? null, {
        status: answer.status,
        statusText: 'x',
        // What the API sends with every failure: ProblemDetails JSON.
        headers: { 'content-type': answer.type ?? 'application/problem+json' },
      });
    else req.flush(answer.body ?? {});
    return result;
  }

  it('raises the status line when a write never reaches the server, with the device online', async () => {
    spyOnProperty(Navigator.prototype, 'onLine', 'get').and.returnValue(true);

    const status = await send('PUT', '/api/collections/c1/cards/k1', { status: 0 });

    expect(status).toBe(0);
    expect(toasts.status()).toBe(UNREACHABLE);
  });

  it('takes the status line down when the server answers again', async () => {
    await send('PUT', '/api/collections/c1/cards/k1', { status: 0 });

    await send('GET', '/api/decks', { status: 200, body: [] });

    expect(toasts.status()).toBeNull();
    expect(await firstValueFrom(toasts.toasts$)).toEqual([
      jasmine.objectContaining({ message: 'Back online.', kind: 'success' }),
    ]);
  });

  it('does not read a server error as the server being unreachable', async () => {
    await send('PUT', '/api/collections/c1/cards/k1', { status: 503 });

    expect(toasts.status()).toBeNull();
  });

  it('raises the status line when the dev proxy answers for a stopped API (500, empty text)', async () => {
    spyOnProperty(Navigator.prototype, 'onLine', 'get').and.returnValue(true);

    await send('PUT', '/api/collections/c1/cards/k1', {
      status: 500,
      body: '',
      type: 'text/plain',
    });

    expect(toasts.status()).toBe(UNREACHABLE);
  });

  it('raises the status line when a gateway answers for a stopped API (502 page)', async () => {
    spyOnProperty(Navigator.prototype, 'onLine', 'get').and.returnValue(true);

    await send('GET', '/api/decks', { status: 502, body: '<html>', type: 'text/html' });

    expect(toasts.status()).toBe(UNREACHABLE);
  });

  it('does not read a client error without JSON as the server being unreachable', async () => {
    await send('GET', '/api/decks', { status: 404, body: '', type: 'text/plain' });

    expect(toasts.status()).toBeNull();
  });

  it('does not take down a notice for a server error: only an answer that worked does', async () => {
    await send('PUT', '/api/collections/c1/cards/k1', { status: 0 });

    await send('GET', '/api/decks', { status: 500 });

    expect(toasts.status()).toBe(UNREACHABLE);
  });

  it('keeps the saved copy’s notice, with its time, over its own', async () => {
    toasts.setStatus('Can’t reach the server. Showing lists saved Dec 16. Changes won’t save.');

    await send('PUT', '/api/decks/d1', { status: 0 });

    expect(toasts.status()).toBe(
      'Can’t reach the server. Showing lists saved Dec 16. Changes won’t save.',
    );
  });

  it('ignores requests that are not to the API, such as card images', async () => {
    await send('GET', 'https://cards.scryfall.io/large/x.jpg', { status: 0 });

    expect(toasts.status()).toBeNull();
  });
});
