import { Component } from '@angular/core';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { SearchClearComponent } from './search-clear.component';

@Component({
  standalone: true,
  imports: [SearchClearComponent],
  template: `
    <input #field class="host-field" value="bolt" />
    <button type="button" class="elsewhere">Elsewhere</button>
    <app-search-clear [field]="field" (cleared)="clears = clears + 1"></app-search-clear>
  `,
})
class HostComponent {
  clears = 0;
}

describe('SearchClearComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  const el = (): HTMLElement => fixture.nativeElement;
  const button = () => el().querySelector<HTMLButtonElement>('app-search-clear button')!;
  const ctlH = () =>
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctl-h'));

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(el());
    fixture.detectChanges();
  });

  afterEach(() => el().remove());

  it('is a button named "Clear search" that does not submit a form', () => {
    expect(button().type).toBe('button');
    expect(button().getAttribute('aria-label')).toBe('Clear search');
  });

  it('tells the host once and puts the caret back in the field it clears', () => {
    el().querySelector<HTMLButtonElement>('.elsewhere')!.focus();

    button().click();

    expect(fixture.componentInstance.clears).toBe(1);
    expect(document.activeElement).toBe(el().querySelector('.host-field'));
  });

  it('is a --ctl-h square target, wherever the host puts it', () => {
    const r = button().getBoundingClientRect();
    expect(ctlH()).toBeGreaterThan(0);
    expect([r.width, r.height]).toEqual([ctlH(), ctlH()]);
  });
});
