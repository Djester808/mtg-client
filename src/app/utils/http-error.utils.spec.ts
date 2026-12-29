import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { TimeoutError } from 'rxjs';
import {
  describeAiError,
  describeHttpError,
  describeRefusal,
  forgetWaits,
  loadFailure,
  neverReachedApi,
  waitMs,
  waitOver,
} from './http-error.utils';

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

describe('describeRefusal (MtgEngine#1059)', () => {
  it("keeps a gateway's own 502 words off the screen, as for any other fault", () => {
    const err = failure(502, { detail: 'upstream pool web-2 refused' }, 'application/json');
    expect(describeRefusal(err, 'That did not go through.')).toBe(
      'That did not go through. Try again.',
    );
  });
});

describe('describeHttpError', () => {
  const title = 'An error occurred while processing your request.';
  for (const [status, message] of [
    [0, 'Cannot reach the server'],
    [400, 'Check what you entered and try again.'],
    [401, 'Please sign in again'],
    [403, 'You do not have access to this'],
    [404, 'Not found'],
    [409, 'That cannot be done right now'],
    [429, 'Too many requests. Try again in a minute.'],
    [500, 'Something went wrong'],
    [502, 'The server is unavailable. Try again in a moment.'],
    [503, 'Service unavailable — please retry'],
    [504, 'The server took too long. Try again in a moment.'],
  ] as const) {
    it(`uses the plain ${status} message without a detail, even with a title`, () => {
      expect(describeHttpError(failure(status))).toBe(message);
      expect(describeHttpError(failure(status, { title, detail: '  ' }))).toBe(message);
      expect(describeHttpError(failure(status, { title }))).toBe(message);
      const detail = 'Try again in 17 seconds.';
      expect(describeHttpError(failure(status, { title, detail }))).toBe(status ? detail : message);
    });
  }

  it('uses only readable validation messages, and only on 400', () => {
    const errors = { Text: ['Text is limited to 400 lines.', 'Another error.'], Name: ['Last.'] };
    const body = { title: 'One or more validation errors occurred.', errors };
    expect(describeHttpError(failure(400, body))).toBe('Text is limited to 400 lines.');
    expect(describeHttpError(failure(400, { ...body, detail: 'Use fewer cards.' }))).toBe(
      'Use fewer cards.',
    );
    expect(describeHttpError(failure(500, body), 'Save failed.')).toBe('Save failed.');
    for (const first of [
      'The field Query must be a string with a maximum length of 200.',
      'The JSON value could not be converted to System.Int32. Path: $.age',
      "The value 'abc' is not valid for Age.",
      '  ',
      42,
    ]) {
      expect(describeHttpError(failure(400, { errors: { Age: [first] } }))).toBe(
        'Check what you entered and try again.',
      );
    }
  });

  it('does not show a validation text that names a field in code form', () => {
    for (const first of [
      'The OracleId field is required.',
      'The Text field is required.',
      'oracleId must be a GUID.',
      'CardOracleIds is limited to 100.',
    ]) {
      const body = { errors: { Field: [first] } };
      expect(describeHttpError(failure(400, body))).toBe('Check what you entered and try again.');
      expect(describeHttpError(failure(400, body), 'The import could not be saved.')).toBe(
        'The import could not be saved.',
      );
    }
    const readable = { errors: { Name: ['Name is already used.'] } };
    expect(describeHttpError(failure(400, readable))).toBe('Name is already used.');
  });

  // The API's own 502 and 504 carry a detail (AiExceptionHandler); a gateway's do not.
  for (const [status, title, detail] of [
    [
      502,
      'AI provider unavailable',
      'The AI provider could not be reached or returned an error. Please retry.',
    ],
    [504, 'AI provider timed out', 'The AI provider did not respond in time. Please retry.'],
  ] as const) {
    it(`shows the API's own words for its ${status}, on an AI call`, () => {
      const error = failure(status, { status, title, detail }, 'application/problem+json');
      expect(describeAiError(error, 'Scan failed')).toBe(detail);
      expect(loadFailure(error, true).message).toBe(detail);
      // A read is not told about an AI provider it never called (MtgEngine#1010).
      expect(loadFailure(error).message).toBe(
        status === 502 ? detail : 'The server took too long. Try again in a moment.',
      );
    });
  }

  it('says offline, unreachable, server fault and too slow apart (MtgEngine#1010)', () => {
    const online = spyOnProperty(navigator, 'onLine', 'get').and.returnValue(false);
    expect(loadFailure(failure(0)).message).toBe('You are offline. Reconnect, then try again.');
    online.and.returnValue(true);
    expect(loadFailure(failure(0)).message).toBe('Cannot reach the server. Check your connection.');
    expect(loadFailure(failure(500, '', 'text/plain')).message).toBe(
      'Cannot reach the server. Check your connection.',
    );
    expect(loadFailure(failure(500, {}, 'application/problem+json')).message).toBe(
      'The server had a fault. Try again in a moment.',
    );
    for (const status of [408, 504])
      expect(loadFailure(failure(status)).message)
        .withContext(String(status))
        .toBe('The server took too long. Try again in a moment.');
    expect(loadFailure(failure(503)).message).toBe(
      'The server is unavailable. Try again in a moment.',
    );
    expect(loadFailure(failure(404)).message).toBe('');
    expect(loadFailure(new Error('x')).message).toBe('');
  });

  it('does not blame the AI provider for an ordinary read that times out', () => {
    const detail = 'The AI provider did not respond in time. Please retry.';
    const error = failure(504, { detail }, 'application/problem+json');
    expect(loadFailure(error).message).toBe('The server took too long. Try again in a moment.');
    expect(loadFailure(error, true).message).toBe(detail);
  });

  it('lets a read that calls the model name the AI service for a bare gateway answer', () => {
    expect(loadFailure(failure(504), true).message).toBe('The AI service timed out — please retry');
    expect(loadFailure(failure(504)).message).toBe(
      'The server took too long. Try again in a moment.',
    );
  });

  it('uses the wait from the detail, then Retry-After, then a minute', () => {
    const rate = (value: string, detail?: string) =>
      describeHttpError(
        new HttpErrorResponse({
          status: 429,
          headers: new HttpHeaders({ 'Retry-After': value }),
          error: { title, detail },
        }),
      );
    expect(rate('3', 'Wait 60 seconds.')).toBe('Wait 60 seconds.');
    spyOn(Date, 'now').and.returnValue(Date.UTC(2026, 0, 1));
    expect(rate('Thu, 01 Jan 2026 00:00:09 GMT')).toBe(
      'Too many requests. Try again in 9 seconds.',
    );
    expect(rate('1')).toBe('Too many requests. Try again in 1 second.');
    expect(rate('17', 'Too many requests.')).toBe('Too many requests. Try again in 17 seconds.');
    for (const value of ['-2', '1.5', '60x', '0']) {
      expect(rate(value)).toBe('Too many requests. Try again in a minute.');
    }
  });

  it('says a wait of two minutes or more in minutes, from two hours in hours (MtgEngine#1066)', () => {
    const said = (seconds: number) =>
      describeHttpError(
        failure(429, { detail: `Too many requests. Try again in ${seconds} seconds.` }),
      );
    for (const [seconds, words] of [
      [119, '119 seconds'],
      [120, '2 minutes'],
      [121, '3 minutes'],
      [7199, '120 minutes'],
      [7200, '2 hours'],
      [7201, '3 hours'],
      [86400, '24 hours'],
    ] as const)
      expect(said(seconds)).toBe(`Too many requests. Try again in ${words}.`);
    const gateway = new HttpErrorResponse({
      status: 429,
      headers: new HttpHeaders({ 'Retry-After': '600' }),
    });
    expect(describeHttpError(gateway)).toBe('Too many requests. Try again in 10 minutes.');
  });

  it('holds Try again for the wait asked, not the rounded one (MtgEngine#1066)', () => {
    forgetWaits();
    spyOn(Date, 'now').and.returnValue(Date.UTC(2026, 0, 1));
    const message = describeHttpError(
      failure(429, { detail: 'Too many requests. Try again in 121 seconds.' }),
    );
    expect(message).toBe('Too many requests. Try again in 3 minutes.');
    expect(waitMs(message)).toBe(121_000);
    expect(waitOver(message)).toBe('Too many requests. You can try again now.');
  });

  it('never opens Try again early when two waits round to one sentence (MtgEngine#1066)', () => {
    forgetWaits();
    spyOn(Date, 'now').and.returnValue(Date.UTC(2026, 0, 1));
    const asked = (seconds: number) =>
      describeHttpError(
        failure(429, { detail: `Too many requests. Try again in ${seconds} seconds.` }),
      );
    const first = asked(179);
    expect(asked(121)).toBe(first);
    expect(waitMs(first)).toBe(179_000);
  });

  it('says the server cannot be reached for no answer, and never shows a gateway’s page', () => {
    expect(describeHttpError(failure(0))).toBe('Cannot reach the server');
    expect(describeHttpError(failure(502, '<html>Bad Gateway</html>', 'text/html'))).toBe(
      'The server is unavailable. Try again in a moment.',
    );
  });

  it('prefers the API’s own detail', () => {
    const problem = { detail: 'Card data is updating.' };
    expect(describeHttpError(failure(503, problem, 'application/problem+json'))).toBe(
      'Card data is updating.',
    );
  });

  it('says regular where the server’s detail says nonfoil (MtgEngine#998)', () => {
    const detail = "Sol Ring (PFDN 1) doesn't come in nonfoil.";
    expect(describeHttpError(failure(400, { detail }))).toBe(
      "Sol Ring (PFDN 1) doesn't come in regular.",
    );
  });

  it('falls back to a plain sentence for anything that is not an HTTP failure', () => {
    expect(describeHttpError(new Error('stack detail'))).toBe('Something went wrong');
  });
});

describe('loadFailure past a time limit (MtgEngine#1046)', () => {
  it('says the server took too long', () => {
    expect(loadFailure(new TimeoutError()).message).toBe(
      'The server took too long. Try again in a moment.',
    );
  });

  it('gives no reason for any other error that is not an HTTP one', () => {
    expect(loadFailure(new Error('stack detail')).message).toBe('');
  });
});
