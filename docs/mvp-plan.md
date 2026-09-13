# MVP plan

MVP plan · solo build · v2

## Personalised save-the-date videos from AI templates

Couples pick a cinematic template, put their own faces in it, and send one link to two hundred guests.

## 01 How it works, and why that matters

You author the footage first. Before a user sees a template, you generate a finished video yourself — a couple on a cliff at golden hour. That file *is* the template.

A user's render is an edit of that footage. Their photos become a *character sheet* once, at character creation; the sheet, your source video and an edit prompt then go to the model. One paid call returns the same scene with them in it. FFmpeg draws their names on top.

The sheet is not decoration. Seedance rejects reference images it reads as containing a real person, and that filter sits at the model layer, so no choice of vendor avoids it. An AI-generated portrait passes. **Raw photos never reach the video vendor** — they produce the sheet and they are your consent record.

```
their photos  →  character sheet     once per character
                      ↓
source video  +  sheet  +  edit prompt
       ↓  one paid call
   master.mp4        their faces, your cinematography
       ↓  ffmpeg, free
   export.mp4        + names and date on top
```

Two things follow. Every customer gets **identical cinematography**, because it's the same footage — so your gallery sample is a promise rather than an approximation, and non-determinism shrinks to the faces alone. And the model can edit anything in frame, including a newspaper headline, so in-world text works on any template.

### The line that governs everything

Text comes in two kinds. **Overlay** floats on top — a title card, a date in the lower third. Free, changeable forever. **Diegetic** exists as an object in the world — a newspaper, a sign. The model renders it, so changing it costs a render.

Every entry in `fieldSchema` is marked one or the other. That flag drives the price, the UI warning, and a server-side rule on the overlay route. Keep diegetic text short — a few large words render cleanly, a paragraph doesn't.

## 02 What Sarah and David actually do

The full path, with what happens behind each step.

- They land on a shared link from a friend's wedding and browse the gallery. Free
Gallery plays watermarked copies of your source footage from the CDN. No AI. Watermarked because unwatermarked source video is a free download of your actual product.
- They upload photos and create two characters, "Sarah" and "David". Photo 3 comes back rejected as too dark. Free
One Rekognition call per photo does moderation, quality checking and angle classification together. Minimum three usable photos per character — usable meaning after checks, not uploaded. Characters are just a saved grouping so they don't reselect a dozen files every time.
- They open "Golden hour on the cliffs", pick their two characters, type their names and date. Free
Form built from the template's fieldSchema. Values saved on the project. Nothing generated yet.
- They buy a credit pack. Costs a render
Credits rather than per-video pricing, because a 30-second edit costs you far more than a 5-second one and each template needs its own price. Append to the ledger, update the cached balance.
- They hit generate. A modal shows live status for about thirty seconds, then says they can close the tab — it'll be on their projects page and they'll get an email. Costs a render
Credits deducted atomically, job created, queued. Worker picks it up when a concurrency slot frees, sends source video plus photos plus prompt, stores the vendor request id. Webhook fires on completion; a cron sweep catches anything stuck. The brief live status matters — being dumped on an empty dashboard right after paying feels like the money vanished.
- Email arrives. Their projects page lists every video they've ordered; this one says complete. They change the date colour and re-export twice. Free
Re-export is FFmpeg over the stored master — no AI, no queue slot, no charge, about two seconds. The projects page is the home for status, download, re-export and the share link, and it removes any need for a fragile "don't leave this page" screen.
- They send one link to 200 guests. Four of those guests are engaged. Free
Stable slug on the project so the link survives re-renders. Server-rendered with Open Graph tags, or WhatsApp shows a bare URL with no thumbnail — and the thumbnail is what makes people tap.

## 03 System shape

Five moving parts. The only piece that isn't obvious is Redis, and it's required rather than nice-to-have.

