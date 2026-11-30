# Creator

AI-personalised video templates. Users pick cinematic footage, put their own
faces in it, and share one link. Credits-based pricing.

Solo developer. Pre-MVP — nothing is in production yet.

## The one paragraph that explains everything

Source footage is authored **once**, in `studio/`: an idea becomes a story,
the story becomes a generation prompt, and Wan 3.0 renders the clip with a
placeholder person in it. That clip, trimmed to whole seconds, *is* the
template. A user's render is an **edit** of it, not a generation from scratch
— so every customer gets identical cinematography and the only variable is
the face.

Their photos become a **character sheet** at character creation: one
gpt-image-2.5 call, four clean views (face, front, side, back) on white, cut
into four PNGs. The panels, the source video and an edit-phrased prompt go
to Wan in one paid call. FFmpeg then draws names and lays licensed audio on
top, for free.

The sheet is a **consistency** tool, not a moderation workaround. The same
four files go into every render of that person, so identity does not drift
between templates. (It began as a workaround — Seedance refused real faces —
but Wan accepts them; the sheet stays because it works, not because it must.)

One replaceable character per template for MVP. Multi-character edits were
never tested on Wan.

## Layout

```
CreatorApp/
  docker-compose.yml     client · server · worker · mongo · redis
  client/                React + TS + Vite, own port
  shared/                built package, imported by BOTH sides
    src/<model>/schemas.ts     zod, API response shape
  server/
    src/
      index.ts           HTTP entrypoint (listens); app.ts builds the app
      worker.ts          queue entrypoint — same codebase, three BullMQ workers + reconciler
      config/            db.ts, queues.ts
      utils/             validate.ts, errorHandler.ts, customErrors.ts, validators.ts, download.ts
      video/             VideoProvider + adapters (server only); getProvider()
      media/             ffmpeg/ffprobe: probe, sheet split, overlay
      storage/           Storage interface + adapters (R2 in prod, disk in dev)
      webhooks/          router.ts — vendor webhook, raw body, mounted first
      renderJobs/        the lifecycle lives in its manager.ts; prompt.ts builds prompts
      <model>/           one folder per model
    prompts/             sheet.txt — the character-sheet prompt
    fonts/               overlay fonts (OFL), named in media/overlay.ts FONTS
    test/                mirrors src/ — setup/mongo.ts, <model>/*.test.ts
  studio/                template authoring — FILMCRAFT.md rules, ideas/<slug>/
                         (idea → story → prompts via /idea and /produce)
```

## Code conventions

**`REVIEW.md` is part of these conventions. Read it before writing server
code.** It holds every rule that came out of code review: ownership scoping,
`orFail`, one ObjectId type, enums over literals, same names across layers.

Vertical slices, one folder per model. **No controller layer.**

Six files per model: `router.ts` `manager.ts` `repo.ts` `model.ts` `types.ts`
`validation.ts`. Models with no public routes (`renderJobs`, `renderSteps`,
`creditLedger`) get five — no `router.ts`. `billing/` is the reverse: routes
but no collection (a purchase is a ledger row), so no `model.ts` or `repo.ts`. A route that exists only in dev
goes in the slice's `devRouter.ts` (`assetsDevRouter`), mounted in `app.ts`
behind an explicit `ENABLE_DEV_*` flag, never `NODE_ENV`. Dev stand-in logic
lives in the dev adapter it imitates (`DiskStorage`), not in the manager.

- **Static classes.** `export class Manager { static getX() {} }`. Never
  `new Manager()`. No dependency injection. The two exceptions are the
  swappable adapters — `video/` and `storage/` expose one instance behind an
  interface (`getProvider()`), picked by env, so tests can install a fake.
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
  shared). `code` is a value of shared's `errorCodeSchema`, the stable
  string the client switches on; errors are thrown by code alone and the
  message comes from `utils/errorMessages.ts`. `errorHandler` hides anything
  that isn't a `CustomError` behind a generic 500.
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
- **Playwright** drives the running app in a browser: specs in `e2e/`,
  `npm run e2e` against `docker compose up`. First run on a machine needs
  `npx playwright install chromium`. Used to check client work by eye
  (screenshots) and for a few end-to-end smoke tests.
- **Biome plugins** in `biome/*.grit` enforce the mechanical rules from
  `REVIEW.md` (GritQL, built into Biome — no dependency). A plugin's
  `includes` globs need the `**/` prefix or they silently match nothing.
- Every slice ships with its tests. After a slice: the `tester` agent writes
  them, then the `reviewer` agent reads slice and tests together.
- **Tests are risk-only** (decided 2026-11-16). Test what costs money or data
  when it breaks: claims and races, the job lifecycle, the reconciler, the
  webhook, ownership scoping, the free/paid boundary. Everything else gets
  one happy-path test per route — no test per validation 400, none for
  response shapes. A PR's test lines stay at or under its source lines. A
  review round adds a test only when it reproduces a real bug.

