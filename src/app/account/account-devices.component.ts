import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  inject,
  signal,
} from '@angular/core';
import { AccountApiService, AccountSession } from '../services/account-api.service';
import { SignOutService } from '../services/sign-out.service';
import { NeedsConnectionDirective } from '../shared/needs-connection.directive';
import { deviceName } from '../utils/device-name';
import { describeHttpError } from '../utils/http-error.utils';

interface Device {
  session: AccountSession;
  name: string;
}

/** The signed-in devices, by name, with sign out for one and for all (MtgEngine#1200). */
@Component({
  selector: 'app-account-devices',
  standalone: true,
  imports: [DatePipe, NeedsConnectionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-devices.component.html',
  styleUrls: ['./account-devices.component.scss'],
})
export class AccountDevicesComponent {
  @Input({ required: true }) set sessions(sessions: AccountSession[]) {
    this.devices = sessions.map((session) => ({
      session,
      name: deviceName(session.deviceLabel),
    }));
  }
  /** A device was signed out: the list has to be read again. */
  @Output() readonly changed = new EventEmitter<void>();

  devices: Device[] = [];
  private readonly api = inject(AccountApiService);
  private readonly signOut = inject(SignOutService);
  /** The session id being signed out, or 'all'. */
  readonly sending = signal('');
  readonly notice = signal('');
  readonly error = signal('');

  revoke({ session }: Device, heading: HTMLElement): void {
    const asked = this.signOut.asked();
    this.send(session.id, this.api.revoke(session.id), () => {
      if (session.current) this.signOut.after(asked, 'You signed out.');
      else {
        // The row, and the button in it, goes with the next read.
        heading.focus();
        this.notice.set('Device signed out.');
        this.changed.emit();
      }
    });
  }

  signOutAll(): void {
    const asked = this.signOut.asked();
    this.send('all', this.api.signOutAll(), () =>
      this.signOut.after(asked, 'Signed out on every device.'),
    );
  }

  private send(
    which: string,
    request: ReturnType<AccountApiService['signOutAll']>,
    done: () => void,
  ): void {
    if (this.sending()) return;
    this.sending.set(which);
    this.notice.set('');
    this.error.set('');
    request.subscribe({
      next: () => {
        this.sending.set('');
        done();
      },
      error: (error: unknown) => {
        this.sending.set('');
        this.error.set(describeHttpError(error, 'That device could not be signed out.'));
      },
    });
  }
}