| Part | Job |
|---|---|
| **Web client** `React + TS` | Gallery, upload, characters, customise form, projects page, share page. |
| **API server** `Node + Express` | Validates, deducts credits atomically, enqueues. Never calls the vendor directly — it can't hold a request open for four minutes. |
| **Render worker** `BullMQ + Redis` | Separate process. Enforces a global concurrency cap so request five waits thirty seconds instead of getting a 400. **Not a microservice** — same codebase, same image, different entrypoint: `server/src/index.ts` for HTTP, `server/src/worker.ts` for the queue. It imports the same `Manager` classes the routes do. Need throughput? Run three worker containers. Split into services only when you need independent deploy cadence or separate teams. |
| **AI vendor** `the vendor` | Asynchronous. Returns a request id immediately, result arrives by webhook. Confirm which models your account actually has before designing around one. |
| **Finalize step** `FFmpeg → S3/R2` | Pulls vendor output into your storage, draws the overlay onto a copy. See below. |

### Finalize produces three files

| File | Made by | Changes when |
|---|---|---|
| `master.mp4` | The vendor, downloaded to your storage | Never. Only a new render makes a new one. The user never sees this file. |
| `export.mp4` | FFmpeg: master + `overlayConfig` | Every time they touch an overlay control. Overwritten. What they think the video is. |
| `poster.jpg` | FFmpeg: one frame of the export | With the export. Share thumbnail and WhatsApp link card. |

The editable layer is just a document on the project:

overlayConfig: { line1: "Sarah & David", line2: "14 June 2027", font: "playfair", color: "#F5E6C8", position: "lower-third", fadeInAt: 4.2 }

The worker builds the FFmpeg filter from that config — never hand-written. `fadeInAt` becomes `enable='gte(t,4.2)'`: draw only from 4.2 seconds on, once the camera has settled. Set per template, since you know your own footage.

Re-export is: load project, build filter, run FFmpeg, upload. Whereas changing a diegetic field means a whole new master — same form, different price.

## 04 Collections

Eight. Full field-by-field reasoning lives in the reference doc; this is the shape.

| Collection | Reasoning |
|---|---|
| `users` | Email, hash, cached credit balance. |
| `templates` | `sourceVideoKey` is the footage; `previewKey` is its watermarked twin. `fieldSchema` and `pipeline` embedded — always loaded whole. Every field carries `kind: overlay \| diegetic`. `occasions` is an enum array, since one template often suits several. Bump `version` on any change. |
| `assets` | Uploaded photos, with `angle` and `personLabel` so you can check they have a spread rather than five identical poses. |
| `characters` | A saved group of photos with a name. Nothing generated, nothing charged — pure convenience so they pick "Sarah" instead of twelve files. Soft delete. |
| `projects` | One couple's video. Owns `shareSlug`, stable across re-renders. Snapshots the pipeline it was built against, so improving a template never silently changes someone's existing video. |
| `renderJobs` | One attempt. `failureCode` as an enum, because most failures are yours rather than the vendor's and they need different user messages. |
| `renderSteps` | One row per step. Mainly so the webhook has somewhere to land — it arrives carrying only a vendor request id and has to find what finished. |
| `creditLedger` | Append-only. The balance on the user is a cache. Deduct with an atomic `$inc` guarded by `balance >= cost`, or two concurrent requests both pass the check. |

## 05 Scope

One occasion, three or four templates. If couples won't pay for a save-the-date, breadth won't save you.

### In the MVP

- Email auth with verification
- Template gallery, watermarked previews
- Photo upload with quality checks and moderation
- Characters — create, reuse, delete
- Customise form driven by fieldSchema
- Async render pipeline
- Projects page with per-order status
- Completion email
- Free re-export for overlay changes
- Share page with download
- Credits, one paid pack

### Deliberately deferred

Live multi-vendor failover — the adapter gives you the switch; automating it costs health checks and reconciliation. Ship with both adapters written, one active.

- Occasions beyond weddings
- Social login
- Admin UI — insert template documents by hand at first
- Music, aspect ratio options
- Anything resembling a video editor
- Splitting the worker into a microservice
- Autoscaling, CDN tuning
- Everything in section 07

## 06 Build order

Riskiest and least reversible first. Build the gallery early and you'll discover the pipeline is broken three weeks in — after you've made the broken thing look good.

### Prove one video end to end, no app around it

A throwaway script run from your terminal. If the edit model can't hold identity well enough, nothing else you build matters — and you'd rather know in week one.

