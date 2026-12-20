import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BuildToggleComponent } from './build-toggle.component';

@Component({
  standalone: true,
  imports: [BuildToggleComponent],
  template: `
    <div [style.display]="shown ? 'block' : 'none'">
      <app-build-toggle [active]="active" (toggled)="presses = presses + 1" />
    </div>
  `,
})
class HostComponent {
  active = false;
  shown = true;
  presses = 0;
}

describe('BuildToggleComponent (MtgEngine#446)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let button: HTMLButtonElement;
  let toggle: BuildToggleComponent;

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    button = fixture.nativeElement.querySelector('button');
    toggle = fixture.debugElement.children[0].children[0].componentInstance;
  });

  afterEach(() => fixture.nativeElement.remove());

  it('is one Build button, pressed only while Build is on', () => {
    expect(button.textContent!.trim()).toBe('Build');
    expect(button.type).toBe('button');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.title).toBe('Build: card search beside the list');

    fixture.componentInstance.active = true;
    fixture.detectChanges();

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.title).toBe('Leave Build');
  });

  it('emits once per press', () => {
    button.click();
    expect(fixture.componentInstance.presses).toBe(1);
  });

  it('stands at the control height token', () => {
    const ctlH = parseFloat(getComputedStyle(button).getPropertyValue('--ctl-h'));
    expect(ctlH).toBeGreaterThan(0);
    expect(button.getBoundingClientRect().height).toBe(ctlH);
  });

  it('takes focus when shown and says so', () => {
    expect(toggle.focus()).toBeTrue();
    expect(document.activeElement).toBe(button);
  });

  it('reports that a folded-away toggle could not take focus', () => {
    fixture.componentInstance.shown = false;
    fixture.detectChanges();
    expect(toggle.focus()).toBeFalse();
    expect(document.activeElement).not.toBe(button);
  });

  it('takes focus without scrolling the page to it', () => {
    // Focus returns after the board is redrawn; the board must stay where the user left it.
    const pane = document.createElement('div');
    pane.style.cssText = 'height: 100px; overflow: auto';
    const spacer = document.createElement('div');
    spacer.style.height = '1000px';
    pane.append(spacer, fixture.nativeElement);
    document.body.appendChild(pane);
    try {
      expect(toggle.focus()).toBeTrue();
      expect(pane.scrollTop).toBe(0);
    } finally {
      pane.remove();
    }
  });
});

describe('BuildToggleComponent with no state bound', () => {
  it('starts unpressed', () => {
    const fixture = TestBed.createComponent(BuildToggleComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button').getAttribute('aria-pressed')).toBe(
      'false',
    );
  });
});
