import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CopyLanguagePickerComponent } from './copy-language-picker.component';
import { styledFrame } from '../../testing/styled-frame';

/** WCAG contrast ratio of two computed `rgb()` colours. */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = c
      .match(/\d+/g)!
      .slice(0, 3)
      .map((v) => {
        const x = Number(v) / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe('Card language picker', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [CopyLanguagePickerComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }),
  );

  /** The shared select lifts its open menu to <body>. */
  function menuOptions(): HTMLElement[] {
    return Array.from(document.querySelectorAll('.asm-menu [role=option]'));
  }

  function trigger(f: { nativeElement: HTMLElement }): HTMLButtonElement {
    return f.nativeElement.querySelector('app-select-menu .asm-btn')!;
  }

  it('emits a new context and preserves unfamiliar stored language codes', async () => {
    const f = TestBed.createComponent(CopyLanguagePickerComponent);
    f.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/collections/languages')
      .flush([
        { code: 'en', name: 'English' },
        { code: 'ja', name: 'Japanese' },
        { code: 'tlh', name: 'Klingon' },
      ]);
    f.detectChanges();
    await f.whenStable();
    trigger(f).click();
    f.detectChanges();
    expect(menuOptions().map((o) => o.textContent?.trim())).toEqual([
      'English',
      'Japanese',
      'Klingon',
    ]);
    const changed = spyOn(f.componentInstance.valueChange, 'emit');
    menuOptions()[1].click();
    f.detectChanges();
    expect(changed).toHaveBeenCalledWith('ja');
    f.componentRef.setInput('value', 'custom');
    f.detectChanges();
    expect(trigger(f).textContent?.trim()).toBe('custom');
    f.destroy();
  });

  it('uses the shared select, not a native one', () => {
    const f = TestBed.createComponent(CopyLanguagePickerComponent);
    f.detectChanges();
    expect(f.nativeElement.querySelector('select')).toBeNull();
    expect(f.nativeElement.querySelector('app-select-menu')).not.toBeNull();
    f.destroy();
  });

  it('says what the language is for, visibly and to a screen reader', () => {
    const f = TestBed.createComponent(CopyLanguagePickerComponent);
    f.componentRef.setInput('value', 'ja');
    f.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/collections/languages')
      .flush([{ code: 'ja', name: 'Japanese' }]);
    f.detectChanges();
    expect(f.nativeElement.querySelector('.copy-language-label').textContent.trim()).toBe(
      'Add or remove copies in',
    );
    expect(trigger(f).getAttribute('aria-label')).toBe('Add or remove copies in: Japanese');
    f.destroy();
  });

  // MtgEngine#636: in the card modal it is the finish counter's first row, "Language".
  it('as a counter row, names itself by the caption it is given and draws no copy counts', () => {
    const f = TestBed.createComponent(CopyLanguagePickerComponent);
    f.componentRef.setInput('label', 'Language');
    f.componentRef.setInput('row', true);
    f.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/collections/languages')
      .flush([{ code: 'en', name: 'English' }]);
    f.detectChanges();
    const host: HTMLElement = f.nativeElement;
    expect(host.classList).toContain('is-row');
    // Not a row unless asked: the Add cards panel's picker keeps its own layout.
    expect(TestBed.createComponent(CopyLanguagePickerComponent).componentInstance.row).toBeFalse();
    expect(host.querySelector('.copy-language-label')!.textContent!.trim()).toBe('Language');
    expect(trigger(f).getAttribute('aria-label')).toBe('Language: English');
    expect(host.textContent).not.toContain('in this language');
    f.componentRef.setInput('row', false);
    f.detectChanges();
    expect(host.classList).not.toContain('is-row');
    f.destroy();
  });

  // The picker sits in the card modal header and the card search panel, outside any form root,
  // so the select itself has to carry the 3:1 form edge (WCAG 1.4.11), not inherit it.
  it('draws a 3:1 edge on its own, outside any form', async () => {
    const f = TestBed.createComponent(CopyLanguagePickerComponent);
    f.detectChanges();
    const frame = await styledFrame(375, 300);
    try {
      frame.doc.body.innerHTML = f.nativeElement.outerHTML;
      const s = frame.win.getComputedStyle(frame.doc.querySelector('.asm-btn')!);
      expect(contrast(s.borderTopColor, s.backgroundColor)).toBeGreaterThanOrEqual(3);
    } finally {
      frame.frame.remove();
      f.destroy();
    }
  });

  it('still offers the current language when the list cannot load', () => {
    const f = TestBed.createComponent(CopyLanguagePickerComponent);
    f.componentRef.setInput('value', 'ja');
    f.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/collections/languages')
      .flush('down', { status: 503, statusText: 'Unavailable' });
    f.detectChanges();
    trigger(f).click();
    f.detectChanges();
    expect(menuOptions().map((o) => o.textContent?.trim())).toEqual(['ja']);
    f.destroy();
  });
});
