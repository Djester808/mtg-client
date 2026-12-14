import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, NgFor, NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { SafetyApiService } from '../services/safety-api.service';
import { BlockedUser, HiddenContent } from '../models/safety.models';
import { describeHttpError } from '../utils/http-error.utils';

/**
 * "Hidden and blocked" on Account & security: the players the member blocked and the decks
 * and comments they hid or reported, each with the way back (MtgEngine#139). The forum
 * itself never shows them, so this list is the only place to undo either.
 */
@Component({
  selector: 'app-account-safety',
  standalone: true,
  imports: [DatePipe, NgFor, NgIf, RouterLink],
  templateUrl: './account-safety.component.html',
  styleUrls: ['./account-safety.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountSafetyComponent implements OnInit {
  private readonly api = inject(SafetyApiService);

  readonly blocks = signal<BlockedUser[]>([]);
  readonly hidden = signal<HiddenContent[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  /** The row whose request is in flight, so only its button waits. */
  readonly pending = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    forkJoin({ blocks: this.api.blocks(), hidden: this.api.hidden() }).subscribe({
      next: ({ blocks, hidden }) => {
        this.blocks.set(blocks);
        this.hidden.set(hidden);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(
          describeHttpError(err, 'Your hidden and blocked lists could not be loaded.'),
        );
        this.loading.set(false);
      },
    });
  }

  unblock(user: BlockedUser): void {
    this.pending.set(`user:${user.username}`);
    this.api.unblock(user.username).subscribe({
      next: () => {
        this.blocks.update((list) => list.filter((b) => b.username !== user.username));
        this.pending.set(null);
      },
      error: (err) => this.fail(err),
    });
  }

  unhide(item: HiddenContent): void {
    this.pending.set(`${item.kind}:${item.id}`);
    this.api.unhide(item.kind, item.id).subscribe({
      next: () => {
        this.hidden.update((list) => list.filter((h) => h.id !== item.id));
        this.pending.set(null);
      },
      error: (err) => this.fail(err),
    });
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
