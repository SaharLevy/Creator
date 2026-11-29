# MVP plan

MVP plan · solo build · v2

## Personalised cinematic videos from AI templates

Users pick a scene worth being in — Santa falling out of the fireplace, a construction worker wading through a honey floor — put their own face in it, and send one link.

## 01 How it works, and why that matters

You author the footage first, in `studio/`. An idea becomes a story, the story becomes a generation prompt and a location plate, and Wan 3.0 renders the clip with a placeholder person in it. Trimmed to whole seconds, that file *is* the template.

A user's render is an edit of that footage. Their photos become a *character sheet* once, at character creation — four clean views, cut into four panels. The panels, your source video and the template's edit prompt go to Wan in one paid call and come back as the same scene with them in it: same cuts, same lines, same sound. FFmpeg draws their name on top and trims to length.

The sheet is a consistency tool, not a moderation workaround: the same four files go into every render of that person, so identity holds across their whole library. It began as a workaround — Seedance refused any real face — but Wan accepts photos and the sheet stays because it works. **Raw photos still never reach the video vendor** — they produce the sheet and they are your consent record.

```
studio: idea → story → generate.txt + location plate
       ↓  one paid call, once per template
   source.mp4        the template

their photos  →  character sheet → 4 panels     once per character
                      ↓
source video  +  panels  +  edit prompt
       ↓  one paid call
   master.mp4        their face, your cinematography
       ↓  ffmpeg, free
   export.mp4        + name and date on top, trimmed to length
```

Two things follow. Every customer gets **identical cinematography**, because it's the same footage — so your gallery sample is a promise rather than an approximation, and non-determinism shrinks to the face alone. And the model can edit anything in frame, including a newspaper headline, so in-world text works on any template.

One replaceable character per template for MVP. Two-person mapping was never tested on Wan.

### The line that governs everything

Text comes in two kinds. **Overlay** floats on top — a title card, a date in the lower third. Free, changeable forever. **Diegetic** exists as an object in the world — a newspaper, a sign. The model renders it, so changing it costs a render.

Every entry in `fieldSchema` is marked one or the other. That flag drives the price, the UI warning, and a server-side rule on the overlay route. Keep diegetic text short — a few large words render cleanly, a paragraph doesn't.

## 02 What Noam actually does

The full path, with what happens behind each step.

- He lands on a shared link from a friend's Santa video and browses the gallery. Free
Gallery plays watermarked copies of your source footage from the CDN. No AI. Watermarked because unwatermarked source video is a free download of your actual product.
- He uploads photos and creates a character, "Me". Photo 3 comes back rejected as too dark. About 40 seconds later the sheet is ready. Costs a sheet
One Rekognition call per photo does moderation, quality checking and angle classification together. Minimum three usable photos per character — usable meaning after checks, not uploaded. Then one image call turns them into the four-panel sheet the video model will see on every render.
- He opens "Santa Fireplace Oops", picks "Me", types his name. Free
Form built from the template's fieldSchema. Values saved on the project. Nothing generated yet.
- He buys a credit pack.
Credits rather than per-video pricing, because a 30-second edit costs you far more than a 5-second one and each template needs its own price. Append to the ledger, update the cached balance.
- He hits generate. A modal shows live status for about thirty seconds, then says he can close the tab — it'll be on his projects page and he'll get an email. Costs a render
Credits deducted atomically, job created, queued. Worker picks it up when a concurrency slot frees, sends source video plus the four panels plus the prompt, stores the vendor request id. Webhook fires on completion; a cron sweep catches anything stuck. The brief live status matters — being dumped on an empty dashboard right after paying feels like the money vanished.
- Email arrives. His projects page lists every video he's ordered; this one says complete. He changes the name colour and re-exports twice. Free
Re-export is FFmpeg over the stored master — no AI, no vendor slot, no charge, about two seconds. It is a job on its own `reexport` queue, so it never waits behind paid work. The projects page is the home for status, download, re-export and the share link, and it removes any need for a fragile "don't leave this page" screen.
- He sends one link to the family group chat. Three cousins want one. Free
Stable slug on the project so the link survives re-renders. Server-rendered with Open Graph tags, or WhatsApp shows a bare URL with no thumbnail — and the thumbnail is what makes people tap.

## 03 System shape

Five moving parts. The only piece that isn't obvious is Redis, and it's required rather than nice-to-have.

| Part | Job |
|---|---|
| **Web client** `React + TS` | Gallery, upload, characters, customise form, projects page, share page. |
| **API server** `Node + Express` | Validates, deducts credits atomically, enqueues. Never calls the vendor directly — it can't hold a request open for four minutes. |
| **Render worker** `BullMQ + Redis` | Separate process. Enforces a global concurrency cap so request five waits thirty seconds instead of getting a 400. **Not a microservice** — same codebase, same image, different entrypoint: `server/src/index.ts` for HTTP, `server/src/worker.ts` for the queue. It imports the same `Manager` classes the routes do. Need throughput? Run three worker containers. Split into services only when you need independent deploy cadence or separate teams. |
| **AI vendor** `Wan 3.0 on fal` | Asynchronous. Returns a request id immediately, result arrives by signed webhook. fal is the gateway, Wan the model; gpt-image-2.5 for sheets, same key. Only `server/src/video/` knows any of this. |
| **Finalize step** `FFmpeg → R2` | Pulls vendor output into your storage, draws the overlay onto a copy. See below. |

