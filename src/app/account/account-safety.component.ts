import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, NgFor, NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { SafetyApiService } from '../services/safety-api.service';
import { BlockedUser, HiddenContent } from '../models/safety.models';
import { describeHttpError, loadFailure, LoadFailure } from '../utils/http-error.utils';
import { LoadErrorComponent } from '../components/load-error/load-error.component';
import { NeedsConnectionDirective } from '../shared/needs-connection.directive';

/**
 * "Hidden and blocked" on Account & security: the players the member blocked and the decks
 * and comments they hid or reported, each with the way back (MtgEngine#139). The forum
 * itself never shows them, so this list is the only place to undo either.
 */
@Component({
  selector: 'app-account-safety',
  standalone: true,
  imports: [DatePipe, NgFor, NgIf, RouterLink, LoadErrorComponent, NeedsConnectionDirective],
  templateUrl: './account-safety.component.html',
  styleUrls: ['./account-safety.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountSafetyComponent implements OnInit {
  private readonly api = inject(SafetyApiService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly blocks = signal<BlockedUser[]>([]);
  readonly hidden = signal<HiddenContent[]>([]);
  readonly loading = signal(true);
  /** Why a button press failed. A failed read is `loadReason`, with its own panel. */
  readonly error = signal<string | null>(null);
  readonly loadReason = signal<LoadFailure | null>(null);
  /** The row whose request is in flight, so only its button waits. */
  readonly pending = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  load(retrying = false): void {
    this.loading.set(true);
    this.error.set(null);
    // A retry keeps the panel, busy, so focus stays on its button.
    if (!retrying) this.loadReason.set(null);
    forkJoin({ blocks: this.api.blocks(), hidden: this.api.hidden() }).subscribe({
      next: ({ blocks, hidden }) => {
        this.blocks.set(blocks);
        this.hidden.set(hidden);
        this.loadReason.set(null);
        this.loading.set(false);
      },
      error: (err) => {
        this.loadReason.set(loadFailure(err));
        this.loading.set(false);
      },
    });
  }

  unblock(user: BlockedUser): void {
    // The button keeps focus while it waits, so a second press must not send again.
    if (this.pending()) return;
    this.pending.set(`user:${user.username}`);
    this.api.unblock(user.username).subscribe({
      next: () => {
        const at = this.blocks().findIndex((b) => b.username === user.username);
        this.blocks.update((list) => list.filter((b) => b.username !== user.username));
        this.pending.set(null);
        this.refocus('blocked', at);
      },
      error: (err) => this.fail(err),
    });
  }

  unhide(item: HiddenContent): void {
    if (this.pending()) return;
    this.pending.set(`${item.kind}:${item.id}`);
    this.api.unhide(item.kind, item.id).subscribe({
      next: () => {
        const at = this.hidden().findIndex((h) => h.id === item.id);
        this.hidden.update((list) => list.filter((h) => h.id !== item.id));
        this.pending.set(null);
        this.refocus('hidden', at);
      },
      error: (err) => this.fail(err),
    });
  }

  /**
   * The row that held focus has just left the list, and focus would fall to <body>. Put it on
   * the button of the row now at the same place (the next row), or the last row when the
   * removed one was last, or the list's heading when nothing is left.
   */
  private refocus(group: 'blocked' | 'hidden', removedAt: number): void {
    this.cdr.detectChanges();
    const root = this.host.nativeElement;
    const buttons = root.querySelectorAll<HTMLElement>(`[data-safety-action="${group}"]`);
    // With both lists empty one line stands for the two headings.
    const heading = root.querySelector<HTMLElement>(`[data-safety-heading~="${group}"]`);
    const target = buttons[Math.min(removedAt, buttons.length - 1)] ?? heading;
    // mutation-gate equivalent `target.focus()`: the heading is rendered whenever the lists are, so target is never null
    target?.focus();
  }

  trackBlock(_: number, user: BlockedUser): string {
    return user.username;
  }

  trackHidden(_: number, item: HiddenContent): string {
    return item.id;
  }

  private fail(err: unknown): void {
    this.pending.set(null);
    this.error.set(describeHttpError(err, 'That did not go through. Try again.'));
  }
}
