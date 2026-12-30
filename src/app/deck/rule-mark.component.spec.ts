import { TestBed } from '@angular/core/testing';
import { RuleMarkComponent } from './rule-mark.component';

describe('RuleMarkComponent', () => {
  it('is one image named by the words, with no description and the tip on what readers skip', () => {
    const fixture = TestBed.createComponent(RuleMarkComponent);
    fixture.componentRef.setInput('words', 'Off color · Too many');
    fixture.detectChanges();
    const mark = fixture.nativeElement as HTMLElement;
    const icon = mark.querySelector('i')!;

    expect(mark.getAttribute('role')).toBe('img');
    expect(mark.getAttribute('aria-label')).toBe('Off color · Too many');
    expect(mark.hasAttribute('title')).toBeFalse();
    expect(mark.hasAttribute('aria-description')).toBeFalse();
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.title).toBe('Off color · Too many');
  });
});
