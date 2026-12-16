import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CardLanguage, CardLanguagesService, LanguageOptionsPipe } from './card-languages.service';

describe('CardLanguagesService', () => {
  let service: CardLanguagesService;
  let http: HttpTestingController;
  const list: CardLanguage[] = [
    { code: 'en', name: 'English' },
    { code: 'ja', name: 'Japanese' },
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CardLanguagesService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('fetches the API list once and hands every later caller the same answer', () => {
    const seen: CardLanguage[][] = [];
    service.languages().subscribe((l) => seen.push(l));
    http.expectOne('/api/collections/languages').flush(list);
    service.languages().subscribe((l) => seen.push(l));
    http.expectNone('/api/collections/languages');
    expect(seen).toEqual([list, list]);
  });

  it('asks again after a failed fetch instead of keeping the failure', () => {
    let failed = false;
    service.languages().subscribe({ error: () => (failed = true) });
    http
      .expectOne('/api/collections/languages')
      .flush('down', { status: 503, statusText: 'Unavailable' });
    expect(failed).toBeTrue();
    const got: CardLanguage[][] = [];
    service.languages().subscribe((l) => got.push(l));
    http.expectOne('/api/collections/languages').flush(list);
    expect(got).toEqual([list]);
  });
});

describe('languageOptions pipe', () => {
  const pipe = new LanguageOptionsPipe();
  const list: CardLanguage[] = [
    { code: 'en', name: 'English' },
    { code: 'tlh', name: 'Klingon' },
  ];

  it('labels each code with its name, in the API order', () => {
    expect(pipe.transform(list, 'en')).toEqual([
      { value: 'en', label: 'English' },
      { value: 'tlh', label: 'Klingon' },
    ]);
  });

  it('keeps a stored value the list does not know, first and as its code', () => {
    expect(pipe.transform(list, 'xx')).toEqual([
      { value: 'xx', label: 'xx' },
      { value: 'en', label: 'English' },
      { value: 'tlh', label: 'Klingon' },
    ]);
  });

  it('offers only the stored value while the list has not arrived', () => {
    expect(pipe.transform(null, 'ja')).toEqual([{ value: 'ja', label: 'ja' }]);
    expect(pipe.transform(null, '')).toEqual([{ value: '', label: '' }]);
  });

  it('keeps a filter clearable when the list is unavailable or lacks the selected code', () => {
    const any = { value: '', label: 'Any language' };
    expect(pipe.transform(null, '', any.label)).toEqual([any]);
    expect(pipe.transform(null, 'ja', any.label)).toEqual([any, { value: 'ja', label: 'ja' }]);
    expect(pipe.transform(list, 'xx', any.label)).toEqual([any, ...pipe.transform(list, 'xx')]);
  });
});
