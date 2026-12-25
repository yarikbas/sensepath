/** NVDA that presses the keys and writes down what it says (Windows only, for `walk.mjs --nvda`). */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { nvda } = require('@guidepup/guidepup');
// Guidepup keeps only what is said within a second after a key. The site often answers later, so
// everything that NVDA sends to the speech is written down here.
const { NVDAClient } = require(
  join(dirname(require.resolve('@guidepup/guidepup')), 'windows/NVDA/NVDAClient.js'),
);
const heard = [];
const { emit } = NVDAClient.prototype;
NVDAClient.prototype.emit = function (type, ...rest) {
  if (type === 'speak' && rest[0]) heard.push(rest[0]);
  return emit.call(this, type, ...rest);
};

export const start = () => nvda.start();
export const stop = () => nvda.stop();
export const press = (key) => nvda.press(key);
/** What it has said since the last question. */
export const said = () => heard.splice(0);
