/*
 * Store: keeps all personal data in this device's browser (IndexedDB).
 * Nothing in this file talks to the network.
 */
(function (root) {
  'use strict';
  var NAME = 'money-planner', VERSION = 1, db = null;

  function open() {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) { reject(new Error('IndexedDB is not available.')); return; }
      var req = root.indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains('entries')) d.createObjectStore('entries', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = function () { db = req.result; resolve(); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function run(stores, mode, work) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(stores, mode);
      var result;
      tx.oncomplete = function () { resolve(result); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error || new Error('Transaction aborted.')); };
      work(tx, function (v) { result = v; });
    });
  }

  function loadAll() {
    return run(['entries', 'meta'], 'readonly', function (tx, out) {
      var r = { entries: [], meta: {} };
      tx.objectStore('entries').getAll().onsuccess = function (e) { r.entries = e.target.result; };
      tx.objectStore('meta').getAll().onsuccess = function (e) {
        e.target.result.forEach(function (row) { r.meta[row.key] = row.value; });
      };
      out(r); // r is filled in by the two requests above before the transaction completes
    });
  }

  function putEntry(entry) {
    return run(['entries'], 'readwrite', function (tx) { tx.objectStore('entries').put(entry); });
  }
  function deleteEntry(id) {
    return run(['entries'], 'readwrite', function (tx) { tx.objectStore('entries').delete(id); });
  }
  function setMeta(key, value) {
    return run(['meta'], 'readwrite', function (tx) { tx.objectStore('meta').put({ key: key, value: value }); });
  }
  /** Replaces everything in one transaction: either all of it is saved or none of it. */
  function replaceAll(entries, settings) {
    return run(['entries', 'meta'], 'readwrite', function (tx) {
      var es = tx.objectStore('entries');
      es.clear();
      entries.forEach(function (e) { es.put(e); });
      tx.objectStore('meta').put({ key: 'settings', value: settings });
    });
  }
  function wipe() {
    return run(['entries', 'meta'], 'readwrite', function (tx) {
      tx.objectStore('entries').clear();
      tx.objectStore('meta').clear();
    });
  }

  root.Store = { open: open, loadAll: loadAll, putEntry: putEntry, deleteEntry: deleteEntry, setMeta: setMeta, replaceAll: replaceAll, wipe: wipe };
})(typeof self !== 'undefined' ? self : this);