### Finalize produces three files

| File | Made by | Changes when |
|---|---|---|
| `master.mp4` | The vendor, downloaded to your storage | Never. Only a new render makes a new one, and the old one is deleted. The user never sees this file. |
| `export.mp4` | FFmpeg: master + `overlayConfig` | Every time they touch an overlay control. A new file in that job's folder; the one it replaces is deleted. What they think the video is. |
| `poster.jpg` | FFmpeg: one frame of the export | With the export. Share thumbnail and WhatsApp link card. |

The editable layer is the project's words plus one style document:

fieldValues: { name: "Noam", date: "Christmas 2026" }
overlayConfig: { font: "playfair", color: "#F5E6C8", position: "lower-third", showAt: 4.2 }

The template's `lineFields: ["name", "date"]` says which words go on which line, so the text exists in one place. The worker builds the FFmpeg filter from these — never hand-written. `showAt` becomes `enable='gte(t,4.2)'`: draw only from 4.2 seconds on, once the camera has settled. Set per template, since you know your own footage.

Re-export is: load project, build filter, run FFmpeg, upload. Whereas changing a diegetic field means a whole new master — same form, different price.

## 04 Collections

Eight. Full field-by-field reasoning lives in the reference doc; this is the shape.

| Collection | Reasoning |
|---|---|
| `users` | Email, hash, cached credit balance. |
| `templates` | `sourceVideoKey` is the footage; `previewKey` is its watermarked twin. `fieldSchema` and `pipeline` embedded — always loaded whole. Every field carries `kind: overlay \| diegetic`. `occasions` is an enum array, since one template often suits several. Bump `version` on any change. |
| `assets` | Uploaded photos, with `angle` and `personLabel` so you can check they have a spread rather than five identical poses. |
| `characters` | A named person, their photos, and the four sheet panels generated from them (`sheetKeys[]`, immutable per `generation`). One paid image call at creation; every render reuses the panels. Soft delete. |
| `projects` | One user's video. `characterIds[]` from day one, one id in it for MVP. Owns `shareSlug`, stable across re-renders. Snapshots the pipeline it was built against, so improving a template never silently changes someone's existing video. |
| `renderJobs` | One attempt. `failureCode` as an enum, because most failures are yours rather than the vendor's and they need different user messages. |
| `renderSteps` | One row per step. Mainly so the webhook has somewhere to land — it arrives carrying only a vendor request id and has to find what finished. |
| `creditLedger` | Append-only. The balance on the user is a cache. Deduct with an atomic `$inc` guarded by `balance >= cost`, or two concurrent requests both pass the check. |

## 05 Scope

Three or four templates, whatever the studio produces best — Christmas first because it's the one with a clip. If people won't pay to be Santa, breadth won't save you.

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

