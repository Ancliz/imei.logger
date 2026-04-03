# IMEI Logger

A lightweight browser-based IMEI logging app built with plain HTML, CSS, and JavaScript.

Record device entries locally in the browser, review them by date range, void entries without deleting them permanently, and export records as JSON.

## Features

- Log IMEI entries with required `IMEI`, `SKU`, `TDC`, and `Reason` fields
- Optional `Model` and `Storage GB` fields
- Local persistence with IndexedDB
- Prevents duplicate active records for the same IMEI
- Date range filtering for previously saved entries
- Soft-void records instead of hard deleting them
- JSON export for the selected date range
- Layout preference toggle saved in `localStorage`
- Theme switcher.

## Architecture Note

The app logic is intentionally kept in one large `index.html` file with inlined scripts instead of being split into JavaScript ES modules.

This is mainly to preserve a zero-setup workflow when the app is opened directly via `file://`.

Browser ES module loading is subject to origin and CORS checks. In practice, module graphs loaded from the local filesystem can behave inconsistently across browsers, and `import` resolution from `file://` URLs may be blocked or treated as cross-origin depending on the browser security model. Keeping the application code inlined avoids those module-fetch rules entirely, so the app can run without requiring a local HTTP server just to satisfy module loading constraints.

## Running Locally

Because the app is fully static, you can run it by opening `index.html` in a browser.

## How It Works

The app stores records in the browser using IndexedDB under:

- Database: `IMEILoggerDB`
- Store: `signouts`

Each saved record includes:

- `imei`
- `sku`
- `tdc`
- `model`
- `storage`
- `reason`
- `date`
- `voided`

Voiding a record marks `voided: true` instead of removing it.

## Notes

- Data is stored per browser/profile on the local machine
- Clearing browser storage will remove saved records
- Export currently downloads records as formatted JSON
- This project has no backend, authentication, or multi-user sync

## Version

The current app version is `2.0.2`.