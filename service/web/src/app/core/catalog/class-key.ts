import { inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

const MAX_KEY = 50;

/**
 * Makes the key of a class from its name, "Мій гаманець" → "mii-hamanets": people should not have to invent it.
 * Empty when nothing in the name can be written in Latin letters.
 */
export function injectClassKey(): (name: string) => string {
  const i18n = inject(TranslocoService);
  return (name) => {
    const latin = i18n.translateObject('latin') as Record<string, string>;
    return [...name.trim().toLocaleLowerCase()]
      .map((c) => latin[c] ?? c)
      .join('')
      .replace(/['’ʼ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, MAX_KEY)
      .replace(/^-+|-+$/g, '');
  };
}
