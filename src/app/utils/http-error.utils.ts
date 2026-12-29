import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { readerFinishWords } from '../models/card-finishes';

/**
 * RFC 7807 problem document. The API returns this for every handled failure.
 */
interface ProblemDetails {
  errors?: Record<string, unknown>;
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

/** The API writes a timed detail. Gateways may supply only Retry-After. */
function rateLimitMessage(detail: string, headers: HttpHeaders): string {
  if (/\b(?:\d+|a|an|one)\s+(?:seconds?|minutes?|hours?)\b/i.test(detail)) return detail;
  const retry = headers.get('Retry-After')?.trim() ?? '';
  const seconds = /^\d+$/.test(retry)
    ? Number(retry)
    : Math.ceil((Date.parse(retry) - Date.now()) / 1000);
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    return 'Too many requests. Try again in a minute.';
  }
  return `Too many requests. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
}

/** ASP.NET model binding and generated validation rules name types, paths and DTO fields. */
function fieldMessage(errors: ProblemDetails['errors'], fallback: string): string {
  for (const messages of Object.values(errors ?? {})) {
    const first = Array.isArray(messages) ? messages[0] : null;
    if (typeof first !== 'string' || !first.trim()) continue;
    if (
      /^(the (field|value|json)|the \w+ field is required|a non-empty request body|invalidoperationexception)|\bSystem\.|Path: \$|BytePositionInLine|could not be converted|must be a string|is not valid for/i.test(
        first,
      ) ||
      // A field named as the code names it: OracleId, cardOracleIds.
      /\b[A-Za-z]*[a-z][A-Z][A-Za-z]*\b/.test(first)
    )
      continue;
    return first.trim();
  }
  return fallback === 'Something went wrong' ? 'Check what you entered and try again.' : fallback;
}

/**
 * Turns an HTTP failure into a message worth showing a user. Prefer the API's explanation,
 * never the framework's ProblemDetails title or a proxy's HTML.
 *
 * @param err The caught value. Non-HTTP errors use the caller's fallback.
 * @param fallback Shown when the error carries no usable information.
 * @param ai Select AI gateway wording only for requests that call the model.
 */
export function describeHttpError(
  err: unknown,
  fallback = 'Something went wrong',
  ai = false,
): string {
  if (!(err instanceof HttpErrorResponse)) return fallback;
  if (err.status === 0) return 'Cannot reach the server';
  const problem: ProblemDetails = typeof err.error === 'object' && err.error ? err.error : {};
  const detail = typeof problem.detail === 'string' ? problem.detail.trim() : '';
  if (err.status === 429) return rateLimitMessage(detail, err.headers);
  if (detail) return readerFinishWords(detail);
  return statusMessage(err, problem, fallback, ai);
}

function statusMessage(
  err: HttpErrorResponse,
  problem: ProblemDetails,
  fallback: string,
  ai: boolean,
): string {
  if (err.status === 502)
    return ai
      ? 'The AI service is unavailable — please retry'
      : 'The server is unavailable. Try again in a moment.';
  if (err.status === 504)
    return ai
      ? 'The AI service timed out — please retry'
      : 'The server took too long. Try again in a moment.';
  if (neverReachedApi(err)) return 'Cannot reach the server';
  if (err.status === 400) return fieldMessage(problem.errors, fallback);
  if (typeof err.error === 'string' && err.error.trim() && !err.error.includes('<'))
    return err.error;

  switch (err.status) {
    case 401:
      return 'Please sign in again';
    case 403:
      return 'You do not have access to this';
    case 404:
      return 'Not found';
    case 409:
      return 'That cannot be done right now';
    case 503:
      return 'Service unavailable — please retry';
    default:
      return fallback;
  }
}

/** Only a request that actually invokes a model can blame the AI service. */
export function describeAiError(err: unknown, fallback: string): string {
  return describeHttpError(err, fallback, true);
}

/** A wait or an outage says more than a screen's own recovery advice. */
export const saysMore = (status: number | undefined): boolean =>
  status === 429 || status === 502 || status === 504;

/**
 * The sentence for an action the reader asked for that did not happen (hide, block, report).
 * The server's safe reason when it refused (a 4xx, a limit, a timed wait), the connection
 * advice only when the API never answered, and otherwise just "try again": a crash's detail
 * or a body that is not the API's is never shown (MtgEngine#1059).
 */
export function describeRefusal(err: HttpErrorResponse, failed: string): string {
  if (neverReachedApi(err)) return `${failed} Check your connection and try again.`;
  const retry = `${failed} Try again.`;
  // A gateway's 429 may be text; describeHttpError words that from Retry-After.
  if (err.status !== 429 && (typeof err.error === 'string' || isCrash(err.status))) return retry;
  return describeHttpError(err, retry);
}

const isCrash = (status: number): boolean => status >= 500 && !saysMore(status);

/** Keep the screen's own recovery advice unless the server gives a specific wait or outage. */
export function loadFailure(err: unknown, ai = false): { message: string } {
  const message =
    err instanceof HttpErrorResponse && saysMore(err.status)
      ? describeHttpError(err, undefined, ai)
      : '';
  return { message };
}
