import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { SaveStatusComponent } from './save-status.component';

describe('SaveStatusComponent', () => {
  it('scrolls a reason into view when it arrives, and not before (MtgEngine#1091)', fakeAsync(() => {
    const fixture = TestBed.createComponent(SaveStatusComponent);
    const scrolled = spyOn(fixture.nativeElement as HTMLElement, 'scrollIntoView');
    fixture.componentRef.setInput('busyText', 'Saving…');
    fixture.detectChanges();
    tick();
    expect(scrolled).not.toHaveBeenCalled();

    fixture.componentRef.setInput('error', 'Server broke');
    fixture.detectChanges();
    tick();

    expect(scrolled).toHaveBeenCalledOnceWith({ block: 'nearest' });
  }));
});
