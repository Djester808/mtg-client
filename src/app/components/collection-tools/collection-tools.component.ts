import { CollectionInsightsComponent } from '../collection-insights/collection-insights.component';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, inject, signal } from '@angular/core';
import { Store } from '@ngrx/store';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionImportComponent } from '../collection-import/collection-import.component';
import { CollectionDetailDto } from '../../models/card.models';
import {
  CollectionApiService,
  CollectionExportFormat,
} from '../../services/collection-api.service';
import { UiPreferencesService } from '../../services/ui-preferences.service';
import { ExportDialogComponent, ExportOption } from '../export-dialog/export-dialog.component';

/**
 * The full CSV first: it is the default and the only one that keeps everything. Then the plain
 * list, then the other apps' CSV layouts, each one their import reads (MtgEngine #117).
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
      'One line per card and finish: the count, the name (*F* foil, *E* etched), then its details. For reading, not for importing.',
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
];

@Component({
  selector: 'app-collection-tools',
  standalone: true,
  imports: [
    CommonModule,
    CollectionInsightsComponent,
    CollectionImportComponent,
    ExportDialogComponent,
  ],
  templateUrl: './collection-tools.component.html',
  styleUrls: ['./collection-tools.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionToolsComponent {
  @Input({ required: true }) collection!: CollectionDetailDto;
  readonly showInsights = signal(false);
  readonly showImport = signal(false);
  readonly showExport = signal(false);
  readonly exportOptions = COLLECTION_EXPORT_OPTIONS;
  /** The open collection's file in one format, for the export dialog. */
  readonly exportFile = (format: string) =>
    this.api.exportCollection(this.collection.id, format as CollectionExportFormat);
  private readonly store = inject(Store);
  private last?: CollectionDetailDto;
  private summary = { value: 0, priced: 0, copies: 0 };
  constructor(
    private api: CollectionApiService,
    public preferences: UiPreferencesService,
  ) {}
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
  /** Reloads the open collection after an import or its Undo. */
  refresh() {
    this.store.dispatch(CollectionActions.refreshCollection({ id: this.collection.id }));
  }
  toggleValue() {
    this.preferences.update({ hideCollectionValue: !this.preferences.state().hideCollectionValue });
  }
}
