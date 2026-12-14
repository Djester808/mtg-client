import { TestBed, ComponentFixture } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ReportDialogComponent, reportError } from './report-dialog.component';
import { REPORT_REASONS } from '../../models/safety.models';

describe('ReportDialogComponent (MtgEngine#139)', () => {
  let fixture: ComponentFixture<ReportDialogComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [ReportDialogComponent, HttpClientTestingModule] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ReportDialogComponent);
    fixture.componentRef.setInput('kind', 'Comment');
    fixture.componentRef.setInput('targetId', 'c-1');
    fixture.componentRef.setInput('subject', 'alice');
    fixture.detectChanges();
    // A template-driven form wires its ngModel controls on a resolved promise.
    await fixture.whenStable();
    el = fixture.nativeElement;
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  const send = () => el.querySelector<HTMLButtonElement>('.report-send')!;
  const pick = async (value: string) => {
    const radios = el.querySelectorAll<HTMLInputElement>('.report-reason input[type=radio]');
    radios[REPORT_REASONS.findIndex((r) => r.value === value)].click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('gives every reason the same name, so the five radios are one tab stop', () => {
    const names = Array.from(
      el.querySelectorAll<HTMLInputElement>('.report-reason input[type=radio]'),
    ).map((r) => r.name);
    expect(names.length).toBe(REPORT_REASONS.length);
    expect(names).toEqual(names.map(() => names[0]));
    expect(names[0]).toMatch(/^report-reason-\d+$/);
  });

  it('keeps Send disabled until a reason is picked', async () => {
    expect(send().disabled).toBeTrue();
    expect(el.querySelector('h2')?.textContent).toContain('Report comment');
    await pick('Harassment');
    expect(send().disabled).toBeFalse();
  });

  it('sends the reason and the trimmed note, then emits sent', async () => {
    let sent = 0;
    fixture.componentInstance.sent.subscribe(() => sent++);
    await pick('Spam');
    fixture.componentInstance.note = '  buys likes  ';
    send().click();
    const req = http.expectOne('/api/safety/reports');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      kind: 'Comment',
      targetId: 'c-1',
      reason: 'Spam',
      note: 'buys likes',
    });
    fixture.detectChanges();
    expect(send().textContent).toContain('Sending');
    expect(send().disabled).toBeTrue();
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(sent).toBe(1);
  });

  it('sends a blank note as null', async () => {
    await pick('Other');
    fixture.componentInstance.note = '   ';
    send().click();
    const req = http.expectOne('/api/safety/reports');
    expect(req.request.body.note).toBeNull();
    req.flush(null);
  });

  it("shows the server's reason when it refuses the report, and stays open", async () => {
    let sent = 0;
    fixture.componentInstance.sent.subscribe(() => sent++);
    await pick('Spam');
    send().click();
    http
      .expectOne('/api/safety/reports')
      .flush(
        { detail: "You've reached today's report limit." },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();
    expect(el.querySelector('.report-error')?.textContent).toContain('report limit');
    expect(send().disabled).toBeFalse();
    expect(sent).toBe(0);
  });

  it('says to try again when the server fails without a reason', async () => {
    await pick('Spam');
    send().click();
    http
      .expectOne('/api/safety/reports')
      .flush({ detail: 'internal' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(el.querySelector('.report-error')?.textContent).toContain('did not send');
  });

  it("trusts the server's sentence only for a 4xx that carries one", () => {
    const fallback = 'The report did not send. Check your connection and try again.';
    const err = (status: number, error: unknown) => new HttpErrorResponse({ status, error });
    expect(reportError(err(400, { detail: 'Bad kind.' }))).toBe('Bad kind.');
    expect(reportError(err(499, { detail: 'Edge.' }))).toBe('Edge.');
    expect(reportError(err(399, { detail: 'Redirect.' }))).toBe(fallback);
    expect(reportError(err(500, { detail: 'Stack trace' }))).toBe(fallback);
    expect(reportError(err(409, { detail: 42 }))).toBe(fallback);
    expect(reportError(err(0, null))).toBe(fallback);
  });

  it('cancels on Escape, but not while sending', async () => {
    let cancelled = 0;
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    await pick('Spam');
    send().click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(cancelled).toBe(0);
    http.expectOne('/api/safety/reports').flush(null);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(cancelled).toBe(1);
  });

  it('does not send twice from a double submit', async () => {
    await pick('Spam');
    fixture.componentInstance.send();
    fixture.componentInstance.send();
    http.expectOne('/api/safety/reports').flush(null);
  });

  it('tells a profile report it will not hide anything', () => {
    fixture.componentRef.setInput('kind', 'Profile');
    fixture.detectChanges();
    expect(el.querySelector('h2')?.textContent).toContain('Report profile');
    expect(el.querySelector('.report-lead')?.textContent).not.toContain('hidden for you');
  });
});
