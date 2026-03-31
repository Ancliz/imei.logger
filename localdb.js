/**
 * localdb.js — IndexedDB persistence layer
 *
 * Implements the DB interface expected by app.js:
 *   DB.add(record)   		→ { ok, id?, error? }
 *   DB.delete(imei)    	→ { ok, error? }
 *   DB.queryByDateRange()  → Record[]
 *
 * Schema
 * ──────
 * Database : "IMEILoggerDB"  (version 2)
 * Store    : "signouts"
 *   keyPath       : "imei"
 *   index "byDate": "date"  (YYYY-MM-DD string, for fast daily queries)
 */

"use strict";

import { today } from "./util.js";

const DB_NAME    = "IMEILoggerDB";
const DB_VERSION = 2;
const STORE      = "signouts";

/** Cached DB connection promise — opened once, reused everywhere. */
let _dbPromise = null;

/**
 * Opens (or returns the cached) IndexedDB connection.
 * @returns {Promise<IDBDatabase>}
 */
function openDB() {
	if(_dbPromise) return _dbPromise;

	_dbPromise = new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, DB_VERSION);

		req.onupgradeneeded = (event) => {
			const db = /** @type {IDBDatabase} */ (event.target.result);
			const tx = /** @type {IDBTransaction} */ (event.target.transaction);
			const old = event.oldVersion;

			// v1 -> v2: preserve existing records while changing primary key to imei
			if(old < 2) {
				if(db.objectStoreNames.contains(STORE)) {
					const oldStore = tx.objectStore(STORE);
					const getAllReq = oldStore.getAll();

					getAllReq.onsuccess = () => {
						const oldRecords = getAllReq.result;

						if(!Array.isArray(oldRecords)) {
							throw new Error("DB migration failed: expected array from getAll()");
						}
            
						db.deleteObjectStore(STORE);

						const newStore = db.createObjectStore(STORE, {
							keyPath: "imei",
						});

						newStore.createIndex("byDate", "date", { unique: false });

						for(const rec of oldRecords) {
							const migrated = {
								...rec,
								date: rec.date || (rec.savedAt ? rec.savedAt.slice(0, 10) : today()),
							};

							// old auto-increment id is no longer valid once imei is the primary key
							delete migrated.id;

							// only restore valid records
							if(migrated.imei) {
								newStore.put(migrated);
							}
						}
					};

					getAllReq.onerror = () => {
						console.error("[DB migration] Failed to read old records:", getAllReq.error);
					};
				} else {
					const store = db.createObjectStore(STORE, {
						keyPath: "imei",
					});
					store.createIndex("byDate", "date", { unique: false });
				}
			}
		};

		req.onsuccess = (event) => resolve(/** @type {IDBDatabase} */ (event.target.result));
		req.onerror = () => {
			_dbPromise = null;
			reject(new Error(`IndexedDB open failed: ${req.error?.message}`));
		};
	});

	return _dbPromise;
}

/**
 * Wraps an IDBRequest in a Promise.
 * @template T
 * @param {IDBRequest<T>} req
 * @returns {Promise<T>}
 */
function promisify(req) {
	return new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror   = () => reject(req.error);
	});
}

// ─── DB INTERFACE ─────────────────────────────────────────────────────────────

const DB = {

	/**
	 * Persist a new record.
	 * Automatically stamps a `date` field (YYYY-MM-DD) used by the byDate index.
	 *
	 * @param {Omit<import('./app.js').Record, 'id'>} record
	 * @returns {Promise<{ ok: boolean, id?: number, error?: string }>}
	 */
	async add(record) {
		try {
			const db    = await openDB();
			const tx    = db.transaction(STORE, "readwrite");
			const store = tx.objectStore(STORE);

			const entry = { ...record, date: today() };

			await promisify(store.add(entry));
			await new Promise((res, rej) => {
				tx.oncomplete = res;
				tx.onerror    = () => rej(tx.error);
			});

			return { ok: true, id: record.imei };
		} catch(error) {
			console.error("[DB.save]", error);
			const isDupe = error.name === "ConstraintError";
			return {
				ok: false,
				error: isDupe ? `IMEI ${record.imei} already exists.` : (error.message ?? "Failed to save record."),
			};
		}
	},

	/**
	 * @param {string} imei
	 * @returns {Promise<{ ok: boolean, error?: string }>}
	 */
	async delete(imei) {
		try {
			const db    = await openDB();
			const tx    = db.transaction(STORE, "readwrite");
			const store = tx.objectStore(STORE);

			await promisify(store.delete(imei));
			await new Promise((res, rej) => {
				tx.oncomplete = res;
				tx.onerror    = () => rej(tx.error);
			});

			return { ok: true };
		} catch(error) {
			console.error("[DB.delete]", error);
			return { ok: false, error: error.message ?? "Failed to delete record." };
		}
	},

	/**
	 * @returns {Promise<Array<Record & { id: number }>>}
	 */
	async queryByDateRange(from, to) {
		try {
		const db = await openDB();
		const tx = db.transaction(STORE, "readonly");
		const index = tx.objectStore(STORE).index("byDate");

		// default to today if unset
		if(!from || !to) {
			const t = today();
			from = t;
			to = t;
		}

		const records = await promisify(index.getAll(IDBKeyRange.bound(from, to)));
		records.sort((a, b) => b.savedAt.localeCompare(a.savedAt));

		return records;
		} catch(error) {
			console.error("[DB.loadByDateRange]", error);
		return [];
		}
	},
};

export default DB;