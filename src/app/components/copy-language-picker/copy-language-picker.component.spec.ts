import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CopyLanguagePickerComponent } from './copy-language-picker.component';
describe('Card language picker', () => {
  it('shows zero copy counts, emits a new context and preserves unfamiliar stored language codes', async () => {
    TestBed.configureTestingModule({
      imports: [CopyLanguagePickerComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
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
    const options = Array.from(f.nativeElement.querySelectorAll('option')) as HTMLOptionElement[];
    expect(options.map((o) => [o.value, o.textContent?.trim()])).toEqual([
      ['en', 'English'],
      ['ja', 'Japanese'],
      ['tlh', 'Klingon'],
    ]);
    const changed = spyOn(f.componentInstance.valueChange, 'emit');
    const select = f.nativeElement.querySelector('select') as HTMLSelectElement;
    select.value = 'ja';
    select.dispatchEvent(new Event('change'));
    expect(changed).toHaveBeenCalledWith('ja');
    f.componentRef.setInput('value', 'custom');
    f.detectChanges();
    expect(f.nativeElement.querySelector('option[value=custom]')).not.toBeNull();
    f.destroy();
  });

  it('still offers the current language when the list cannot load', () => {
    TestBed.configureTestingModule({
      imports: [CopyLanguagePickerComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const f = TestBed.createComponent(CopyLanguagePickerComponent);
    f.componentRef.setInput('value', 'ja');
    f.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/collections/languages')
      .flush('down', { status: 503, statusText: 'Unavailable' });
    f.detectChanges();
    const options = Array.from(f.nativeElement.querySelectorAll('option')) as HTMLOptionElement[];
    expect(options.map((o) => o.value)).toEqual(['ja']);
    f.destroy();
  });
});
