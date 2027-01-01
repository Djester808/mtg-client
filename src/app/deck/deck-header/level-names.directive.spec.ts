import { Component, NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LevelNamesDirective } from './level-names.directive';

@Component({
  standalone: true,
  imports: [LevelNamesDirective],
  template: `<div appLevelNames style="width:100px">
    <div class="free-col-title" style="width:100px;line-height:20px">
      <span class="free-col-label">Ramp</span>
    </div>
  </div>`,
})
class HostComponent {}

describe('Level column names', () => {
  const frames = () =>
    new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

  it('keeps the tallest name height without waking Angular', async () => {
    const fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await frames();
    const board: HTMLElement = fixture.nativeElement.firstChild;
    expect(board.style.getPropertyValue('--col-name-height')).toBe('20px');

    let turns = 0;
    const zone = TestBed.inject(NgZone);
    const watching = zone.onMicrotaskEmpty.subscribe(() => turns++);
    // The change is made outside Angular, so only the directive's own observers could wake it.
    await zone.runOutsideAngular(async () => {
      board.firstElementChild!.textContent = 'Cards that might come out later';
      await frames();
    });
    expect(parseFloat(board.style.getPropertyValue('--col-name-height'))).toBeGreaterThan(20);
    expect(turns).toBe(0);

    watching.unsubscribe();
    fixture.destroy();
    fixture.nativeElement.remove();
  });

  it('takes the tallest of the names, also when a column gets narrower', async () => {
    const fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const board: HTMLElement = fixture.nativeElement.firstChild;
    // A fixed height: only the name itself changes size when its column narrows.
    board.style.cssText = 'width:300px;height:200px;font:16px/20px monospace';
    const first = board.firstElementChild as HTMLElement;
    first.style.width = '300px';
    const second = first.cloneNode() as HTMLElement;
    second.textContent = 'Late game answers';
    board.appendChild(second);
    await frames();
    const height = () => board.style.getPropertyValue('--col-name-height');
    expect(height()).toBe('20px');

    second.style.width = '10ch';
    await frames();
    expect(height()).toBe('40px');

    // Only the inline count wraps, and clearing it releases the extra line.
    second.textContent = 'Mana value ';
    const pill = document.createElement('span');
    pill.textContent = '12';
    second.appendChild(pill);
    await frames();
    expect(height()).toBe('40px');
    pill.remove();
    await frames();
    expect(height()).toBe('20px');

    fixture.destroy();
    fixture.nativeElement.remove();
  });
});
