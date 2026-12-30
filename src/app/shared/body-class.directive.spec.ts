import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { BodyClassDirective } from './body-class.directive';

@Component({
  standalone: true,
  imports: [BodyClassDirective],
  template: `@if (shown) {
    <div appBodyClass="binder-build"></div>
  }`,
})
class HostComponent {
  shown = false;
}

describe('BodyClassDirective', () => {
  it('marks the body only while its element is drawn', () => {
    const fixture = TestBed.createComponent(HostComponent);
    const marked = () => document.body.classList.contains('binder-build');
    fixture.detectChanges();
    expect(marked()).toBeFalse();
    fixture.componentInstance.shown = true;
    fixture.detectChanges();
    expect(marked()).toBeTrue();
    fixture.componentInstance.shown = false;
    fixture.detectChanges();
    expect(marked()).toBeFalse();
  });
});
