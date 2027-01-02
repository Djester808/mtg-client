import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  OnDestroy,
  OnInit,
  Output,
} from '@angular/core';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { ScrollEdgesDirective } from '../../directives/scroll-edges.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { BackEntry } from '../../shared/back-entry';

/** The terms of use in a window over the form. Escape, Close and the system Back close it. */
@Component({
  selector: 'app-terms-dialog',
  standalone: true,
  imports: [DialogFocusDirective, ScrollEdgesDirective],
  hostDirectives: [ToBodyDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './terms-dialog.component.html',
  styleUrls: ['./terms-dialog.component.scss'],
})
export class TermsDialogComponent implements OnInit, OnDestroy {
  @Output() closed = new EventEmitter<void>();

  private readonly entry = new BackEntry('terms');

  ngOnInit(): void {
    this.entry.push();
  }

  ngOnDestroy(): void {
    this.entry.release();
  }

  @HostListener('window:popstate')
  onBack(): void {
    if (!this.entry.held) this.closed.emit();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }
}
