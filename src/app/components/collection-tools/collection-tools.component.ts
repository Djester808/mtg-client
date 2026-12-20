import { CommonModule, DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  Output,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MenuKeysDirective } from '../../shared/menu-keys.directive';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { placeMenu } from '../../shared/menu-placement';
import { safeAreaBox } from '../../shared/shell-metrics';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { ToastService } from '../../services/toast.service';
import { downloadFile } from '../../utils/file-transfer';
import { describeHttpError } from '../../utils/http-error.utils';
import { Store } from '@ngrx/store';
import { Subscription } from 'rxjs';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionImportComponent } from '../collection-import/collection-import.component';
import { CollectionDetailDto } from '../../models/card.models';
import {
  CollectionApiService,
  CollectionExportFormat,
  CollectionExportPresetLimits,
} from '../../services/collection-api.service';
import { UiPreferencesService } from '../../services/ui-preferences.service';
import { ExportDialogComponent, ExportOption } from '../export-dialog/export-dialog.component';

/**
 * The full CSV first: it is the default and the only one that keeps everything. Then the plain
 * list, then the other apps' CSV layouts and the Mass Entry text list (MtgEngine #117, #371).
 */
const COLLECTION_EXPORT_OPTIONS: readonly ExportOption<CollectionExportFormat>[] = [
  {
    format: 'csv',
    label: 'Full CSV',
    description: 'Keeps everything: printings, finishes, prices, tags and notes.',
    copyable: false,
    fallbackFile: 'collection.csv',
  },
  {
    format: 'text',
    label: 'Plain text',
    description:
      'One line per card and finish: the count, the name (*F* foil, *E* etched), then its details. Imports back here with its finish, language, board and notes.',
    copyable: false,
    fallbackFile: 'collection.txt',
  },
  {
    format: 'manabox',
    label: 'ManaBox',
    description: "For ManaBox's CSV import: each printing with its finish and condition.",
    copyable: false,
    fallbackFile: 'collection-manabox.csv',
  },
  {
    format: 'moxfield',
    label: 'Moxfield',
    description: "For Moxfield's collection import: each printing with its finish and condition.",
    copyable: false,
    fallbackFile: 'collection-moxfield.csv',
  },
  {
    format: 'archidekt',
    label: 'Archidekt',
    description: "For Archidekt's collection import: each printing with its finish and condition.",
    copyable: false,
    fallbackFile: 'collection-archidekt.csv',
  },
  {
    format: 'tcgplayer',
    label: 'TCGplayer',
    description: "For TCGplayer's collection import: each printing with its finish and condition.",
    copyable: false,
    fallbackFile: 'collection-tcgplayer.csv',
  },
  {
    format: 'tcgplayer-mass-entry',
    label: 'TCGplayer Mass Entry',
    description:
      'Text list for pasting into TCGplayer. Combines finishes into one count per printing.',
    copyable: false,
    fallbackFile: 'collection-tcgplayer-mass-entry.txt',
  },
];

/** The two exports the header's menu downloads at once; every other format is in the dialog. */
const QUICK_EXPORTS: readonly { option: ExportOption<CollectionExportFormat>; hint: string }[] = [
  { option: COLLECTION_EXPORT_OPTIONS[0], hint: 'Every column, for a spreadsheet' },
  { option: COLLECTION_EXPORT_OPTIONS[1], hint: '"4 Lightning Bolt (2XM)" lines' },
];

/** The Export menu's width; narrower only when the screen leaves less room. */
const MENU_WIDTH = 264;
/** About its rendered height (two 2-line items, "More formats…", the note): enough to pick a side. */
const MENU_HEIGHT = 216;
/** Space between the trigger and the menu, and the menu and the screen edge. */
const MENU_GAP = 4;

let nextId = 0;

/**
 * The collection header's own half (MtgEngine#366): the title column's meta line (card count,
 * value with its hide toggle, copies priced) and the labelled actions Insights, Import and
 * Export ▾, then whatever the page projects after them (Scan, Add cards).
 *
 * The host draws no box of its own (`display: contents`), so its title column and its action
 * row are the page header's own flex items. The page projects the title (`[toolsTitle]`), the
 * description (`[toolsDescription]`) and its actions (`[toolsActions]`). Insights opens a panel
 * the page draws under the header, so its open state is the page's: `insightsOpen`.
 */
