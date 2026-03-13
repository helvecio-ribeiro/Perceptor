# UI Flows Beta Project

## Objective

Add a new in-app feature called **UI Flows Beta** that lets users record browser interactions from inside Versa and save them as flow definitions without changing the current **UI Flows** experience.

This Beta path is intentionally separate from the existing flow editor so we can:

- avoid breaking the current `UI Flows` workflow
- validate the recording model with real usage
- improve selector quality and step editing before merging it into the main experience

Once the Beta feature is stable, it can replace or extend the current **New Flow** path under **UI Flows**.

## Product Goal

From a user perspective, the feature should allow someone to:

1. open **UI Flows Beta**
2. enter a URL
3. start recording
4. interact with the page
5. stop recording
6. review the captured steps
7. edit or remove bad steps
8. save the result into the existing `ui_flows` storage

The saved output should remain compatible with the existing Puppeteer replay model already used by Versa.

## Why Beta First

The existing `UI Flows` functionality already stores and edits JSON files successfully. Recording is the missing capability, but it is higher risk than replay/editing.

A Beta track reduces risk because:

- the current flow editor remains untouched for normal users
- the recorder can evolve independently
- we can gather examples of real recorded flows before changing the main path
- the output format can be tuned before it becomes the default creation flow

## Scope

### Phase 1

Build a working recorder MVP that supports:

- open URL in a recording surface
- start / stop recording
- capture page navigation
- capture clicks
- capture text entry
- capture select changes
- capture checkbox / toggle changes
- show a live list of captured steps
- save the flow as a JSON file in `ui_flows`

### Phase 2

Improve the recorded flows so they are dependable enough for daily use:

- stronger selector generation
- fallback selectors
- deduplicate noisy input events
- add wait steps where needed
- add a step editor
- allow reorder / delete / modify
- add a test replay action
- improve recorder UX for long flows

### Out of Scope for Now

- replacing the current `UI Flows` page
- full Chrome Recorder parity
- assertions beyond a minimal first set
- advanced iframe/shadow DOM support
- cross-origin recording parity with DevTools Recorder

## Implementation Strategy

## 1. New Menu Entry

Add a new sidebar option:

- `UI Flows Beta`

This should point to a new page and leave the current `UI Flows` menu item intact.

Likely touchpoints:

- `public/index.html`
- `public/app.js`

## 2. New Beta Page

Create a new page/component dedicated to recording.

Recommended component:

- `public/components/ui-flows-beta/view.html`

This page should include:

- page header
- URL input
- open page button
- start recording button
- stop recording button
- clear flow button
- save flow button
- live step list
- step details / edit area
- embedded preview surface

## 3. Recording Surface

Use an iframe-based preview first for the MVP.

Reason:

- fits the current SPA model
- easiest to integrate into Versa UI
- enough for initial same-origin or compatible pages

Important limitation:

- browser security rules will prevent deep DOM interaction capture for some cross-origin pages

For MVP, we should explicitly treat this as a Beta limitation and optimize for controlled/internal pages first.

## 4. Recorder Engine in Frontend

Add a frontend recorder module in `public/app.js` or a dedicated JS section that:

- attaches listeners to the iframe document when possible
- captures:
  - navigation
  - click
  - input
  - change
  - submit
- stores events in a normalized internal step array

Each step should be converted into a stable flow structure immediately or near-immediately.

## 5. Flow Output Format

Do not invent a brand new replay system.

The Beta recorder should output JSON designed to work with the current Puppeteer runner already used by Versa.

That means:

- reuse the current `ui_flows` JSON storage model
- keep the saved files inside the existing `ui_flows` folder
- use the existing `/api/files` endpoints for persistence

If needed, make only small additive enhancements to:

- `scripts/puppeteer-runner.js`

The goal is recorder compatibility, not executor replacement.

## 6. Step Review and Editing

The recorder should not save raw events blindly.

Users need a review layer that supports:

- delete step
- reorder step
- edit selector
- edit typed value
- rename flow

Phase 1 can keep this simple.
Phase 2 should make this significantly better.

## 7. Save Path

The Beta page should save flows into the existing storage:

- folder: `ui_flows`
- API: `/api/files`

This lets the current `UI Flows` page continue to work with Beta-generated flows.

That is important because it means:

- the Beta recorder creates assets already understood by the rest of the system
- no new backend persistence model is required

## Backend Impact

The backend changes should be minimal.

Expected backend needs:

- probably no new persistence endpoint if `/api/files` is sufficient
- maybe one new helper endpoint later if replay testing from Beta needs a server-side shortcut

Current reusable backend:

- `routes/files.js` for save/load/update/delete

Potential optional additions later:

- temporary preview/test execution endpoint
- validation endpoint for a recorded flow before saving

## Technical Risks

### 1. Cross-Origin Restrictions

This is the biggest constraint.

An iframe cannot always expose the DOM of external pages due to browser security rules.

Impact:

- MVP recording may work best for same-origin or controlled targets
- external websites may need a different architecture later

### 2. Weak Selectors

If selectors are unstable, recorded flows will fail quickly.

Phase 2 must improve selector generation by preferring:

- stable `id`
- semantic labels
- `aria`
- input names
- short fallback chains

### 3. Event Noise

Typing can generate too many events.

We need normalization rules such as:

- merge sequential keystrokes into a single type step
- ignore meaningless focus/blur noise unless needed

### 4. Recorder UX Complexity

A recorder is only useful if users can understand what was captured and fix mistakes quickly.

That means the review UI is part of the recorder, not an optional extra.

## Proposed Build Order

### Milestone 1: Beta Navigation

- add `UI Flows Beta` menu item
- add blank Beta page shell

### Milestone 2: Recording MVP

- URL load
- start/stop recording
- capture basic events
- render live step list

### Milestone 3: Save Integration

- name flow
- save to `ui_flows`
- reopen/edit in current flow system

### Milestone 4: Editing Improvements

- reorder/delete/edit steps
- selector editing
- better step formatting

### Milestone 5: Reliability Improvements

- stronger selectors
- wait steps
- replay test action
- normalization cleanup

## Migration Path to Main UI Flows

Once Beta is stable:

1. keep `UI Flows` as the main page
2. route `New Flow` to the recorder instead of raw JSON creation
3. preserve manual JSON editing as an advanced option

That final step should happen only after:

- Beta-created flows are reliable
- users can edit flows comfortably
- replay success is acceptable in real scenarios

## Success Criteria

The project is successful when:

- a user can record a simple browser flow entirely inside Versa
- the flow can be saved without leaving the app
- the saved flow can be replayed through the existing execution path
- users can correct minor recording issues through the Beta UI
- the feature can coexist with the current `UI Flows` experience until it is mature enough to replace the current creation path

## Summary

The right approach is not to recreate Chrome Recorder completely.

The right approach is to build a **Versa-native recorder** that:

- records common browser interactions
- outputs Versa-compatible flow JSON
- saves into the current flow storage
- ships first as **UI Flows Beta**

This keeps scope controlled, protects the existing user experience, and gives a clean path to merge the recorder into the main `UI Flows` creation flow later.
