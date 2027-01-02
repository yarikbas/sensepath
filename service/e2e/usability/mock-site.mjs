/**
 * The built site with made-up answers of the services, so that a use case can be walked without the
 * cluster: node usability/mock-site.mjs <folder with the build> [port]
 * The state is new after `GET /mock/reset?new=1`.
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
  labels: ['keys', 'phone', 'cup', 'glasses', 'remote-control', 'bottle', 'chair'],
  hasBlob: true,
  publishedAt: NOW,
  starter: true,
};
const MODELS = [
  MODEL,
  { ...MODEL, id: 'm2', name: 'Кухня (v1)', title: 'Кухня', purpose: 'Kitchen', author: 'Марія', version: 1, labels: ['cup', 'spoon', 'bottle'], starter: false },
];
const CLASSES = [
  ['keys', 'Ключі'],
  ['phone', 'Телефон'],
  ['cup', 'Чашка'],
  ['wallet', 'Гаманець'],
  ['glasses', 'Окуляри'],
  ['umbrella', 'Парасоля'],
  ['remote-control', 'Пульт'],
  ['bottle', 'Пляшка'],
  ['headphones', 'Навушники'],
  ['chair', 'Стілець'],
  ['spoon', 'Ложка'],
  ['bag', 'Сумка'],
].map(([key, name], i) => ({ id: `c${i + 1}`, key, name, library: true }));
const SUMMARY = { classCount: 1, updatedAt: NOW, returned: false, classes: [], photos: 6, checked: 0 };
const ITEM = { ...SUMMARY, id: 'i9', name: 'Мій гаманець', status: 'Ready', kind: 'personal', classIds: ['c4'] };
const CONFIGURATION = {
  id: 'k1',
  name: 'Дім',
  modelId: 'm1',
  modelName: 'SensePath (v3)',
  things: ['keys', 'phone', 'cup', 'glasses'],
  items: [{ itemId: 'i9', classKey: 'wallet' }],
  revision: 1,
  updatedAt: NOW,
  training: null,
  unknown: [],
};

const ANSWERED = {
  id: 't7', subject: 'Пристрій мовчить', status: 'answered', ownerId: 'u1', ownerName: 'Олена', createdAt: NOW, updatedAt: NOW, closedAt: null, messageCount: 2, lastFromStaff: true, urgent: false, helped: null,
  messages: [
    { id: 'a1', authorName: 'Олена', fromStaff: false, mine: true, text: 'Після оновлення не говорить.', sentAt: NOW },
    { id: 'a2', authorName: 'Підтримка', fromStaff: true, mine: false, text: 'Перезапустіть пристрій: тримайте центральну кнопку десять секунд.', sentAt: NOW },
  ],
};

const FINISHED = { ...ANSWERED, id: 't6', subject: 'Не приходить лист', status: 'closed', closedAt: NOW, messages: ANSWERED.messages.map((m) => ({ ...m, id: `b${m.id}`, text: m.mine ? 'Лист зі словами не приходить.' : 'Лист потрапив у «Спам». Позначте його як потрібний.' })) };
const QUESTIONS = [
  ['Чому пристрій мовчить?', 'Спершу перевірте гучність і навушники. Пристрій також мовчить про річ, якої немає у вашій конфігурації.'],
  ['Чи працює пристрій без інтернету?', 'Так. Інтернет потрібен лише для сайту і для завантаження конфігурації.'],
  ['Чому не приходить лист із трьома словами?', 'Зачекайте кілька хвилин і перевірте папку «Спам».'],
  ['Що робити, якщо пристрій загубився?', 'Від’єднайте його від акаунта на сторінці «Мій пристрій».'],
  ['Коли мені відповідять?', 'Підтримка починає з термінових звернень.'],
].map(([question, answer], i) => ({ id: `q${i + 1}`, language: 'uk', question, answer }));

/** `new=1`: a person who has just come; `devices=0`: everything but a device; `items=0`: no own things;
 * `news=1`: support has answered. */
