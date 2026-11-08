/*
 * Backup: build, validate, encrypt and decrypt backup files. No DOM, no storage.
 * An encrypted backup uses a passphrase -> PBKDF2-SHA256 (250,000 rounds) -> AES-256-GCM.
 * The passphrase never leaves the device. If it is forgotten, the file cannot be opened.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Backup = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var APP = 'money-planner';
  var VERSION = 1;
  var ITERATIONS = 250000;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function subtle() {
    var c = (typeof globalThis !== 'undefined' && globalThis.crypto) || null;
    if (!c || !c.subtle) throw new Error('Encryption is not available in this browser.');
    return c;
  }

  function toB64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(str) {
    var s = atob(str), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function build(data) {
    return {
      app: APP, version: VERSION, exportedAt: new Date().toISOString(),
      settings: data.settings, entries: data.entries
    };
  }

  function deriveKey(c, pass, salt, usage) {
    return c.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return c.subtle.deriveKey(
        { name: 'PBKDF2', salt: salt, iterations: ITERATIONS, hash: 'SHA-256' },
        base, { name: 'AES-GCM', length: 256 }, false, [usage]
      );
    });
  }

  function encrypt(obj, pass) {
    var c = subtle();
    var salt = c.getRandomValues(new Uint8Array(16));
    var iv = c.getRandomValues(new Uint8Array(12));
    return deriveKey(c, pass, salt, 'encrypt').then(function (key) {
      return c.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
    }).then(function (buf) {
      return {
        app: APP, version: VERSION, encrypted: true, kdf: 'PBKDF2-SHA256', iterations: ITERATIONS,
        salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(buf))
      };
    });
  }

  function decrypt(env, pass) {
    var c = subtle();
    return deriveKey(c, pass, fromB64(env.salt), 'decrypt').then(function (key) {
      return c.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.iv) }, key, fromB64(env.data));
    }).then(function (buf) {
      return JSON.parse(new TextDecoder().decode(buf));
    }, function () {
      throw new Error('Wrong passphrase, or the file is damaged.');
    });
  }

  function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }

  /** Checks a parsed backup and returns clean entries, or an error message. Nothing untrusted is kept as is. */
  function validate(obj) {
    if (!obj || typeof obj !== 'object' || obj.app !== APP) return { ok: false, error: 'This is not a Money Planner backup file.' };
    if (obj.encrypted) return { ok: false, error: 'This backup is encrypted.' };
    if (typeof obj.version !== 'number' || obj.version > VERSION) return { ok: false, error: 'This backup comes from a newer version of the app.' };
    if (!Array.isArray(obj.entries)) return { ok: false, error: 'The backup has no entries list.' };
    var entries = [];
    for (var i = 0; i < obj.entries.length; i++) {
      var e = obj.entries[i];
      var bad = !e || (e.type !== 'income' && e.type !== 'expense') ||
        typeof e.amount !== 'number' || !isFinite(e.amount) || e.amount < 0 ||
        ['once', 'daily', 'weekly', 'monthly'].indexOf(e.freq) < 0 ||
        typeof e.start !== 'string' || !DATE_RE.test(e.start) ||
        (e.end != null && (typeof e.end !== 'string' || !DATE_RE.test(e.end)));
      if (bad) return { ok: false, error: 'Entry ' + (i + 1) + ' in the backup is not valid.' };
      entries.push({
        id: str(e.id, 80) || 'imp-' + i + '-' + Date.now(),
        type: e.type, kind: e.kind === 'side' ? 'side' : 'core',
        name: str(e.name, 80) || 'Untitled', amount: Math.round(e.amount * 100) / 100,
        freq: e.freq, start: e.start, end: e.end || null,
        cat: e.type === 'expense' ? (str(e.cat, 40) || 'Other') : '',
        note: str(e.note, 200), example: !!e.example
      });
    }
    var s = obj.settings && typeof obj.settings === 'object' ? obj.settings : {};
    var settings = {
      currency: str(s.currency, 4) || '৳',
      weekStart: [0, 1, 6].indexOf(s.weekStart) >= 0 ? s.weekStart : 6,
      cats: Array.isArray(s.cats) ? s.cats.filter(function (x) { return typeof x === 'string' && x.trim(); }).map(function (x) { return x.slice(0, 40); }).slice(0, 60) : []
    };
    return { ok: true, entries: entries, settings: settings };
  }

  return { build: build, validate: validate, encrypt: encrypt, decrypt: decrypt };
});
