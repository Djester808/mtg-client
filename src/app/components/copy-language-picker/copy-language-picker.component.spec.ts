import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CopyLanguagePickerComponent } from './copy-language-picker.component';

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

  it('shows zero copy counts, emits a new context and preserves unfamiliar stored language codes', async () => {
    const f = TestBed.createComponent(CopyLanguagePickerComponent);
    f.componentRef.setInput('normalCount', 0);
    f.componentRef.setInput('foilCount', 2);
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
    expect(f.nativeElement.textContent).toContain('0 normal');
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
