import { TranslocoService } from '@jsverse/transloco';
import { Configuration } from '../devices/devices.models';
import { ThingList } from '../things/things';

/**
 * What the person should know about the training of a configuration; empty when there was none, or when
 * all it was for has been taken out of the configuration since.
 */
export function trainingNote(
  { training, things: known, items }: Pick<Configuration, 'training' | 'things' | 'items'>,
  things: ThingList,
  i18n: TranslocoService,
): string {
  if (!training) {
    return '';
  }
  const learned = training.things.filter(
    (key) => known.includes(key) || items.some((i) => i.classKey === key),
  );
  if (learned.length === 0) {
    return '';
  }
  const names = learned.map((key) => things.nameOf(key)).join(', ');
  const note = training.finishedAt
    ? i18n.translate('configurations.learned', { names })
    : i18n.translate('configurations.learning', {
        names,
        time: timeOf(training.expectedAt, i18n.getActiveLang()),
      });
  return training.demo ? `${note} ${i18n.translate('configurations.demo')}` : note;
}

/** The things that a device cannot look for yet; empty when it can look for all of them. */
export function unknownNote(
  keys: readonly string[],
  things: ThingList,
  i18n: TranslocoService,
): string {
  const names = keys.map((key) => things.nameOf(key)).join(', ');
  return names && i18n.translate('configurations.unknown', { names });
}

/** "18:40" today, with the date on another day. */
export function timeOf(at: string, lang: string, now = new Date()): string {
  const date = new Date(at);
  const isToday = date.toDateString() === now.toDateString();
  return new Intl.DateTimeFormat(lang, {
    ...(isToday ? {} : { dateStyle: 'long' }),
    timeStyle: 'short',
  }).format(date);
}
