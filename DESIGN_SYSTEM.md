# Design System

This document explains the UI design system used in this project. It is written for implementation work, not for design theory. A junior engineer should be able to use this file to:

- understand which shared styles already exist
- choose the correct primitive for a new UI element
- avoid reintroducing page-specific styling drift
- update existing pages without breaking consistency

The design system currently lives in [`public/styles.css`](./public/styles.css). The page fragments that consume it live under [`public/components`](./public/components).

## Why This Exists

Before this system pass, the UI had three problems:

1. Many pages used inline `style=""` attributes for spacing, borders, colors, and layout.
2. Common elements like add buttons, modal copy, refresh actions, and no-data states were styled differently on different pages.
3. New pages tended to copy old markup instead of reusing a shared pattern, which caused visual drift over time.

The design system fixes that by centralizing the visual language into:

- tokens
- shared primitives
- reusable page patterns

The goal is not to make every page identical. The goal is to make similar UI elements behave and look like they belong to the same product.

## File Ownership

When you work on the UI, use these files in this order:

1. [`public/styles.css`](./public/styles.css)
This is the source of truth for tokens and reusable CSS primitives.

2. [`public/components/.../view.html`](./public/components)
These fragments should compose the shared classes defined in `public/styles.css`.

3. [`public/app.js`](./public/app.js)
Only use JS to toggle state, content, and visibility. Do not use JS to recreate visual styling unless there is no alternative.

Rule: if you are about to add an inline `style=""` value for spacing, colors, borders, font size, or layout, stop and check whether that belongs in `public/styles.css` instead.

## Foundation Tokens

The top of [`public/styles.css`](./public/styles.css) defines the foundation tokens in `:root`.

### Typography

- `--font-sans`
- `--font-mono`
- `--font-size-xs`
- `--font-size-sm`
- `--font-size-md`
- `--font-size-lg`
- `--font-size-xl`
- `--font-size-2xl`

Use these instead of hardcoded font sizes whenever you are creating or refactoring a reusable style.

Current semantic intent:

- `--font-size-xs`:
  captions, low-emphasis metadata, compact labels
- `--font-size-sm`:
  secondary UI labels, subtle links, helper notes, compact body copy
- `--font-size-md`:
  default body text and form inputs
- `--font-size-lg`:
  stronger subsection titles and lead body copy
- `--font-size-xl`:
  page titles when a stronger emphasis is needed
- `--font-size-2xl`:
  reserved for true display-level headings only

Rule: do not jump to `--font-size-xl` or `--font-size-2xl` for ordinary product surfaces. Most panels, cards, exports, and documentation should live in the `xs` to `lg` range.

### Color

Common semantic color tokens:

- `--color-text`: primary readable text
- `--color-text-muted`: supporting text
- `--color-text-soft`: low-emphasis text
- `--color-link`: stronger interactive text and icon tone
- `--color-surface`: white card or panel background
- `--color-surface-muted`: muted panel background
- `--color-surface-subtle`: subtle contrast surface
- `--color-border`: default border
- `--color-border-strong`: stronger border
- `--color-primary`: primary action
- `--color-primary-hover`: primary hover state
- `--color-success`
- `--color-danger`
- `--color-warning`
- `--color-overlay`: modal backdrop

Rule: choose tokens by meaning, not by visual guesswork. If the UI element is a secondary explanation, it should probably use `--color-text-muted`, not a random gray.

### Spacing

- `--space-1` to `--space-7`

Use these for:

- gaps
- panel padding
- margin between stacked elements
- toolbar spacing

Do not introduce one-off spacing values unless you have a specific reason and the shared scale does not work.

### Radius and Elevation

- `--radius-sm`
- `--radius-md`
- `--radius-lg`
- `--radius-pill`
- `--shadow-sm`
- `--shadow-md`

These define the visual language for panels, buttons, modals, and pills. If a new component needs rounded corners or elevation, it should almost always use one of these.

## Shared Primitives

