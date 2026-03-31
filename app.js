/**
 * app.js — Frontend for IMEI logger
 *
 * ARCHITECTURE OVERVIEW
 * ─────────────────────
 * This file handles all UI concerns:
 *   - Form validation & submission
 *   - Rendering the entries table
 *   - Theme switching & persistence
 *   - Toast notifications
 *
 * The Record shape this UI produces / consumes:
 * {
 *   id:       string | number   (assigned by your DB layer)
 *   imei:     string            (15-digit)
 *   sku:      number
 *   tdc:      number
 *   model:    string | null
 *   storage:  number | null
 *   reason:   'Outright' | 'Contract' | 'Online'
 *   savedAt:  string            (ISO timestamp, set at save time)
 * }
 */

"use strict";

import { today } from "./util.js";
import DB from "./localdb.js";

const VERSION = "2.0.1";
const THEMES     = ["light", "dark", "win98"];
const THEME_KEY  = "app_theme";
const LAYOUT_KEY = "app_layout";
const IMEI_REGEX = /^\d{15}$/;

/** Currently displayed range */
let filterFrom = today();
let filterTo   = filterFrom;

/** In-memory list of today's entries (mirrors DB) */
let entries = [];

const form          = /** @type {HTMLFormElement}  */ (document.getElementById("entry-form"));
const saveBtn       = /** @type {HTMLButtonElement} */ (document.getElementById("save-btn"));
const clearBtn      = /** @type {HTMLButtonElement} */ (document.getElementById("clear-btn"));
const entriesBody   = /** @type {HTMLTableSectionElement} */ (document.getElementById("entries-body"));
const emptyState    = /** @type {HTMLElement} */ (document.getElementById("empty-state"));
const entryCount    = /** @type {HTMLElement} */ (document.getElementById("entry-count"));
const todayDate     = /** @type {HTMLElement} */ (document.getElementById("today-date"));
const entriesLabel  = /** @type {HTMLElement} */ (document.getElementById("entries-date-label"));
const toastContainer = /** @type {HTMLElement} */ (document.getElementById("toast-container"));

(async function init() {
	document.title = `IMEI Logger v${VERSION}`;
  	document.querySelectorAll(".app-title").forEach(el => {
    	el.innerHTML = `imei<span>.</span>logger v${VERSION}`;
  	});

	renderDate();
	initTheme();
	initLayout();
	attachListeners();

	document.getElementById("filter-from").value = filterFrom;
	document.getElementById("filter-to").value = filterFrom;
	await loadEntries();
})();


function attachListeners() {
	document.getElementById("filter-apply-btn").addEventListener("click", applyDateFilter);
    document.getElementById("filter-reset-btn").addEventListener("click", resetDateFilter);
	form.addEventListener("submit", formSubmit);

	clearBtn.addEventListener("click", () => {
		clearForm();
	});

	document.getElementById("export-range-btn").addEventListener("click", event => {
		exportRange(value("filter-from"), value("filter-to"));
	});

	document.getElementById("layout-btn").addEventListener("click", event => {
		const current = document.getElementById("panels-container").dataset.layout || "vertical";
		applyLayout(current === "vertical" ? "horizontal" : "vertical");
	});
}

function renderDate() {
	const now = new Date();
	const fmt = now.toLocaleDateString(undefined, {
		weekday: "long", year: "numeric", month: "long", day: "numeric"
	});
	todayDate.textContent = fmt;
}

function formatTime(isoString) {
	return new Date(isoString).toLocaleTimeString(undefined, {
		hour: "2-digit", minute: "2-digit", second: "2-digit"
	});
}

// ─── THEME ────────────────────────────────────────────────────────────────────

function initTheme() {
	const saved = localStorage.getItem(THEME_KEY) || "dark";
	applyTheme(saved, false);
}

/**
 * @param {string} theme
 * @param {boolean} [save=true]
 */
function setTheme(theme, save = true) {
	applyTheme(theme, save);
}

function applyTheme(theme, save = true) {
	if(!THEMES.includes(theme)) return;
	document.documentElement.setAttribute("data-theme", theme);
	if(save) localStorage.setItem(THEME_KEY, theme);

	document.querySelectorAll(".theme-btn").forEach(btn => {
		btn.classList.toggle("active", btn.dataset.themeVal === theme);
	});
}

// ─── LAYOUT TOGGLE ────────────────────────────────────────────────────────────

function initLayout() {
	const saved = localStorage.getItem(LAYOUT_KEY) || "vertical";
	applyLayout(saved, false);
}

function applyLayout(layout, save = true) {
	const container = document.getElementById("panels-container");
	const icon      = document.getElementById("layout-icon");
	container.dataset.layout = layout;
	if(icon) icon.textContent = layout === "horizontal" ? "⇕" : "⇔";
	if(save) localStorage.setItem(LAYOUT_KEY, layout);
}

// ─── FORM HANDLING ────────────────────────────────────────────────────────────

async function formSubmit(event) {
	event.preventDefault();
	if(!validateForm()) return;

	const record = buildRecord();
	setSaving(true);

	const result = await DB.add(record);

	if(result.ok) {
		entries.push({ ...record, id: result.id });
		renderEntries();
		clearForm();
		toast("Entry saved.", "success");
	} else {
		toast(result.error || "Failed to save entry.", "error");
	}

	setSaving(false);

}

