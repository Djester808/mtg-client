import { HttpErrorResponse } from '@angular/common/http';

/**
 * RFC 7807 problem document. The API returns this for every handled failure.
 */
interface ProblemDetails {
  title?: string;
  detail?: string;
  status?: number;
}

/**
 * True when an API request never got an answer from the API itself (MtgEngine#444): no
 * response at all (status 0: offline, Wi-Fi with no internet), or a server error that is not
 * the API's JSON. The API answers every failure, a crash included, with ProblemDetails JSON
 * (UseExceptionHandler + AddProblemDetails), so a 5xx without it came from whatever stands in
 * front of a stopped API: the dev server's proxy (500, empty text/plain) or a gateway (502-504
 * HTML).
 */
export function neverReachedApi(err: HttpErrorResponse): boolean {
  if (err.status === 0) return true;
  if (err.status < 500) return false;
  // The stand-in says what it sent (text/plain, text/html); an answer with no type is left
  // to the caller as the API's.
  const type = err.headers.get('content-type') ?? '';
  return type !== '' && !/json/i.test(type);
}

/**
 * Turns an HTTP failure into a message worth showing a user.
 *
 * The API reports failures as ProblemDetails, so prefer `detail` (the human-readable
 * explanation), then `title`. Falls back to a status-specific message, because
 * "502 Bad Gateway" means nothing to someone scanning a card.
 *
 * @param err     The caught value; anything non-HTTP falls through to `fallback`.
 * @param fallback Shown when the error carries no usable information.
 */
export function describeHttpError(err: unknown, fallback = 'Something went wrong'): string {
  if (!(err instanceof HttpErrorResponse)) return fallback;
  // Before the body: a gateway's page is HTML, never a message for the user.
  if (neverReachedApi(err)) return 'Cannot reach the server';

  const problem = err.error as ProblemDetails | string | null;

  if (problem && typeof problem === 'object') {
    if (problem.detail) return problem.detail;
    if (problem.title) return problem.title;
  } else if (typeof problem === 'string' && problem.trim()) {
    return problem;
  }

  switch (err.status) {
    case 401:
      return 'Please sign in again';
    case 403:
      return 'You do not have access to this';
    case 404:
      return 'Not found';
    case 409:
      return 'That cannot be done right now';
    case 429:
      return 'Too many requests — please wait a moment';
    case 502:
      return 'The AI service is unavailable — please retry';
    case 503:
      return 'Service unavailable — please retry';
    case 504:
      return 'The AI service timed out — please retry';
    default:
      return fallback;
  }
}
