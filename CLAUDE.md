# Creator

AI-personalised video templates. Users pick cinematic footage, put their own
faces in it, and share one link. Credits-based pricing.

Solo developer. Pre-MVP — nothing is in production yet.

## The one paragraph that explains everything

Source footage is authored **once, by hand**. A user's render is an **edit** of
that footage, not a generation from scratch — so every customer gets identical
cinematography and the only variable is the faces.

Their photos become a **character sheet** at character creation. The sheet, the
source video and an edit-phrased prompt go to the model in one paid call.
FFmpeg then draws names and lays licensed audio on top, for free.

**Raw photos never reach the video vendor.** Seedance rejects reference images
its classifier reads as a real person, and that filter is at the model layer
where no vendor can disable it. An AI-generated portrait passes. That is what
the sheet is for, and why it is not optional.

## Layout

```
CreatorApp/
  docker-compose.yml     client · server · worker · mongo · redis
  client/                React + TS + Vite, own port
  shared/                built package, imported by BOTH sides
    src/<model>/schemas.ts     zod, API response shape
  server/
    src/
      index.ts           HTTP entrypoint
      worker.ts          queue entrypoint — same codebase
      config/            db.ts
      utils/             validate.ts, errorHandler.ts, customErrors.ts, validators.ts
      video/             VideoProvider + adapters (server only)
      storage/           Storage interface + adapters (R2 in prod, disk in dev)
      <model>/           one folder per model
    test/                mirrors src/ — setup/mongo.ts, <model>/*.test.ts
  studio/                template authoring — FILMCRAFT.md rules, ideas/<slug>/
                         (idea → story → prompts via /idea and /produce)
```

## Code conventions

Vertical slices, one folder per model. **No controller layer.**

Six files per model: `router.ts` `manager.ts` `repo.ts` `model.ts` `types.ts`
`validation.ts`. Models with no public routes (`renderJobs`, `renderSteps`,
`creditLedger`) get five — no `router.ts`.

- **Static classes.** `export class Manager { static getX() {} }`. Never
  `new Manager()`. No dependency injection.
- **Generic names.** `Manager` and `Repo`, not `CharacterManager`. The import
  path namespaces them. Across slices, alias:
  `import { Manager as ProjectManager } from '../projects/manager.js'`.
- **One-way chain:** router → manager → repo → model. Repo is the only thing
  that touches Mongoose. Manager never sees `req` or `res` — that is what lets
  `worker.ts` call the same functions.
- **Mongoose**, not the native driver.
- **ESM, NodeNext.** Relative imports carry the `.js` extension.
- `validation.ts` exports one `validation` object keyed by handler name, each
  with `params` / `body` / `query` even when empty. `.strict()` on params.
  Wrapped by `validate()` from `utils/`.
- Routers use `StatusCodes` from `http-status-codes` and **throw** custom
  errors (`NotFoundError`) rather than returning error shapes.
- `shared/` describes the **API response shape, not the Mongo document** —
  `_id` and dates are `z.string()` there. The Mongoose schema stays separate
  and is not generated from it. Two definitions, deliberately.
- Router exports are feature-prefixed: `templatesRouter`, never a bare
  `Router` — it collides with Express's import.
- Errors go out as `{ message, code, details? }` (`errorResponseSchema` in
  shared). `code` is a stable machine string the client switches on. Every
  custom error class carries one; `errorHandler` hides anything that isn't a
  `CustomError` behind a generic 500.
- `objectIdString` and enums come from `@creator/shared`. `utils/validators.ts`
  is for server-only schemas (pagination, etc.).
- `types.ts` per slice: `InferSchemaType<typeof schema>` for the document,
  re-export the API type from shared. Never `Partial<InstanceType<typeof Model>>`.
- Comments: one JSDoc block above the declaration. No `//` lines between the
  fields of a schema or config literal.

## Tooling

- **Biome** lints and formats: double quotes, semicolons, 100 columns, es5
  trailing commas. `npm run check` from the root fixes what it can.
  `server/scripts/` is excluded — throwaway spike code.
- **tsx** runs the server in dev (`npm run dev -w server`, `dev:worker`).
  `tsc -p tsconfig.build.json` builds for the image.
