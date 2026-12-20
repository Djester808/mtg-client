import { Pipe, PipeTransform } from '@angular/core';
import { FinishInfo, finishInfo } from '../models/card-finishes';
import { CardFinish } from '../models/collection.models';

/**
 * `{{ ('foil' | finish).glyph }}`, `{{ ('nonfoil' | finish).label }}`: a template names or draws a
 * finish from `CARD_FINISHES` instead of spelling it.
 */
@Pipe({ name: 'finish', standalone: true, pure: true })
export class FinishPipe implements PipeTransform {
  transform(finish: CardFinish): FinishInfo {
    return finishInfo(finish);
  }
}
