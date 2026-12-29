import { NgFor, NgIf } from '@angular/common';
import { Component } from '@angular/core';
import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  flush,
  flushMicrotasks,
} from '@angular/core/testing';
import { LoadErrorComponent } from './load-error.component';
import { LoadMoreDirective } from './load-more.directive';

@Component({
  standalone: true,
  imports: [LoadErrorComponent, LoadMoreDirective, NgFor, NgIf],
  template: `<div class="list">
      <app-load-error *ngIf="failed" heading="More cards didn't load" />
      <div class="entry" *ngFor="let entry of entries">{{ entry }}</div>
      <div class="row" *ngIf="!failed && !done">
        <button
          [appLoadMore]="loading"
          entries=".entry"
          class="more"
          type="button"
          (click)="presses = presses + 1"
        >
          Load more
        </button>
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
  done = false;
  entries = ['first'];
  presses = 0;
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
    flush();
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
    flush();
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
    flush();
    list.style.height = '60px';
    list.scrollTop = 260;
    pressAndFail();
    expect(shown(retry())).withContext('the button').toBeTrue();
  }));

  /** A short list whose button is below what it shows. */
  function awayFromTheButton(): HTMLElement {
    const list = find('.list');
    list.style.cssText = 'display: block; overflow: auto; height: 100px';
    const above = document.createElement('div');
    above.style.height = '600px';
    list.prepend(above);
    return list;
  }

  it('takes neither focus nor scroll when a mouse reader has scrolled away', fakeAsync(() => {
    const list = awayFromTheButton();
    more().focus();
    list.scrollTop = 0;
    more().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    host.failed = true;
    fixture.detectChanges();
    flush();
    expect(document.activeElement).not.toBe(retry());
    expect(list.scrollTop).toBe(0);
  }));

  it('moves a keyboard reader’s focus without moving a page scrolled away', fakeAsync(() => {
    const list = awayFromTheButton();
    pressAndFail(() => (list.scrollTop = 0));
    expect(document.activeElement).toBe(retry());
    expect(list.scrollTop).toBe(0);
  }));

  it('stays focused and ignores presses while the page is on the way', fakeAsync(() => {
    more().focus();
    more().click();
    host.loading = true;
    fixture.detectChanges();
    more().click();
    expect(more().getAttribute('aria-disabled')).toBe('true');
    expect(more().disabled).toBeFalse();
    expect(document.activeElement).toBe(more());
    expect(host.presses).toBe(1);
  }));

  /** Presses "Load more" and lets the last page arrive. */
  function pressToTheEnd(meanwhile: () => void = () => {}): void {
    more().focus();
    more().click();
    meanwhile();
    host.entries = [...host.entries, 'second', 'third'];
    host.done = true;
    fixture.detectChanges();
    flush();
  }

  it('goes to the first new entry when the last page takes the button away', fakeAsync(() => {
    pressToTheEnd();
    expect(document.activeElement!.textContent).toBe('second');
  }));

  it('leaves a reader who moved away where they are at the last page', fakeAsync(() => {
    pressToTheEnd(() => find('input').focus());
    expect(document.activeElement).toBe(find('input'));
  }));

  it('takes no focus when the whole list went with the button', fakeAsync(() => {
    more().focus();
    more().click();
    host.entries = ['another list'];
    host.done = true;
    fixture.detectChanges();
    flush();
    expect(document.activeElement).toBe(document.body);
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

  it('forgets a press on Tab, not on a key that leaves its place in view', fakeAsync(() => {
    const key = (name: string) =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
    pressAndFail(() => key('PageDown'));
    expect(document.activeElement).toBe(retry());
    host.failed = false;
    host.loading = false;
    fixture.detectChanges();
    flush();
    pressAndFail(() => key('Tab'));
    expect(document.activeElement).not.toBe(retry());
  }));

  it('gives the focus to the failure in its place, not to one elsewhere', fakeAsync(() => {
    more().focus();
    more().click();
    host.loading = true;
    host.otherFailed = true;
    fixture.detectChanges();
    flush();
    expect(document.activeElement).not.toBe(find('.other button'));
    host.failed = true;
    fixture.detectChanges();
    flush();
    expect(document.activeElement).toBe(retry());
  }));

  it('forgets the press once a failure has answered it', fakeAsync(() => {
    pressAndFail();
    host.failed = false;
    host.loading = false;
    fixture.detectChanges();
    flush();
    (document.activeElement as HTMLElement).blur();
    host.failed = true;
    fixture.detectChanges();
    flush();
    expect(document.activeElement).not.toBe(retry());
  }));
});
