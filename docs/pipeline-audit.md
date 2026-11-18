# Pipeline audit — 2026-11-16

A read-only review of the render pipeline on `dev` at `263e939`, before
real money or users touch it. No code was changed. Each finding below is
meant to become its own small fix branch.

**Baseline:** `npm test -w server` on `dev`: 314 passing. One test there
is flaky (see L4); PR #7 fixes it.

**Scope:** `renderJobs/manager.ts`, `renderSteps/repo.ts`,
`webhooks/router.ts`, `config/queues.ts`, `worker.ts`, `storage/`,
`video/fal.ts`, `utils/auth.ts`, `utils/download.ts`, and the `projects`,
`assets` and `characters` managers and repos.

**Lenses, in order:** money, races between claims, ownership scoping,
expiring vendor URLs, webhook speed and idempotency, test gaps.

**Not re-raised** (deferred until after MVP): step-level `failureCode` for
the repair branch, project `complete` racing `failOrphans`, cancelling a fal
request that timed out while queued, one dead worker counting against all
its claims.

## High

| # | Where | Failure scenario | Fix size |
|---|---|---|---|
| H1 | `projects/manager.ts:120` `requestRender`, `characters/manager.ts:46` `create`, `:79` `regenerateSheet` | Every render and every sheet starts a paid vendor call. There is no credit reserve and no per-user rate limit, so one account looping `POST /characters/:id/regenerate` spends vendor money without limit. This is the planned money phase, not an oversight. It is listed here because it must land before anything is publicly reachable. | Large (ledger slice) |
| H2 | `renderJobs/manager.ts:783` `storeMaster` | `masterKey` is written when the edit step stores the master, before the job completes. Scenario: render 1 completes (master 1, export 1). The user pays for render 2 with new diegetic text. Its edit step stores master 2, then its FFmpeg step fails. The project is `failed` with `masterKey` = master 2 and `exportKey` = export 1. On `dev` nothing else reads `masterKey`. **After PR #7 merges**, one free `PATCH /:id/overlay` redraws over master 2 and delivers the refunded render. PR #7's `export_not_ready` guard does not catch this, because `exportKey` exists from render 1. | Small on #7: also require the project's newest video job to be `completed`. Root fix: point `masterKey` at the new master only when the job completes (medium). |

## Medium

| # | Where | Failure scenario | Fix size |
|---|---|---|---|
| M1 | `renderJobs/manager.ts:805`, `:821` `collectFfmpeg` | A passing storage or database error in an FFmpeg collect is rethrown, and the claim stays `collecting` until `COLLECT_CLAIM_TIMEOUT_MS` (10 min) plus the next sweep. Vendor steps release the claim at once through `storeOrRetry`. One R2 503 during the overlay leaves the project `rendering` for 10+ minutes, with `/render` answering `render_in_progress` the whole time. After PR #7 the free redraw has the same problem. | Small: send `collectFfmpeg`'s storage work through the same release-and-count path as `storeOrRetry`. |
| M2 | `storage/s3.ts:39` | `S3Client` is built with no request or connection timeout, so a hung R2 call holds a finalize slot indefinitely. The reconciler releases the claim after 10 minutes and a second worker repeats the work while the first slot is still stuck. Several hangs leave `finalize` with no free slots. | Small: `requestHandler` timeouts on the client. |
| M3 | `storage/s3.ts` (no test file) | The R2 adapter has no tests. `deletePrefix` is the hard delete of a user's face (project delete), and its `Errors` check is what stops the project row being deleted while files remain. That path has never run under test. | Small, but probably needs `aws-sdk-client-mock`, which is a new dev dependency. Needs your decision. |

## Low

| # | Where | Failure scenario | Fix size |
|---|---|---|---|
| L1 | `video/fal.ts:218-219` `verifyWebhook` | Any signature that fails against the cached keys forces a JWKS refetch. Each forged POST to `/api/webhooks/vendor` costs one outbound request to fal and the latency that goes with it. | Small: allow a forced refetch at most once a minute. |
| L2 | `renderJobs/manager.ts:357-369` `reconcile` | Every submitted step older than 2 minutes is enqueued on `finalize` on every sweep, whether or not an entry is already waiting. If `finalize` falls more than 2 minutes behind, each waiting step gains one duplicate per minute. The duplicates are no-ops (the claim stops them) but they add queue and Mongo load under exactly the backlog that caused the delay. | Small: skip a step whose last poll is under a minute old, or poll FFmpeg steps later. |
| L3 | `characters/manager.ts:143` `purgeDeleted` | Deleting a character purges its sheets after 30 days. Its face stays in every project video and master made with it, and in the job and step rows. `REVIEW.md` §1 says to flag this. It may be intended (the videos are the user's), but the privacy policy has to say so. | Decision, then docs. |
| L4 | `projects/manager.ts:140-149` `findLatestByProject` | The project and job lookups run in parallel, so a missing project answers `project_not_found` or `render_job_not_found` depending on which fails first. This is a flaky test on `dev` and an unstable code for the client. | Fixed in PR #7. |
| L5 | `worker.ts:32` | `Number(process.env.VENDOR_MAX_CONCURRENCY ?? 2)` gives `NaN` for a typo, and the worker starts anyway. | Covered by the deferred `config/env.ts` item. |

## Checked and clean

- **Webhook:** mounted before `express.json()`, verifies then makes one Mongo read and one Redis add, and answers 200 to unknown ids and finished steps. Fast and idempotent.
- **Expiring vendor URLs:** the result is downloaded before anything else. A delivered result is given up after 6 h (`DELIVERED_GIVE_UP_MS`), well inside fal's ~24 h. Input URLs are signed for 4 h, longer than the 60 + 20 min a request may wait and run.
- **Double submit:** `claimForSubmit` comes before every paid call. An abandoned submit is failed as `stalled`, never resubmitted. A submit whose record write is lost is logged with the vendor request id.
- **Ownership:** every user-facing repo query carries `userId`. The unscoped writes (`setStatus`, `setSheet`, `findForJob`) are worker-side, keyed by ids from a job that was scoped when it was made.
- **Sheet generations:** claim, generation fixed on the job, failed-generation cleanup and purge agree. A character deleted mid-sheet gets no orphaned files.

## Suggested order

1. H2 on the PR #7 branch, before it merges (small).
2. M1 and M2 together, as `fix/finalize-storage-errors`.
3. H1 as the ledger slice, before any public deploy.
4. M3 once the dependency is decided. Then L1, L2.