@Component({
  selector: 'app-collection-tools',
  standalone: true,
  imports: [
    CommonModule,
    CollectionImportComponent,
    ExportDialogComponent,
    MenuKeysDirective,
    ToBodyDirective,
    NeedsConnectionDirective,
  ],
  templateUrl: './collection-tools.component.html',
  styleUrls: ['./collection-tools.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionToolsComponent {
  readonly offline = inject(OfflineNoticeService).offline;
  @Input({ required: true }) collection!: CollectionDetailDto;
  /** Whether the page shows its insights panel; the Insights button asks for the other state. */
  @Input() insightsOpen = false;
  @Output() readonly insightsOpenChange = new EventEmitter<boolean>();
  readonly showImport = signal(false);
  readonly showExport = signal(false);
  readonly quickExports = QUICK_EXPORTS;
  readonly menuId = `export-menu-${++nextId}`;
  readonly menuOpen = signal(false);
  /** Where the open menu sits, in viewport coordinates (it is re-parented to <body>). */
  readonly menuBox = signal({ top: 0, left: 0, width: MENU_WIDTH, maxHeight: 0 });
  /** The quick export in flight; the Export button shows a spinner meanwhile. */
  readonly downloading = signal<CollectionExportFormat | null>(null);
  @ViewChild('exportTrigger') private exportTrigger?: ElementRef<HTMLButtonElement>;
  @ViewChild('insightsTrigger', { static: true })
  private insightsTrigger!: ElementRef<HTMLButtonElement>;
  @ViewChild('exportMenu') private exportMenu?: ElementRef<HTMLElement>;
  private readonly document = inject(DOCUMENT);
  private readonly toast = inject(ToastService);
  /** What each app preset loses from this collection, as the server counts it; null until it answers. */
  private readonly exportLimits = signal<readonly CollectionExportPresetLimits[] | null>(null);
  private readonly exportLimitsFailed = signal(false);
  private limitsRequest?: Subscription;
  /** Each format with the server's warnings and fixed limits for it. The client keeps no list of its own. */
  readonly exportOptions = computed(() => {
    const limits = this.exportLimits() ?? [];
    return COLLECTION_EXPORT_OPTIONS.map((option) => {
      const preset = limits.find((l) => l.format === option.format);
      return preset ? { ...option, warnings: preset.warnings, notes: preset.fixed } : option;
    });
  });
  /** One announced line: which formats lose something here. Never blocks a download. */
  readonly exportNotice = computed(() => {
    if (this.exportLimitsFailed())
      return 'Could not check what each format leaves out. Full CSV keeps everything.';
    const losing = this.exportOptions()
      .filter((o) => o.warnings?.length)
      .map((o) => o.label);
    if (!losing.length) return '';
    const names =
      losing.length === 1 ? losing[0] : `${losing.slice(0, -1).join(', ')} and ${losing.at(-1)}`;
    return `${names} ${losing.length === 1 ? 'changes' : 'change'} or ${losing.length === 1 ? 'leaves' : 'leave'} out some of this collection. Full CSV keeps everything.`;
  });
  /** The open collection's file in one format, for the export dialog. */
  readonly exportFile = (format: string) =>
    this.api.exportCollection(this.collection.id, format as CollectionExportFormat);
  private readonly store = inject(Store);
  private last?: CollectionDetailDto;
  private summary = { value: 0, priced: 0, copies: 0 };
  constructor(
    private api: CollectionApiService,
    public preferences: UiPreferencesService,
  ) {
    // Export becomes disabled offline, so it cannot receive focus from the closing menu.
    effect(
      () => {
        if (this.offline() && this.menuOpen()) {
          this.closeExportMenu(false);
          this.insightsTrigger.nativeElement.focus();
        }
      },
      { allowSignalWrites: true },
    );
  }
  get valuation() {
    if (this.collection.pageData) return this.collection.pageData.valuation;
    if (this.last !== this.collection) {
      this.last = this.collection;
      this.summary = { value: 0, priced: 0, copies: 0 };
      for (const card of this.collection.cards) {
        for (const [quantity, price] of [
          [card.quantity, card.cardDetails?.prices?.usd],
          [card.quantityFoil, card.cardDetails?.prices?.usdFoil],
          [card.quantityEtched ?? 0, card.cardDetails?.prices?.usdEtched],
        ]) {
          this.summary.copies += quantity ?? 0;
          if (price != null) {
            this.summary.value += (quantity ?? 0) * price;
            this.summary.priced += quantity ?? 0;
          }
        }
      }
    }
    return this.summary;
  }
  /** Opens the export dialog and asks the server what each preset loses from this collection. */
  openExport() {
    this.showExport.set(true);
    this.exportLimits.set(null);
    this.exportLimitsFailed.set(false);
    // Latest wins: an earlier open's answer must not land on this open, nor on another collection's.
    this.limitsRequest?.unsubscribe();
    this.limitsRequest = this.api.exportLimits(this.collection.id).subscribe({
      next: (limits) => this.exportLimits.set(limits),
      error: () => this.exportLimitsFailed.set(true),
    });
  }
  /** The binder's card count: every row the server matched, not just this page's. */
  get cardCount(): number {
    return this.collection.pageData?.totalRows ?? this.collection.cards.length;
  }
  toggleInsights() {
    this.insightsOpenChange.emit(!this.insightsOpen);
  }
  toggleExportMenu() {
    if (this.menuOpen()) return this.closeExportMenu(false);
    this.placeMenu();
    this.menuOpen.set(true);
  }
  /** Closes the menu; Escape (and a chosen item) hand focus back to the Export button. */
  closeExportMenu(returnFocus = true) {
    this.menuOpen.set(false);
    if (returnFocus) this.exportTrigger?.nativeElement.focus();
  }
  /** "More formats…": the dialog with every format, the app presets among them. */
  moreFormats() {
    this.closeExportMenu();
    this.openExport();
  }
  /** Downloads the whole binder in one format straight from the menu. */
  async quickExport(option: ExportOption<CollectionExportFormat>): Promise<void> {
    this.closeExportMenu();
    if (this.downloading()) return;
    this.downloading.set(option.format);
    try {
      const name = await downloadFile(this.exportFile(option.format), option.fallbackFile);
      this.toast.show(`${name} downloaded.`, 'success');
    } catch (error) {
      this.toast.error(describeHttpError(error, 'Download failed. Please try again.'));
    } finally {
      this.downloading.set(null);
    }
  }
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    if (!this.menuOpen()) return;
    const target = event.target as Node;
    const inside = [this.exportTrigger, this.exportMenu].some((ref) =>
      ref?.nativeElement.contains(target),
    );
    if (!inside) this.closeExportMenu(false);
  }
  @HostListener('window:resize')
  onResize(): void {
    if (this.menuOpen()) this.placeMenu();
  }
  /**
   * The menu is re-parented to <body>, out of the header's stacking context, so it paints over
   * the command bar and the grid. It hangs right-aligned under the Export button, through the
   * shared `placeMenu()` inside the safe area.
   */
  private placeMenu(): void {
    const rect = this.exportTrigger?.nativeElement.getBoundingClientRect();
    if (!rect) return;
    const at = placeMenu(
      rect,
      { width: MENU_WIDTH, height: MENU_HEIGHT },
      safeAreaBox(this.document),
      {
        align: 'end',
        gap: MENU_GAP,
        edge: MENU_GAP,
      },
    );
    this.menuBox.set({
      top: at.top,
      left: at.left,
      width: Math.min(MENU_WIDTH, at.maxWidth),
      maxHeight: at.maxHeight,
    });
  }
  /** Reloads the open collection after an import or its Undo. */
  refresh() {
    this.store.dispatch(CollectionActions.refreshCollection({ id: this.collection.id }));
  }
  toggleValue() {
    this.preferences.update({ hideCollectionValue: !this.preferences.state().hideCollectionValue });
  }
}
