# UI Flows And Templates

## What UI Flows Are

UI Flows automate browser interactions such as:

- opening a page
- waiting for elements
- typing values
- clicking buttons
- scrolling

Versa supports both:

- the recorder-backed `New UI Flow` experience
- the legacy JSON editor

## Creating A New Flow

1. Open `UI Flows`.
2. Click `+`.
3. Versa opens the recorder-backed `New UI Flow` experience.

If needed, use the inline `legacy editor` link to switch back to the legacy JSON editor.

## Recorder Actions

The recorder currently supports actions such as:

- `Type`
- `Clear+Type`
- `Validate`
- `Wait For`
- `Scroll To`
- `Scroll`
- `Click On`
- `Click Image`

These actions appear in a responsive toolbar with an icon above each label, so the recorder remains readable as the page width changes.

## Typing With Settings

When you type `{` in the recorder input, Versa opens a settings-key picker.

Selecting a key inserts a token such as:

```text
{GBM_CREDENTIAL_1}
```

Versa keeps the token in the saved flow and resolves it at preview and runtime.

## Typing Special Keys

When you type `{{`, Versa opens a special-key picker.

Examples include:

- `{{TAB}}`
- `{{ENTER}}`
- arrow keys
- delete
- backspace
- escape

These are saved as key-press actions, not as literal text.

## Click On vs Click Image

### Use `Click On` when:

- the target is easy to identify by text, id, or class
- the DOM target is stable and visible

### Use `Click Image` when:

- DOM target resolution is unreliable
- the element is easier to identify visually
- the site structure changes but the visual control is still recognizable

## Click Image Workflow

1. Choose `Click Image`.
2. Either capture a new template from the preview or use an existing one.
3. If capturing a new template:
   - drag on the preview to select the image area
   - enter a short description
   - save the template
4. If using an existing template:
   - search by description
   - select the template
5. Record the action

## Templates

Templates are reusable image snippets used by `Click Image`.

Open `Templates` to:

- browse templates
- edit descriptions
- delete templates you no longer need

Use clear descriptions so other users can find the right template later.

Good examples:

- `GBM menu button`
- `Submit transfer CTA`
- `Profile icon top right`

## Preview Before Saving

When you stop recording, Versa opens the save dialog.

Use `Preview` to:

- execute the recorded flow
- watch execution progress
- inspect screenshots
- return to the save dialog after the preview closes

Use Preview before saving whenever you made meaningful changes.

## Saving The Flow

After previewing:

1. enter or confirm the flow name
2. save the flow
3. the JSON flow is stored in the normal `UI Flows` library

## When A Flow Fails

If `Click On` cannot resolve the target, consider:

- refining the text/id/class target
- switching to `Click Image`
- reviewing preview screenshots to see what was actually visible
