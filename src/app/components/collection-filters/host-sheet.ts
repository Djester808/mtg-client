import { FilterToken } from './filter-tokens';

/**
 * A page whose filters are not `CardFilters`: it projects its own controls into the sheet
 * (`[cfSheet]`) and says what is chosen. The button, sheet, chips, Back and focus stay the
 * collection's.
 */
export interface HostSheet {
  /** Marks this sheet's history entry: a page with two sheets must not open one for the other. */
  key: string;
  /** What is filtered: the badge counts these and each one is a chip. */
  tokens: FilterToken[];
  /** The count beside the sheet's heading. */
  count: string;
  clear(): void;
  /**
   * For a page that keeps its filters in the address. Asked as the sheet closes, it returns
   * what writes the address again: giving the sheet's history entry back lands on the address
   * from before the sheet opened.
   */
  keepAddress(): () => void;
}
