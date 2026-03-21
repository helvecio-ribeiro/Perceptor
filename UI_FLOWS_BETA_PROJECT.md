# UI Flows Beta

## Current Status

UI Flows Beta now acts as the recorder-backed creation experience for `UI Flows` rather than as a separate sidebar destination.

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
- reset the current recorder session from the UI
- grant geolocation permission for each visited origin and keep doing so as the main page navigates
- capture screenshots for the live preview
- build and edit step arrays
- perform direct actions such as:
  - click directly on the preview
  - type
  - clear and type
  - validate by text, id, or class
  - wait for by text, id, or class
  - scroll to an element by text, id, or class
  - scroll the page up or down by a pixel amount
  - click on an element by text, id, or class
- save generated flow JSON into the existing UI flow storage model

## Current UX Shape

- the page now uses a simple `UI Flows Beta` heading instead of the earlier collapsible intro card
- when opened from `UI Flows` via the `+` action, the page switches into a `New UI Flow` creation mode
- that creation mode exposes an inline `legacy editor` link
- recorded-step review happens inside a save modal
- that save modal also supports a `Preview` action that launches a live preview session, shows current execution screenshots with step highlighting, and then reopens the save modal when the preview is closed
- the save modal can collapse or expand the recorded-step details
- after save or overwrite, the UI schedules a short delayed reset back to a clean state

## Generated Step Types

The recorder can currently generate these non-standard step types for replay:

- `clickElement`
- `waitForElement`
- `scrollToElement`
- `scrollPage`

Those are supported by the current `scripts/puppeteer-runner.js` implementation.

## Position in Product

This feature is now embedded into the main UI Flows creation path:

- UI Flows remains the standard file-backed editor/list page
- the `+` action opens the recorder-backed creation flow
- users can still switch to the legacy JSON modal through the inline `legacy editor` link

## Access Control

The Beta routes require:

- authenticated user
- admin access

## Notes

- recorder sessions are in memory only
- browsers are closed during graceful shutdown
- this document describes the implemented Beta path, not the original planning state
