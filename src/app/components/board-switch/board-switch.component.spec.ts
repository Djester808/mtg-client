import { ComponentFixture, TestBed } from '@angular/core/testing';
import { checkedAt, pressKey, radioGroup, radioStates, radios } from '../../testing/radio-group';
import { BoardKey, BoardSwitchComponent } from './board-switch.component';

describe('BoardSwitchComponent', () => {
  let fixture: ComponentFixture<BoardSwitchComponent>;
  let el: HTMLElement;

  async function render(
    inputs: {
      boards?: BoardKey[];
      counts?: Record<BoardKey, number>;
      active?: BoardKey;
      bumped?: BoardKey | null;
    } = {},
  ): Promise<void> {
    await TestBed.configureTestingModule({ imports: [BoardSwitchComponent] }).compileComponents();
    fixture = TestBed.createComponent(BoardSwitchComponent);
    fixture.componentRef.setInput('boards', inputs.boards ?? ['main', 'side', 'maybe']);
    fixture.componentRef.setInput('counts', inputs.counts ?? { main: 60, side: 15, maybe: 4 });
    fixture.componentRef.setInput('active', inputs.active ?? 'main');
    if (inputs.bumped !== undefined) fixture.componentRef.setInput('bumped', inputs.bumped);
    fixture.detectChanges();
    el = fixture.nativeElement;
  }

  const options = () => Array.from(el.querySelectorAll<HTMLButtonElement>('button.board-tab'));
  const names = () => options().map((b) => b.textContent!.replace(/\s+/g, ' ').trim());
  const group = () => radioGroup(el, 'Board');

  afterEach(() => {
    el?.remove();
    TestBed.resetTestingModule();
  });

  it('names each board with its count, in board order, inside a radio group named Board', async () => {
    await render({ boards: ['maybe', 'side', 'main'] });
    expect(radios(group())).toEqual(options());
    expect(names()).toEqual(['Mainboard (60)', 'Sideboard (15)', 'Maybeboard (4)']);
    expect(options().map((b) => b.title)).toEqual([
      'View main deck cards',
      'View sideboard cards',
      'View maybeboard cards',
    ]);
  });

  it('always offers the main board, and no board it was not given', async () => {
    await render({ boards: ['maybe'], counts: { main: 0, side: 3, maybe: 2 } });
    expect(names()).toEqual(['Mainboard (0)', 'Maybeboard (2)']);
    expect(group().style.getPropertyValue('--seg-count')).toBe('2');
  });

  it('checks the board on show, and only it is a Tab stop', async () => {
    await render({ active: 'side' });
    expect(radioStates(group())).toEqual(checkedAt(1, 3));
  });

  it('moves to the next board with the arrow keys, wrapping from the last to the first', async () => {
    await render({ active: 'maybe' });
    document.body.appendChild(el);
    const picked: BoardKey[] = [];
    fixture.componentInstance.activeChange.subscribe((b) => picked.push(b));
    options()[2].focus();
    expect(pressKey('ArrowRight').defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(options()[0]);
    pressKey('ArrowUp');
    expect(picked).toEqual(['main', 'maybe']);
  });

  it('puts the thumb at the board on show’s place among the boards offered', async () => {
    // Sideboard is not offered, so Maybeboard is the second option, not the third.
    await render({ boards: ['main', 'maybe'], active: 'maybe' });
    expect(group().style.getPropertyValue('--seg-index')).toBe('1');

    fixture.componentRef.setInput('active', 'main');
    fixture.detectChanges();
    expect(group().style.getPropertyValue('--seg-index')).toBe('0');
  });

  it('reports the board picked', async () => {
    await render();
    const picked: BoardKey[] = [];
    fixture.componentInstance.activeChange.subscribe((b) => picked.push(b));
    options()[2].click();
    options()[0].click();
    expect(picked).toEqual(['maybe', 'main']);
  });

  it('plays the landing bump on the board that received a card, and on no other', async () => {
    await render({ bumped: 'side' });
    expect(options().map((b) => b.classList.contains('is-bumped'))).toEqual([false, true, false]);

    fixture.componentRef.setInput('bumped', null);
    fixture.detectChanges();
    expect(options().some((b) => b.classList.contains('is-bumped'))).toBeFalse();
  });
});
