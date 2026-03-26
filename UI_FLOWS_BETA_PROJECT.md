# UI Flows Beta

## Current Status

UI Flows Beta now acts as the recorder-backed creation experience for `UI Flows` rather than as a separate sidebar destination.

## What Exists Today

### Backend

- route file: `routes/ui-flows-beta.js`
- template route file: `routes/ui-flows-beta-image-templates.js`
- mounted at: `/api/ui-flows-beta`
- uses Puppeteer from `scripts/node_modules/puppeteer`
- stores per-user recorder sessions in memory

### Frontend

- page component: `public/components/ui-flows-beta/view.html`
- SPA logic: `public/app.js`

### Storage

- saved flows continue to use the existing `ui_flows/` folder
- file persistence still goes through the normal file APIs
- reusable image templates are stored in SQLite metadata plus `ui_flow_templates/` assets
- temporary template captures are stored under `logs/tmp/ui-flow-templates/`
- debug image-match overlays are stored under `logs/ui-flow-match-debug/`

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
  - clear+type
  - validate by text, id, or class
  - wait for by text, id, or class
  - scroll to an element by text, id, or class
  - scroll the page up or down by a pixel amount
  - click on an element by text, id, or class
- support settings-backed macros in typed values with `{SETTING_KEY}` tokens
- show a settings-key picker when the operator types `{` in the action input
- show a special-key picker when the operator types `{{` in the action input
- resolve those macros during live typing and preview execution while preserving the token in the saved flow definition
- compile special-key tokens such as `{{TAB}}`, `{{ENTER}}`, arrows, delete, backspace, and escape into `pressKey` steps
- expose an admin-only `Templates` page for browsing saved templates, editing descriptions, and deleting templates from the reusable library
- support a dedicated `Click Image` action that:
  - lets the operator capture a new template directly from the preview canvas
  - requires a description before saving the captured template into the reusable library
  - lets the operator search and reuse existing templates from the library
  - records `clickImage` steps and executes them during live preview and runtime playback
- save generated flow JSON into the existing UI flow storage model

## Current UX Shape

- the page now uses a simple `UI Flows Beta` heading instead of the earlier collapsible intro card
- when opened from `UI Flows` via the `+` action, the page switches into a `New UI Flow` creation mode
- that creation mode exposes an inline `legacy editor` link
- the action strip is now a responsive icon-and-label toolbar instead of plain text-only buttons
- recorded-step review happens inside a save modal
- that save modal also supports a `Preview` action that launches a live preview session, shows current execution screenshots with step highlighting, and then reopens the save modal when the preview is closed
- the save modal can collapse or expand the recorded-step details
- after save or overwrite, the UI schedules a short delayed reset back to a clean state

## Generated Step Types

The recorder can currently generate these non-standard step types for replay:

- `clickElement`
- `clickImage`
- `pressKey`
- `waitForElement`
- `scrollToElement`
- `scrollPage`

Those are supported by the current `scripts/puppeteer-runner.js` implementation.

## Preview and Playback Parity

- shared DOM action helpers now live in `lib/ui-flow-dom-actions.cjs`
- shared preview/runtime settle behavior now lives in `lib/ui-flow-runtime-utils.cjs`
- both preview (`routes/ui-flows-beta.js`) and playback (`scripts/puppeteer-runner.js`) use that shared layer for:
  - recorded selector waits
  - recorded selector changes
  - `clickElement`
  - `waitForElement`
  - `assertElement`
  - `scrollToElement`
  - `pressKey`
- reusable template capture and promotion are now split cleanly:
  - `routes/ui-flows-beta-image-templates.js` owns the HTTP route surface
  - `lib/ui-image-template-store.js` owns template persistence and promotion of temporary captures into the reusable library
- that shared layer exists specifically to prevent recorder preview and runtime playback from drifting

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