## Review loop

1. Build → `tester` → `reviewer` (reads `REVIEW.md`) → fix → `npm run check`.
2. Open the PR, then `/code-review --comment` so anything left shows inline.
   One slice or one concern per PR, under ~500 changed lines.
3. Sahar reviews.
4. **Every Sahar comment becomes a rule** in `REVIEW.md` (or a `biome/` plugin
   if it's mechanical), applied across the whole codebase in the same fix
   commit. A comment is never written twice.

No paid review service (managed Code Review, CodeRabbit). Decided 2026-09-30:
too expensive for a solo pre-MVP project.

## Rules that are easy to break

- **Only `server/src/video/` imports a video vendor SDK.** Two vendors have
  already fallen through mid-build; assume a third will. Everything else goes
  through the `VideoProvider` interface. Stripe is the one other SDK, and only
  `server/src/billing/stripe.ts` imports it.
- **Nothing vendor-related in `shared/`.** The client imports that package.
- **Webhook routes mount before `express.json()`.** Stripe and the video vendor
  sign the raw body; parsing and re-serializing breaks the signature.
- **Webhook handlers must be fast, not just idempotent.** Delivery timeouts are
  ~10–15s. Verify, mark the job, enqueue, return 200. Download nothing inline.
- **Finalize downloads before anything else.** Vendor output URLs expire, some
  within 24 hours. Share links are permanent.
- **Prompts are built at run time**, from the resolved reference order. Wan
  cites references positionally — `Image 1`, `Video 1`, no `@` — and the
  indices shift with reference count, so a static string maps panels to the
  wrong slots.
- **Prompts must be phrased as an edit of `Video 1`.** Wan has no edit
  endpoint; `reference-to-video` edits only because the prompt says "Edit
  Video 1 … everything else exactly as in Video 1". Worded any other way it
  generates a new clip around the references — same endpoint, silently wrong.
  `studio/ideas/santa-fireplace-oops/edit.txt` is the proven grammar.
- **Assert the returned video's duration** against the template's authored
  length, with a ±0.1s tolerance — Wan returned 15.02s for 15. Outside that,
  every overlay timing is wrong and it looks like an FFmpeg bug. Fail
  `duration_mismatch`. Finalize then trims the export to the exact length
  with `-t` during the overlay encode.
- **Prompt expansion is on** (`enable_prompt_expansion`). The vendor rewrites
  the prompt; the response's `actual_prompt` is recorded on the render step
  when present. Read that before blaming the model.
- **`VENDOR_MAX_CONCURRENCY` is an env var.** It starts at 2 on a new vendor
  account. Never a constant.
- **Redis needs `--maxmemory-policy noeviction`** or BullMQ silently fails jobs.
- **Mongo must be a replica set** (one node is fine). Credit moves run in a
  transaction, and a standalone mongod refuses them.
- **Credits are reserved, then captured or released.** The vendor returns an
  estimate at submit, not a final charge.

## Collections

`users` `templates` `assets` `characters` `projects` `renderJobs`
`renderSteps` `creditLedger`

## Current state

**P1 is closed (2026-09-13).** The full loop ran end to end:
`location` plate → `wan-ref` authored the Santa clip → `sheet` + `sheet-split`
made a second person's panels → `wan` replaced the man in the clip with him.
Likeness, cuts, spoken lines and audio all held.

**Vendor: Wan 3.0 (`alibaba/wan-3.0-prime/reference-to-video`) on fal.**
fal is the gateway, Wan the model. One adapter for now; a fallback is either
another model on fal or Wan on another gateway, and the adapter boundary
exists so both are cheap. Sheets: `openai/gpt-image-2.5/flare/edit`, also on fal.

**History, so nobody re-tests it:** Seedance 2.5 refuses any photoreal human
in any input (verified 2026-09-10, five-probe experiment, filter is
ByteDance's own). Kling o3 accepted the same references and raw photos
(2026-09-10) but Wan was chosen for quality. The spike in
`server/scripts/spike-fal.ts` carries every call that was tried.

**Building now:** the render pipeline (`server/src/video/`, `storage/`, models,
queues, webhook, finalize). Plan: `~/.claude/plans/ok-since-our-p1-humble-orbit.md`.

## Docs

- `docs/architecture.md` — every field and route, and why it exists
- `docs/mvp-plan.md` — scope and build order
- `video-template-technical.drawio` — diagrams (open in draw.io, not readable
  as text; do not try to parse it)

## Working style

Keep output short. Give the reasoning behind a decision in one line, not a
paragraph — if I want the full picture I'll ask, or run `/eli5 <topic>`.

- A final reply is about 8 lines unless I asked for detail. Don't recap what
  the diff or the tool output already shows.
- Between tool calls: one short line, or nothing.
- Findings, options, edge cases: one line each. No table under four rows.
- At most three points per reply. Anything else waits until I ask.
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
