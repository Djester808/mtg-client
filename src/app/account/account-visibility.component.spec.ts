import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AccountVisibilityComponent } from './account-visibility.component';

const DECKS = '/api/account/deck-privacy';
const COLLECTION = '/api/profile/me/collection-visibility';

describe('What others can see (MtgEngine#1200)', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<AccountVisibilityComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AccountVisibilityComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AccountVisibilityComponent);
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  const q = <E extends HTMLElement = HTMLElement>(selector: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<E>(selector)!;
  const text = () => (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
  const checked = (id: string) => q(`#${id}`).getAttribute('aria-checked');
  const press = (id: string) => {
    q<HTMLButtonElement>(`#${id}`).click();
    fixture.detectChanges();
  };
  function load(hideProfileDecks = false, shared = false) {
    http.expectOne(DECKS).flush({ hideProfileDecks });
    http.expectOne(COLLECTION).flush({ public: shared });
    fixture.detectChanges();
  }

  it('shows no switch until the server has said', () => {
    expect(q('[role=switch]')).toBeNull();
    expect(text()).toContain('Loading privacy settings…');
    expect(text()).toContain('Loading your sharing setting…');
    load();
    expect(text()).not.toContain('Loading');
  });

  it('has on mean shown, which is the opposite of the API’s hide value', () => {
    load(true, true);
    expect(checked('deck-privacy')).toBe('false');
    expect(checked('collection-summary')).toBe('true');
    expect(q('#deck-privacy').getAttribute('role')).toBe('switch');
    press('deck-privacy');
    const save = http.expectOne(DECKS);
    expect(save.request.body).toEqual({ hideProfileDecks: false });
    save.flush({ hideProfileDecks: false });
    fixture.detectChanges();
    expect(checked('deck-privacy')).toBe('true');
  });

  it('moves at once, takes one press at a time, and goes back with the reason', () => {
    load();
    press('collection-summary');
    expect(checked('collection-summary')).toBe('true');
    press('collection-summary');
    const save = http.expectOne(COLLECTION);
    expect(save.request.body).toEqual({ public: true });
    save.flush({ detail: 'Not now.' }, { status: 400, statusText: 'Bad' });
    fixture.detectChanges();
    expect(checked('collection-summary')).toBe('false');
    expect(text()).toContain('Not now.');
    press('collection-summary');
    expect(text()).not.toContain('Not now.');
    http.expectOne(COLLECTION).flush(null);
    fixture.detectChanges();
    expect(checked('collection-summary')).toBe('true');
  });

  it('says which setting did not load and reads it again', () => {
    http.expectOne(DECKS).flush({}, { status: 500, statusText: 'Down' });
    http.expectOne(COLLECTION).flush({}, { status: 500, statusText: 'Down' });
    fixture.detectChanges();
    expect(text()).toContain("Privacy settings didn't load");
    expect(text()).toContain("Your sharing setting didn't load");
    fixture.componentInstance.decks.load();
    fixture.componentInstance.collection.load();
    load(false, false);
    expect(text()).not.toContain("didn't load");
    expect(checked('deck-privacy')).toBe('true');
  });

  it('links to what is shared', () => {
    load();
    expect(q('a').getAttribute('href')).toBe('/account/sharing');
  });
});
