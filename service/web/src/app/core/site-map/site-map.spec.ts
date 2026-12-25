import uk from '../../../../public/i18n/uk.json';
import { fakeAuth } from '../../../testing/auth';
import { routes } from '../../app.routes';
import { SITE_MODES } from '../auth/access';
import { Role } from '../auth/auth.models';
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

describe('site map', () => {
  it.each(VISITORS)('knows the pages of the site by their right names (%s)', (mode) => {
    const auth = fakeAuth(mode);
    for (const page of PAGE_IDS.filter((p) => canSee(auth, p))) {
      const route = routes.find((r) => `/${r.path}` === PAGES[page].path);
      expect(route?.title).toBe(`pages.${page}`);
    }
  });

  it('gives a person with a device the five parts of the site they asked for', () => {
    const auth = fakeAuth('user');
    const names = (page: string) => choicesOf(auth, page).map((c) => translate(titleOf(c)));
    expect(names('home')).toEqual([
      'Мої конфігурації',
      'Мої предмети',
      'Мій пристрій',
      'Підтримка',
      'Профіль',
    ]);
    expect(names('configurations')).toEqual(['Нова конфігурація', 'Каталог речей']);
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
    const inner: PageId[] = ['setPassword', 'datasetNew', 'starter', 'trainingPlace'];
    const missing = PAGE_IDS.filter((p) => canSee(auth, p) && !seen.has(p) && !inner.includes(p));
    expect(missing).toEqual([]);
  });

  it('knows the way back and the part of the menu', () => {
    const user = fakeAuth('user');
    expect(parentOf(user, 'configuration')).toBe('configurations');
    expect(parentOf(user, 'item')).toBe('items');
    expect(parentOf(user, 'settings')).toBe('device');
    expect(parentOf(user, 'device')).toBeNull();
    expect(sectionOf(user, 'itemNew')).toBe('items');
    expect(sectionOf(user, 'testPayment')).toBe('profile');
    expect(sectionOf(user, 'home')).toBe('home');
    expect(parentOf(fakeAuth('helper'), 'datasetNew')).toBe('datasets');
    expect(parentOf(fakeAuth('support'), 'supportAnswer')).toBe('supportQueue');
  });

  it('finds the page that does the same in the current mode', () => {
    expect(pageFor(fakeAuth('user'), 'datasets')).toBe('items');
    expect(pageFor(fakeAuth('helper'), 'datasets')).toBe('datasets');
    expect(pageFor(fakeAuth('user'), 'training')).toBeNull();
    expect(pageFor(fakeAuth('user'), 'models')).toBeNull();
    expect(pageFor(fakeAuth(), 'profile')).toBeNull();
  });
});