- [ ] **First, before anything else:** send one real photo to the image model and ask for a character sheet. If it refuses, stop — that is an architecture conversation, not a vendor one
- [ ] Send that sheet + a source clip to Seedance with an edit-phrased prompt. Does it clear the face filter?
- [ ] Does the output length match the source? Test `duration` explicit vs auto vs match-source — the vendors disagree and it decides which one you use
- [ ] Get API keys on two vendors; check the concurrency limit on a new account (likely 2, not 4)
- [ ] Bake-off: 20 renders each, same footage and faces, 480p. Record moderation rejection rate, usable-result rate, attempts per usable render. Cost per usable render decides it, not cost per second
- [ ] Author one source video by hand — this is the craft part, budget real time. Trim to a whole number of seconds and write down the length; it drives cost more than the vendor choice does
- [ ] Script: source video + sheet + prompt → edited MP4
- [ ] Test with 5 real couples' photos. Do their friends recognise them *through the sheet*? Identity survives two models or it doesn't
- [ ] Sheet format: one composite grid, or 3–4 separate angles? Changes sheet cost 3–4×, which changes your pricing
- [ ] Two characters in one render — does `@Image1` / `@Image2` reliably map to the right person? If not, MVP is single-character templates
- [ ] Test edit precision: does it change only what you ask, or do faces and text need separate passes?
- [ ] Test a diegetic template — is a short newspaper headline legible after the camera moves?
- [ ] Real sheet generation latency — it decides whether character creation blocks or queues
- [ ] Compare 720p against 1080p on a phone. 1080p is roughly 2.5× the cost; decide if it earns it
- [ ] Overlay names and date with FFmpeg over the result

### Turn the script into a pipeline

Same output, now durable, resumable and safe to run concurrently. Still no UI.

- [ ] Repo: `CreatorApp/` with `client/`, `server/`, `shared/` as npm workspaces. Server has two entrypoints — `index.ts` (HTTP) and `worker.ts` (queue) — one image, two start commands
- [ ] Docker Compose, five services: client, server, worker, mongo, redis. Redis needs `--maxmemory-policy noeviction` or BullMQ silently fails jobs. Extend this later for CI/CD and cloud
- [ ] `shared/` package: Zod schemas per model, describing the *API response* shape (`_id` and dates as strings). Client and server both import it. No vendor code in here — the client sees this package
- [ ] **Write the `VideoProvider` interface before the first vendor call.** One concrete adapter now, the second written and tested before launch. Only `server/src/video/` imports a vendor SDK — nothing else, ever
- [ ] Mongoose schemas for the eight collections, including `sheetKeys` / `status` / `generation` / `consent` on characters. `renderJobs`, `renderSteps` and `creditLedger` get five files — no router, no public routes
- [ ] Express skeleton and `utils/`: `validate.ts`, `customErrors.ts`, `validators.ts`. Then one slice per model — router, manager, repo, model, types, validation. Static classes, no controller layer
- [ ] Two BullMQ queues — renders at the vendor cap (an env var, not a constant; starts at 2), finalize at cpu count
- [ ] Encode one template as a pipeline document; drive the worker from it
- [ ] Webhook endpoint: verify signature, mark job, enqueue finalize, return 200. Nothing slow inside it — delivery timeouts are ~10–15s and a slow handler gets retried and double-processed
- [ ] Cron reconciler for stuck jobs, polling by `providerJobId`
- [ ] **Finalize downloads to your storage first, before FFmpeg.** Vendor output URLs expire — some in 24 hours — and your share links are permanent
- [ ] Assert the returned video's duration matches the template; fail `duration_mismatch` if not, or every overlay lands in the wrong place
- [ ] Build the prompt at run time from the resolved reference order, not by interpolating a fixed string — `@Image1` indices shift with character count
- [ ] Failure codes wired through to something a user could read
- [ ] Fire twenty jobs at once and confirm none are dropped

### Money

Before any public UI. An unmetered generate button drains your vendor balance in a weekend.

