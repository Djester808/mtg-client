import { ErrorHandler, NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { Toast, ToastService } from '../services/toast.service';
import { appConfig } from '../app.config';
import { GlobalErrorHandler } from './global-error.handler';

describe('GlobalErrorHandler', () => {
  let handler: ErrorHandler;
  let toasts: ToastService;

  const visible = (): Promise<Toast[]> => firstValueFrom(toasts.toasts$);

  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 11, 14, 12, 0, 0));
    TestBed.configureTestingModule({
      providers: [{ provide: ErrorHandler, useClass: GlobalErrorHandler }],
    });
    handler = TestBed.inject(ErrorHandler);
    toasts = TestBed.inject(ToastService);
    spyOn(console, 'error');
  });

  afterEach(() => jasmine.clock().uninstall());

  it('is the error handler the app is configured with', () => {
    const provider = appConfig.providers.find(
      (p) => (p as { provide?: unknown }).provide === ErrorHandler,
    ) as { useClass?: unknown } | undefined;

    expect(provider?.useClass).toBe(GlobalErrorHandler);
  });

  it('still logs the error, with its stack, for whoever opens the console', () => {
    const error = new Error('boom');

    handler.handleError(error);

    expect(console.error).toHaveBeenCalledWith('ERROR', error);
  });

  it('tells the person something went wrong instead of leaving the page silently stuck', async () => {
    handler.handleError(new Error('boom'));

    const shown = await visible();
    expect(shown.length).toBe(1);
    expect(shown[0].kind).toBe('error');
    expect(shown[0].message).toBe('Something went wrong. If the page stops responding, reload it.');
  });

  it('shows one toast for a burst of errors, not one per error', async () => {
    handler.handleError(new Error('first'));
    jasmine.clock().tick(4999);
    handler.handleError(new Error('second'));
    handler.handleError(new Error('third'));

    expect((await visible()).length).toBe(1);
  });

  it('shows a new toast for an error after the last one has gone', async () => {
    handler.handleError(new Error('first'));
    jasmine.clock().tick(5000);

    handler.handleError(new Error('later'));

    const shown = await visible();
    expect(shown.length).withContext('the first expired, the second is up').toBe(1);
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it('shows the toast inside Angular, so an error thrown outside it still renders', () => {
    const zone = TestBed.inject(NgZone);
    let insideAngular: boolean | undefined;
    spyOn(toasts, 'error').and.callFake(() => {
      insideAngular = NgZone.isInAngularZone();
    });

    zone.runOutsideAngular(() => handler.handleError(new Error('from a raw listener')));

    expect(insideAngular).toBeTrue();
  });

  it('does not loop when showing the toast itself throws', () => {
    const error = spyOn(toasts, 'error').and.throwError('toast broke');

    expect(() => handler.handleError(new Error('first'))).toThrowError('toast broke');
    expect(() => handler.handleError(new Error('from the toast'))).not.toThrow();

    expect(error).toHaveBeenCalledTimes(1);
  });
});