function newState(options = {}) {
  const pack = { id: 'p1', modelId: 'm1', modelName: 'SensePath (v3)', modelVersion: 3, configVersion: 1, personalItems: [], status: 'Ready', sizeBytes: 2.5e6, sha256: 'ab'.repeat(32), error: null, requestedAt: NOW, readyAt: NOW, configurationId: 'k1', configurationName: 'Дім', configurationRevision: 1 };
  const device = { id: 'd1', name: 'SensePath', pairedAt: NOW, lastSeenAt: NOW, revoked: false, installedPackageId: 'p1' };
  const isNew = options.new === '1';
  return {
    configurations: isNew ? [] : [CONFIGURATION],
    packages: isNew || options.devices === '0' ? [] : [pack],
    devices: isNew || options.devices === '0' ? [] : [device],
    settings: { language: 'uk', voice: 'uk_UA-ukrainian_tts-medium', speechRate: 1, volume: 80, uncertainty: 'words', confidenceThreshold: 0.5, direction: 'sides', activeClasses: [], joystick: JOYSTICK },
    version: 1,
    tickets: options.news === '1' ? structuredClone([ANSWERED, FINISHED]) : [],
    consentAt: null,
    images: [],
    classes: [...CLASSES],
    datasets: isNew || options.items === '0' ? [] : [ITEM],
  };
}

