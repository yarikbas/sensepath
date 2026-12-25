/**
 * The built site with made-up answers of the services, so that a use case can be walked without the
 * cluster: node usability/mock-site.mjs <folder with the build> [port]
 * The state is new after `GET /mock/reset?packages=0&devices=1`.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const NOW = '2026-12-24T09:00:00Z';
const LATER = '2099-01-01T00:00:00Z';
const token = `x.${Buffer.from(JSON.stringify({ sub: 'u1' })).toString('base64url')}.x`;
const TOKENS = {
  accessToken: token,
  accessTokenExpiresAt: LATER,
  refreshToken: 'r1',
  refreshTokenExpiresAt: LATER,
  tokenType: 'Bearer',
};
const JOYSTICK = {
  previousMode: 'up',
  nextMode: 'down',
  scrollBack: 'left',
  scrollForward: 'right',
  confirm: 'center',
  volumeUp: 'hold-up',
  volumeDown: 'hold-down',
  cancel: 'hold-left',
  repeat: 'hold-right',
  pushToTalk: 'hold-center',
  status: 'double-center',
  powerOff: 'long-center',
};
const MODEL = {
  id: 'm1',
  name: 'SensePath (v3)',
  title: '',
  purpose: 'Home',
  author: null,
  mine: false,
  quality: { photos: 40, items: [{ label: 'keys', objects: 40, found: 36, named: 38 }] },
  version: 3,
  labels: ['keys', 'phone', 'cup'],
  hasBlob: true,
  publishedAt: NOW,
  starter: true,
};
const CLASSES = [
  ['c1', 'keys', 'Ключі'],
  ['c3', 'phone', 'Телефон'],
  ['c2', 'cup', 'Чашка'],
].map(([id, key, name]) => ({ id, key, name, library: true }));

function newState(options = {}) {
  const pack = { id: 'p1', modelId: 'm1', modelName: 'SensePath (v3)', modelVersion: 3, configVersion: 1, personalItems: [], status: 'Ready', sizeBytes: 2.5e6, sha256: 'ab'.repeat(32), error: null, requestedAt: NOW, readyAt: NOW };
  const device = { id: 'd1', name: 'Мій пристрій', pairedAt: NOW, lastSeenAt: NOW, revoked: false, installedPackageId: 'p1' };
  return {
    packages: options.packages === '0' ? [] : [pack],
    devices: options.devices === '0' ? [] : [device],
    settings: { language: 'uk', voice: 'uk_UA-ukrainian_tts-medium', speechRate: 1, volume: 80, uncertainty: 'words', confidenceThreshold: 0.5, direction: 'sides', activeClasses: [], joystick: JOYSTICK },
    version: 1,
    tickets: [],
    consentAt: null,
    images: [],
    item: null,
  };
}

export function startSite(folder, port = 0) {
  const root = resolve(folder);
  let state = newState();

  const answers = {
    'POST /identity/auth/register': () => ({ codeId: 'l1' }),
    'POST /identity/auth/code': () => ({ codeId: 'l1' }),
    'POST /identity/auth/code/confirm': () => TOKENS,
    'POST /identity/auth/set-password': () => TOKENS,
    'POST /identity/auth/refresh': () => TOKENS,
    'POST /identity/auth/logout': () => ({}),
    'GET /identity/users/me': () => ({ id: 'u1', email: 'olena@example.com', displayName: 'Олена', preferredLanguage: 'uk', roles: ['user'] }),
    'POST /identity/users/me/delete': () => ({}),
    'GET /billing/account': () => ({ status: 'trial', trialEndsAt: LATER, paidUntil: null, activeUntil: LATER, creditCents: 0, ownsDevice: true, prices: { deviceCents: 19900, monthlyCents: 500, trialDays: 30, currency: 'EUR', minimumCents: 0, provider: 'Fake' } }),
    'POST /billing/subscription': () => ({ payment: null, checkout: { url: '/billing/test-payment', fields: { order_id: 'o1', amount: '5.00', currency: 'EUR', description: 'SensePath' } } }),
    'POST /billing/test-payment': () => ({}),
    'GET /billing/payments': () => [],
    'GET /billing/contributions': () => [],
    'GET /devices/config': () => ({ version: state.version, settings: state.settings, createdAt: NOW }),
    'PUT /devices/config': (body) => {
      state.settings = body;
      return { version: ++state.version, settings: body, createdAt: NOW };
    },
    'POST /devices/pairing-codes': () => ({ code: '482913', expiresAt: LATER }),
    'GET /devices/devices': () => state.devices,
    'GET /devices/deliveries': () => [],
    'GET /devices/models': () => [MODEL],
    'GET /devices/personal-items': () => [],
    'GET /devices/packages': () => state.packages,
    'POST /devices/packages': () => {
      const pack = { ...newState().packages[0], id: 'p2', status: 'Requested', readyAt: null };
      state.packages = [pack, ...state.packages];
      return pack;
    },
    'GET /catalog/classes': () => CLASSES,
    'GET /catalog/datasets': () => ({ items: [], total: 0, page: 1, pageSize: 100 }),
    'POST /catalog/datasets': (body) => (state.item = dataset(body)),
    'GET /catalog/datasets/i1': () => (state.item ??= dataset({ name: 'Мої ключі', classIds: ['c1'] })),
    'GET /catalog/datasets/i1/images': () => state.images,
    'POST /catalog/datasets/i1/images': (body) => {
      const id = `f${state.images.length + 1}`;
      state.images = [...state.images, { id, fileName: body.fileName, contentType: body.contentType, sizeBytes: 100, status: 'Processed', downloadUrl: null, thumbnailUrl: null, width: 640, height: 480, facesBlurred: 0, duplicateOf: null, rejection: null, createdAt: NOW }];
      return { id, uploadUrl: '/api/storage', contentType: body.contentType, expiresAt: LATER };
    },
    'PUT /storage': () => ({}),
    'POST /catalog/datasets/i1/personal/ready': () => (state.item = { ...state.item, status: 'Ready' }),
    'GET /catalog/photo-consent': () => ({ givenAt: state.consentAt }),
    'POST /catalog/photo-consent': () => ({ givenAt: (state.consentAt = NOW) }),
    'GET /support/tickets': () => state.tickets,
    'POST /support/tickets': (body) => {
      const ticket = { id: 't1', subject: body.subject, status: 'open', createdAt: NOW, updatedAt: NOW, unread: false, messages: [] };
      state.tickets = [ticket];
      return ticket;
    },
    'GET /support/tickets/t1': () => state.tickets[0],
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/mock/reset') {
      state = newState(Object.fromEntries(url.searchParams));
      response.end('ok');
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      const path = url.pathname.slice(4);
      const answer = /\/images\/f\d\/complete$/.test(path)
        ? () => state.images.at(-1)
        : answers[`${request.method} ${path}`];
      const chunks = [];
      for await (const chunk of request) {
        chunks.push(chunk);
      }
      const json = request.headers['content-type']?.startsWith('application/json');
      const body = json && chunks.length ? JSON.parse(Buffer.concat(chunks).toString() || 'null') : null;
      if (!answer) {
        console.error('No answer for', request.method, url.pathname);
      }
      response.writeHead(answer ? 200 : 404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(answer ? answer(body) : {}));
      return;
    }
    const wanted = normalize(join(root, decodeURIComponent(url.pathname)));
    const file = wanted.startsWith(root) && extname(wanted) ? wanted : join(root, 'index.html');
    try {
      const content = await readFile(file);
      response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
      response.end(content);
    } catch {
      response.writeHead(404);
      response.end();
    }
  });
  return new Promise((ready) =>
    server.listen(port, '127.0.0.1', () =>
      ready({ url: `http://localhost:${server.address().port}`, close: () => server.close() }),
    ),
  );
}

function dataset(body) {
  const classes = CLASSES.filter((c) => body.classIds?.includes(c.id));
  return { id: 'i1', name: body.name, description: null, status: 'Draft', classes, createdAt: NOW, updatedAt: NOW, kind: 'personal' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { url } = await startSite(process.argv[2], Number(process.argv[3] ?? 4300));
  console.log(url);
}
