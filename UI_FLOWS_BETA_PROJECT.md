# UI Flows Beta

## Current Status

UI Flows Beta is implemented as a separate admin-only recording workflow. It does not replace the existing file-backed UI Flows page.

## What Exists Today

### Backend

- route file: `routes/ui-flows-beta.js`
- mounted at: `/api/ui-flows-beta`
- uses Puppeteer from `scripts/node_modules/puppeteer`
- stores per-user recorder sessions in memory

### Frontend

- page component: `public/components/ui-flows-beta/view.html`
- SPA logic: `public/app.js`

### Storage

- saved flows continue to use the existing `ui_flows/` folder
- file persistence still goes through the normal file APIs

## Current Capabilities

- open a target URL
- start and stop a recorder session
- capture screenshots for the live preview
- build and edit step arrays
- perform direct actions such as click, type, validate, wait, and scroll
- save generated flow JSON into the existing UI flow storage model

## Position in Product

This feature is intentionally separate from the main UI Flows editor:

- UI Flows remains the standard file-backed editor/list page
- UI Flows Beta is a recorder-oriented workflow

## Access Control

The Beta routes require:

- authenticated user
- admin access

## Notes

- recorder sessions are in memory only
- browsers are closed during graceful shutdown
- this document describes the implemented Beta path, not the original planning state