export function startSite(folder, port = 0) {
  const root = resolve(folder);
  let state = newState();

  const answers = {
    'POST /identity/auth/login': () => ({ codeId: 'l1' }),
    'POST /identity/auth/login/resend': () => ({ codeId: 'l2' }),
    'POST /identity/auth/register': () => ({ codeId: 'l1' }),
    'POST /identity/auth/code': () => ({ codeId: 'l1' }),
    'POST /identity/auth/code/confirm': () => TOKENS,
    'POST /identity/auth/set-password': () => null,
    'POST /identity/auth/refresh': () => TOKENS,
    'POST /identity/auth/logout': () => ({}),
    'GET /identity/users/me': () => ({ id: 'u1', email: 'olena@example.com', displayName: 'Олена', preferredLanguage: 'uk', roles: ['user'] }),
    'POST /identity/users/me/delete': () => ({}),
    'POST /identity/users/me/delete/code': () => ({ codeId: 'l1' }),
    'GET /billing/account': () => ({ status: 'trial', trialEndsAt: LATER, paidUntil: null, activeUntil: LATER, creditCents: 0, prices: { monthlyCents: 500, trialDays: 30, currency: 'EUR', minimumCents: 0, provider: 'Fake' } }),
    'POST /billing/subscription': () => ({ payment: null, checkout: { url: '/billing/test-payment', fields: { order_id: 'o1', amount: '5.00', currency: 'EUR', description: 'SensePath' } } }),
    'POST /billing/test-payment': () => ({}),
    'GET /billing/payments': () => [],
    'GET /billing/contributions': () => [],
    'GET /devices/config': () => ({ version: state.version, settings: state.settings, createdAt: NOW }),
    'PUT /devices/config': (body) => {
      state.settings = body;
      return { version: ++state.version, settings: body, createdAt: NOW };
    },
    'GET /devices/devices': () => state.devices,
    'DELETE /devices/devices/:id': (_, id) => {
      state.devices = state.devices.map((d) => (d.id === id ? { ...d, revoked: true } : d));
    },
    'GET /devices/visible-devices': () => [{ id: 'v1', name: 'SensePath 2', visibleUntil: LATER }],
    'POST /devices/visible-devices/:id/pair': (_, id) => {
      const device = { id: `d${id}`, name: 'SensePath 2', pairedAt: NOW, lastSeenAt: NOW, revoked: false, installedPackageId: null };
      state.devices = [...state.devices, device];
      return device;
    },
    'GET /devices/deliveries': () => [],
    'GET /devices/models': () => MODELS,
    'GET /devices/personal-items': () => [],
    'GET /devices/packages': () => {
      const now = state.packages;
      // The next time it is asked for, the package is ready, and then the devices have it.
      const [newest] = now;
      if (newest?.status === 'Requested') {
        state.packages = [{ ...newest, status: 'Ready', readyAt: NOW }, ...now.slice(1)];
      } else if (newest) {
        state.devices = state.devices.map((d) => ({ ...d, installedPackageId: newest.id }));
      }
      return now;
    },
    'POST /devices/packages': ({ configurationId }) => {
      const { name, revision } = state.configurations.find((c) => c.id === configurationId);
      const pack = { ...newState().packages[0], id: `p${state.packages.length + 1}`, status: 'Requested', readyAt: null, configVersion: state.version, configurationId, configurationName: name, configurationRevision: revision, requestedAt: new Date().toISOString() };
      state.packages = [pack, ...state.packages];
      return pack;
    },
    'GET /devices/configurations': () => state.configurations,
    'POST /devices/configurations': (body) => {
      const made = { ...CONFIGURATION, ...body, id: `k${state.configurations.length + 2}`, revision: 1, training: null };
      state.configurations = [made, ...state.configurations];
      return made;
    },
    'PUT /devices/configurations/:id': (body, id) => {
      const before = state.configurations.find((c) => c.id === id);
      const made = { ...before, ...body, revision: before.revision + 1 };
      state.configurations = state.configurations.map((c) => (c.id === id ? made : c));
      return made;
    },
    'DELETE /devices/configurations/:id': (_, id) => {
      state.configurations = state.configurations.filter((c) => c.id !== id);
    },
    'GET /catalog/classes': () => state.classes,
    'POST /catalog/classes': (body) => {
      const made = { ...body, id: `c${state.classes.length + 1}`, library: false };
      state.classes = [...state.classes, made];
      return made;
    },
    'GET /catalog/datasets': (_, __, query) => {
      const items = state.datasets.filter((d) => d.kind === (query.get('kind') ?? 'training'));
      return { items, total: items.length, page: 1, pageSize: 100 };
    },
    'POST /catalog/datasets': (body) => {
      const made = { ...SUMMARY, ...body, id: `i${state.datasets.length + 1}`, status: 'Draft', kind: body.kind ?? 'training' };
      state.datasets = [...state.datasets, made];
      return whole(made);
    },
    'GET /catalog/datasets/:id': (_, id) => whole(state.datasets.find((d) => d.id === id)),
    'DELETE /catalog/datasets/:id': (_, id) => {
      state.datasets = state.datasets.filter((d) => d.id !== id);
    },
    'GET /catalog/datasets/:id/images': () => state.images,
    'POST /catalog/datasets/:id/images': (body) => {
      const id = `f${state.images.length + 1}`;
      state.images = [...state.images, { id, fileName: body.fileName, contentType: body.contentType, sizeBytes: 100, status: 'Processed', downloadUrl: null, thumbnailUrl: null, width: 640, height: 480, facesBlurred: 0, duplicateOf: null, rejection: null, createdAt: NOW }];
      return { id, uploadUrl: '/api/storage', contentType: body.contentType, expiresAt: LATER };
    },
    'POST /catalog/datasets/:id/images/:image/complete': () => state.images.at(-1),
    'PUT /storage': () => ({}),
    'POST /catalog/datasets/:id/personal/ready': (_, id) => {
      state.datasets = state.datasets.map((d) => (d.id === id ? { ...d, status: 'Ready' } : d));
      return whole(state.datasets.find((d) => d.id === id));
    },
    'POST /catalog/datasets/:id/personal/reopen': (_, id) => {
      state.datasets = state.datasets.map((d) => (d.id === id ? { ...d, status: 'Draft' } : d));
      return whole(state.datasets.find((d) => d.id === id));
    },
    'GET /catalog/photo-consent': () => ({ givenAt: state.consentAt }),
    'POST /catalog/photo-consent': () => ({ givenAt: (state.consentAt = NOW) }),
    'GET /support/tickets': () => state.tickets,
    'POST /support/tickets': (body) => {
      const message = { ...ANSWERED.messages[0], id: 'c1', text: body.text };
      const ticket = { ...ANSWERED, id: 't1', subject: body.subject, status: 'open', urgent: body.urgent, messages: [message] };
      state.tickets = [ticket, ...state.tickets];
      return ticket;
    },
    'GET /support/tickets/:id': (_, id) => state.tickets.find((t) => t.id === id),
    'POST /support/tickets/:id/messages': (body, id) => {
      const ticket = state.tickets.find((t) => t.id === id);
      ticket.messages = [...ticket.messages, { ...ANSWERED.messages[0], id: `c${ticket.messages.length}`, text: body.text }];
      return Object.assign(ticket, { status: 'open' });
    },
    'POST /support/tickets/:id/helped': (body, id) => Object.assign(state.tickets.find((t) => t.id === id), body),
    'GET /support/questions': () => QUESTIONS,
  };

  /** The answer and what stands in the address for `:id`. */
  const find = (asked) => {
    if (Object.hasOwn(answers, asked)) {
      return [answers[asked], [null]];
    }
    for (const [address, answer] of Object.entries(answers)) {
      const found = asked.match(new RegExp(`^${address.replace(/:\w+/g, '([^/]+)')}$`));
      if (found) {
        return [answer, found.slice(1)];
      }
    }
    return [undefined, []];
  };
  const whole = (d) => ({ ...d, description: null, classes: state.classes.filter((c) => d.classIds.includes(c.id)), createdAt: NOW });

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/mock/reset') {
      state = newState(Object.fromEntries(url.searchParams));
      response.end('ok');
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      const path = url.pathname.slice(4);
      const [answer, ids] = find(`${request.method} ${path}`);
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
      response.end(JSON.stringify(answer?.(body, ...ids, url.searchParams) ?? {}));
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

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { url } = await startSite(process.argv[2], Number(process.argv[3] ?? 4300));
  console.log(url);
}
