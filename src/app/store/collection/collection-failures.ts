import { formatCount } from '../../utils/format-count';
import { HttpErrorResponse } from '@angular/common/http';
import { describeHttpError, loadFailure } from '../../utils/http-error.utils';

/** The HTTP status of a failed load; 0 when the request never got a response. */
const statusOf = (err: unknown): number => (err instanceof HttpErrorResponse ? err.status : 0);

export function failureOf(err: unknown) {
  const status = statusOf(err);
  const { kind, message } = loadFailure(err);
  return {
    status,
    ...(message && { message }),
    ...(kind === 'sign-in' && { kind }),
  };
}

/** What each query field is called on screen, for a 400 that names the field. */
const FIELD_NAMES: Record<string, string> = {
  Query: 'The search',
  Language: 'The language code',
  Tag: 'The tag',
};

/**
 * Why the server refused a collection query — a 400 past a request limit or a 429 — in a
 * sentence for the filter bar; null for any other failure.
 *
 * Only a ProblemDetails object is read, and a non-JSON body (a proxy's HTML page, plain
 * text) is never shown. A `detail` comes from the API's own handler, which writes it for
 * people ("Too many searches. Wait 3 seconds and try again."), so it is shown as sent. A
 * 400 from model validation has no detail, and its field messages are written for
 * developers ("The field Query must be a string with a maximum length of 200."), so a length
 * limit is reworded from the field and the number, and anything else gets a fixed sentence.
 */
export const queryNoticeOf = (err: unknown): string | null => {
  if (!(err instanceof HttpErrorResponse)) return null;
  if (err.status === 429) return describeHttpError(err);
  if (err.status !== 400) return null;
  const body = (err.error ?? {}) as { detail?: unknown; errors?: Record<string, unknown> };
  if (typeof body.detail === 'string' && body.detail) return body.detail;
  for (const [field, messages] of Object.entries(body.errors ?? {})) {
    const limit = /maximum length of (\d+)/.exec(
      String(Array.isArray(messages) ? messages[0] : ''),
    );
    if (limit)
      return `${FIELD_NAMES[field] ?? 'A filter'} can be at most ${formatCount(Number(limit[1]))} characters.`;
  }
  return 'The server could not run this search. Check the filters and try again.';
};