- Occasions beyond what the first three or four templates cover
- Social login
- Admin UI — insert template documents by hand at first
- Music (Wan's own audio ships; mixing licensed music is parked), aspect ratio options
- Anything resembling a video editor
- Splitting the worker into a microservice
- Autoscaling, CDN tuning
- Everything in section 07

## 06 Build order

Riskiest and least reversible first. Build the gallery early and you'll discover the pipeline is broken three weeks in — after you've made the broken thing look good.

### Prove one video end to end, no app around it — done 2026-09-13

A throwaway script (`server/scripts/spike-fal.ts`) run from the terminal. Everything below was answered there; the script stays until the pipeline replaces it, then goes.

- [x] Send one real photo to the image model and ask for a character sheet — gpt-image-2.5 accepts real photos, returns a usable four-panel sheet, ~$0.14, ~40s
- [x] Send that sheet + a source clip to the video model with an edit-phrased prompt — Seedance refused every human (its own filter, verified five ways); Kling and Wan both accepted. **Wan 3.0 chosen.**
- [x] Output length vs source — Wan returns +0.02s on a 15s request; assert with ±0.1s tolerance and trim in finalize
- [x] Author one source video — the studio pipeline (`/idea` → `/produce` → `location` → `wan-ref`) made the Santa clip; trimmed to 15.000s
- [x] Script: source video + sheet + prompt → edited MP4 — yes; likeness, cuts, lines and audio held
- [x] Sheet format — one 3840×2160 four-panel row, split into 4 PNGs by ffmpeg; Wan reads separate references better than a grid
- [ ] ~~Bake-off, 20 renders each~~ — moot; Seedance can't take a human. Usable-rate over 20 Wan renders still unmeasured: **run as a script once the pipeline can batch**
- [ ] ~~Two characters in one render~~ — deferred; MVP is single-character, `characterIds[]` is already an array
- [ ] Identity across demographics — two young men so far. Batch once the pipeline exists
- [ ] Edit precision (faces + diegetic text in one pass) — untested; no diegetic template yet
- [ ] 720p vs 1080p on a phone — 1080p is 2× the price; decide per template
- [x] Overlay names with FFmpeg over the result — trivially works; the real overlay builder is pipeline work

### Turn the script into a pipeline

Same output, now durable, resumable and safe to run concurrently. Still no UI.

- [x] Repo: `CreatorApp/` with `client/`, `server/`, `shared/` as npm workspaces. Two server entrypoints — `index.ts` (HTTP) and `worker.ts` (queue)
- [x] Docker Compose, five services. Redis with `--maxmemory-policy noeviction`
- [x] `shared/` package: Zod schemas per model, API response shape. No vendor code
- [x] Toolchain: Biome, tsx, Jest (ESM, swc, in-memory Mongo), `server/test/` mirrors `src/`, the `tester` agent writes tests per slice
- [x] **Write the `VideoProvider` interface before the first vendor call.** One adapter (fal + Wan 3.0, plus gpt-image-2.5 for sheets) and a fake for tests. Only `server/src/video/` imports `@fal-ai/client`
- [x] `Storage` interface in `server/src/storage/`: R2 via the S3 SDK in prod (zero egress — every share link is egress), local disk in dev and tests
- [x] Mongoose schemas for the eight collections, including `sheetKeys[4]` / `status` / `generation` / `consent` on characters and `actualPrompt` on renderSteps. `renderJobs`, `renderSteps` and `creditLedger` get five files — no router
- [x] One slice per model — router, manager, repo, model, types, validation — with its tests
- [x] Three BullMQ queues — renders at `VENDOR_MAX_CONCURRENCY` (env, starts at 2), finalize at cpu count minus 2, reexport at 2
- [x] Encode the Santa template as a pipeline document by hand; drive the worker from it
- [x] Prompt builder: `edit.txt` + resolved reference order → the prompt, at run time. `Image 1..4`, `Video 1`, no `@`
- [x] Webhook endpoint with `express.raw()`: verify fal's ED25519 signature, mark the step, enqueue finalize, return 200. Nothing slow inside it
- [x] Cron reconciler for stuck jobs, polling steps by `vendorRequestId` — also how dev works without a public URL
- [x] **Finalize downloads to storage first.** Then assert duration (±0.1s), then FFmpeg: overlay from `overlayConfig` and `-t durationSeconds` in one encode → `export.mp4` + `poster.jpg`
- [x] Failure codes wired through to something a user could read
- [ ] Fire twenty jobs at once from a script and confirm none are dropped. That run doubles as the usable-rate measurement

### Money

Before any public UI. An unmetered generate button drains your vendor balance in a weekend.

- [x] Credit ledger with atomic guarded deduction, modelling reserve → capture or release. The vendor returns an estimate at submit, not a final charge. A free re-export is also a `render` job: tell it apart by its first step being `ffmpeg` (no edit step), and never reserve or capture for it
- [x] Per-template cost resolved once at authoring time from the vendor rate, stored on the template (`templates/manager.ts` `create`). Wan bills output seconds only: prime $0.068 / $0.14 / $0.28 at 480p / 720p / 1080p. One credit sells for $0.50 at 3× vendor cost (decided 2026-11-23): Santa, 15s at 720p, is 13 credits
- [x] Refund every failed job in full, partial refunds dropped (decided 2026-11-18): the user got no video either way. fal does not bill a failed request; on ffmpeg_error and collect_failed we absorb the vendor cost
- [x] Charge credits for every sheet (~$0.14 cost); no free redo (decided 2026-09-25). Open: whether the first sheet is free — decide after the demographics batch
- [ ] Stripe checkout, one credit pack
- [ ] Price so one purchase comfortably covers a retry. Run every tier at **100% utilisation**, not average — unused credits look like margin, but the heaviest users are reliable. A 20-render tier of 15s clips at 720p prime is ~$42/month of COGS before retries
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

Unstyled React. Get one person all the way through before making anything pretty.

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

- **Prompt craft is now most of your quality.** One AI call does everything — faces, and any in-world text. `studio/FILMCRAFT.md` and the two prompt agents are where the product lives; `edit.txt` for Santa is the proven grammar. Prompt expansion is on and `actual_prompt` usually isn't returned, so you can't yet see what Wan actually ran.
- **No preview gate means the first thing a user sees is paid.** Upload quality checks are your only defence before money changes hands, so they need to be strict — and you need a bad-render policy written down before launch, not after the first complaint. The 20-render batch gives you the number to write it against.
- **Breadth of likeness.** Two young men. Nothing else measured.
- **Where templates come from.** The studio pipeline works, and each take is ~$2. Three or four genuinely good ones is your actual product; everything else here is the machine that runs them.
- **Who is the buyer?** Direct consumers sharing to a group chat, or something else? Doesn't change the MVP, changes everything after it.
