// CSV and text collection import. Mirrors MtgEngine.Api/Dtos/CollectionImportDtos.cs;
// the contract is described in MtgEngine/CARD_COLLECTION_FEATURE.md, "CSV collection import".

import { CardFinish } from './collection.models';

/** `csv` is this app's own full CSV export (MtgEngine#338). */
export type CollectionImportSource =
  | 'csv'
  | 'manabox'
  | 'moxfield'
  | 'archidekt'
  | 'tcgplayer'
  | 'text';
/** The preview speaks the same three finishes as a collection row (`CARD_FINISHES`). */
export type CollectionImportFinish = CardFinish;
export type CollectionImportBoard = 'main' | 'side' | 'maybe';

/**
 * What the owner recorded on a row. Only the full CSV carries them; every other source reads them
 * as `main` and null, and a commit line sends them back as the preview read them.
 */
export interface CollectionImportOwnerFields {
  board: CollectionImportBoard;
  purchasePrice: number | null;
  currency: string | null;
  tags: string[] | null;
  notes: string | null;
  /**
   * The storage location the row names, by name (MtgEngine#122). A name the owner does not have
   * yet is created by the commit; the preview lists those in `newLocations`.
   */
  location?: string | null;
}

export type CollectionImportCounts = Record<CollectionImportFinish, number>;

export interface CollectionImportPrintingDto {
  /** Present on exact matches and candidates from the selected collection's preview. */
  owned?: CollectionImportCounts | null;
  /**
   * Set by the client on a "Fix name" candidate when the file gave no finish: the finish this
   * printing is counted as. The server's candidates all have the row's own finish.
   */
  finish?: CollectionImportFinish;
  scryfallId: string;
  oracleId: string;
  name: string;
  setCode: string;
  setName: string;
  collectorNumber: string | null;
  imageUriSmall: string | null;
}

export interface CollectionImportRowDto extends CollectionImportOwnerFields {
  /** The row's first line in the file, counting the header as line 1. */
  line: number;
  status: 'matched' | 'ambiguous' | 'unmatched' | 'invalid';
  reason: string | null;
  /** Older previews omit the code, even when the name could not be matched. */
  reasonCode?: string | null;
  /** A text line with no finish defaults to nonfoil. Older previews only carry a reason. */
  finishAssumed?: boolean;
  name: string;
  setCode: string | null;
  collectorNumber: string | null;
  finish: CollectionImportFinish;
  quantity: number;
  language: string;
  condition: string | null;
  oracleId: string | null;
  match: CollectionImportPrintingDto | null;
  candidates: CollectionImportPrintingDto[];
}

export interface CollectionImportPreviewDto {
  source: CollectionImportSource;
  matched: number;
  ambiguous: number;
  unmatched: number;
  invalid: number;
  rows: CollectionImportRowDto[];
  /** The location names a commit of every row would create, in the order the file first names them. */
  newLocations?: string[] | null;
}

export interface CollectionImportLine extends CollectionImportOwnerFields {
  scryfallId: string;
  language: string;
  finish: CollectionImportFinish;
  quantity: number;
  condition: string | null;
  /** The printing's `owned` counts as previewed; the API refuses the import if they moved. */
  seen?: CollectionImportCounts;
}

/** The import sets counts, so a second run of the same file reports every row unchanged. */
export interface CollectionImportResultDto {
  created: number;
  updated: number;
  unchanged: number;
  copies: number;
}
