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
- The three paths written.
- The `CONFIG.wan` block to paste into `server/scripts/spike-fal.ts`:

  ```ts
  duration: <integer>,
  aspectRatio: "9:16",
  editPromptFile: "studio/ideas/<slug>/edit.txt",
  referencePromptFile: "studio/ideas/<slug>/generate.txt",
  ```

- One line: the source clip does not exist yet. Authoring it is
  `npm run spike:fal -w server -- wan-ref` with `referencePromptFile`
  pointed at `generate.txt` and `referenceOnlyDuration` set to the
  duration; the edit test needs that clip in `fixtures/` afterwards.

Do not start the spike. Do not commit.
