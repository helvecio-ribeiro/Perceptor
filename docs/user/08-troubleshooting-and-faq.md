# Troubleshooting And FAQ

## A Run Failed. Where Should I Start?

Start in this order:

1. open the run logs
2. read the failing step or task message
3. check the failure screenshot if the run used browser automation
4. check the replay video if available

## My UI Flow Worked In Preview But Failed In A Run

Possible causes:

- the target page changed
- credentials or settings changed
- timing is different in the full run
- the flow should use `Click Image` instead of `Click On`

What to do:

1. compare the preview behavior with the run replay
2. confirm the target still exists
3. confirm referenced settings are correct
4. update the flow and preview it again

## `Click On` Could Not Find The Target

Try one of these:

- refine the text/id/class target
- wait for the page state earlier in the flow
- use `Click Image` if the target is visually stable but DOM targeting is unreliable

## `Click Image` Did Not Match

Try:

- capturing a larger area
- including more surrounding context
- using a clearer template description so you can find and replace the right template later

## My Typed Value Should Use A Setting

Use:

```text
{SETTING_KEY}
```

If you type `{`, Versa should open the settings picker.

## My HTTP Request Works In `curl` But Fails In Versa

Possible causes:

- Node does not trust the same CA chain as your shell environment
- the target response is larger than the allowed request cap
- the URL points to a blocked destination

What to try:

1. confirm the same URL works from the Versa host
2. review the run log for the exact HTTP error
3. enable `Trust CA certificate` only if you understand the trust issue and need a per-request workaround

## I Need To Send Tab Or Enter

Use the special-key picker by typing:

```text
{{
```

Then select the key you want, such as `{{TAB}}` or `{{ENTER}}`.

## I Cannot See A Menu Option

You may not have access to that feature. Some pages are admin-only.

## When Should I Use The Legacy Editor?

Use the legacy editor when:

- you want to edit the raw JSON directly
- you are troubleshooting a generated flow at the JSON level
- you already know the exact structure you want

## Should I Save Secrets Directly In A Flow?

No. Use `Settings` and reference them with `{SETTING_KEY}` tokens instead.

## Best Habits For Stable Automations

- use clear names
- use settings for secrets
- preview UI flows before saving
- review run logs after meaningful changes
- use `Click Image` intentionally, not by default
