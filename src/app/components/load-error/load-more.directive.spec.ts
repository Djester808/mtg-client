import { NgIf } from '@angular/common';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { LoadErrorComponent } from './load-error.component';
import { LoadMoreDirective } from './load-more.directive';

@Component({
  standalone: true,
  imports: [LoadErrorComponent, LoadMoreDirective, NgIf],
  template: `<div class="list">
      <app-load-error *ngIf="failed" heading="More cards didn't load" />
      <div class="row" *ngIf="!failed">
        <button appLoadMore class="more" type="button" [disabled]="loading">Load more</button>
      </div>
    </div>
    <div class="other">
      <app-load-error *ngIf="otherFailed" heading="Sets didn't load" />
    </div>
    <input />
    <p>words</p>`,
})
class HostComponent {
  failed = false;
  otherFailed = false;
  loading = false;
}

describe('LoadMoreDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const find = <T extends HTMLElement>(selector: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<T>(selector)!;
  const more = () => find<HTMLButtonElement>('.more');
  const retry = () => find('.list app-load-error button');

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture.destroy();
    (fixture.nativeElement as HTMLElement).remove();
  });

  /** Presses "Load more" as a keyboard does, and lets the page go off and fail. */
  function pressAndFail(meanwhile: () => void = () => {}, focus = true): void {
    if (focus) more().focus();
    more().click();
    host.loading = true;
    fixture.detectChanges();
    meanwhile();
    host.failed = true;
    fixture.detectChanges();
    flushMicrotasks();
  }

  it('gives "Try again" the focus the button had', fakeAsync(() => {
    pressAndFail();
    expect(document.activeElement).toBe(retry());
  }));

  it('does so when the button, not switched off, is still focused as it goes', fakeAsync(() => {
    more().focus();
    more().click();
    host.failed = true;
    fixture.detectChanges();
    flushMicrotasks();
    expect(document.activeElement).toBe(retry());
  }));

  it('scrolls a short box far enough to show the whole failure, else its button', fakeAsync(() => {
    const list = find('.list');
    list.style.cssText = 'display: block; overflow: auto; height: 300px';
    const above = document.createElement('div');
    above.style.height = '280px';
    list.prepend(above);
    pressAndFail();
    const shown = (element: HTMLElement) => {
      const box = list.getBoundingClientRect();
      const inner = element.getBoundingClientRect();
      return inner.top >= box.top - 1 && inner.bottom <= box.bottom + 1;
    };
    expect(shown(find('.list app-load-error')))
      .withContext('all of it')
      .toBeTrue();

    host.failed = false;
    host.loading = false;
    fixture.detectChanges();
    flushMicrotasks();
    list.style.height = '60px';
    list.scrollTop = 0;
    pressAndFail();
    expect(shown(retry())).withContext('the button').toBeTrue();
  }));

  it('leaves the focus alone when the button did not have it', fakeAsync(() => {
    pressAndFail(undefined, false);
    expect(document.activeElement).toBe(document.body);
  }));

  it('leaves a reader who moved to another control where they are', fakeAsync(() => {
    pressAndFail(() => find('input').focus());
    expect(document.activeElement).toBe(find('input'));
  }));

  it('does not bring back a reader who pressed elsewhere', fakeAsync(() => {
    pressAndFail(() => {
      find('p').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      (document.activeElement as HTMLElement).blur();
    });
    expect(document.activeElement).toBe(document.body);
  }));

  it('does not bring back a reader who pressed Tab, but other keys change nothing', fakeAsync(() => {
    const key = (name: string) =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
    pressAndFail(() => key('PageDown'));
    expect(document.activeElement).toBe(retry());
    host.failed = false;
    host.loading = false;
    fixture.detectChanges();
    flushMicrotasks();
    pressAndFail(() => key('Tab'));
    expect(document.activeElement).not.toBe(retry());
  }));

  it('gives the focus to the failure in its place, not to one elsewhere', fakeAsync(() => {
    more().focus();
    more().click();
    host.loading = true;
    host.otherFailed = true;
    fixture.detectChanges();
    flushMicrotasks();
    expect(document.activeElement).not.toBe(find('.other button'));
    host.failed = true;
    fixture.detectChanges();
    flushMicrotasks();
    expect(document.activeElement).toBe(retry());
  }));

  it('forgets the press once a failure has answered it', fakeAsync(() => {
    pressAndFail();
    host.failed = false;
    host.loading = false;
    fixture.detectChanges();
    flushMicrotasks();
    (document.activeElement as HTMLElement).blur();
    host.failed = true;
    fixture.detectChanges();
    flushMicrotasks();
    expect(document.activeElement).not.toBe(retry());
  }));
});
