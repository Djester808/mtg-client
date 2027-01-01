import { SignInReturn } from '../../../services/sign-in-return.service';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { describeHttpError } from '../../../utils/http-error.utils';
import {
  COUNTER_SPECS,
  CounterKind,
  CounterSpec,
  LETHAL_COMMANDER_DAMAGE,
  LossReason,
  MANUAL_LOSS_REASONS,
  Seat,
  SeatAccount,
  commanderKey,
} from '../../../models/life-counter.models';
import { MatchApiService } from '../../../services/match-api.service';
import { LifeCounterService } from '../life-counter.service';
import { BackgroundPickerComponent } from '../background-picker/background-picker.component';
import { TabKeysDirective } from '../../../shared/tab-keys.directive';
import { DialogFocusDirective } from '../../../shared/dialog-focus.directive';

type SheetSection = 'counters' | 'commander' | 'seat';

/** One opponent commander this seat can be taking damage from. */
interface CommanderSource {
  key: string;
  /** "Nissa" or "Nissa (2nd)" when they have partners. */
  label: string;
  damage: number;
  lethal: boolean;
}

/**
 * Everything about one seat that does not fit on the seat.
 *
 * A full-screen sheet on a phone by design — the panel it belongs to is a couple of
 * hundred pixels square, so this is where the counters, the commander tallies, the
 * backdrop and the sign-in actually live.
 */
