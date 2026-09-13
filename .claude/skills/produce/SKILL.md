---
name: produce
description: Run the studio pipeline for one idea — storyteller writes story.md, then wan-prompter writes generate.txt and edit.txt — and report the gate result and the CONFIG.wan values to paste into the spike. /produce <slug> for a saved idea; /produce "<idea text>" saves the idea first.
---

# produce

Arguments: `$ARGUMENTS`

## Resolve the slug

- If the arguments match an existing `studio/ideas/<slug>/idea.md`, use it.
- Otherwise treat the arguments as an idea in prose: derive a slug
  (lowercase-hyphenated, no articles), write `studio/ideas/<slug>/idea.md`
  in the shape the `idea` skill uses (status `idea`, `seed` = the arguments
  verbatim, premise/character/hook filled in from the text as best you can),
  and say you did.

## Run the pipeline

Sequentially — the second agent needs the first one's file.

1. Spawn the `storyteller` agent with the slug. Wait for it. If it reports
   that the idea breaks a FILMCRAFT rule and proposes a change, stop and
   show the user the proposal; do not proceed on your own guess.
2. Spawn the `wan-prompter` agent with the slug. Wait for it. If the gate
   fails, stop and show the failing lines — the fix belongs in `story.md`,
   and the user decides whether to rerun `storyteller` or edit by hand.

Use `run_in_background: false` for both; nothing useful can happen in
between.

## Report

Relay, in this order and nothing else:

- The logline and the character table from `storyteller`.
- The gate from `wan-prompter`, every line.
- The paths written (three, or four with a location plate).
- The CONFIG values to paste into `server/scripts/spike-fal.ts`:

  ```ts
  // CONFIG.wan
  duration: <integer>,
  referenceOnlyDuration: <same integer>,
  aspectRatio: "9:16",
  audio: true,
  editPromptFile: "studio/ideas/<slug>/edit.txt",
  referencePromptFile: "studio/ideas/<slug>/generate.txt",
  // CONFIG.location — only with a plate
  promptFile: "studio/ideas/<slug>/location.txt",
  ```

- The run order, as a numbered list, only the steps that apply:
  1. `-- location` (plate only) → put the PNG in `CONFIG.wan.referenceOnlyImages`
  2. `-- wan-ref` → the source clip; set `CONFIG.wan.source: "out/<file>.mp4"` (resolves from `fixtures/`)
  3. `-- sheet,sheet-split` → put the four panels in `CONFIG.wan.references`
  4. `-- wan` → the edit

Do not start the spike. Do not commit.

Do not start the spike. Do not commit.
