import { ResolveFn, Route } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import uk from '../../../../public/i18n/uk.json';
import { fakeAuth } from '../../../testing/auth';
import { routes } from '../../app.routes';
import { SITE_MODES } from '../auth/access';
import { Role } from '../auth/auth.models';
import { AuthService } from '../auth/auth.service';
import { normalizeTranscript } from '../voice/voice-command-matcher';
import {
  PAGES,
  PageId,
  canSee,
  choicesOf,
  pageFor,
  parentOf,
  sectionOf,
  titleOf,
} from './site-map';

const VISITORS: (Role | undefined)[] = [undefined, ...SITE_MODES];
const PAGE_IDS = Object.keys(PAGES) as PageId[];
const translate = (key: string) =>
  key.split('.').reduce((texts, part) => texts[part] as never, uk as Record<string, unknown>);

/** Some pages are called differently in different modes. */
function titleIn(route: Route, mode?: Role): string {
  const { title } = route;
  if (typeof title !== 'function') {
    return String(title);
  }
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: AuthService, useValue: fakeAuth(mode) }],
  });
  return String(
    TestBed.runInInjectionContext(() =>
      (title as ResolveFn<string>)(undefined as never, undefined as never),
    ),
  );
}

describe('site map', () => {
  it.each(VISITORS)('knows the pages of the site by their right names (%s)', (mode) => {
    const auth = fakeAuth(mode);
    for (const page of PAGE_IDS.filter((p) => canSee(auth, p))) {
      const titles = routes
        .filter((r) => `/${r.path}` === PAGES[page].path)
        .map((r) => titleIn(r, mode));
      expect(titles).toContain(`pages.${page}`);
    }
  });

  it('gives a person with a device the four parts of the site they asked for', () => {
    const auth = fakeAuth('user');
    const names = (page: string) => choicesOf(auth, page).map((c) => translate(titleOf(c)));
    expect(names('home')).toEqual(['Конфігурація пристрою', 'Підтримка', 'Профіль']);
    expect(names('device').slice(0, 2)).toEqual(['Моделі ком’юніті', 'Моя модель']);
    expect(names('model')).toEqual([
      'Поточні предмети для розпізнавання',
      'Додати предмети для розпізнавання',
    ]);
    expect(choicesOf(auth, 'addItems')).toEqual(['itemNew', 'provided']);
    expect(choicesOf(auth, 'profile')).toContain('billing');
    expect(choicesOf(auth, 'profile')).toContain('logout');
  });

  it.each([undefined, 'user', 'helper', 'annotator', 'support'] as const)(
    'never offers more than five things at once (%s)',
    (mode) => {
      const auth = fakeAuth(mode);
      for (const page of PAGE_IDS) {
        expect(choicesOf(auth, page).length, page).toBeLessThanOrEqual(5);
      }
    },
  );

  it.each(VISITORS)('describes everything it offers and opens it by its name (%s)', (mode) => {
    const auth = fakeAuth(mode);
    const commands = uk.voice.commands as Record<string, string[]>;
    for (const choice of PAGE_IDS.flatMap((p) => choicesOf(auth, p))) {
      expect(uk.choices, choice).toHaveProperty(choice);
      const title = normalizeTranscript(translate(titleOf(choice)) as unknown as string);
      expect(commands[choice].map(normalizeTranscript), choice).toContain(title);
    }
  });

  it.each(VISITORS)('leads from the home page to every page of the mode (%s)', (mode) => {
    const auth = fakeAuth(mode);
    const seen = new Set<string>(['home']);
    for (const page of seen) {
      choicesOf(auth, page).forEach((c) => seen.add(c));
    }
    // Opened from the pages where they are needed.
    const inner: PageId[] = [
      'setPassword',
      'datasetNew',
      'starter',
      'trainingPlace',
      'supportQueue',
    ];
    const missing = PAGE_IDS.filter((p) => canSee(auth, p) && !seen.has(p) && !inner.includes(p));
    expect(missing).toEqual([]);
  });

  it('knows the way back and the part of the menu', () => {
    const user = fakeAuth('user');
    expect(parentOf(user, 'provided')).toBe('addItems');
    expect(parentOf(user, 'item')).toBe('items');
    expect(parentOf(user, 'itemNew')).toBe('addItems');
    expect(parentOf(user, 'device')).toBeNull();
    expect(sectionOf(user, 'provided')).toBe('device');
    expect(sectionOf(user, 'testPayment')).toBe('profile');
    expect(sectionOf(user, 'home')).toBe('home');
    expect(parentOf(fakeAuth('helper'), 'datasetNew')).toBe('datasets');
    expect(parentOf(fakeAuth('support'), 'ticket')).toBe('supportQueue');
  });

  it('finds the page that does the same in the current mode', () => {
    expect(pageFor(fakeAuth('user'), 'datasets')).toBe('items');
    expect(pageFor(fakeAuth('helper'), 'datasets')).toBe('datasets');
    expect(pageFor(fakeAuth('user'), 'training')).toBeNull();
    expect(pageFor(fakeAuth('user'), 'models')).toBeNull();
    expect(pageFor(fakeAuth(), 'profile')).toBeNull();
  });
});