- **Jest** in ESM mode with swc. Tests live in `server/test/`, mirroring `src/` (`test/<model>/manager.test.ts`).
  `npm test -w server`. Import `jest` from `@jest/globals` for spies.
  `test/setup/mongo.ts` gives an in-memory MongoDB per test file.
- Every slice ships with its tests. After a slice: the `tester` agent writes
  them, then the `reviewer` agent reads slice and tests together.

## Rules that are easy to break

- **Only `server/src/video/` imports a vendor SDK.** Two vendors have already
  fallen through mid-build; assume a third will. Everything else goes through
  the `VideoProvider` interface.
- **Nothing vendor-related in `shared/`.** The client imports that package.
- **Webhook routes mount before `express.json()`.** Stripe and the video vendor
  sign the raw body; parsing and re-serializing breaks the signature.
- **Webhook handlers must be fast, not just idempotent.** Delivery timeouts are
  ~10–15s. Verify, mark the job, enqueue, return 200. Download nothing inline.
- **Finalize downloads before anything else.** Vendor output URLs expire, some
  within 24 hours. Share links are permanent.
- **Prompts are built at run time**, from the resolved reference order.
  `@Image1` indices shift with character count, so a static template string
  will map faces to the wrong people.
- **Prompts must be phrased as an edit of `@Video1`.** That phrasing is what
  puts the model in editing mode. Worded any other way it generates a new clip
  around the references — same endpoint, silently wrong output.
- **Assert the returned video's duration** against the template's authored
  length. If it differs, every overlay timing is wrong and it looks like an
  FFmpeg bug. Fail `duration_mismatch`.
- **`VENDOR_MAX_CONCURRENCY` is an env var.** It starts at 2 on a new vendor
  account. Never a constant.
- **Redis needs `--maxmemory-policy noeviction`** or BullMQ silently fails jobs.
- **Credits are reserved, then captured or released.** The vendor returns an
  estimate at submit, not a final charge.

## Collections

`users` `templates` `assets` `characters` `projects` `renderJobs`
`renderSteps` `creditLedger`

## Current state

**Vendor undecided.** Two candidates carry both Seedance 2.5 and an image model
for sheets under one key. The choice comes from a P1 bake-off measured on
moderation pass rate and cost per _usable_ render, not headline price per
second. Keep the losing adapter in the repo.

**Two P1 questions are unanswered and everything depends on them:**

1. Does the image model accept a real photo and return a usable sheet?
2. Does that sheet clear Seedance's face filter?

Do not build around either outcome until they are tested.

## Docs

- `docs/architecture.md` — every field and route, and why it exists
- `docs/mvp-plan.md` — scope and build order
- `video-template-technical.drawio` — diagrams (open in draw.io, not readable
  as text; do not try to parse it)

## Working style

Keep output short. Give the reasoning behind a decision in one line, not a
paragraph — if I want the full picture I'll ask, or run `/eli5 <topic>`.
Avoid clever solutions that are hard to explain later. Ask before making
structural decisions rather than guessing.

## Branching

Never commit to `main` or `dev` directly. Always work on a branch off `dev`.

    feat/       new feature            feat/character-sheets
    fix/        broken behaviour       fix/webhook-signature
    bug/        a reported defect      bug/duplicate-credit-row
    refactor/   no behaviour change    refactor/repo-static-methods
    chore/      tooling, deps, config  chore/eslint-setup
    docs/       documentation only     docs/vendor-decision

Lowercase, hyphen-separated, describes the change not the file.

Flow: branch off `dev` → work → push → merge into `dev`. `dev` accumulates
finished work. `main` only takes `dev` once it's been confirmed stable — that
is a deliberate decision, never automatic.

Tell me the branch name before you create it.

## How to work with me

At the end of every task, before stopping:

- Say what you'd do next and why, in one or two lines. Don't start it.
- Name any decision you made that could reasonably have gone the other way.
- If a task depends on something untested or undecided, say so before
  building on it — I would rather stop early than redo a layer.
- If the docs and the code disagree, stop and ask. The docs are usually
  right, but not always.

Don't ask permission for small reversible things. Do ask before anything
structural: folder layout, a new dependency, a schema shape, or anything
that changes how two parts talk to each other.
