/* Loads the app's browser scripts into a Node sandbox so they can be tested
   without a browser. Each call gives a fresh, isolated App. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const xmldom = require('@xmldom/xmldom');

// Browser-like DOMParser: bad XML throws instead of printing warnings.
class DOMParser extends xmldom.DOMParser {
  constructor() {
    super({ onError: (level, msg) => { if (level !== 'warning') throw new Error(msg); } });
  }
}

const ROOT = path.join(__dirname, '..', '..');
const SCRIPTS = ['js/util.js', 'js/fit.js', 'js/importers.js', 'js/metrics.js'];

function loadApp({ settings = {}, activities = [], shoes = [] } = {}) {
  const streams = new Map();
  const sandbox = {
    console, Date, Math, JSON, Map, Set, Promise, Array, Object, Number, String, Error,
    DataView, ArrayBuffer, Uint8Array, TextDecoder, TextEncoder, Blob, Response, DecompressionStream,
    isFinite, isNaN, parseFloat, parseInt,
    DOMParser,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  sandbox.App = {};
  for (const file of SCRIPTS) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox, { filename: file });
  }
  const App = sandbox.App;
  App.state = {
    activities, shoes, plans: [], races: [],
    settings: { units: 'mi', weekStart: 1, maxHr: null, restHr: null, ...settings },
  };
  // In-memory stand-ins for IndexedDB storage and the toast UI.
  App.store = {
    save: async () => {},
    putStreams: async (id, s) => { streams.set(id, s); },
    getStreams: async (id) => streams.get(id) || null,
  };
  App.ui = { toast: () => {} };
  App._streams = streams;
  return App;
}

/** Copy a sandbox value into plain host objects (for deepStrictEqual). */
const plain = (v) => JSON.parse(JSON.stringify(v));

/** Wraps bytes/text as the File-like object importFiles expects. */
function fileLike(name, data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  return { name, arrayBuffer: async () => bytes.slice().buffer };
}

module.exports = { loadApp, plain, fileLike, ROOT };
