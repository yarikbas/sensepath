import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

/**
 * The date with the time, or only the day, in the active UI language, using the browser's own locale
 * data (Intl). A moment of this year goes without the year: it is shorter to read and to listen to.
 */
@Pipe({ name: 'localDate', pure: false })
export class LocalDatePipe implements PipeTransform {
  private readonly i18n = inject(TranslocoService);

  transform(value: string | null | undefined, only?: 'day'): string {
    if (!value) {
      return '';
    }
    const date = new Date(value);
    const isThisYear = date.getFullYear() === new Date().getFullYear();
    return new Intl.DateTimeFormat(
      this.i18n.getActiveLang(),
      only
        ? { dateStyle: 'long' }
        : isThisYear
          ? { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }
          : { dateStyle: 'long', timeStyle: 'short' },
    ).format(date);
  }
}
