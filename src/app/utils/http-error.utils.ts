import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import {
  TimeoutError,
  MonoTypeOperatorFunction,
  catchError,
  timer,
  mergeMap,
  throwError,
} from 'rxjs';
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
 * response at all (status 0: offline, Wi-Fi with no internet), a 2xx that is not the JSON
 * asked for, or a server error that is not
 * the API's JSON. The API answers every failure, a crash included, with ProblemDetails JSON
 * (UseExceptionHandler + AddProblemDetails), so a 5xx without it came from whatever stands in
 * front of a stopped API: the dev server's proxy (500, empty text/plain) or a gateway (502-504
 * HTML).
 */
export function neverReachedApi(err: HttpErrorResponse): boolean {
  if (err.status === 0) return true;
  // A 2xx that failed did not parse: a captive portal's or a static host's page (#1110).
  if (err.status >= 200 && err.status < 300) return true;
  if (err.status < 500) return false;
  // The stand-in says what it sent (text/plain, text/html); an answer with no type is left
  // to the caller as the API's.
  const type = err.headers.get('content-type') ?? '';
  return type !== '' && !/json/i.test(type);
}

/** The API writes a timed detail. Gateways may supply only Retry-After. */
function rateLimitMessage(detail: string, headers: HttpHeaders): string {
  if (/\b(?:\d+|a|an|one)\s+(?:seconds?|minutes?|hours?)\b/i.test(detail)) return detail;
  const seconds = retryAfterSeconds(headers);
  if (!seconds) return 'Too many requests. Try again in a minute.';
  return `Too many requests. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
}

/** The header's exact wait, even when the displayed detail rounds up to minutes. */
export function retryAfterSeconds(headers: HttpHeaders): number | null {
  const retry = headers.get('Retry-After')?.trim() ?? '';
  const seconds = /^\d+$/.test(retry)
    ? Number(retry)
    : Math.ceil((Date.parse(retry) - Date.now()) / 1000);
  return Number.isSafeInteger(seconds) && seconds >= 1 ? seconds : null;
}

/**
 * A wait of two minutes or more is said in minutes, and from two hours in hours
 * (MtgEngine#1066), rounded up so the sentence never promises an earlier try.
 */
function inLargerUnits(message: string): string {
  return message.replace(
    /(\btry again in )(\d+) seconds\b/i,
    (said, lead: string, count: string) => {
      const seconds = Number(count);
      if (seconds < 120) return said;
      return seconds < 7200
        ? `${lead}${Math.ceil(seconds / 60)} minutes`
        : `${lead}${Math.ceil(seconds / 3600)} hours`;
    },
  );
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
  if (err.status === 429) return timed(err, rateLimitMessage(detail, err.headers));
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

/** A form's message names the next step; the bare "no answer" sentence gets one. */
export const withNextStep = (message: string): string =>
  message === 'Cannot reach the server' ? `${message}. Try again in a moment.` : message;

/** Only a request that actually invokes a model can blame the AI service. */
export function describeAiError(err: unknown, fallback: string): string {
  return describeHttpError(err, fallback, true);
}

/** No answer, a timeout, a wait or a server fault says more than a screen's own advice. */
export const saysMore = (status: number | undefined): boolean =>
  status !== undefined && (status === 0 || status === 408 || status === 429 || status >= 500);

const TOO_SLOW = 'The server took too long. Try again in a moment.';
const UNREACHABLE = 'Cannot reach the server. Check your connection.';

/** Why a read failed, when `saysMore`: offline, unreachable, too slow, a wait or a fault. */
function reason(err: HttpErrorResponse, ai: boolean): string {
  if (err.status === 0 && !navigator.onLine) return 'You are offline. Reconnect, then try again.';
  if (err.status === 0) return UNREACHABLE;
  if (err.status === 429 || err.status === 502) return describeHttpError(err, undefined, ai);
  // Since MtgEngine#1071 only a model call's timeout names the AI; a read that calls no model
  // says the plain sentence, whatever stands in front of the API.
  if (err.status === 504) return ai ? describeHttpError(err, undefined, ai) : TOO_SLOW;
  if (err.status === 408) return TOO_SLOW;
  // A 503 is an answer, so the reader's connection is fine, whatever its body is.
  if (err.status === 503) {
    const said = neverReachedApi(err) ? '' : describeHttpError(err, undefined, ai);
    return !said || said === 'Service unavailable — please retry'
      ? 'The server is unavailable. Try again in a moment.'
      : said;
  }
  if (neverReachedApi(err)) return UNREACHABLE;
  return 'The server had a fault. Try again in a moment.';
}

export const SIGN_IN_SEARCH = 'Sign in to search';
export const SIGN_IN_LIST = 'Sign in to see this';

/** A read that cannot succeed until the reader has a session. */
export function signInMessage(err: unknown, search = false): string {
  return err instanceof HttpErrorResponse && err.status === 401
    ? search
      ? SIGN_IN_SEARCH
      : SIGN_IN_LIST
    : '';
}

/**
 * What a failed read needs from the reader: a session ('sign-in'), a connection ('offline':
 * the API never answered), other words ('refused' search) or, for any answer left ('server'),
 * another try. A panel picks its button by this, never by the words (MtgEngine#1189).
 */
export type FailureKind = 'sign-in' | 'offline' | 'refused' | 'server';

export interface LoadFailure {
  kind: FailureKind;
  message: string;
  /** A refused search: its Sign in button is brought into view. */
  search?: true;
}

/** What an action or state keeps of a failure that needs a session; nothing of any other. */
export const signInOnly = ({ kind }: { kind?: FailureKind }): { kind?: 'sign-in' } =>
  kind === 'sign-in' ? { kind } : {};

/** An action or read that needs a session: `words` say what signing in is for. */
export const needsSignIn = (words: string): LoadFailure => ({ kind: 'sign-in', message: words });

export function refusedQuery(err: unknown): string {
  return err instanceof HttpErrorResponse &&
    err.status === 400 &&
    typeof err.error?.detail === 'string'
    ? err.error.detail.trim()
    : '';
}

/**
 * Give a partial pattern one more typing interval after the server refuses it.
 * Keep the timer inside the request so the next edit cancels it immediately.
 * Successful answers and retryable failures never wait.
 */
export const searchPause = () => timer(350);

export function afterSearchPause<T>(): MonoTypeOperatorFunction<T> {
  return catchError((err) => {
    if (!refusedQuery(err)) throw err;
    return searchPause().pipe(mergeMap(() => throwError(() => err)));
  });
}

/**
 * Keep the screen's own sentence as its heading; this is the reason under it. Empty for a
 * failure the server gave no general reason for (a 403, a 404), so a screen's advice stands.
 * 'search' shows a refused query in the server's words. 'query' is a list read that was asked
 * with words: a 401 says to sign in to search, and every other failure reads as a list's.
 */
export function loadFailure(err: unknown, kind: boolean | 'search' | 'query' = false): LoadFailure {
  const search = kind === 'search' || kind === 'query';
  const signIn = signInMessage(err, search);
  if (signIn) return { ...needsSignIn(signIn), ...(search && { search }) };
  if (kind === 'search') {
    const message = refusedQuery(err);
    if (message) return { kind: 'refused', message };
  }
  // A request given up on at its own time limit: the server never answered (MtgEngine#1046).
  if (err instanceof TimeoutError) return { kind: 'offline', message: TOO_SLOW };
  if (!(err instanceof HttpErrorResponse)) return { kind: 'server', message: '' };
  return {
    kind: neverReachedApi(err) ? 'offline' : 'server',
    message: saysMore(err.status) ? reason(err, kind === true) : '',
  };
}

/**
 * The sentence for an action the reader asked for that did not happen (hide, block, report).
 * The server's safe reason when it refused (a 4xx, a limit, a timed wait), the connection
 * advice only when the API never answered, and otherwise just "try again": a crash's detail
 * or a body that is not the API's is never shown (MtgEngine#1059).
 */
export function describeRefusal(err: HttpErrorResponse, failed: string): string {
  // As for a read: neither action calls a model, so neither names the AI (MtgEngine#1071).
  if (err.status === 504) return TOO_SLOW;
  if (neverReachedApi(err)) return `${failed} Check your connection and try again.`;
  const retry = `${failed} Try again.`;
  // A gateway's 429 may be text; describeHttpError words that from Retry-After.
  if (err.status !== 429 && (typeof err.error === 'string' || isCrash(err.status))) return retry;
  return describeHttpError(err, retry);
}

/** Any 5xx may carry a fault's or a gateway's own text (a 504 is answered before this). */
const isCrash = (status: number): boolean => status >= 500;

const WAIT_UNITS: Record<string, number> = { second: 1000, minute: 60_000, hour: 3_600_000 };

const WAIT = /\btry again in (\d+|an?|one) (second|minute|hour)s?\b/i;
const askedMs = (message: string): number => {
  const found = WAIT.exec(message);
  return found ? (Number(found[1]) || 1) * WAIT_UNITS[found[2].toLowerCase()] : 0;
};

// The wait belongs to the failure, not to whoever draws it: a rebuilt panel gets what is left.
const failures = new WeakMap<HttpErrorResponse, number>();
const deadlines = new Map<string, number>();
/** For tests: a wait outlives the spec that started it, and the next spec has its own clock. */
export const forgetWaits = (): void => deadlines.clear();

function timed(err: HttpErrorResponse, asked: string): string {
  // The hold is the wait asked; the sentence may round it up to larger units.
  const ms = askedMs(asked);
  const message = inLargerUnits(asked);
  if (ms) {
    const until = failures.get(err) ?? Date.now() + ms;
    failures.set(err, until);
    // Waits that round to one sentence share the later end, so neither opens early.
    deadlines.set(message, Math.max(until, deadlines.get(message) ?? 0));
  }
  return message;
}

/** How much of the wait a message asks for ("Try again in 37 seconds.") is left, else 0. */
export function waitMs(message: string): number {
  const ms = askedMs(message);
  const until = deadlines.get(message);
  return until === undefined ? ms : Math.max(0, Math.min(ms, until - Date.now()));
}

/** The message without its "Try again in N seconds", for a screen that counts the wait down. */
export function withoutWait(message: string): string {
  const said = message.replace(new RegExp('(please )?' + WAIT.source + '\\.?', 'i'), '').trim();
  return said || 'Too many requests.';
}

/** The same message once its wait is over; other messages are unchanged. */
export function waitOver(message: string): string {
  return message.replace(new RegExp(WAIT.source + '\\.?', 'i'), 'You can try again now.');
}
