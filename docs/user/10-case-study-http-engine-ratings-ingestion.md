# Case Study: Collect App Ratings With The HTTP Engine

This case study shows how Versa helps automate data collection work that starts with public HTTP endpoints instead of browser clicks.

The example uses the sample job `SAMPLE - Http Engine`. It fetches rating information for the GBM app from Google Play and the Apple App Store, trims or normalizes the raw responses, uses an LLM to extract the key fields into CSV, and stores the results in a Versa Layout.

> This is a good example of Versa handling an operational workflow that mixes raw web responses, lightweight command-line cleanup, LLM-based structuring, and database loading without requiring a separate custom service.

## The Manual Process Versa Replaces

Before automation, the work often looks like this:

1. Open one or more public app-store pages or API endpoints.
2. Copy the raw page content or response payload.
3. Search through a large block of HTML or JSON for the fields you care about.
4. Extract the rating value and the total rating count.
5. Repeat the process for each platform.
6. Paste the final values into a spreadsheet or internal table.
7. Repeat that whole routine every time you want an updated snapshot.

This is not complex work in the algorithmic sense, but it is still operationally expensive. People spend time locating the same fields inside noisy responses and reformatting them into something usable.

## What Versa Automates In This Example

At a high level, Versa turns that repeated lookup into a pipeline:

| Stage | What Happens | Why It Matters |
| --- | --- | --- |
| Fetch | The HTTP engine retrieves raw response text from public endpoints. | The workflow starts from live external information. |
| Trim | A command-line task removes irrelevant content when the payload is too noisy. | Downstream extraction becomes simpler and more reliable. |
| Structure | An LLM converts the response text into a strict CSV format. | Unstructured or semi-structured text becomes machine-usable data. |
| Load | The CSV is uploaded into a Layout-backed table. | The result becomes queryable internal data instead of an ad hoc note. |

## The Artifacts Involved

Just like the CURP example, Versa makes the intermediate artifacts visible instead of hiding them inside one script.

| Artifact | Example Role In This Workflow |
| --- | --- |
| Raw HTTP response file | The original HTML or JSON text fetched from the endpoint. |
| Trimmed response file | A cleaned version of the raw response, used when the original is too noisy. |
| Prompt file | The instructions that tell the LLM which fields to extract and how to format them. |
| Generated CSV | The structured result with rating, count, and platform. |
| Layout row | The final record saved inside Versa. |
| Run logs and task outputs | The trace showing what happened at each task. |

This matters because an operator can inspect exactly where a bad result came from:

- the source endpoint
- the trimmed input
- the prompt
- the final CSV

That makes troubleshooting much more practical than trying to debug a monolithic fetch-and-parse script.

## What A Layout Is In This Example

A **Layout** is Versa's managed schema plus table for structured records.

In this case study, the target Layout is `Ratings`. It is backed by a dynamic table with these business columns:

| Column | Meaning |
| --- | --- |
| `ratings` | The aggregate app rating value. |
| `count` | The number of ratings used to calculate that score. |
| `platform` | The platform source, such as `android` or `ios`. |

This is important because the workflow does not stop at "we found the values." The values are loaded into a reusable internal table that later jobs, dashboards, or operators can query.

For more background, see [Layouts and Dynamic Tables](07-layouts-and-dynamic-tables.md).

## The Workflow Structure

Unlike the CURP case study, this job does not need child runs. It is a single linear job because it is collecting a small set of known data points from two known sources.

The job `SAMPLE - Http Engine` works like this:

1. Fetch Google Play review data through the HTTP engine.
2. Trim the Google response with a shell command so the relevant schema block is easier to process.
3. Use an LLM to convert that cleaned text into CSV.
4. Upload the Android result into the `Ratings` Layout.
5. Fetch Apple App Store data through the HTTP engine.
6. Use an LLM to convert the Apple response into CSV.
7. Upload the iOS result into the same `Ratings` Layout.

This is a good example of when a single job is enough:

- the sources are fixed
- there is no batch fan-out
- the output shape is small and consistent

## The Engines Used In This Case Study

Versa jobs are composed from engines. Each engine contributes one part of the solution.

### HTTP Request Engine

The `HTTP Request` engine is the starting point of this workflow.

It fetches raw response text from two external sources:

- Google Play
- Apple App Store

In this example it is configured to:

- make a `GET` request
- expect text output
- fail the task if the response is not successful
- save the response into a file for later steps

This is useful when the work starts from a reachable endpoint instead of a UI interaction.

The important idea is that Versa treats the fetched response as a first-class workflow artifact. It is not just printed to the console and lost.

### Cmd Engine

The `Cmd` engine runs shell commands.

In this workflow it is used to trim the Google Play response, which is much noisier than the Apple response. The task uses `awk` to isolate the relevant section before passing the file to the LLM.

This is a good example of pragmatic workflow design:

- do not force every transformation into code-heavy parsing logic
- use a small command-line cleanup step when that is enough

The result is a cleaner intermediate file that is easier for the next task to consume.

### Python Engine

The `Python` engine runs the LLM wrapper script that calls Amazon Nova Lite.

In this workflow it uses:

- a source text file
- a prompt file
- an output CSV path

The script does not just ask the model for a summary. It asks for a strict CSV output shape so the result can move directly into a Layout.