This section explains the shared classes you should use before creating anything new.

### Page Layout Primitives

#### `.page-header`

Use for the top row of a page. It provides:

- horizontal alignment
- spacing between the title area and right-side actions
- consistent bottom margin

Typical structure:

```html
<div class="page-header">
  <div class="page-title-actions">
    <h3>Jobs</h3>
    <button class="add-btn" type="button" aria-label="Add job">...</button>
  </div>
  <div class="page-actions">
    <a href="#" class="text-link-subtle">refresh</a>
  </div>
</div>
```

#### `.page-title-actions`

Use this when the page title has a small companion action immediately beside it.

Current standard use:

- page title
- add `+` icon button

Do not use this for large action groups or multiple links.

#### `.page-actions`

Use for actions aligned to the far right of the header row.

Current standard use:

- `refresh` links
- future header links that should be visually separate from the title

Important rule:

- `+` belongs near the title inside `.page-title-actions`
- `refresh` belongs on the far right inside `.page-actions`

This rule is now part of the design system. Follow it unless there is a strong UX reason not to.

### Add Action Primitive

#### `.add-btn`

This is the standard add/create control used in page headers.

Current behavior:

- flat icon treatment
- no circle
- no border
- transparent background
- icon uses `currentColor`
- color comes from CSS, not hardcoded SVG stroke

Why `currentColor` matters:

- it keeps the visual weight centralized in CSS
- if we want to darken or lighten all add icons later, we can change one style instead of editing every SVG

Usage rule:

- use `.add-btn` for header add actions only
- do not use default full-width button styling for a page-level add icon

Example:

```html
<button onclick="addPrompt()" class="add-btn" type="button" aria-label="Add prompt">
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
</button>
```

Anti-pattern:

- using `stroke="#333"` directly in one page while other pages use `currentColor`

### Text Link Primitive

#### `.text-link-subtle`

Use this for lightweight text actions that should not look like primary buttons.

Current standard use:

- `refresh`

Why:

- `refresh` is useful, but not the primary action on the page
- a text link creates less visual noise than another icon button

Rule:

- prefer `.text-link-subtle` for page-level refresh actions
- do not reintroduce standalone refresh SVG buttons in list page headers unless there is a specific reason

### Compact Action Primitive

#### `.action-icon-btn`

Use this for compact inline actions inside dense surfaces such as:

- grid row actions
- reorder controls
- quick-start/play actions
- other low-chrome icon-only controls that should not look like bordered header icons

Current behavior:

- transparent background
- no border
- `currentColor` SVGs
- subtle hover via opacity
- disabled state through `.is-disabled`

Rule:

- use `.action-icon-btn` for dense inline actions
- use `.icon-btn` for bordered/icon-chip controls
- do not rebuild compact action styling inline in JS

### Disclosure Primitive

#### `.ui-flow-beta-modal-toggle`

This is currently the project’s disclosure/toggle-button pattern:

- text label
- optional secondary status/count
- chevron on the far right
- click toggles visibility of a related content panel

Current use:

- `Recorded Steps` in the UI Flows Beta save modal

Rule:

- disclosure buttons are valid controls and should remain buttons, not links
- when a new disclosure control matches this pattern, promote it deliberately instead of inventing a separate local toggle style

### Toolbar Action Primitive

#### `.toolbar-action-btn`

Use this for dense toolbars where actions need to scan quickly but still remain self-explanatory.

Current behavior:

- inherits the secondary-button surface treatment
- stacks `.toolbar-action-icon` above `.toolbar-action-label`
- keeps a visible `.toolbar-action-label`
- uses equal-width cells inside a responsive toolbar grid
- reflows progressively with container width instead of relying on one abrupt breakpoint

Rule:

- prefer icon + label for recorder and tool-action strips
- do not replace meaningful labels like `Validate` or `Click Image` with icon-only controls
- keep icons on `currentColor` so selected and hover states remain centralized in CSS

### Content Primitives

