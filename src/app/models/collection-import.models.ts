// CSV collection import (MtgEngine#116). Mirrors MtgEngine.Api/Dtos/CollectionImportDtos.cs;
// the contract is described in MtgEngine/CARD_COLLECTION_FEATURE.md, "CSV collection import".

export type CollectionImportSource = 'manabox' | 'moxfield' | 'archidekt' | 'tcgplayer';
export type CollectionImportFinish = 'nonfoil' | 'foil' | 'etched';

export interface CollectionImportPrintingDto {
  scryfallId: string;
  oracleId: string;
  name: string;
  setCode: string;
  setName: string;
  collectorNumber: string | null;
  imageUriSmall: string | null;
}

export interface CollectionImportRowDto {
  /** The row's first line in the file, counting the header as line 1. */
  line: number;
  status: 'matched' | 'ambiguous' | 'unmatched' | 'invalid';
  reason: string | null;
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
}

export interface CollectionImportLine {
  scryfallId: string;
  language: string;
  finish: CollectionImportFinish;
  quantity: number;
  condition: string | null;
}

/** The import sets counts, so a second run of the same file reports every row unchanged. */
export interface CollectionImportResultDto {
  created: number;
  updated: number;
  unchanged: number;
  copies: number;
}
