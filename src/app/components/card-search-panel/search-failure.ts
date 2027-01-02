import { HttpErrorResponse } from '@angular/common/http';
import { loadFailure, neverReachedApi } from '../../utils/http-error.utils';

/** What a failed card search says, in place of "No cards found". */
export interface SearchFailure {
  heading: string;
  message: string;
  /** Present when the search needs a session: the panel offers Sign in. */
  kind?: 'sign-in';
  search?: true;
}

/**
 * A search that never reached the server says it needs a connection (MtgEngine#443): "No
 * cards found" there told the user a card does not exist. Any other failure says it failed,
 * with the API's own `detail` when it sent one: a problem's title ("An error occurred while
 * processing your request.") is not written for the reader.
 */
export function searchFailure(err: unknown): SearchFailure {
  const response = err instanceof HttpErrorResponse ? err : null;
  const { kind, message: advice } = loadFailure(err, 'query');
  // A gateway's own 502 or 504 did reach a server, so it keeps the search heading.
  return response && neverReachedApi(response) && ![502, 504].includes(response.status)
    ? { heading: 'Search needs a connection', message: 'Check your connection and try again.' }
    : {
        heading: "Search didn't work",
        message: advice || response?.error?.detail || 'Try again in a moment.',
        ...(kind === 'sign-in' && { kind, search: true as const }),
      };
}