Use these when rendering readable long-form content such as Help articles or future rich-text documentation areas. Do not restyle headings, paragraphs, lists, and code blocks ad hoc per page if the content fits this pattern.

#### `.content-body`

This is the shared rich-text/documentation wrapper.

It defines:

- heading scale
- body copy size and color
- list reset and spacing
- inline code styling
- code block styling

Current behavior:

- `h2` is the primary content title
- `h3` is the main section heading and includes a divider/top spacing
- `h4` is the subsection heading
- paragraphs and lists use the same base text size and muted content tone
- bold text stays on the stronger text color
- `.content-lead` gives the opening paragraph more prominence
- `.content-callout` is used for note-style blocks
- `.content-table-wrap` and `.content-table` handle structured reference tables
- `.content-code-block` and `.content-code-label` style fenced code examples

Usage example:

```html
<section class="help-article">
  <div class="help-article-shell">
    <div class="help-breadcrumb">Help / Core Workflows</div>
    <div class="help-article-body content-body">
      <h2>Jobs and Tasks</h2>
      <h3>What a Job Is</h3>
      <p>A job is a workflow made of ordered tasks.</p>
    </div>
  </div>
</section>
```

### Export / PDF Mapping

The PDF export renderer in [`routes/jobs.js`](./routes/jobs.js) cannot consume CSS variables directly, but it should still derive its visual hierarchy from this design system.

Current export typography intent:

- export title:
  compact, between `--font-size-lg` and `--font-size-xl`
- export section label:
  aligned with `--font-size-xs` / `--font-size-sm`
- export metadata:
  aligned with `--font-size-xs` / `--font-size-sm`
- export body:
  aligned with `--font-size-sm`
- export emphasized card heading:
  aligned between `--font-size-sm` and `--font-size-md`
- export code:
  slightly smaller than body text to keep dense task parameters readable

Current export color mapping:

- export dark banner:
  equivalent to `--color-surface-dark`
- export body text:
  equivalent to `--color-text`
- export muted text:
  equivalent to `--color-text-muted`
- export borders:
  equivalent to `--color-border`
- export task index accent:
  equivalent to `--color-primary`
- export soft panels:
  equivalent to `--color-surface-subtle` and `--color-primary-soft`

Rule: when changing PDF/export presentation, update both the renderer and this document. The export must not evolve as a separate visual system.

### Editor Control Patterns

The job editor uses these shared control patterns for advanced task configuration:

- `.editor-task-execution-panel`
  - grouped configuration surface for task execution qualifiers
  - same surface language as helper panels: subtle surface, border, compact spacing
- `.editor-task-helper-checklist`
  - inline checkbox row for execution options like child-run behavior
- `.editor-task-raw-subfield`
  - secondary raw JSON field nested under a primary parameter editor

Rule: execution qualifiers and helper-specific controls must reuse the existing editor panel language. Do not introduce page-local colors, pills, or bespoke button behaviors for orchestration features.

Rules:

- use `.content-body` whenever rendering documentation-like Markdown or rich text
- page-specific containers may handle width, panels, and breadcrumbs
- typography, list rendering, and code styling should come from `.content-body`
- if a content area needs a variant, extend the system deliberately instead of overriding `.content-body` locally on a page

Useful variants inside `.content-body`:

- `.content-title`
- `.content-section-title`
- `.content-subsection-title`
- `.content-lead`
- `.content-rule`
- `.content-callout`
- `.content-code-block`
- `.content-code-label`
- `.content-table-wrap`
- `.content-table`

### Panel and Surface Primitives

#### `.chart-card`

Use for card-like sections with:

- white surface
- border
- padding
- small elevation

This is used by the UI Flows Beta page and similar contained panels.

#### `.surface-muted`

Use for a muted container when you need a subtle boxed area.

#### `.surface-dashed`

Use for drag-and-drop or upload zones that need a dashed border treatment.

### Modal Primitives

