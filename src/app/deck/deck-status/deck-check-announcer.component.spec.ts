import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { DeckCheckAnnouncerComponent } from './deck-check-announcer.component';
import { DeckStatus } from './deck-status';
import { DeckCheckVoice } from './deck-check-voice.service';

describe('DeckCheckAnnouncerComponent', () => {
  const status = (state: DeckStatus['state'], label: string) => ({ state, label }) as DeckStatus;
  const legal = status('legal', 'Legal');
  const checking = status('checking', 'Checking…');

  beforeEach(() => TestBed.configureTestingModule({ providers: [DeckCheckVoice] }));

  function setup(first: DeckStatus = legal) {
    const fixture = TestBed.createComponent(DeckCheckAnnouncerComponent);
    const region = fixture.nativeElement as HTMLElement;
    const show = (next: DeckStatus, deckId = 'd') => {
      fixture.componentRef.setInput('deckId', deckId);
      fixture.componentRef.setInput('status', next);
      fixture.detectChanges();
    };
    const said = () => {
      fixture.detectChanges();
      return region.textContent!.trim();
    };
    show(first);
    return { show, said, destroy: () => fixture.destroy() };
  }

  it('says nothing for the first verdict, or for a quick check that changes nothing', fakeAsync(() => {
    const { show, said } = setup();
    expect(said()).toBe('');
    show(checking);
    tick(900);
    expect(said()).toBe('');
    show(legal);
    tick(2000);
    expect(said()).toBe('');
  }));

  it('says a result that differs from the last one, once', fakeAsync(() => {
    const { show, said } = setup();
    show(checking);
    show(status('fix', '2 to fix'));
    expect(said()).toBe('2 to fix');
    show(checking);
    show(status('fix', '2 to fix'));
    tick(2000);
    expect(said()).toBe('2 to fix');
  }));

  it('says a slow check, then its result', fakeAsync(() => {
    const { show, said } = setup();
    show(checking);
    tick(1000);
    expect(said()).toBe('Checking the deck');
    show(legal);
    expect(said()).toBe('Legal');
  }));

  it('says a failure', fakeAsync(() => {
    const { show, said } = setup();
    show(checking);
    show(status('failed', 'Check failed'));
    expect(said()).toBe('Deck check failed');
    tick(2000);
    expect(said()).toBe('Deck check failed');
  }));

  it('starts over on another deck', fakeAsync(() => {
    const { show, said } = setup();
    show(status('fix', '1 to fix'), 'e');
    expect(said()).toBe('');
  }));

  // Build opening or closing, or the window crossing the width, swaps one announcer for another.
  it('does not say a slow check again from the announcer that takes over, and says its answer', fakeAsync(() => {
    const first = setup();
    first.show(checking);
    tick(1000);
    expect(first.said()).toBe('Checking the deck');
    first.destroy();
    const second = setup(checking);
    tick(2000);
    expect(second.said()).toBe('');
    second.show(legal);
    expect(second.said()).toBe('Legal');
  }));

  it('says a quick answer or failure that lands just after the announcers change over', fakeAsync(() => {
    const first = setup();
    first.show(checking);
    first.destroy();
    const second = setup(checking);
    second.show(status('failed', 'Check failed'));
    expect(second.said()).toBe('Deck check failed');
    second.show(checking);
    second.destroy();
    const third = setup(checking);
    third.show(status('fix', '2 to fix'));
    expect(third.said()).toBe('2 to fix');
  }));
});
