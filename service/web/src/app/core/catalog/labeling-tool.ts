import { DOCUMENT, InjectionToken, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { catalogErrorKey } from './catalog-errors';

/** Where the web app itself is open. */
export const SITE_HOST = new InjectionToken<string>('SITE_HOST', {
  factory: () => inject(DOCUMENT).location.hostname,
});

const isLocal = (host: string) => host === 'localhost' || host === '127.0.0.1';

/** A public site has no public Label Studio: it holds the photos of all users, so the team opens it through a tunnel. */
export const isTeamOnly = (labelingUrl: string, siteHost: string): boolean =>
  isLocal(new URL(labelingUrl).hostname) && !isLocal(siteHost);

/** Why the labels could not be sent for review; `progress` when photos are left. */
export function submitProblem(error: unknown): {
  key: string;
  params?: Record<string, unknown>;
  progress?: { done: number; total: number };
} {
  const body = error instanceof HttpErrorResponse ? error.error : null;
  if (body?.code === 'LabelingIncomplete') {
    const progress = { done: body.done, total: body.total };
    return { key: 'labeling.incomplete', params: progress, progress };
  }
  if (body?.code === 'ClassWithoutPhotos') {
    return { key: 'labeling.classWithoutPhotos', params: { classes: body.classes.join(', ') } };
  }
  return { key: catalogErrorKey(error) };
}