- [ ] Credit ledger with atomic guarded deduction, modelling reserve → capture or release. The vendor returns an estimate at submit, not a final charge
- [ ] Per-template cost resolved once at authoring time from the vendor rate, stored on the template. Both source and output duration are billed
- [ ] Refund on vendor_failed, nsfw, timeout and duration_mismatch — none of the shortlisted vendors charge for those. Partial refund on ffmpeg_error, where the paid call already succeeded
- [ ] Charge for sheet generation at 3–4× cost, with one redo included. Making someone pay twice for a usable likeness of themselves is where they leave
- [ ] Stripe checkout, one credit pack
- [ ] Price so one purchase comfortably covers a retry. Run every tier at **100% utilisation**, not average — unused credits look like margin, but the heaviest users are reliable. A 20-render tier at 720p is $70–110/month of COGS
- [ ] Per-user rate limit on job creation
- [ ] Decide the bad-render policy now — no preview gate means the first thing they see is paid

### Auth, upload, characters

The smallest surface that lets a real person reach the pipeline. Upload is a bigger component than it sounds.

- [ ] Email signup, login, verification, sessions
- [ ] Direct-to-storage upload with presigned URLs
- [ ] Rekognition call: moderation, quality, and angle classification in one
- [ ] Guided upload UI with per-photo pass/fail and easy replacement
- [ ] Character create, reuse and soft delete, reachable from profile and mid-flow
- [ ] Sheet generation as a queued job with `kind: 'sheet'`; character unusable until `ready`. Sheets immutable — regenerate bumps `generation`, never overwrites
- [ ] Push character creation to just after signup, so the ~2 minute wait happens while they browse rather than mid-purchase
- [ ] Consent captured at character creation with timestamp and the exact wording shown, stored on the character
- [ ] Enforce three usable photos, not three uploaded

### The core loop, ugly

Unstyled React. Get one couple all the way through before making anything pretty.

- [ ] Gallery listing templates
- [ ] Form generated from fieldSchema, with cost warnings on diegetic fields
- [ ] Character picker, handling "none yet" as a normal state
- [ ] Post-generate modal: live status ~30s, then "you can close this"
- [ ] Projects page with status, download and share link
- [ ] Completion email linking to the project
- [ ] Free re-export on overlay change; 409 and charge when a diegetic field changed

### The share page

Your only free acquisition channel. It deserves more polish than the rest of the app combined.

- [ ] Server-rendered public route on the project's stable slug
- [ ] Open Graph tags so the video previews in WhatsApp and iMessage
- [ ] Download button
- [ ] A quiet, non-tacky path back to your gallery

### Make it look worth paying for

Last, because a beautiful shell over an unproven pipeline is wasted work. Weddings are an emotional purchase; the visual bar is high.

- [ ] Design pass on gallery, upload, projects page, share page
- [ ] Mobile — most guests open the share link on a phone
- [ ] Error and empty states that say what to do next
- [ ] Terms covering AI likeness and photo rights
- [ ] Consent confirmation at upload — "this is me, or I have their permission"
- [ ] Funnel analytics: gallery view → character created → paid render → share

## 07 Parked for later

Considered and deliberately not built. Full reasoning in the reference doc; this is the list so you don't re-litigate it from scratch.

- **Still-image preview gate.** Edit one frame, show it, then charge for the video. Revisit if "that doesn't look like us" refunds become common.
- **Watermarked preview tier.** Only works as render-once-at-1080p, watermark, upscale after payment — a second render is a different video. Revisit if conversion is the bottleneck.
- **Multiple approval gates per template.** Pointless with no gates at all.
- **Per-project asset roles.** Same photo used two ways without re-uploading.
- **Attempt counting.** Can't distinguish auto-retry from user dissatisfaction, so it was noise.
- **Batch API.** Possibly half price for async jobs. Revisit if margins tighten.
- **Vendor-side character registration.** Unverified whether the API exposes it, and it doesn't matter yet.

## 08 Still open

- **Prompt craft is now most of your quality.** One AI call does everything — faces, and any in-world text. "We'll master the prompt later" is where the product actually lives. Treat it as real work, and expect P1 to tell you whether one pass can do both.
- **No preview gate means the first thing a user sees is paid.** Upload quality checks are your only defence before money changes hands, so they need to be strict — and you need a bad-render policy written down before launch, not after the first complaint.
- **Where templates come from.** Authoring source footage is a craft skill, not a feature. Three or four genuinely good ones is your actual product; everything else here is the machine that runs them.
- **Who is the buyer?** Couples direct, or planners and photographers buying in bulk? Doesn't change the MVP, changes everything after it.

