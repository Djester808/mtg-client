import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Observable, map } from 'rxjs';
import { LoadErrorComponent } from '../components/load-error/load-error.component';
import { AccountApiService } from '../services/account-api.service';
import { PublicCollectionApiService } from '../services/public-collection-api.service';
import { NeedsConnectionDirective } from '../shared/needs-connection.directive';
import { describeHttpError, loadFailure, LoadFailure } from '../utils/http-error.utils';

/**
 * One on/off setting kept by the server. It moves at once and goes back with a message when
 * saving fails; while a save is out another press is ignored.
 */
export class SettingSwitch {
  /** Null until the server has said. */
  readonly on = signal<boolean | null>(null);
  readonly loadReason = signal<LoadFailure | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  private saving = false;

  constructor(
    private readonly read: () => Observable<boolean>,
    private readonly write: (on: boolean) => Observable<boolean>,
  ) {}

  load(): void {
    // The reason stays until the answer: the panel stays up, busy, so focus stays on it.
    this.loading.set(true);
    this.read().subscribe({
      next: (on) => {
        this.on.set(on);
        this.loadReason.set(null);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.loadReason.set(loadFailure(error));
        this.loading.set(false);
      },
    });
  }

  toggle(): void {
    const was = this.on();
    if (this.saving || was === null) return;
    this.saving = true;
    this.error.set('');
    this.on.set(!was);
    this.write(!was).subscribe({
      next: (on) => {
        this.on.set(on);
        this.saving = false;
      },
      error: (error: unknown) => {
        this.on.set(was);
        this.error.set(describeHttpError(error, 'That was not saved. Try again.'));
        this.saving = false;
      },
    });
  }
}

/** "What others can see": the two switches of the public profile (MtgEngine#1200). */
@Component({
  selector: 'app-account-visibility',
  standalone: true,
  imports: [LoadErrorComponent, NeedsConnectionDirective, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-visibility.component.html',
  styleUrls: ['./account-visibility.component.scss'],
})
export class AccountVisibilityComponent implements OnInit {
  private readonly account = inject(AccountApiService);
  private readonly sharing = inject(PublicCollectionApiService);

  /** On means shown: the API's `hideProfileDecks` is the opposite. */
  readonly decks = new SettingSwitch(
    () => this.account.deckPrivacy().pipe(map((p) => !p.hideProfileDecks)),
    (on) => this.account.setDeckPrivacy(!on).pipe(map((p) => !p.hideProfileDecks)),
  );
  readonly collection = new SettingSwitch(
    () => this.sharing.visibility().pipe(map((v) => v.public)),
    (on) => this.sharing.setVisibility(on).pipe(map(() => on)),
  );

  ngOnInit(): void {
    this.decks.load();
    this.collection.load();
  }
}
