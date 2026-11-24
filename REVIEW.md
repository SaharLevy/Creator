# Review rules

Every rule here came from a review comment. Code is written to these rules,
and the `reviewer` agent checks them. When a review comment says something not
listed here, it gets added here, applied everywhere in the codebase, and never
written as a comment again.

Rules marked **[lint]** are enforced by a Biome plugin in `biome/`, so
`npm run check` fails on them. The rest are the reviewer's job.

## 1. Security and data integrity — check first

- **Every query that takes an id from a user also filters by owner.**
  Put `userId` in the query itself, e.g. `findOneAndUpdate({ _id, userId, deletedAt: null })`.
  A lookup followed by an ownership check in the manager doesn't count. The
  write that comes after it isn't scoped.
- **"Not found" and "not yours" are the same error.** Same `NotFoundError`,
  same code, so a response never reveals which ids exist.
- **Single-document lookups use `.orFail(() => new NotFoundError(...))`** in the
  repo. They don't return `null` for the caller to remember to check. Return
  `null` only where a miss is a normal outcome (a webhook naming a request we
  never made, a mistyped share link), and say why in the method's JSDoc.
- **Many-by-ids lookups check the count.** Dedupe the requested ids, then throw if
  fewer documents come back. `orFail` doesn't catch partial matches.
- **Two writes that must both happen are one unit.** If the second write can
  fail, the first mustn't leave a record nothing will ever process. Mongo runs
  as a one-node replica set, but transactions are kept to credit moves
  (ledger row + balance, `inTransaction` in `config/db.ts`). Everywhere
  else, either order the writes so a failure is harmless, or make the
  reconciler find and repair the orphan. Say which in the method's JSDoc.
- **The server is the source of truth for anything with legal or financial
  weight.** Never store client-supplied text as a record of what the user saw
  or agreed to (consent wording, prices, credit amounts). The client sends an
  id or version; the server looks up the real value.
- **Every queue handler and every sweep is idempotent.** A job can run twice
  (a worker finishes the work, then crashes before marking it done, and the
  reconciler re-queues it). Running it twice must have the same effect as
  running it once: no second vendor call for a step that was already
  submitted, no second charge, no second ledger row, no duplicate output.
  Check the step's recorded state before any paid call, and write outputs
  under keys that are the same on a re-run.
- **A sweep only touches records older than a cutoff** (minutes, a named
  constant). A record created a second ago may have its next write still in
  flight, so the sweep must not treat it as stuck.
- **A write that follows a check is conditional on what the check saw.**
  `findOneAndUpdate({ _id, status: seen })`, never an unconditional
  `setStatus`, because something may have moved the record in between.
- **Never throw away a result we paid for.** Before failing vendor work on a
  timeout, ask the vendor. "Couldn't read the status" (network, 429, 5xx) is
  not "the render failed": retry the read.
- **A queue job id is unique per enqueue**, or the queue drops the add. BullMQ
  silently ignores an `add` whose `jobId` it still holds.
- **A soft delete doesn't overwrite an earlier soft delete.** Filter on
  `deletedAt: null`.
- **Bad input is a 400, never a 500.** Every id from a request is validated as
  an ObjectId in `validation.ts`. A `CastError` reaching `errorHandler` is a bug.
- Personal data (photos, sheets, likeness) that gets soft-deleted needs a
  hard-delete path, storage included. Otherwise flag it.

## 2. Queries

- **Sort, filter and paginate in Mongo**, never in JS after `find()`.
- **Every list endpoint is paginated** with `paginationQuery` from
  `utils/validators.ts`. No unbounded `find()` behind a route.

## 3. Types

