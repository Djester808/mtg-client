import { TestBed, ComponentFixture } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ReportDialogComponent } from './report-dialog.component';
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

  it('keeps what was typed for the same account, through signing in again', async () => {
    const token = (sub: string) => 'x.' + btoa(JSON.stringify({ sub })) + '.x';
    const open = async () => {
      const next = TestBed.createComponent(ReportDialogComponent);
      next.componentRef.setInput('kind', 'Comment');
      next.componentRef.setInput('targetId', 'c-1');
      next.detectChanges();
      await next.whenStable();
      const { reason, note } = next.componentInstance;
      next.destroy();
      return { reason, note };
    };
    localStorage.setItem('auth_token', token('reader'));
    await pick('Spam');
    const note = el.querySelector('textarea')!;
    note.value = 'buys likes';
    note.dispatchEvent(new Event('input', { bubbles: true }));

    expect(await open()).toEqual({ reason: 'Spam', note: 'buys likes' });
    localStorage.setItem('auth_token', token('other'));
    expect(await open()).toEqual({ reason: null, note: '' });

    localStorage.setItem('auth_token', token('reader'));
    // Not a click: the dialogs opened above took the first one out of the page's reach.
    fixture.componentInstance.send();
    http.expectOne('/api/safety/reports').flush(null);
    expect(await open()).toEqual({ reason: null, note: '' });
    localStorage.removeItem('auth_token');
  });

  it('keeps the reason picked last, also after the note', async () => {
    localStorage.setItem('auth_token', 'x.' + btoa(JSON.stringify({ sub: 'reader' })) + '.x');
    await pick('Spam');
    const note = el.querySelector('textarea')!;
    note.value = 'buys likes';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await pick('Hate');

    const next = TestBed.createComponent(ReportDialogComponent);
    next.componentRef.setInput('kind', 'Comment');
    next.componentRef.setInput('targetId', 'c-1');
    next.detectChanges();
    expect(next.componentInstance.reason).toBe('Hate');
    next.destroy();
    localStorage.clear();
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
    expect(send().getAttribute('aria-disabled')).toBe('true');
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

  // MtgEngine#1059: each kind of answer says what happened, never more than the API meant to.
  const offline = 'The report did not send. Check your connection and try again.';
  const retry = 'The report did not send. Try again.';
  const html = { 'content-type': 'text/html' };
  const answers: [string, number, unknown, Record<string, string>, string][] = [
    ['a refused request (400)', 400, { detail: 'Bad kind.' }, {}, 'Bad kind.'],
    ['a missing target (404)', 404, { detail: 'Gone.' }, {}, 'Gone.'],
    ["the day's limit (409)", 409, { detail: 'Limit reached.' }, {}, 'Limit reached.'],
    [
      'a rate limit (429)',
      429,
      { detail: 'Too many requests. Try again in 42 seconds.' },
      {},
      'Too many requests. Try again in 42 seconds.',
    ],
    ['a validation error naming code', 400, { errors: { x: ['OracleId is bad'] } }, {}, retry],
    [
      'a server timeout (504), which the API words as the AI provider',
      504,
      { detail: 'The AI provider did not respond in time. Please retry.' },
      {},
      'The server took too long. Try again in a moment.',
    ],
    ['no connection', 0, null, {}, offline],
    ['a proxy in front of a stopped API', 502, '<html>Bad gateway</html>', html, offline],
    ['a crash (500)', 500, { detail: 'System.NullReferenceException' }, {}, retry],
    ['a text body that is not the API', 400, 'upstream says no', {}, retry],
  ];
  for (const [name, status, body, headers, text] of answers) {
    it(`says the right thing for ${name}`, async () => {
      await pick('Spam');
      send().click();
      http
        .expectOne('/api/safety/reports')
        .flush(body as object, { status, statusText: 'x', headers });
      fixture.detectChanges();
      expect(el.querySelector('.report-error')?.textContent?.trim()).toBe(text);
    });
  }

  it('clears the old reason on a retry, and announces the new one once', async () => {
    await pick('Spam');
    send().click();
    http
      .expectOne('/api/safety/reports')
      .flush({ detail: 'Limit reached.' }, { status: 409, statusText: 'x' });
    fixture.detectChanges();
    send().click();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')).toBeNull();
    http.expectOne('/api/safety/reports').flush(null, { status: 0, statusText: 'x' });
    fixture.detectChanges();
    expect(el.querySelectorAll('[role=alert]').length).toBe(1);
    expect(el.textContent).not.toContain('Limit reached.');
  });

  it('keeps focus on Send through the request and its failure', async () => {
    await pick('Spam');
    send().focus();
    send().click();
    fixture.detectChanges();
    const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    await frame();
    expect(document.activeElement).toBe(send());
    http.expectOne('/api/safety/reports').flush(null, { status: 409, statusText: 'x' });
    fixture.detectChanges();
    await frame();
    expect(document.activeElement).toBe(send());
  });

  it('ignores a new reason, Cancel and the backdrop while sending', async () => {
    let cancelled = 0;
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    await pick('Spam');
    send().click();
    fixture.detectChanges();
    const radios = el.querySelectorAll<HTMLInputElement>('.report-reason input[type=radio]');
    radios[REPORT_REASONS.findIndex((r) => r.value === 'Other')].click();
    el.querySelector<HTMLButtonElement>('.report-cancel')!.click();
    el.querySelector<HTMLElement>('.report-overlay')!.click();
    expect(fixture.componentInstance.reason).toBe('Spam');
    expect(el.querySelector<HTMLTextAreaElement>('.report-note')!.readOnly).toBeTrue();
    expect(cancelled).toBe(0);
    http.expectOne('/api/safety/reports').flush(null);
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

  it('keeps the counter, note and failure readable at 100% and 200% text (MtgEngine#1066)', () => {
    const root = document.documentElement.style;
    fixture.componentInstance.error = 'The report did not send.';
    // OnPush: the component is marked through an input.
    fixture.componentRef.setInput('subject', 'bob');
    fixture.detectChanges();
    const style = (selector: string) => getComputedStyle(el.querySelector(selector)!);
    try {
      for (const [scale, count, note] of [
        [1, 12, 16],
        [2, 24, 32],
      ] as const) {
        root.setProperty('--text-scale', String(scale));
        expect(parseFloat(style('.report-count').fontSize)).toBe(count);
        expect(parseFloat(style('.report-note').fontSize)).toBe(note);
      }
    } finally {
      root.removeProperty('--text-scale');
    }
    const token = document.createElement('i');
    token.style.color = 'var(--danger-text)';
    el.appendChild(token);
    expect(style('.report-error').color).toBe(getComputedStyle(token).color);
    expect(style('.report-error').marginTop).toBe('8px');
  });

  // MtgEngine#1098: the offline line can shrink the window long after the reason landed.
  describe('when the window gets shorter after the reason landed', () => {
    const frames = () => new Promise((resolve) => setTimeout(resolve, 80));
    let body: HTMLElement;
    const inView = () => {
      const view = body.getBoundingClientRect();
      const reason = el.querySelector('.report-error')!.getBoundingClientRect();
      return reason.bottom > view.top && reason.top < view.bottom;
    };
    const resize = async (height: number) => {
      body.style.height = `${height}px`;
      await frames();
    };

    beforeEach(async () => {
      body = el.querySelector('.report-body')!;
      body.style.flex = 'none';
      await resize(300);
      fixture.componentInstance.error = 'The report did not send.';
      fixture.componentRef.setInput('subject', 'bob');
      fixture.detectChanges();
      await frames();
      expect(inView()).withContext('the reason on arrival').toBeTrue();
    });

    it('keeps the reason in view if it was', async () => {
      await resize(200);
      expect(inView()).toBeTrue();
    });

    it('leaves a person who has scrolled to the top where they are', async () => {
      body.scrollTop = 0;
      await frames();
      await resize(200);
      expect(body.scrollTop).toBe(0);
    });

    it('does not move the note while it is being typed', async () => {
      el.querySelector('textarea')!.focus({ preventScroll: true });
      const at = body.scrollTop;
      await resize(150);
      expect(body.scrollTop).toBe(at);
    });

    it('stops watching when the dialog goes', () => {
      const stop = spyOn(ResizeObserver.prototype, 'disconnect').and.callThrough();
      fixture.destroy();
      expect(stop).toHaveBeenCalled();
    });
  });

  it('tells a profile report it will not hide anything', () => {
    fixture.componentRef.setInput('kind', 'Profile');
    fixture.detectChanges();
    expect(el.querySelector('h2')?.textContent).toContain('Report profile');
    expect(el.querySelector('.report-lead')?.textContent).not.toContain('hidden for you');
  });
});
