import { Directive, ElementRef, HostBinding, inject, Input } from '@angular/core';
import { OfflineNoticeService } from './offline-notice.service';

/** Why a control that needs the server is off: its tooltip and its accessible description. */
export const NEEDS_CONNECTION = 'Needs a connection';
/** The id of the hidden node that carries {@link NEEDS_CONNECTION}, in the toast container. */
export const NEEDS_CONNECTION_ID = 'needs-connection-reason';

/** A saved binder whose server has answered waits for its rows, not for a connection (#1110). */
export const NEEDS_REREAD = 'Needs the latest cards';

/** Why such a control is off, as things stand. */
export function needsReason(notice: OfflineNoticeService): string {
  return notice.answered() ? NEEDS_REREAD : NEEDS_CONNECTION;
}

/**
 * The one offline rule for a control that writes to, or reads live from, the server
 * (MtgEngine#445, #449): while the status line is up it is disabled, its tooltip says why,
 * and so does its accessible description. Back online, its own tooltip returns.
 *
 * `[appNeedsConnection]="busy"` also disables it for a reason of its own; use it in place of
 * `[disabled]`, which would race this binding. Plain `appNeedsConnection` has none. A reason
 * that must not move focus (a write under way) goes in `offButFocusable`: a template binding
 * of `aria-disabled` would be overwritten by this directive's.
 */
@Directive({ selector: '[appNeedsConnection]', standalone: true })
export class NeedsConnectionDirective {
  private readonly notice = inject(OfflineNoticeService);
  private readonly offline = this.notice.offline;

  /** True when the control is off for a reason of its own as well. */
  // mutation-gate equivalent `"Stryker was here!"`: only `true` disables; any other value is the bare attribute
  @Input() appNeedsConnection: boolean | '' = '';
  /** Off for now, but kept focusable: only `aria-disabled` says so. The caller ignores the press. */
  @Input() offButFocusable = false;
  /**
   * True while the control only closes or leaves what it opened (the search panel, select
   * mode), which works offline: it stays on so the user is never shut in (MtgEngine#475).
   */
  @Input() keepOnOffline = false;
  /** The control's own tooltip, shown whenever the connection is not the reason. */
  @Input() title: string | null = null;
  /**
   * The control's own description: the reason is added to it, never put in its place. Only a
   * static `aria-describedby` is read; a bound one is not.
   */
  private readonly description: string | null =
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.getAttribute('aria-describedby');

  private get cut(): boolean {
    return this.offline() && !this.keepOnOffline;
  }

  @HostBinding('attr.disabled') get disabled(): '' | null {
    // mutation-gate equivalent `"Stryker was here!"`: a present disabled attribute disables, whatever its value
    return this.cut || this.appNeedsConnection === true ? '' : null;
  }

  /** Also for a link, which has no disabled state of its own. */
  @HostBinding('attr.aria-disabled') get ariaDisabled(): 'true' | null {
    return this.disabled === null && !this.offButFocusable ? null : 'true';
  }

  @HostBinding('attr.title') get tooltip(): string | null {
    return this.cut ? needsReason(this.notice) : this.title;
  }

  @HostBinding('attr.aria-describedby') get describedBy(): string | null {
    if (!this.cut) return this.description;
    return this.description ? `${this.description} ${NEEDS_CONNECTION_ID}` : NEEDS_CONNECTION_ID;
  }
}