- **One id type [lint].** Past validation every id is `Types.ObjectId` from
  mongoose. No `string | Types.ObjectId` unions. Request strings become
  ObjectIds once, in `validation.ts`, via `objectId` in `utils/validators.ts`
  (shared's `objectIdString` plus a `.transform()`). `shared/` stays strings,
  because the client imports it.
- **Ids in `shared/` are `ObjectIdString`**, a branded string, never a bare
  `string` and never mongoose's `Types`. A response builds one with
  `toIdString()` from `utils/ids.ts`, not `.toString()`. No
  `as ObjectIdString` casts: the brand comes from a zod parse.
- **Enums, not string literals [lint].** A value from a shared enum is written
  as `characterStatusSchema.enum.pending`, including in Mongoose `default:`.
  Internal TypeScript unions inside `video/` (`state: "done"`) are exempt.
- **Enums are used directly [lint].** Write `renderStepStatusSchema.enum.queued`
  at the point of use. No local alias (`const StepStatus = renderStepStatusSchema.enum`)
  and no destructured copy (`const { queued } = ...enum`): a reader should see
  which enum a value comes from without scrolling to the top of the file.
- **A type is defined once and used in every layer.** Repo input types live in
  the slice's `types.ts` (or in `shared/` if the API also uses them). Don't
  rebuild them inline with `Omit<...>` in each method signature.
- **No inline literal unions [partly lint: enum comparisons].** A set of
  values used by more than one function, or compared against, is a named
  `z.enum` (`webhookOutcomeSchema`, `expiryOutcomeSchema`) and compared as
  `webhookOutcomeSchema.enum.ignored`. The same holds for a family of named
  string constants: queue names, job names, token audiences are one `z.enum`
  (`queueNameSchema.enum.finalize`), not `const QUEUE_FINALIZE = "finalize"`
  beside its siblings. A one-off string (an endpoint URL, a message) stays a
  constant. A type another module already owns is
  imported, never re-typed: `JobStatus` from `video/`, not
  `Awaited<ReturnType<...>>`; `OverlayConfig` from projects, not
  `Omit<OverlaySpec, ...>`. A subset of an enum is `schema.extract([...])`,
  which refuses a name that isn't a member, not `Extract<T, "...">`, which
  quietly yields `never`.
- **Schema defaults are the only source of initial values.** If the Mongoose
  schema defaults a field, the manager doesn't set it on create. Make the field
  optional in the create type instead.

## 4. Names

- **A function keeps its name in every layer.** `Repo.findById` is called by
  `Manager.findById`, `Repo.listByUser` by `Manager.listByUser`,
  `Repo.deleteCharacter` by `Manager.deleteCharacter`. Different names are
  only for a method that exists in one layer alone.
- **Parameters say what they hold [lint: `data`].** `newCharacter`, `fields`,
  `update`, not `data`, `obj`, `input` when a clearer word exists.

## 5. Schema fields

- **Every field earns its place.** If nothing reads a field to make a decision
  or show the user something, it doesn't exist yet. Add it when something
  needs it.
- **Store what the source gives in the shape the decision needs.** If the
  product only asks pass/fail, don't store a raw score and re-derive pass/fail
  everywhere.

## 6. Errors

- **Errors are thrown by code alone.** `new NotFoundError(errorCodeSchema.enum.character_not_found)`.
  The code is a value of `errorCodeSchema` in `shared/` (the client switches on
  it); the message lives once in `server/src/utils/errorMessages.ts`. No message
  strings at the throw site, and no `const notFound = () => new ...` helpers.
- **What's specific to one occurrence goes in `details`**, never in the
  message: `new BadRequestError(errorCodeSchema.enum.field_required, [`${field.key}: required`])`.
- A new code is a new enum value plus its message. Never rename a shipped code.
- **No hand-written messages on Mongoose validators [lint].** No `message:`
  and no `required: [check, "text"]` in a `model.ts`. A model's validation
  error never reaches a user (`errorHandler` makes it a 500), and Mongoose's
  default already names the path. Tests assert on `errors.<path>.kind`,
  not on the text.

## 7. Style

- **An `if` that fits on one line has no braces** (`if (!claimed) throw ...;`).
  One that doesn't fit keeps its braces: a brace-less `if` spanning lines
  is how a second statement ends up outside the condition [lint: the
  wrapping half]. With an `else`, "fits on one line" means the whole
  `if … else …`; a brace-less `else` that wraps is flagged too.
- **A `Doc | null` from a repo is checked by truthiness**: `if (!character)`,
  `if (await Repo.failOrphan(id))`. Explicit `=== null` stays only where a
  falsy value is valid (`0`, `""`): numbers, strings, `seed`, `units`.
- **`details` lines read `"key: message"`**, the same shape `validation_failed`
  uses, so the client finds the field the same way for every code.

## 8. Client

- **No user-facing text in components.** Every string a user reads lives in
  `client/src/locales/en.json` and is read through `t("page.key")` from
  react-i18next, so a second language is a new JSON file, not a hunt through
  JSX. Keys are type-checked against `en.json`. Brand names and code values
  (`autoComplete="email"`) are not user text.
- **Styles live in a `.style.ts` beside the component**, as named components
  built with `styled` from `@mui/material/styles` (never `@emotion/styled`),
  reading `theme.spacing` / `theme.palette` for spacing and colour instead
  of raw values (a layout width such as `maxWidth: 400` may be literal). Inline
  `sx` only for a one-off tweak of at most two properties (`sx={{ mt: 2 }}`).
- **One folder per component**: `common/AuthForm/AuthForm.tsx` +
  `AuthForm.style.ts`. A page's own components go in
  `pages/<page>/components/<Name>/`.
- **Errors are shown by `code`, never by the server's `message`.** Use
  `errorKey()` from `common/errorKey.ts`; a code without an `errors.*` entry
  reads as `internal`.

## 9. PRs

- One slice or one concern per PR, under ~500 changed lines.
- Throwaway scripts (`server/scripts/`) aren't reviewed. Say so in the PR
  description instead of listing them as changes.
- Binary or vendored files (fonts, licences) get one line in the PR
  description saying why they're there.
