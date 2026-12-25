import { HttpEventType, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { filter, map, switchMap, take } from 'rxjs';

type Names = Readonly<Record<string, string>>;

/**
 * The services keep the classes of the shared library with Ukrainian names. In another language they are named here,
 * once for every page. A key of the library always means the same class: nobody can take it for an own one.
 */
export const libraryNamesInterceptor: HttpInterceptorFn = (request, next) => {
  const i18n = inject(TranslocoService);
  if (!request.url.startsWith('/api/') || i18n.getActiveLang() === 'uk') {
    return next(request);
  }
  return i18n.selectTranslation().pipe(
    filter((texts) => Object.keys(texts).length > 0),
    take(1),
    map(() => i18n.translateObject('library') as Names),
    switchMap((names) =>
      next(request).pipe(
        map((event) =>
          event.type === HttpEventType.Response
            ? event.clone({ body: renamed(event.body, names) })
            : event,
        ),
      ),
    ),
  );
};

function renamed(value: unknown, names: Names): unknown {
  if (Array.isArray(value)) {
    return value.map((v) => renamed(v, names));
  }
  if (typeof value !== 'object' || value === null || value instanceof Blob) {
    return value;
  }
  const copy = Object.fromEntries(
    Object.entries(value).map(([field, v]) => [
      field,
      field === 'classNames' ? withNames(v, names) : renamed(v, names),
    ]),
  );
  const key = copy['key'];
  return typeof key === 'string' && 'name' in copy && Object.hasOwn(names, key)
    ? { ...copy, name: names[key] }
    : copy;
}

/** Names by class key, as they come with a model. */
function withNames(value: unknown, names: Names): unknown {
  return typeof value !== 'object' || value === null
    ? value
    : Object.fromEntries(
        Object.entries(value).map(([key, name]) => [
          key,
          Object.hasOwn(names, key) ? names[key] : name,
        ]),
      );
}
