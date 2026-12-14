import { Subject, of } from 'rxjs';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CommanderListComponent } from './commander-list.component';
import { CommandersApiService } from '../../services/commanders-api.service';
import { CommanderSummary } from '../../models/commander.models';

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

  it('marks the pressed period preset and only that one', () => {
    const periods = qa('.clf-date-btn');
    click(periods[2]);
    expect(periods.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'true',
      'false',
      'false',
    ]);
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
    click(qa('.clf-date-btn')[1]);
    expect(q('.clf-menu-btn').classList).toContain('has-filters');
  });

  it('the pill does not flag a search, which stays visible beside it', () => {
    fixture.componentInstance.onSearchChanged('kenrith');
    fixture.detectChanges();
    expect(q('.clf-menu-btn').classList).not.toContain('has-filters');
  });
});
