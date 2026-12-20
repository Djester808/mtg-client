import { Pipe, PipeTransform } from '@angular/core';
import { PrintingDto } from '../../models/card.models';

type Printed = Pick<PrintingDto, 'setCode' | 'setName' | 'collectorNumber'>;

/** The set code as a thumb shows it: the one source of the visible text and of the start of its name. */
export function printingCode(p: Pick<PrintingDto, 'setCode'>): string {
  return p.setCode.toUpperCase();
}

/** The visible set code, `M11`. The template prints this, so the name below cannot drift from it. */
@Pipe({ name: 'printingCode', standalone: true })
export class PrintingCodePipe implements PipeTransform {
  transform(p: Pick<PrintingDto, 'setCode'>): string {
    return printingCode(p);
  }
}

/**
 * What a printing is called to a screen reader and in its tooltip: the visible set code first,
 * then the set's name and collector number (`M11, Magic 2011 #149`). WCAG 2.5.3 (Label in Name)
 * needs the text a thumb shows at the start of its name, so a speech-input user who says
 * "click M11" reaches it (MtgEngine#568). A set with no name has only its code to say, so the code
 * is not repeated. Pure, so each printing's label is worked out once.
 */
@Pipe({ name: 'printingLabel', standalone: true })
export class PrintingLabelPipe implements PipeTransform {
  transform(p: Printed): string {
    const code = printingCode(p);
    const number = p.collectorNumber ? ' #' + p.collectorNumber : '';
    return (p.setName ? code + ', ' + p.setName : code) + number;
  }
}