Use the modal system already defined in [`public/styles.css`](./public/styles.css). The main pieces are:

- `.modal`
- `.modal-content`
- `.modal-content.modal-sm`
- `.modal-content.modal-md`
- `.modal-content.modal-lg`
- `.modal-content.modal-xl`
- `.modal-header`
- `.modal-body`
- `.modal-footer`

These provide:

- consistent sizing
- shared border treatment
- shared padding
- shared footer layout

#### Modal copy helpers

Use:

- `.modal-copy` for explanatory paragraphs aligned with normal modal content flow
- `.modal-copy-centered` for confirmation/warning text in centered delete or confirm dialogs

Do not rewrite the same inline text spacing on every modal.

### Form and Content Helpers

#### `.preview-scroll`

Use this when content needs a fixed max height with scrolling inside a modal or panel.

Examples:

- preview tables
- edit forms with many fields

#### `.modal-body-column`

Use when the modal body needs a column layout that fills available height, such as log viewers or split content panes.

#### `.terminal-frame`

Use for terminal/log output surfaces.

#### `.result-frame`

Use for structured preformatted output blocks.

### Feedback Primitives

#### `.status`

Use for inline page or modal status messaging.

Variants already exist:

- `.status`
- `.status.status-running`
- `.status.status-success`
- `.status.status-warning`

Rule:

- use this for short state feedback
- do not hand-style color directly in HTML when one of these variants already fits

#### `.error-message`

Use for validation and save errors near modal headers or form groups.

#### `.status-pill`

Use for compact state labels inside tables or cards.

Existing semantic variants:

- `.enabled`
- `.disabled`
- `.run-started`
- `.run-scheduled`
- `.run-running`
- `.run-aborted`
- `.run-finished`
- `.run-error`

#### `.no-data-message`

Use for empty states in lists and preview panes.

Rule:

- the copy can vary by page
- the presentation should stay shared

## Specialized Page Patterns

Some pages need their own namespaced classes because they have more complex UI. That is acceptable. The rule is that page-specific classes should still be built from the same visual language.

### UI Flows Beta

The recorder page uses page-specific classes like:

- `a.ui-flow-beta-text-link`
- `.ui-flow-beta-preview-layout`
- `.ui-flow-beta-preview-column`
- `.ui-flow-beta-preview-frame`

Why it is allowed:

- this page has a richer interaction model than a basic CRUD list
- it still uses the same tokens, typography, borders, spacing, and modal language underneath

Rule:

- namespaced classes are fine for complex pages
- but they should still derive from shared tokens and system behavior

## Current Header Action Standard

This is the most recent and most important convention added during the latest design-system work.

For list/index pages:

1. The page title and the add button belong together on the left.
2. The add button should be a flat icon action using `.add-btn`.
3. Refresh should be a text link using `.text-link-subtle`.
4. Refresh belongs on the far right.

This pattern is now used on:

- [`public/components/jobs/view.html`](./public/components/jobs/view.html)
- [`public/components/users/view.html`](./public/components/users/view.html)
- [`public/components/engines/view.html`](./public/components/engines/view.html)
- [`public/components/prompts/view.html`](./public/components/prompts/view.html)
- [`public/components/ui-flows/view.html`](./public/components/ui-flows/view.html)
- [`public/components/settings/view.html`](./public/components/settings/view.html)
- [`public/components/layouts/view.html`](./public/components/layouts/view.html)
- [`public/components/runs/view.html`](./public/components/runs/view.html)

If you change one of these pages, preserve that structure unless the product direction changes.

## What Changed Recently

These are the most important recent design-system decisions:

### 1. Header add actions were standardized

Old behavior:

- some pages used full-width default buttons
- some pages used a circle around the `+`
- placement was inconsistent

New behavior:

- flat `+` icon via `.add-btn`
- sits next to the `h3`
- uses `currentColor`
- consistent across list pages

### 2. Refresh is now treated as a link, not a competing button

Old behavior:

- `Runs` used a refresh SVG button

