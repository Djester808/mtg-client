import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { describeHttpError, neverReachedApi } from './http-error.utils';

/** A failed answer as Angular hands it over: status, body and the content type sent. */
function failure(status: number, error: unknown = null, type?: string): HttpErrorResponse {
  const headers = type ? new HttpHeaders({ 'content-type': type }) : new HttpHeaders();
  return new HttpErrorResponse({ status, error, headers });
}

describe('neverReachedApi (MtgEngine#444)', () => {
  it('counts a request that got no answer at all', () => {
    expect(neverReachedApi(failure(0))).toBeTrue();
  });

  it('counts the dev proxy standing in for a stopped API: 500, empty text', () => {
    expect(neverReachedApi(failure(500, '', 'text/plain'))).toBeTrue();
  });

  it('counts a gateway page standing in for a stopped API: 502 HTML', () => {
    expect(neverReachedApi(failure(502, '<html>Bad Gateway</html>', 'text/html'))).toBeTrue();
  });

  it('does not count the API’s own failure, which is ProblemDetails JSON', () => {
    const problem = { title: 'Service unavailable', status: 503 };
    expect(neverReachedApi(failure(503, problem, 'application/problem+json'))).toBeFalse();
  });

  it('does not count a client error, whatever its type', () => {
    expect(neverReachedApi(failure(404, 'Not Found', 'text/plain'))).toBeFalse();
  });

  it('does not count a server error that says nothing about its type', () => {
    expect(neverReachedApi(failure(500))).toBeFalse();
  });
});

describe('describeHttpError', () => {
  it('says the server cannot be reached for no answer, and never shows a gateway’s page', () => {
    expect(describeHttpError(failure(0))).toBe('Cannot reach the server');
    expect(describeHttpError(failure(502, '<html>Bad Gateway</html>', 'text/html'))).toBe(
      'Cannot reach the server',
    );
  });

  it('prefers the API’s own detail', () => {
    const problem = { detail: 'Card data is updating.' };
    expect(describeHttpError(failure(503, problem, 'application/problem+json'))).toBe(
      'Card data is updating.',
    );
  });

  it('falls back to a plain sentence for anything that is not an HTTP failure', () => {
    expect(describeHttpError(new Error('stack detail'))).toBe('Something went wrong');
  });
});
