import { Pipe, PipeTransform } from '@angular/core';
import { PrintingDto } from '../../models/card.models';

/**
 * What a printing is called: the set's name, then its collector number. The thumb shows only the
 * set code and a picture, so this is the whole of what a screen reader says and what the tooltip
 * shows; the code is not repeated beside it (MtgEngine#568). A set with no name falls back to
 * its code. Pure, so each printing's label is worked out once.
 */
@Pipe({ name: 'printingLabel', standalone: true })
export class PrintingLabelPipe implements PipeTransform {
  transform(p: Pick<PrintingDto, 'setCode' | 'setName' | 'collectorNumber'>): string {
    return (p.setName || p.setCode) + (p.collectorNumber ? ' #' + p.collectorNumber : '');
  }
}
