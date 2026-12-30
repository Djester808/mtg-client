import { Component, NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LevelNamesDirective } from './level-names.directive';

@Component({
  standalone: true,
  imports: [LevelNamesDirective],
  template: `<div appLevelNames style="width:100px">
    <div class="free-col-label" style="width:100px">Ramp</div>
  </div>`,
})
class HostComponent {}

describe('Level column names', () => {
  const frames = () =>
    new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

  it('keeps the tallest name line count without waking Angular', async () => {
    const fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await frames();
    const board: HTMLElement = fixture.nativeElement.firstChild;
    expect(board.style.getPropertyValue('--col-name-lines')).toBe('1');

    let turns = 0;
    const zone = TestBed.inject(NgZone);
    const watching = zone.onMicrotaskEmpty.subscribe(() => turns++);
    // The change is made outside Angular, so only the directive's own observers could wake it.
    await zone.runOutsideAngular(async () => {
      board.firstElementChild!.textContent = 'Cards that might come out later';
      await frames();
    });
    expect(Number(board.style.getPropertyValue('--col-name-lines'))).toBeGreaterThan(1);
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
    const lines = () => board.style.getPropertyValue('--col-name-lines');
    expect(lines()).toBe('1');

    second.style.width = '10ch';
    await frames();
    expect(lines()).toBe('2');

    fixture.destroy();
    fixture.nativeElement.remove();
  });
});