function validateForm() {
	const imei = value("imei");

	if(!imei || !IMEI_REGEX.test(imei)) {
		toast("IMEI must be exactly 15 digits.", "error");
		document.getElementById("imei").focus();
		return false;
	}

	if(!value("tdc")) {
		toast("TDC is required.", "error");
		document.getElementById("tdc").focus();
		return false;
	}

	if(!value("sku")) {
		toast("SKU is required.", "error");
		document.getElementById("sku").focus();
		return false;
	}

	if(!value("reason")) {
		toast("Please select a Reason.", "error");
		document.getElementById("reason").focus();
		return false;
	}

	return true;
}

/** Reads the form fields and returns a record object (no id yet). */
function buildRecord() {
	return {
		imei:	 value("imei"),
		sku:	 parseFloat(value("sku")),
		tdc:	 parseFloat(value("tdc")),
		model:	 value("model")	 || null,
		storage: value("storage") ? parseFloat(value("storage")) : null,
		reason:	 value("reason"),
		savedAt: new Date().toISOString(),
	};
}

function clearForm() {
	form.reset();
	document.getElementById("imei").focus();
}

function setSaving(isSaving) {
	saveBtn.disabled	= isSaving;
	saveBtn.textContent = isSaving ? "Saving…" : "＋ Save Entry";
}

async function exportRange(from, to) {
  try {
    const records = await DB.queryByDateRange(from, to);

    const blob = new Blob(
      [JSON.stringify(records, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
	a.download = from === to ? `imei-${from}.json` : `imei-${from}_to_${to}.json`;
    a.click();
	a.remove();
    URL.revokeObjectURL(url);

  } catch(error) {
    console.error("Export failed:", error);
  }
}

// ─── LOAD & RENDER ────────────────────────────────────────────────────────────

async function loadEntries() {
  const from = filterFrom || today();
  const to   = filterTo   || today();

  const result = await DB.queryByDateRange(from, to);
  entries = Array.isArray(result) ? result : [];

  updateEntriesLabel(from, to);
  renderEntries();
}

function updateEntriesLabel(from, to) {
	const fmt = (iso) => new Date(iso + "T00:00:00").toLocaleDateString(undefined, {
		weekday: "short", year: "numeric", month: "short", day: "numeric"
	});

	const panelTitle = document.getElementById("entries-panel-title");
	const isSingleDay = from === to;
	const isToday = from === today();

	entriesLabel.textContent = isSingleDay ? fmt(from) : `${fmt(from)} → ${fmt(to)}`;

	if(panelTitle) {
		panelTitle.textContent = isSingleDay
			? (isToday ? "Today's Entries" : `Entries — ${fmt(from)}`)
			: "Entries";
	}
}

function applyDateFilter() {
	const from = value("filter-from");
	const to   = value("filter-to");
	if(!from && !to) { resetDateFilter(); return; }

	// Default missing bound to the other
	filterFrom = from || to;
	filterTo   = to   || from;
	if(filterFrom > filterTo) [filterFrom, filterTo] = [filterTo, filterFrom];
	loadEntries();
}

function resetDateFilter() {
  const t = today();
  document.getElementById("filter-from").value = t;
  document.getElementById("filter-to").value = t;
  filterFrom = t;
  filterTo = t;
  loadEntries();
}

function renderEntries() {
	entriesBody.innerHTML = "";
	entryCount.textContent = String(entries.length);

	if(entries.length === 0) {
		emptyState.style.display = "block";
		return;
	}

	emptyState.style.display = "none";

	entries.forEach((rec, idx) => {
		const tr = document.createElement("tr");
		tr.dataset.id = rec.imei;
		tr.innerHTML = `
			<td class="mono">${idx + 1}</td>
			<td class="mono">${rec.tdc}</td>
			<td class="mono">${escHtml(rec.imei)}</td>
			<td class="mono">${rec.sku}</td>
			<td>${rec.model	 ? escHtml(rec.model)  					 : '<span class="text-muted">—</span>'}</td>
			<td>${rec.storage ? escHtml(String(rec.storage)) + ' GB' : '<span class="text-muted">—</span>'}</td>
			<td><span class="reason-tag">${escHtml(rec.reason)}</span></td>
			<td class="mono">${formatTime(rec.savedAt)}</td>
			<td>
				<button
					class="btn btn-danger"
					aria-label="Delete entry"
					data-id="${escHtml(rec.imei)}"
				>✕ Delete</button>
			</td>
		`;
		entriesBody.appendChild(tr);
	});
}

// Event delegation for delete buttons
entriesBody.addEventListener("click", async (event) => {
	const btn = /** @type {HTMLElement} */ (event.target).closest(".btn-danger");
	if(!btn) return;

	const id = btn.dataset.id;
	if(!id) return;

	const confirmed = confirm("Delete this entry?");
	if(!confirmed) return;

	const result = await DB.delete(id);

	if(result.ok) {
		entries = entries.filter(r => r.imei !== id);
		renderEntries();
		toast("Entry deleted.", "success");
	} else {
		toast(result.error || "Failed to delete entry.", "error");
	}
});

// ─── TOAST ───────────────────────────────────────────────────────────────────

/**
 * @param {string} message
 * @param {'success'|'error'} [type='success']
 * @param {number} [duration=3000]
 */
function toast(message, type = "success", duration = 3000) {
	const el = document.createElement("div");
	el.className = `toast ${type}`;
	el.innerHTML = `<span class="toast-dot"></span>${escHtml(message)}`;
	toastContainer.appendChild(el);
	setTimeout(() => el.remove(), duration);
}

// ─── UTILITIES ──────────────────────────────────────────────────────────────

/** @param {string} id */
function value(id) {
	return (/** @type {HTMLInputElement} */ (document.getElementById(id)))?.value?.trim() ?? "";
}

/** Minimal HTML escaping to prevent XSS in rendered records */
function escHtml(str) {
	return String(str)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}