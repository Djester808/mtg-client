import { DOCUMENT } from '@angular/common';
import { Directive, Input, OnDestroy, OnInit, inject } from '@angular/core';

/**
 * Marks <body> while this element is drawn, so that a page layout can hang on it without
 * `:has()`: a `:has()` there made every tile drawn in the binder restyle all of them
 * (MtgEngine#552). One live instance per class name: the first one destroyed removes the class.
 */
@Directive({ selector: '[appBodyClass]', standalone: true })
export class BodyClassDirective implements OnInit, OnDestroy {
  @Input({ required: true, alias: 'appBodyClass' }) name!: string;

  private readonly body = inject(DOCUMENT).body;

  ngOnInit(): void {
    this.body.classList.add(this.name);
  }

  ngOnDestroy(): void {
    this.body.classList.remove(this.name);
  }
}