This is where Versa turns raw fetched text into structured business data.

### Database Query Engine

The `Database Query` engine uploads the generated CSV into the `Ratings` Layout-backed table.

That step is what gives the workflow durable value. The job is not just "get some web data." It is "collect external information and store it in a reusable internal structure."

### Prompts In Support Of The Engines

This case study also depends on prompt files:

| Prompt | Role |
| --- | --- |
| `google_ratings.json` | Tells the LLM to extract `ratingValue` and `ratingCount` and label the platform as `android`. |
| `apple_ratings.json` | Tells the LLM to extract `averageUserRating` and `userRatingCount` and label the platform as `ios`. |

The prompt files matter because the raw sources are different. Versa keeps those source-specific extraction rules as reusable artifacts instead of hardcoding them into one opaque parser.

For more background, see [Engines, Settings, and Prompts](05-engines-settings-prompts.md).

## How The Parts Collaborate

Here is the end-to-end sequence in plain language:

1. Versa calls the Google Play endpoint and saves the raw response to `google_ratings.txt`.
2. A shell command trims that large response and writes a smaller working file.
3. Versa calls the LLM with the cleaned Google text and a prompt that describes the expected CSV output.
4. The generated CSV is uploaded into the `Ratings` Layout with `platform=android`.
5. Versa calls the Apple App Store endpoint and saves the raw response to `apple_ratings.txt`.
6. Versa calls the LLM again, this time with the Apple-specific prompt.
7. The generated CSV is uploaded into the `Ratings` Layout with `platform=ios`.
8. Run history preserves the inputs, outputs, and task-level trace for each stage.

This workflow is simple enough to follow quickly, but it still demonstrates a core Versa idea:

external data collection, light transformation, LLM normalization, and structured storage can all live in one visible workflow.

## A Concrete Successful Run

A successful recent run produced these concrete artifacts:

| Artifact | Example Output |
| --- | --- |
| `google_ratings.txt` | Raw Google Play page response |
| `google_ratings_2.txt` | Trimmed Google response |
| `google_ratings.csv` | `rating,count,platform` plus the Android values |
| `apple_ratings.txt` | Raw Apple lookup response |
| `apple_ratings.csv` | `rating,count,platform` plus the iOS values |

One successful run generated rows like these in the `Ratings` table:

| ratings | count | platform |
| --- | --- | --- |
| `4.100323677062988` | `9393` | `android` |
| `4.85400000000000009237055564881302416324615478515625` | `3411` | `ios` |

The important point is not the exact numbers. The important point is that Versa turned two different public sources into one consistent internal data shape.

## Why This Is Better Than A One-Off Polling Script

A junior engineer might ask: why not just write one script that calls both endpoints and inserts the results directly?

You can, but that approach tends to accumulate hidden operational cost.

| One-Off Script Problem | Versa Approach |
| --- | --- |
| Raw responses, transforms, and inserts are hidden in code. | Each step and artifact is visible as a task output. |
| Different sources often need different extraction logic. | Separate prompts and tasks make those differences explicit. |
| Troubleshooting requires reading code and reproducing the run locally. | Operators can inspect the actual response files and generated CSVs from the run history. |
| Reuse is weak because the workflow is packaged as one script. | HTTP fetch, shell cleanup, LLM extraction, and Layout loading stay composable. |
| The final result may live only in logs unless extra persistence is added. | The data lands directly in a Layout-backed table. |

Versa is valuable here because it turns data collection from a brittle script into an observable operational workflow.

## What A Junior SWE Should Notice

If you are early in your engineering career, this example is a good reminder that automation is often about **shaping messy inputs into reliable internal data**.

The important ideas are:

- **Not every workflow starts in a browser.** Some start from HTTP responses.
- **Raw data is often noisy.** A small cleanup step can make the whole pipeline more robust.
- **LLMs are most useful when tightly constrained.** Here the prompt forces a strict CSV shape instead of open-ended text.
- **Structured storage is what makes the workflow reusable.** The Layout is the destination that makes the data useful after the run ends.
- **Operational visibility matters.** Fetch output, trimmed text, prompt intent, and final rows are all inspectable.

## The Value Versa Brings

This case study shows a different kind of value than the CURP workflow.

Versa helps when the real problem is:

- the source data lives behind HTTP endpoints
- the response is too noisy to use directly
- the fields you want differ by source
- the output needs to become structured internal data
- the team needs a repeatable process with visible artifacts

In that situation, Versa gives you:

| Value Area | What Versa Delivers |
| --- | --- |
| Data collection | Pulls external information into the workflow through the HTTP engine. |
| Transformation | Combines shell cleanup and LLM extraction without extra orchestration code. |
| Normalization | Converts multiple source formats into one consistent CSV shape. |
| Persistence | Loads the result into a Layout-backed table. |
| Observability | Preserves the raw response, derived files, and import result for each run. |

## Read Next

- [Jobs and Tasks](03-jobs-and-tasks.md)
- [Runs and Monitoring](04-runs-and-monitoring.md)
- [Engines, Settings, and Prompts](05-engines-settings-prompts.md)
- [Layouts and Dynamic Tables](07-layouts-and-dynamic-tables.md)
- [Case Study: Validate CURPs From Excel](09-case-study-curp-validation-from-excel.md)
