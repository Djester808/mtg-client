import { formatCount } from '../../utils/format-count';
import { SelectMenuOption } from '../../components/select-menu/select-menu.component';
import { CollectionCardDto, PrintingDto } from '../../models/card.models';
import { printingOption, setCodeOption } from '../../utils/printing-options';
import { finishTotal } from '../../models/card-finishes';
import { CardFinish } from '../../models/collection.models';

/** The tile and the quantity sheet offer only owned printings. */
export class CollectionPrintingOptions {
  // Rows and groups are immutable. Reuse their options until printing details arrive.
  private readonly cache = new WeakMap<
    CollectionCardDto | CollectionCardDto[],
    { printings: PrintingDto[] | null; options: SelectMenuOption[] }
  >();

  forTile(
    card: CollectionCardDto,
    rows: CollectionCardDto[] | undefined,
    printings: PrintingDto[] | null,
  ): SelectMenuOption[] {
    const source = rows ?? card;
    const hit = this.cache.get(source);
    if (hit && hit.printings === printings) return hit.options;

    const options = rows
      ? rows.map((row) => this.groupOption(row, rows.length, printings))
      : this.singleOptions(card, printings);
    this.cache.set(source, { printings, options });
    return options;
  }

  private singleOptions(
    card: CollectionCardDto,
    printings: PrintingDto[] | null,
  ): SelectMenuOption[] {
    const printing = this.lookup(card, printings);
    const value = card.scryfallId ?? card.id;
    if (printing) return [printingOption(printing, { value })];
    const code = card.cardDetails?.setCode;
    return code ? [setCodeOption(value, code)] : [];
  }

  private groupOption(
    row: CollectionCardDto,
    count: number,
    printings: PrintingDto[] | null,
  ): SelectMenuOption {
    // A grouped choice identifies the displayed row, including one without a pinned printing.
    const printing = this.lookup(row, printings);
    const suffix = count > 1 ? ` ×${formatCount(finishTotal(row))}` : '';
    return printing
      ? printingOption(printing, { value: row.id, suffix })
      : setCodeOption(row.id, row.cardDetails?.setCode, suffix);
  }

  /** The finishes the row's printing comes in (MtgEngine#633); null until its printings load. */
  finishes(card: CollectionCardDto, printings: PrintingDto[] | null): readonly CardFinish[] | null {
    return this.lookup(card, printings)?.finishes ?? null;
  }

  private lookup(
    card: CollectionCardDto,
    printings: PrintingDto[] | null,
  ): PrintingDto | undefined {
    return card.scryfallId ? printings?.find((p) => p.scryfallId === card.scryfallId) : undefined;
  }
}
