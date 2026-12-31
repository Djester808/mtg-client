import { HttpErrorResponse } from '@angular/common/http';
import { TestRequest } from '@angular/common/http/testing';
import { Observer } from 'rxjs';

/**
 * What HttpClient raises for a 200 whose body is not the JSON asked for. TestRequest has no
 * way to send it: `flush` parses nothing and `error` refuses a 2xx status.
 */
export function answerUnparsable(request: TestRequest): void {
  (request as unknown as { observer: Observer<never> }).observer.error(
    new HttpErrorResponse({ status: 200, statusText: 'OK' }),
  );
}
