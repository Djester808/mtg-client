import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LabelWrapDirective } from './label-wrap.directive';

@Component({
  standalone: true,
  imports: [LabelWrapDirective],
  template: `<button>
    <span appLabelWrap style="display: block; line-height: 20px; height: 20px">Name</span>
  </button>`,
})
class HostComponent {}

describe('Wrapped labels', () => {
  let fixture: ComponentFixture<HostComponent>;
  let button: HTMLElement;
  let label: HTMLElement;
  // The observer reports after layout, and the class follows it.
  const drawn = () =>
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    document.body.append(fixture.nativeElement);
    button = fixture.nativeElement.querySelector('button');
    label = fixture.nativeElement.querySelector('span');
    await drawn();
  });

  afterEach(() => {
    fixture.destroy();
    fixture.nativeElement.remove();
  });

  it('marks its parent only while the label draws more than one line', async () => {
    expect(button.classList).not.toContain('is-wrapped');
    label.style.height = '40px';
    await drawn();
    expect(button.classList).toContain('is-wrapped');
    label.style.height = '20px';
    await drawn();
    expect(button.classList).not.toContain('is-wrapped');
  });

  it('stops watching the label when it is destroyed', () => {
    const disconnect = spyOn(ResizeObserver.prototype, 'disconnect').and.callThrough();
    fixture.destroy();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