New behavior:

- `refresh` uses `.text-link-subtle`
- lower visual weight
- consistent with the rest of the system

### 3. Header layout is now explicit

Old behavior:

- page title and actions were loosely arranged and often depended on default element behavior

New behavior:

- `.page-title-actions` defines the title cluster
- `.page-actions` defines the right-side action cluster

### 4. Add icons now inherit their stroke color from CSS

Old behavior:

- inline SVG used hardcoded `stroke="#333"`

New behavior:

- SVG uses `stroke="currentColor"`
- CSS controls the visible icon tone

This is better for maintenance and future theming.

## When To Add a New Shared Class

Promote something into `public/styles.css` when all of these are true:

1. it appears on more than one page, or clearly will soon
2. it represents a reusable UI concept, not a one-off exception
3. it would otherwise require repeated inline styles or duplicated page-specific rules

Examples of good shared classes:

- `.page-actions`
- `.add-btn`
- `.modal-copy`
- `.preview-scroll`

Examples that should usually stay page-specific:

- a very specialized recorder-only visualization
- a one-page-only layout that is not repeated anywhere else

## Anti-Patterns To Avoid

Do not do these:

- add a full-width default button for a page-level `+`
- add inline `font-size`, `color`, `border`, or `padding` to page fragments when a shared class should exist
- hardcode icon stroke values when `currentColor` is the system pattern
- create a second style for `refresh` on list pages
- place `+` on the far right while also placing `refresh` nearby unless product direction explicitly changes
- copy old markup from an un-migrated page without checking the current design-system primitives first

## How To Update a Page Correctly

If you need to modernize a page, use this process:

1. Inspect the page fragment under [`public/components`](./public/components).
2. Identify any inline styling or page-specific duplication.
3. Check whether an equivalent primitive already exists in [`public/styles.css`](./public/styles.css).
4. Reuse the primitive if it exists.
5. If it does not exist and the pattern is reusable, add a new shared class.
6. Only then update the fragment markup.
7. Run `git diff --check`.

If your first instinct is “I’ll just add `style=\"margin-top: 12px\"` here,” that is usually a sign you should stop and look for a system class.

## Practical Example

If you are building a new list page called `Reports`, the header should look like this:

```html
<div class="centered-content">
  <div class="page-header">
    <div class="page-title-actions">
      <h3>Reports</h3>
      <button class="add-btn" type="button" aria-label="Add report">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>
    <div class="page-actions">
      <a href="#" class="text-link-subtle">refresh</a>
    </div>
  </div>
  <div id="reports-list"></div>
  <div id="reports-no-data" class="no-data-message" style="display: none;">No data found. Click '+' to add a new item.</div>
</div>
```

That is the reference implementation for new list pages unless a different interaction model is intentionally chosen.

## Migration Status

The first design-system migration wave standardized the following pages:

- [`public/components/runs/view.html`](./public/components/runs/view.html)
- [`public/components/layouts/view.html`](./public/components/layouts/view.html)
- [`public/components/dynamic-table/view.html`](./public/components/dynamic-table/view.html)
- [`public/components/ui-flows-beta/view.html`](./public/components/ui-flows-beta/view.html)
- [`public/components/jobs/view.html`](./public/components/jobs/view.html)
- [`public/components/users/view.html`](./public/components/users/view.html)
- [`public/components/engines/view.html`](./public/components/engines/view.html)
- [`public/components/prompts/view.html`](./public/components/prompts/view.html)
- [`public/components/ui-flows/view.html`](./public/components/ui-flows/view.html)
- [`public/components/settings/view.html`](./public/components/settings/view.html)

The work is not “done forever.” The system only stays consistent if future changes continue to reuse it.

## Final Rule

If you are unsure whether to create a new style or reuse an old one, default to reuse first.

The design system is successful when:

- the same UI problem is solved the same way across pages
- visual changes can be made centrally
- a new engineer can look at one page and predict how another similar page should be built
