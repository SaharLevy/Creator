---
name: lean
description: Keep code no bigger than the task needs, inside Creator's conventions. /lean <feature> gives the smallest plan before any code is written; /lean review [branch|PR|path] runs /simplify on a diff with this project's rules passed in and reports findings before fixing. Use when the user types /lean, or asks whether some code is needed or could be smaller.
---

# lean

Argument: $ARGUMENTS

Empty, `review`, or a branch / PR number / path → **Review**. Anything else is a
feature description → **Plan**.

## Plan — before writing code

Stop at the first rung that answers it, and say which rung:

1. **Not needed for MVP?** Check `docs/mvp-plan.md`. If so, say so and build nothing.
2. **Already in the repo?** Grep `server/src/utils/`, `shared/src/`, `server/src/media/`,
   the slice itself and its neighbours. Name the function to call.
3. **Already in a dependency?** Mongoose, zod, BullMQ, Express 5, Node stdlib, the S3
   SDK, the fal client. Name the API.
4. **Otherwise** the smallest change in the slice pattern from `CLAUDE.md`. List the
   files touched and a rough line count.

Guard only against failures that can happen given how the callers use the code. A
rare case gets one line in the reply, not code (see the MVP speed-mode memory).

Output: at most 10 lines.

## Review — on a diff

Default target: the current branch against `dev`. Invoke the `simplify` skill with
the target plus these instructions, written into its args:

> Report findings first and apply nothing. Respect `CLAUDE.md` and `REVIEW.md`:
> static classes, generic `Manager`/`Repo`, six files per slice (five for
> renderJobs/renderSteps/creditLedger), router → manager → repo → model, only
> `video/` imports vendor SDKs, `shared/` is not the Mongoose schema, errors thrown
> by code, JSDoc-only comments. Don't re-raise: <the deferred list from the
> MVP speed-mode memory>.

Then, before showing anything to the user:

- **Check every finding against the file.** Reviewer line numbers drift; drop a
  finding whose code isn't there.
- **Grep `docs/` for every field or method a finding removes.** Removing it is fine
  if the code never reads it, but the doc changes in the same commit.

Show the findings in three groups, one line each:

- **A. No behaviour change** — apply on approval.
- **B. Small behaviour change** — say what changes.
- **C. Needs a decision** — schema, folder layout, a new dependency, or hard to
  explain later. Give a recommendation for each.

After applying: `npm test -w server`, `npx tsc -p server/tsconfig.json --noEmit`,
`npm run check`. One `refactor:` commit.

## Known traps

- Don't run processes in parallel when they hold a file the caller deletes in a
  `finally`. If one fails, the rest still have the file open (EBUSY on Windows).
- Making an id payload `ObjectIdString` breaks scripts that build it with
  `.toString()`. Use `toIdString`.

A finding that shows up in two separate reviews becomes a rule in `REVIEW.md`.
