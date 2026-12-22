import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpHeaders } from '@angular/common/http';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { DeckApiService, DeckExportFormat } from '../../services/deck-api.service';
import { deckExportOptions } from '../../deck/deck-export-options';
import { ExportDialogComponent } from './export-dialog.component';

/** Hosts the dialog as the deck page does, so these specs also pin the deck's formats. */
@Component({
  standalone: true,
  imports: [CommonModule, ExportDialogComponent],
  template: `
    <button class="trigger" (click)="open = true">Export</button>
    <app-export-dialog
      *ngIf="open"
      heading="Export deck"
      lead="Copy a list to paste into another app, or download it as a file."
      [options]="options(maybe)"
      [fetch]="fetch"
      (closed)="closed = closed + 1; open = false"
    />
  `,
})
class HostComponent {
  open = false;
  maybe = 0;
  closed = 0;
  private readonly api = inject(DeckApiService);
  readonly fetch = (format: string) => this.api.exportDeck('deck-1', format as DeckExportFormat);
  private last?: { maybe: number; options: ReturnType<typeof deckExportOptions> };
  options(maybe: number) {
    if (this.last?.maybe !== maybe) this.last = { maybe, options: deckExportOptions(maybe) };
    return this.last.options;
  }
}

describe('ExportDialogComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let http: HttpTestingController;
  const dialog = () => document.querySelector<HTMLElement>('app-export-dialog .export-modal');
  const rows = () =>
    Array.from(document.querySelectorAll<HTMLElement>('app-export-dialog .export-row'));
  const row = (label: string) =>
    rows().find((r) => r.querySelector('.export-name')!.textContent!.trim() === label)!;
  const button = (label: string, action: 'Copy' | 'Download') =>
    row(label).querySelector<HTMLButtonElement>(`button[aria-label^="${action} "]`);
  const status = () => document.querySelector('app-export-dialog .export-status') as HTMLElement;
  /** The promise of every copy() and download() the buttons started, until settled. */
  let runs: Promise<void>[] = [];
  /**
   * Waits for the actions themselves (request, blob read, clipboard write), not a count of
   * timer ticks: a blob read is real I/O, and CI's Linux runner took longer than five ticks.
   */
  const settle = async () => {
    await Promise.all(runs.splice(0));
    fixture.detectChanges();
  };

  function open(maybe = 0) {
    host.maybe = maybe;
    const trigger = fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement;
    trigger.focus();
    trigger.click();
    fixture.detectChanges();
    const dialog = fixture.debugElement.query(
      (d) => d.componentInstance instanceof ExportDialogComponent,
    ).componentInstance as ExportDialogComponent;
    for (const action of ['copy', 'download'] as const) {
      const run = dialog[action].bind(dialog);
      spyOn(dialog, action).and.callFake((option) => {
        const done = run(option);
        runs.push(done);
        return done;
      });
    }
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideMockStore()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => {
    runs = [];
    http.verify();
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });

  it('is a modal dialog labelled "Export deck" listing the five formats in order', () => {
    open();

    const p = dialog()!;
    expect(p.getAttribute('role')).toBe('dialog');
    expect(p.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(p.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe(
      'Export deck',
    );
    expect(document.getElementById(p.getAttribute('aria-describedby')!)!.textContent!.trim()).toBe(
      'Copy a list to paste into another app, or download it as a file.',
    );
    // Nothing has happened yet: no message and no warning.
    expect(status().textContent!.trim()).toBe('');
    expect(status().classList).not.toContain('is-error');
    expect(status().querySelector('.bi-exclamation-triangle')).toBeNull();
    expect(rows().map((r) => r.querySelector('.export-name')!.textContent!.trim())).toEqual([
      'Plain text',
      'MTG Arena',
      'Moxfield text',
      'MTGO (.dek)',
      'CSV',
    ]);
  });

  it('offers Copy for the pasted lists and only Download for the file formats', () => {
    open();

    expect(['Plain text', 'MTG Arena', 'Moxfield text'].map((l) => !!button(l, 'Copy'))).toEqual([
      true,
      true,
      true,
    ]);
    expect(['MTGO (.dek)', 'CSV'].map((l) => !!button(l, 'Copy'))).toEqual([false, false]);
    expect(rows().every((r) => !!r.querySelector('button[aria-label^="Download "]'))).toBeTrue();
  });

  it('downloads the format under the name the server gives and says so', async () => {
    open();
    const saveds: HTMLAnchorElement[] = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      saveds.push(this);
    });

    button('MTGO (.dek)', 'Download')!.click();
    const request = http.expectOne((r) => r.url === '/api/decks/deck-1/export');
    expect(request.request.params.get('format')).toBe('mtgo');
    request.flush(new Blob(['<Deck />']), {
      headers: new HttpHeaders({
        'Content-Disposition': "attachment; filename=Mono-Red.dek; filename*=UTF-8''Mono-Red.dek",
      }),
    });
    await settle();

    expect(saveds[0].download).toBe('Mono-Red.dek');
    expect(status().textContent!.trim()).toBe('Mono-Red.dek downloaded.');
    expect(status().classList).not.toContain('is-error');
  });

  it("asks for each row's own format and, with no name from the server, uses that format's file", async () => {
    open();
    const saveds: HTMLAnchorElement[] = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      saveds.push(this);
    });
    const expected: [string, string, string][] = [
      ['Plain text', 'text', 'deck.txt'],
      ['MTG Arena', 'arena', 'deck-arena.txt'],
      ['Moxfield text', 'moxfield', 'deck-moxfield.txt'],
      ['MTGO (.dek)', 'mtgo', 'deck.dek'],
      ['CSV', 'csv', 'deck.csv'],
    ];

    for (const [label, format] of expected) {
      button(label, 'Download')!.click();
      const request = http.expectOne((r) => r.url === '/api/decks/deck-1/export');
      expect(request.request.params.get('format')).withContext(label).toBe(format);
      request.flush(new Blob(['x']));
      await settle();
    }

    expect(saveds.map((a) => a.download)).toEqual(expected.map(([, , file]) => file));
  });

  it('says in words what each format is for, as the deck dialog on master did', () => {
    open();

    // Copied from master's deck-export-dialog, which this dialog replaces unchanged on screen.
    expect(
      rows().map((r) => [
        r.querySelector('.export-name')!.textContent!.trim(),
        r.querySelector('.export-desc')!.textContent!.trim(),
      ]),
    ).toEqual([
      ['Plain text', 'Card counts under Commander, Deck, Sideboard and Maybeboard.'],
      ['MTG Arena', "Paste into Arena's Import. Keeps the deck's name."],
      ['Moxfield text', 'Each printing by set and number, with foil and etched marks.'],
      ['MTGO (.dek)', 'A deck file for Magic Online. The commander goes in the sideboard.'],
      ['CSV', 'One row per card and finish, with its board, for a spreadsheet.'],
    ]);
  });

  it('saves an empty file and copies nothing when the server sends no body', async () => {
    open();
    spyOn(HTMLAnchorElement.prototype, 'click');
    const blobs: Blob[] = [];
    spyOn(URL, 'createObjectURL').and.callFake((blob: Blob | MediaSource) => {
      blobs.push(blob as Blob);
      return 'blob:empty';
    });
    let written: ClipboardItem[] = [];
    spyOn(navigator.clipboard, 'write').and.callFake((items: ClipboardItem[]) => {
      written = items;
      return Promise.resolve();
    });

    button('CSV', 'Download')!.click();
    http.expectOne((r) => r.url === '/api/decks/deck-1/export').flush(null);
    await settle();
    expect(blobs[0].size).toBe(0);
    expect(status().textContent!.trim()).toBe('deck.csv downloaded.');

    button('Plain text', 'Copy')!.click();
    http.expectOne((r) => r.url === '/api/decks/deck-1/export').flush(null);
    await settle();
    expect(await (await written[0].getType('text/plain')).text()).toBe('');
    expect(status().textContent!.trim()).toBe('Plain text list copied.');
  });

  it('copies the Arena list text to the clipboard and announces it', async () => {
    open();
    let written: ClipboardItem[] = [];
    spyOn(navigator.clipboard, 'write').and.callFake((items: ClipboardItem[]) => {
      written = items;
      return Promise.resolve();
    });

    button('MTG Arena', 'Copy')!.click();
    const request = http.expectOne((r) => r.url === '/api/decks/deck-1/export');
    expect(request.request.params.get('format')).toBe('arena');
    request.flush(new Blob(['About\nName Mono Red\n\nDeck\n4 Shock\n']));
    await settle();

    expect(await (await written[0].getType('text/plain')).text()).toBe(
      'About\nName Mono Red\n\nDeck\n4 Shock\n',
    );
    expect(status().textContent!.trim()).toBe('MTG Arena list copied.');
    expect(status().classList).not.toContain('is-error');
    // The rows scroll on a phone; the result must not scroll away with them.
    expect(status().closest('.export-body')).toBeNull();
    expect(status().parentElement!.classList).toContain('export-modal');
  });

  it('announces the copy only once a slow read of the list has finished', async () => {
    open();
    spyOn(navigator.clipboard, 'write').and.returnValue(Promise.resolve());
    // Slower than any fixed count of timer ticks, as the blob read was on CI's Linux runner.
    const read = Blob.prototype.text;
    spyOn(Blob.prototype, 'text').and.callFake(function (this: Blob) {
      return new Promise<string>((resolve) => setTimeout(() => resolve(read.call(this)), 50));
    });

    button('MTG Arena', 'Copy')!.click();
    http.expectOne((r) => r.url === '/api/decks/deck-1/export').flush(new Blob(['4 Shock\n']));
    fixture.detectChanges();
    expect(status().textContent!.trim()).toBe('');

    await settle();
    expect(status().textContent!.trim()).toBe('MTG Arena list copied.');
  });

  it('says the copy failed, with a warning icon, and lets the person try again', async () => {
    open();
    spyOn(navigator.clipboard, 'write').and.callFake(async (items: ClipboardItem[]) => {
      await items[0].getType('text/plain');
    });

    button('Plain text', 'Copy')!.click();
    http
      .expectOne((r) => r.url === '/api/decks/deck-1/export')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle();

    expect(status().textContent!.trim()).toBe('Copy failed. Use Download instead.');
    expect(status().classList).toContain('is-error');
    expect(status().querySelector('.bi-exclamation-triangle')).not.toBeNull();
    expect(button('Plain text', 'Copy')!.getAttribute('aria-disabled')).toBe('false');
  });

  it('says the download failed when the request does', async () => {
    open();

    button('CSV', 'Download')!.click();
    http.expectOne((r) => r.url === '/api/decks/deck-1/export').error(new ProgressEvent('error'));
    await settle();

    expect(status().textContent!.trim()).toBe('Cannot reach the server');
    expect(status().classList).toContain('is-error');
  });

  it('says to try again when the server fails a download without a reason', async () => {
    open();

    button('CSV', 'Download')!.click();
    http
      .expectOne((r) => r.url === '/api/decks/deck-1/export')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle();

    expect(status().textContent!.trim()).toBe('Download failed. Please try again.');
  });

  it('clears the last failure while the next request runs, and names a running copy', async () => {
    open();
    button('CSV', 'Download')!.click();
    http.expectOne((r) => r.url === '/api/decks/deck-1/export').error(new ProgressEvent('error'));
    await settle();
    spyOn(navigator.clipboard, 'write').and.returnValue(Promise.resolve());

    button('MTG Arena', 'Copy')!.click();
    fixture.detectChanges();

    expect(status().textContent!.trim()).toBe('');
    expect(status().classList).not.toContain('is-error');
    expect(button('MTG Arena', 'Copy')!.textContent!.trim()).toBe('Copying…');
    http.expectOne((r) => r.url === '/api/decks/deck-1/export').flush(new Blob(['x']));
    await settle();
  });

  it('runs one request at a time and shows which one is running', async () => {
    open();
    spyOn(HTMLAnchorElement.prototype, 'click');

    button('Plain text', 'Download')!.click();
    fixture.detectChanges();
    expect(button('Plain text', 'Download')!.textContent!.trim()).toBe('Saving…');
    expect(
      Array.from(
        document.querySelectorAll<HTMLButtonElement>('app-export-dialog .export-btn'),
      ).every((b) => b.getAttribute('aria-disabled') === 'true'),
    ).toBeTrue();
    // A second tap while the first is in flight, on any button, sends nothing.
    button('MTG Arena', 'Copy')!.click();
    button('Plain text', 'Download')!.click();

    http.expectOne((r) => r.url === '/api/decks/deck-1/export').flush(new Blob(['']));
    await settle();
    expect(button('Plain text', 'Download')!.textContent!.trim()).toBe('Download');
    expect(button('Plain text', 'Download')!.getAttribute('aria-disabled')).toBe('false');
  });

  // MtgEngine#419: the result line had a 42.5 px bordered strip reserved before any download.
  it('draws no status band until there is a result to show', async () => {
    open();
    spyOn(HTMLAnchorElement.prototype, 'click');
    expect(status().getBoundingClientRect().height).toBe(0);
    expect(getComputedStyle(status()).borderTopWidth).toBe('0px');

    button('CSV', 'Download')!.click();
    http.expectOne((r) => r.url === '/api/decks/deck-1/export').flush(new Blob(['x']));
    await settle();

    expect(status().textContent!.trim()).toBe('deck.csv downloaded.');
    expect(status().getBoundingClientRect().height).toBeGreaterThan(20);
    expect(getComputedStyle(status()).borderTopWidth).toBe('1px');
  });

  it('keeps the pressed button in view when the result line takes room from the list', async () => {
    open();
    spyOn(HTMLAnchorElement.prototype, 'click');
    // A short panel, so the list scrolls; the pressed button sits exactly at the foot of the view.
    dialog()!.style.maxHeight = '220px';
    const body = dialog()!.querySelector<HTMLElement>('.export-body')!;
    const pressed = rows()
      .at(-2)!
      .querySelector<HTMLButtonElement>('button[aria-label^="Download "]')!;
    body.scrollTop += pressed.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom;
    pressed.focus();

    pressed.click();
    http.expectOne((r) => r.url === '/api/decks/deck-1/export').flush(new Blob(['x']));
    await settle();

    const view = body.getBoundingClientRect();
    const box = pressed.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(view.top - 0.5);
    // Scrolled only as far as it needs: the button is back at the foot, not moved to the top.
    expect(view.bottom - box.bottom).toBeLessThan(1);
    expect(view.bottom - box.bottom).toBeGreaterThan(-1);
  });

  it('leaves the page alone when focus has moved out of the dialog by the time it finishes', async () => {
    open();
    spyOn(HTMLAnchorElement.prototype, 'click');
    const scrolled = spyOn(HTMLElement.prototype, 'scrollIntoView');
    button('CSV', 'Download')!.click();
    (fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement).focus();

    http.expectOne((r) => r.url === '/api/decks/deck-1/export').flush(new Blob(['x']));
    await settle();

    expect(status().textContent!.trim()).toBe('deck.csv downloaded.');
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('finishes quietly when the dialog was closed while its download ran', async () => {
    open();
    spyOn(HTMLAnchorElement.prototype, 'click');
    button('CSV', 'Download')!.click();
    const request = http.expectOne((r) => r.url === '/api/decks/deck-1/export');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(dialog()).toBeNull();

    request.flush(new Blob(['x']));
    await expectAsync(Promise.all(runs.splice(0))).toBeResolved();
  });

  it('keeps focus on the pressed button while it runs and after it finishes', async () => {
    open();
    spyOn(HTMLAnchorElement.prototype, 'click');
    const pressed = button('CSV', 'Download')!;
    pressed.focus();

    pressed.click();
    fixture.detectChanges();
    // A focused control that turns :disabled loses focus to <body> under HTML's focus fixup
    // rule (Firefox and Safari apply it; Chrome keeps activeElement but stops its key events).
    expect(pressed.matches(':disabled')).toBeFalse();
    await new Promise((frame) => requestAnimationFrame(frame));
    expect(document.activeElement).toBe(pressed);
    expect(pressed.getAttribute('aria-disabled')).toBe('true');

    http.expectOne((r) => r.url === '/api/decks/deck-1/export').flush(new Blob(['x']));
    await settle();
    expect(status().textContent!.trim()).toBe('deck.csv downloaded.');
    expect(document.activeElement).toBe(pressed);
  });

  it('notes the left-out maybeboard on the formats that have none, and only there', () => {
    open(3);

    const noted = rows()
      .filter((r) => r.querySelector('.export-note'))
      .map((r) => r.querySelector('.export-name')!.textContent!.trim());
    expect(noted).toEqual(['MTG Arena', 'MTGO (.dek)']);
    expect(
      row('MTG Arena').querySelector('.export-note')!.textContent!.replace(/\s+/g, ' ').trim(),
    ).toBe('Leaves out the maybeboard (3 cards).');
  });

  it('says "card" for a single maybeboard copy and notes nothing without one', () => {
    open(1);
    expect(
      row('MTGO (.dek)').querySelector('.export-note')!.textContent!.replace(/\s+/g, ' ').trim(),
    ).toBe('Leaves out the maybeboard (1 card).');
    host.open = false;
    fixture.detectChanges();

    open(0);
    expect(document.querySelectorAll('app-export-dialog .export-note').length).toBe(0);
  });

  it('shows and announces no notice on the deck dialog, which binds none', () => {
    open(3);

    const notice = document.querySelector('app-export-dialog .export-notice') as HTMLElement;
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.textContent!.trim()).toBe('');
  });

  it('closes on Escape, the close button and the backdrop, returning focus to Export', () => {
    open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(host.closed).toBe(1);
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.trigger'));

    open();
    (document.querySelector('app-export-dialog .modal-close-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.closed).toBe(2);

    open();
    (document.querySelector('app-export-dialog .export-overlay') as HTMLElement).click();
    fixture.detectChanges();
    expect(host.closed).toBe(3);
  });

  it('does not close when the panel itself is clicked', () => {
    open();
    dialog()!.click();
    fixture.detectChanges();
    expect(host.closed).toBe(0);
  });
});
