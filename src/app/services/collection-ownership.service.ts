import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { storedAuth } from './auth-storage';
import { CollectionCardsChangedDto } from '../models/collection.models';
import { FinishCounts } from '../models/card-finishes';
export interface OwnedPrinting {
  oracleId: string;
  scryfallId: string | null;
  language: string;
  quantity: number;
  quantityFoil: number;
  quantityEtched?: number;
}
/** The copies one collection row holds, as the server last reported them. */
export type OwnedRow = Pick<OwnedPrinting, 'oracleId' | 'scryfallId'> &
  FinishCounts & { id: string };
@Injectable({ providedIn: 'root' })
export class CollectionOwnershipService {
  private readonly http = inject(HttpClient);
  private readonly index = signal<Record<
    string,
    { normal: number; foil: number; etched: number }
  > | null>(null);
  /** Rows the server has shown, by id, so a later answer for one moves the counts by the difference. */
  private readonly rows = new Map<string, OwnedRow>();
  /** A lookup or a previous page may remember rows outside the page being edited. */
  private pageIds = new Set<string>();
  private owner: string | null = null;
  private pending = false;
  private version = 0;
  /** Drops everything the last account's pages showed when another account signs in. */
  private follow(): string | null {
    const owner = storedAuth('auth_username');
    if (owner !== this.owner) {
      this.owner = owner;
      this.index.set(null);
      this.rows.clear();
      this.pageIds.clear();
      this.pending = false;
      this.version++;
    }
    return owner;
  }
  ensure(): void {
    const owner = this.follow();
    if (!owner || !storedAuth('auth_token') || this.index() || this.pending) return;
    this.pending = true;
    const version = this.version;
    this.http.get<OwnedPrinting[]>('/api/collections/owned').subscribe({
      next: (rows) => {
        if (version !== this.version) return;
        const index: Record<string, { normal: number; foil: number; etched: number }> = {};
        for (const row of rows)
          for (const key of [
            row.oracleId + '|@all',
            row.oracleId + '|' + (row.scryfallId ?? '@unpinned'),
          ]) {
            const count = index[key] ?? { normal: 0, foil: 0, etched: 0 };
            index[key] = {
              normal: count.normal + row.quantity,
              foil: count.foil + row.quantityFoil,
              etched: count.etched + (row.quantityEtched ?? 0),
            };
          }
        this.index.set(index);
        this.pending = false;
      },
      error: () => {
        if (version === this.version) this.pending = false;
      },
    });
  }
  invalidate(): void {
    this.version++;
    this.pending = false;
    this.rows.clear();
    this.pageIds.clear();
    this.index.set(null);
    this.ensure();
  }
  /** Notes what the server says these rows hold now, without changing any count. */
  remember(rows: readonly OwnedRow[], page = false): void {
    this.follow();
    if (page) this.pageIds = new Set(rows.map((r) => r.id));
    for (const row of rows) this.rows.set(row.id, row);
  }
  /**
   * Copies moved between two of the account's own collections. `/owned` sums every one of
   * them, so no count changes; only which rows hold the copies does. A row that left folded
   * into a row of its printing that the answer may not name (a bulk move, MtgEngine#339),
   * so every remembered row of that printing is forgotten: its next change reloads.
   */
  relocate(rows: readonly OwnedRow[], removedIds: readonly string[]): void {
    for (const id of removedIds) {
      const gone = this.rows.get(id);
      if (gone)
        for (const [key, row] of this.rows)
          if (row.oracleId === gone.oracleId && row.scryfallId === gone.scryfallId)
            this.rows.delete(key);
    }
    this.remember(rows);
  }
  private pageHasFold({ rows, removedIds }: CollectionCardsChangedDto): boolean {
    return (
      rows.length === 1 &&
      removedIds.length > 0 &&
      this.pageIds.has(rows[0].id) &&
      removedIds.every((id) => this.pageIds.has(id))
    );
  }
  /**
   * Moves the counts by what a card change did (MtgEngine#115): the rows as the server
   * answered and the ids that left. `created` says the answered rows did not exist before.
   * A null summary is a deck, whose cards are not owned. A fold identifies both sides
   * without a summary. With neither (an older API), unknown previous copies or the index
   * still loading, it reloads instead.
   * With no index asked for yet it only notes the rows: the first badge loads it fresh.
   */
  applyChanges(changes: CollectionCardsChangedDto | null, created = false): void {
    if (changes?.summary === null) return;
    this.follow();
    const index = this.index();
    const known = changes && (changes.summary !== undefined || this.pageHasFold(changes));
    if (known && !index && !this.pending) {
      for (const id of changes.removedIds) this.rows.delete(id);
      this.remember(changes.rows);
      return;
    }
    const unknown = (id: string) => !created && !this.rows.has(id);
    if (
      !known ||
      !index ||
      changes.rows.some((row) => unknown(row.id)) ||
      changes.removedIds.some(unknown)
    ) {
      this.invalidate();
      return;
    }
    const next = { ...index };
    const move = (row: OwnedRow, sign: number) => {
      for (const key of [
        row.oracleId + '|@all',
        row.oracleId + '|' + (row.scryfallId ?? '@unpinned'),
      ]) {
        const count = next[key] ?? { normal: 0, foil: 0, etched: 0 };
        next[key] = {
          normal: count.normal + sign * row.quantity,
          foil: count.foil + sign * row.quantityFoil,
          etched: count.etched + sign * (row.quantityEtched ?? 0),
        };
      }
    };
    for (const id of changes.removedIds) {
      move(this.rows.get(id)!, -1);
      this.rows.delete(id);
    }
    for (const row of changes.rows) {
      const before = this.rows.get(row.id);
      if (before) move(before, -1);
      move(row, 1);
      this.rows.set(row.id, row);
    }
    this.index.set(next);
  }
  count(
    oracle: string,
    printing?: string | null,
  ): { normal: number; foil: number; etched: number } | null {
    if (storedAuth('auth_username') !== this.owner || !storedAuth('auth_token')) return null;
    const index = this.index();
    return index
      ? (index[oracle + '|' + (printing === undefined ? '@all' : (printing ?? '@unpinned'))] ?? {
          normal: 0,
          foil: 0,
          etched: 0,
        })
      : null;
  }
}
