import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FinishPipe } from './finish.pipe';

@Component({
  standalone: true,
  imports: [FinishPipe],
  template: `<b>{{ ('nonfoil' | finish).label }}</b
    ><i>{{ ('foil' | finish).glyph }}</i
    ><u>{{ ('etched' | finish).glyph }}</u>`,
})
class HostComponent {}

describe('FinishPipe', () => {
  it('names and draws a finish in a template from the registry', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('b')!.textContent).toBe('Regular');
    expect(el.querySelector('i')!.textContent).toBe('✦');
    expect(el.querySelector('u')!.textContent).toBe('◆');
  });
});
