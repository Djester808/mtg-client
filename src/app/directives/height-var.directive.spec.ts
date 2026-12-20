import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HeightVarDirective } from './height-var.directive';

@Component({
  standalone: true,
  imports: [HeightVarDirective],
  template: `
    <div class="parent">
      @if (shown) {
        <div class="row" appHeightVar="--row-h" [style.height.px]="height"></div>
      }
    </div>
  `,
})
class HostComponent {
  height = 40;
  shown = true;
}

/** Two frames: ResizeObserver delivers after layout, before the next paint. */
const frames = () =>
  new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

describe('HeightVarDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  const parentVar = () =>
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLElement>('.parent')!
      .style.getPropertyValue('--row-h');

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await frames();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('writes the element’s height to the named property on its parent', () => {
    expect(parentVar()).toBe('40px');
  });

  it('follows the element when it grows or shrinks', async () => {
    fixture.componentInstance.height = 97;
    fixture.detectChanges();
    await frames();
    expect(parentVar()).toBe('97px');

    fixture.componentInstance.height = 12;
    fixture.detectChanges();
    await frames();
    expect(parentVar()).toBe('12px');
  });

  it('follows a change to the element’s padding alone', async () => {
    const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.row')!;
    row.style.boxSizing = 'content-box';
    row.style.paddingTop = '8px';
    await frames();
    expect(parentVar()).toBe('48px');
  });

  it('stops writing once the element is gone', async () => {
    const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.row')!;
    fixture.componentInstance.shown = false;
    fixture.detectChanges();
    // Resizing the detached node would still notify a live observer.
    row.style.height = '300px';
    document.body.appendChild(row);
    await frames();
    row.remove();
    expect(parentVar()).toBe('40px');
  });
});