@Component({
  selector: 'app-seat-sheet',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    BackgroundPickerComponent,
    TabKeysDirective,
    DialogFocusDirective,
  ],
  templateUrl: './seat-sheet.component.html',
  styleUrls: ['./seat-sheet.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeatSheetComponent implements OnChanges {
  private readonly destroyRef = inject(DestroyRef);
  private readonly counter = inject(LifeCounterService);
  private readonly matches = inject(MatchApiService);
  private readonly cdr = inject(ChangeDetectorRef);

  @Input({ required: true }) seat!: Seat;

  /** Every seat at the table, so commander damage can list the other players. */
  @Input({ required: true }) allSeats: readonly Seat[] = [];

  /**
   * Why this seat has to sign in again. Set when filing the game was refused because this
   * seat's sign-in had run out: the sheet opens straight onto the sign-in with the reason
   * shown, so the player is one tap from fixing it.
   */
  @Input() signInPrompt: string | null = null;

  @Output() closed = new EventEmitter<void>();

  readonly counterSpecs = COUNTER_SPECS;
  readonly manualLossReasons = MANUAL_LOSS_REASONS;
  readonly lethalCommanderDamage = LETHAL_COMMANDER_DAMAGE;

  /** Which section is expanded. One at a time, so the sheet is never a wall of controls. */
  section: SheetSection = 'counters';

  /** The tabs, in keyboard order: TabKeysDirective walks them as rendered. */
  readonly sections: readonly { key: SheetSection; label: string }[] = [
    { key: 'counters', label: 'Counters' },
    { key: 'commander', label: 'Commander' },
    { key: 'seat', label: 'Seat' },
  ];

  /** One sheet is open at a time (the table renders it under *ngIf), so fixed ids are unique. */
  readonly panelId = 'seat-sheet-panel';

  tabId(section: SheetSection): string {
    return `seat-sheet-tab-${section}`;
  }

  pickingArt = false;
  constructor() {
    if (inject(SignInReturn).keep(this, () => this.pickingArt)) {
      this.section = 'seat';
      this.pickingArt = true;
    }
  }

  // ---- Sign-in ---------------------------------------------------------------------------

  signInOpen = false;
  username = '';
  password = '';
  signingIn = false;
  signInError: string | null = null;

  ngOnChanges(changes: SimpleChanges): void {
    const reason = changes['signInPrompt']?.currentValue as string | null | undefined;
    if (reason) {
      this.section = 'seat';
      this.signInOpen = true;
      this.signInError = reason;
    }
  }

  get out(): boolean {
    return LifeCounterService.isOut(this.seat);
  }

  /** True only when a player declared it, so "Back in" is not offered for a 0 life total. */
  get declaredOut(): boolean {
    return this.seat.out;
  }

  // ---- Counters ---------------------------------------------------------------------------

  counterValue(kind: CounterKind): number {
    return this.seat.counters[kind];
  }

  isLethal(spec: CounterSpec): boolean {
    return spec.lethalAt !== null && this.seat.counters[spec.kind] >= spec.lethalAt;
  }

  adjustCounter(kind: CounterKind, delta: number): void {
    this.counter.adjustCounter(this.seat.id, kind, delta);
  }

  // ---- Commander damage ----------------------------------------------------------------------

  /**
   * The commanders that can be hitting this player: everyone else's, one row each.
   *
   * Per commander rather than per player because CR 702.124d counts a pair of partners
   * separately — 20 from one and 20 from the other is not a loss, and a tracker that summed
   * them would have called the game.
   */
  get commanderSources(): CommanderSource[] {
    if (this.sourceCache?.seat === this.seat && this.sourceCache.all === this.allSeats) {
      return this.sourceCache.sources;
    }

    const sources: CommanderSource[] = [];

    for (const other of this.allSeats) {
      if (other.id === this.seat.id) continue;

      for (let i = 0; i < other.commanders; i++) {
        const key = commanderKey(other.id, i);
        const damage = this.seat.commanderDamage[key] ?? 0;
        sources.push({
          key,
          label: other.commanders > 1 ? `${other.name} · ${i === 0 ? '1st' : '2nd'}` : other.name,
          damage,
          lethal: damage >= LETHAL_COMMANDER_DAMAGE,
        });
      }
    }

    // Memoized on the two inputs' identity: the sheet renders a row per opponent commander,
    // and the service replaces seat objects rather than mutating them, so `===` is exact.
    this.sourceCache = { seat: this.seat, all: this.allSeats, sources };
    return sources;
  }

  private sourceCache: {
    seat: Seat;
    all: readonly Seat[];
    sources: CommanderSource[];
  } | null = null;

  adjustCommanderDamage(key: string, delta: number): void {
    this.counter.adjustCommanderDamage(this.seat.id, key, delta);
  }

  setCommanderCount(commanders: number): void {
    this.counter.setCommanderCount(this.seat.id, commanders);
  }

  // ---- The seat itself -------------------------------------------------------------------------

  rename(name: string): void {
    this.counter.rename(this.seat.id, name);
  }

  onArtChosen(art: { url: string; source: 'card' | 'upload'; label: string } | null): void {
    if (art === null) this.counter.setArt(this.seat.id, null, 'none', null);
    else this.counter.setArt(this.seat.id, art.url, art.source, art.label);
    this.pickingArt = false;
  }

  declareOut(reason: LossReason): void {
    this.counter.declareOut(this.seat.id, reason);
  }

  rejoin(): void {
    this.counter.rejoin(this.seat.id);
  }

  // ---- Signing this seat in -----------------------------------------------------------------------

  /**
   * Signs a player in **at this seat only**.
   *
   * Deliberately not the app's own session, and not `AuthService.login`: that sets the
   * device's refresh cookie, and the owner's next silent refresh would then sign the app in as
   * this player. The seat token this gets can file one game and nothing else; it is spent when
   * the game is filed, and withdrawn when the seat signs out.
   */
  submitSignIn(): void {
    const username = this.username.trim();
    if (!username || !this.password || this.signingIn) return;

    this.signingIn = true;
    this.signInError = null;
    this.cdr.markForCheck();

    const seatId = this.seat.id;
    this.matches
      .seatSignIn(username, this.password)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.signingIn = false;
          this.password = '';
          if (this.seat.id !== seatId) return;

          if (this.counter.isSeated(response.username, this.seat.id)) {
            // The server's spelling, not what was typed: sign-in takes an email address too, so
            // the same account can reach two seats looking like two different people. The
            // token is withdrawn rather than left live on the server for twelve hours.
            this.signInError = `${response.username} is already sitting at this table.`;
            this.withdraw(response.token);
            this.cdr.markForCheck();
            return;
          }

          const account: SeatAccount = {
            username: response.username,
            token: response.token,
            expiresAt: response.expiresAt,
            record: response.record,
          };
          this.counter.signIn(this.seat.id, account);
          this.signInOpen = false;
          this.username = '';
          this.cdr.markForCheck();
        },
        error: (err: HttpErrorResponse) => {
          this.signingIn = false;
          this.password = '';
          // 401 gets its own wording: the shared helper says "Please sign in again", which is
          // the right sentence everywhere except on the sign-in form itself.
          this.signInError =
            err.status === 401
              ? 'That username or password is not right.'
              : describeHttpError(err, 'Could not sign in.');
          this.cdr.markForCheck();
        },
      });
  }

  /** Signs the seat out here and withdraws its sign-in on the server. */
  signOut(): void {
    const token = this.seat.account?.token;
    this.counter.signOut(this.seat.id);
    if (token) this.withdraw(token);
  }

  /**
   * Best effort and not tied to the sheet: the seat is already signed out locally, and the
   * request should finish even if the sheet closes. A failure leaves a token that can file at
   * most one game and dies within twelve hours, so it is not worth an error on screen.
   */
  private withdraw(token: string): void {
    this.matches.seatSignOut(token).subscribe({ error: () => undefined });
  }
}
