import { Subject, of } from 'rxjs';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CommanderListComponent } from './commander-list.component';
import { CommandersApiService } from '../../services/commanders-api.service';
import { CommanderSummary } from '../../models/commander.models';
import { checkedAt, pressKey, radioGroup, radioStates, radios } from '../../testing/radio-group';

describe('CommanderListComponent request ordering', () => {
  it('cancels an old search when another starts', () => {
    const first = new Subject<any[]>(),
      second = new Subject<any[]>();
    const api = { searchCommanders: jasmine.createSpy().and.returnValues(first, second) };
    const page = new CommanderListComponent(api as any, { markForCheck: () => undefined } as any);
    page.onSearchChanged('old');
    page.onSearchChanged('new');
    second.next([{ oracleId: 'new' }]);
    first.next([{ oracleId: 'old' }]);
    expect(page.commanders[0].oracleId).toBe('new');
    page.ngOnDestroy();
    expect(second.observed).toBeFalse();
  });
});

describe('CommanderListComponent filter bar', () => {
  const commander = (oracleId: string, colorIdentity: string[]): CommanderSummary => ({
    oracleId,
    name: oracleId,
    imageUri: null,
    imageUriArtCrop: null,
    colorIdentity,
    manaCost: null,
    deckCount: 1,
    rank: 1,
  });

  let fixture: ComponentFixture<CommanderListComponent>;
  let el: HTMLElement;

  const q = (sel: string) => el.querySelector(sel) as HTMLElement;
  const qa = (sel: string) => Array.from(el.querySelectorAll(sel)) as HTMLElement[];
  const click = (target: HTMLElement) => {
    target.click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    const ranked = [commander('mono-red', ['R']), commander('boros', ['R', 'W'])];
    TestBed.configureTestingModule({
      imports: [CommanderListComponent],
      providers: [
        provideRouter([]),
        {
          provide: CommandersApiService,
          useValue: {
            getTopCommanders: () => of(ranked),
            searchCommanders: () => of(ranked),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(CommanderListComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  it('offers the shared colour vocabulary without Multicolor, each toggle named and unpressed', () => {
    const toggles = qa('.clf-color-btn');
    expect(toggles.map((b) => b.getAttribute('aria-label'))).toEqual([
      'White',
      'Blue',
      'Black',
      'Red',
      'Green',
      'Colorless',
    ]);
    expect(toggles.map((b) => b.getAttribute('aria-pressed'))).toEqual(Array(6).fill('false'));
    expect(toggles[0].querySelector('.ms')!.classList).toContain('ms-w');
  });

  it('pressing a colour marks it pressed and narrows the grid to that identity', () => {
    const red = qa('.clf-color-btn')[3];
    click(red);
    expect(red.getAttribute('aria-pressed')).toBe('true');
    expect(red.classList).toContain('is-active');
    expect(qa('.commander-name').map((n) => n.textContent!.trim())).toEqual(['mono-red']);
  });

  // MtgEngine#588: the period is one of N, so a radio group with one Tab stop.
  it('checks the period chosen and only that one, and only it is a Tab stop', () => {
    const period = radioGroup(el, 'Period');
    expect(radioStates(period)).toEqual(checkedAt(0, 5));
    click(radios(period)[2]);
    expect(radioStates(period)).toEqual(checkedAt(2, 5));
  });

  it('reloads the ranking for a new period, not for the one already chosen', () => {
    const load = spyOn(TestBed.inject(CommandersApiService), 'getTopCommanders').and.callThrough();
    const period = radioGroup(el, 'Period');
    click(radios(period)[0]);
    expect(load).not.toHaveBeenCalled();
    click(radios(period)[1]);
    expect(load.calls.allArgs()).toEqual([[200, 3]]);
  });

  it('chooses a period with the arrow keys, wrapping from All to the last', () => {
    const period = radioGroup(el, 'Period');
    radios(period)[0].focus();
    pressKey('ArrowLeft');
    fixture.detectChanges();
    expect(fixture.componentInstance.dateMonths).toBe(24);
    expect(document.activeElement).toBe(radios(period)[4]);
    pressKey('ArrowDown');
    fixture.detectChanges();
    expect(fixture.componentInstance.dateMonths).toBe(0);
  });

  it('the Filters pill opens and closes the collapsible panel it controls', () => {
    const pill = q('.clf-menu-btn');
    const panel = q('.clf-collapse');
    expect(pill.getAttribute('aria-controls')).toBe(panel.id);
    expect(pill.getAttribute('aria-expanded')).toBe('false');
    expect(panel.classList).not.toContain('is-open');

    click(pill);
    expect(pill.getAttribute('aria-expanded')).toBe('true');
    expect(pill.classList).toContain('is-open');
    expect(panel.classList).toContain('is-open');

    click(pill);
    expect(pill.getAttribute('aria-expanded')).toBe('false');
    expect(panel.classList).not.toContain('is-open');
  });

  it('the pill flags a colour filter hidden behind it', () => {
    expect(q('.clf-menu-btn').classList).not.toContain('has-filters');
    click(qa('.clf-color-btn')[0]);
    expect(q('.clf-menu-btn').classList).toContain('has-filters');
  });

  it('the pill flags a period filter hidden behind it', () => {
    click(qa('.clf-date-group button')[1]);
    expect(q('.clf-date-group').style.getPropertyValue('--seg-index')).toBe('1');
    expect(q('.clf-date-group').style.getPropertyValue('--seg-count')).toBe('5');
    expect(q('.clf-menu-btn').classList).toContain('has-filters');
  });

  it('the pill does not flag a search, which stays visible beside it', () => {
    fixture.componentInstance.onSearchChanged('kenrith');
    fixture.detectChanges();
    expect(q('.clf-menu-btn').classList).not.toContain('has-filters');
  });
});

// MtgEngine#588: choosing a period reloads the list. The filter bar stays through the reload,
// so focus stays on the period just chosen, and stays when that period has no commanders, so
// the reader can choose another.
describe('CommanderListComponent filter bar while a period loads', () => {
  it('keeps the period group and its focus through the reload and an empty answer', () => {
    const answers = new Map<number, Subject<CommanderSummary[]>>();
    const api = {
      getTopCommanders: (_: number, months: number) => {
        const answer = new Subject<CommanderSummary[]>();
        answers.set(months, answer);
        return answer;
      },
      searchCommanders: () => of([]),
    };
    TestBed.configureTestingModule({
      imports: [CommanderListComponent],
      providers: [provideRouter([]), { provide: CommandersApiService, useValue: api }],
    });
    const fixture = TestBed.createComponent(CommanderListComponent);
    const el: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    expect(el.querySelector('[role="radiogroup"]')).toBeNull();
    const one = { oracleId: 'a', name: 'a', imageUri: null, imageUriArtCrop: null };
    answers
      .get(0)!
      .next([
        { ...one, colorIdentity: [], manaCost: null, deckCount: 1, rank: 1 } as CommanderSummary,
      ]);
    fixture.detectChanges();

    radios(radioGroup(el, 'Period'))[0].focus();
    pressKey('ArrowRight');
    fixture.detectChanges();
    expect(el.querySelector('.cl-loading')).not.toBeNull();
    expect(document.activeElement).toBe(radios(radioGroup(el, 'Period'))[1]);

    answers.get(3)!.next([]);
    fixture.detectChanges();
    expect(el.querySelector('.commander-grid')).toBeNull();
    expect(document.activeElement).toBe(radios(radioGroup(el, 'Period'))[1]);
    expect(radioStates(radioGroup(el, 'Period'))).toEqual(checkedAt(1, 5));
  });
});

// MtgEngine#630, #643: a search reloads the list. The field, its text and its focus stay through
// the reload, through an answer with no match, and through clearing that query again.
describe('CommanderListComponent search field while a search loads', () => {
  const kenrith = {
    oracleId: 'k',
    name: 'Kenrith',
    imageUri: null,
    imageUriArtCrop: null,
    colorIdentity: [],
    manaCost: null,
    deckCount: 1,
    rank: 1,
  } as CommanderSummary;
  let ranked: Subject<CommanderSummary[]>[];
  let searched: Subject<CommanderSummary[]>[];
  let fixture: ComponentFixture<CommanderListComponent>;
  let el: HTMLElement;

  const field = () => el.querySelector<HTMLInputElement>('.cl-filters .si-input');
  const empty = () => Array.from(el.querySelectorAll('.cl-empty'), (e) => e.textContent!.trim());
  const type = (text: string) => {
    // ngModel writes the field's first value in a microtask; let it land before typing over it.
    tick();
    const input = field()!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    tick(250);
    fixture.detectChanges();
  };

  beforeEach(() => {
    ranked = [];
    searched = [];
    const answer = (list: Subject<CommanderSummary[]>[]) => () => {
      const next = new Subject<CommanderSummary[]>();
      list.push(next);
      return next;
    };
    TestBed.configureTestingModule({
      imports: [CommanderListComponent],
      providers: [
        provideRouter([]),
        {
          provide: CommandersApiService,
          useValue: { getTopCommanders: answer(ranked), searchCommanders: answer(searched) },
        },
      ],
    });
    fixture = TestBed.createComponent(CommanderListComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  it('draws no filter bar, and says the hub is empty, when the unfiltered list is empty', () => {
    expect(el.querySelector('.cl-filters')).toBeNull();
    ranked[0].next([]);
    fixture.detectChanges();
    expect(el.querySelector('.cl-filters')).toBeNull();
    expect(empty().length).toBe(1);
    expect(empty()[0]).toContain('No commanders found yet');
  });

  it('keeps the field, its text and its focus while a search loads', fakeAsync(() => {
    ranked[0].next([kenrith]);
    fixture.detectChanges();
    const input = field()!;
    input.focus();
    type('ken');
    expect(el.querySelector('.cl-loading')).not.toBeNull();
    expect(field()).toBe(input);
    expect(document.activeElement).toBe(input);
    type('kenrith');
    expect(searched.length).toBe(2);
    expect(field()).toBe(input);
    expect(input.value).toBe('kenrith');
    expect(document.activeElement).toBe(input);
  }));

  it('keeps the field and its clear button when a search matches nothing, and says so', fakeAsync(() => {
    ranked[0].next([kenrith]);
    fixture.detectChanges();
    const input = field()!;
    input.focus();
    type('zzzz');
    searched[0].next([]);
    fixture.detectChanges();
    expect(field()).toBe(input);
    expect(input.value).toBe('zzzz');
    expect(el.querySelector('.cl-filters app-search-clear button')).not.toBeNull();
    expect(empty()).toEqual(['No commanders match your filters.']);
  }));

  it('keeps the field focused while clearing a query that matched nothing reloads', fakeAsync(() => {
    ranked[0].next([kenrith]);
    fixture.detectChanges();
    const input = field()!;
    input.focus();
    type('zzzz');
    searched[0].next([]);
    fixture.detectChanges();
    type('');
    expect(ranked.length).toBe(2);
    expect(el.querySelector('.cl-loading')).not.toBeNull();
    expect(field()).toBe(input);
    expect(document.activeElement).toBe(input);
    ranked[1].next([kenrith]);
    fixture.detectChanges();
    expect(field()).toBe(input);
    expect(el.querySelectorAll('.commander-card').length).toBe(1);
  }));
});
