# Schema and routes reference

Reference · read when you wonder why

## Every field and every route, and the reason it's there

Companion to the draw.io file. The diagrams say what; this says why, so future-you doesn't delete something load-bearing.

## How a render actually works

Read this first — every schema decision below follows from it.

**You author the footage, once, in `studio/`.** An idea (`/idea`) becomes a story with timed beats, camera and performance (`storyteller`), which becomes two prompts (`wan-prompter`): `generate.txt` authors the clip and `edit.txt` is what a customer's render sends. A location plate — one gpt-image-2.5 still of the room — goes in as Image 1 so the clip is built around a place you chose. Wan 3.0 renders the clip with a *placeholder* person in it: Santa, a construction worker. Trimmed to whole seconds, that file is the template. Every rule the authoring obeys is in `studio/FILMCRAFT.md`.

**The user's render is an edit of that footage.** They upload photos of themselves. Those become a *character sheet* once, at character creation: one image call, four clean views on white — face, front, side, back — cut into four PNGs. The render sends the source clip as Video 1, the four panels as Image 1–4, and `edit.txt`, which says "Edit Video 1: the man at CENTER is replaced by the person in Image 1–4; everything else exactly as in Video 1". One paid call. The same scene comes back with them in it — same cuts, same lines, same sound.

**The sheet is for consistency, not moderation.** The same four files go into every render of that person, on every template, so identity holds across their whole library. It started life as a workaround — Seedance refused any real face, and an AI-drawn portrait passed — but Wan accepts photos, and the sheet stays because clean, evenly-lit, background-free views produce a better and more repeatable likeness than whatever they uploaded. Raw photos still never go to the video vendor; there is no reason for them to.

**Then FFmpeg draws the text.** Names, date, colour — on top, afterwards, free. It also trims the export to the authored length, since Wan returns a frame or two over.

```
studio: idea → story → generate.txt + location plate
       ↓  wan-ref, one paid call, once per template
   source.mp4        the template: placeholder person, final cinematography

their photos  →  character sheet → 4 panels     once, at character creation
                      ↓
source video  +  panels  +  edit.txt
       ↓  (one AI call)
   master.mp4        their face, same cinematography
       ↓  (ffmpeg, free)
   export.mp4        + names and date on top, trimmed to length
```

Two consequences worth holding on to. Every customer gets *identical* cinematography, because it's literally the same footage — so your gallery sample is a promise, not an approximation. And the model can edit anything in the frame, including a newspaper headline, so in-world text is possible on any template.

**One replaceable character per template** for MVP. Whether Wan maps two sets of panels to the right two people was never tested; `projects.characterIds[]` is an array anyway, so adding it later is a template change, not a schema change.

**The two kinds of text**

**Overlay** — drawn on top by FFmpeg. Free, instant, changeable forever. A title card, a date in the lower third.

**Diegetic** — exists as an object inside the world. A newspaper headline, a sign. The edit model renders it, so changing it means a new paid render.

Every entry in `fieldSchema` is marked one or the other. That flag drives the pricing, the UI warning, and a server-side rule on the overlay route. Keep diegetic text short — a few large words render cleanly, a paragraph does not.

## Collections

Eight. Green marks fields needing an index, orange marks the ones easy to skip and painful later, purple marks anything touching money.

### `users`

| Field | What it holds | Why it's there |
|---|---|---|
| email _[index]_ | Login identity | Unique. Also how you tell them their video is ready — the whole "close the tab and we'll email you" flow depends on it. |
| passwordHash | `scrypt$N$r$p$salt$hash` (hex), from Node's scrypt at N=2^17 | Called `hash` on purpose. The name reminds you never to store what they typed. scrypt because it is built into Node — no dependency. The cost is stored with the hash, so raising it later doesn't break existing passwords. |
| creditBalance _[money]_ | Credits they have now | A shortcut. The real answer is the sum of every row in creditLedger, but adding that up on every render request gets slow. If the two ever disagree, the ledger is right. |
| emailVerifiedAt | Date or null | A date instead of true/false, because storing "when" costs nothing and answers more questions later. Block renders until it's set — unverified emails are how people abuse free stuff. |
| createdAt | Signup time | You'll want it eventually. Free now. |

### `templates`

Your actual product. Everything else is machinery for running these.

| Field | What it holds | Why it's there |
|---|---|---|
| slug _[index]_ | `golden-hour-cliffs` | The readable name in the URL. Better than an ObjectId because you'll be reading it in logs and links all day. Unique, and never regenerate it — the title can change, the slug can't. |
| version _[trap]_ | 1, 2, 3… | Bump it whenever you change the footage or the prompt. It's how you know which recipe an old project was built with, and how you spot "everything broke starting at v3". |
| occasions[] | `['christmas']`, `['fun']` | An array with an enum, because one template often suits several occasions — and `fun` is for the ones that are just a scene worth being in. The enum stops `"Wedding"`, `"weddings"` and `"wedding "` from creeping in and quietly breaking your gallery filter. Multikey index — Mongo matches inside arrays natively. |
| sourceVideoKey _[trap]_ | Storage key of your footage | The video every render edits. This is the file that *is* the template. Keep it private — never serve it directly. |
| previewKey | Storage key of the gallery clip | The same footage, watermarked. What visitors watch. Watermark it once at authoring time, or an unwatermarked gallery is just a free download of your product. Leaves the API as `previewUrl`, a signed URL, as do `posterKey` and `heroImageKey` (`posterUrl`, `heroImageUrl`); see Parked. |
| posterKey | Storage key of a 9:16 still | The card in every gallery row, and the hero's picture on a phone. One per template, authored in studio. |
| heroImageKey | Storage key of a 16:9 still, or absent | The wide key art behind the home hero. Only a featured template needs one; the subject stays in the middle third so the title fits beside it. Required when `featured` is true. |
| featured _[index]_ | Boolean, `false` | Picks the home hero by hand, because the most appealing template belongs there, not the newest. A partial unique index allows only one `true`: to swap, unset the old one first. A featured template that isn't `live`, or has no `heroImageKey` (a flag flipped by hand skips the model's check), means no hero. Not in the API response: `GET /templates/featured` is its own route. |
| status | `draft \| live \| retired` | Lets you build and test a template in production without it showing in the gallery. `retired` instead of deleting, because old projects still point at it. |
| costCredits _[money]_ | Price to the user | Resolved once at authoring time from the vendor's published rate (`VideoProvider.editUsdPerSecond`) × 3 ÷ $0.50 a credit, rounded up (decided 2026-11-23). Stored on the template, never recomputed at render time. Per-template because cost scales with output duration and resolution — a 30-second edit costs three times a 10-second one. Author with the real adapter installed: under `VIDEO_PROVIDER=fake` the price comes from the fake's rate. |
| durationSeconds | Integer, 4–30 | The authored length of `sourceVideoKey`, in whole seconds. Recorded because Wan takes an integer and your overlay timings are written against it. |
| resolution | `480p \| 720p \| 1080p` | Per-template because cost scales with pixels. Prime tier: $0.068 / $0.14 / $0.28 per second. 1080p is 2× 720p. |
| aspectRatio | `9:16 \| 16:9 \| 1:1` | Sent explicitly. `adaptive` exists but lets the model guess. |
| seed | Integer | One seed per template, sent on every render, so two customers' renders differ only in the face and a re-render reproduces the original. |
| audio | Boolean, `true` | Wan generates ambient sound and the spoken lines. How that mixes with licensed music laid by FFmpeg is undecided — see Parked. |
| fieldSchema[] | The blanks the user fills in | Each template asks for different things — a Christmas card wants a name and a year, a birthday wants a name and an age. Your React form loops over this array and builds itself. One form component, every template, no new code when you add one. |
| .key | `name` | Matches the key in the project's `fieldValues`. That's how an answer finds its question. Also how a prompt (`{{field:key}}`) and the overlay (`lineFields`) refer to it. |
| .kind _[money]_ | `overlay \| diegetic` | The most important field in the schema. Decides whether editing it is free or costs a render. |
| .maxLength | Number | On diegetic fields this is a quality rule, not politeness. Long text comes out of the model as mush. |
| pipeline[] | The steps to run | Usually two: edit the video, then draw the text. Kept as an array rather than fixed fields so that if faces and headline text turn out to need separate passes, that's a data change and the worker never moves. Each step's input is the previous step's output; the first step's is the source clip. |
| .type | `edit \| ffmpeg` | Which handler runs it. `ffmpeg` steps cost nothing and go to a different queue. |
| .promptTemplate _[trap]_ | The edit instruction — `studio/ideas/<slug>/edit.txt` at authoring time | Where most of your quality lives. Treat writing these as real work, not a detail. Two hard rules: it must be phrased as an *edit of* `Video 1` — Wan has no edit endpoint, and that phrasing is the only thing that puts `reference-to-video` in editing mode; and references are positional (`Image 1`, `Video 1`, no `@`), so it is written with placeholders (`{{face:0}}`, `{{field:name}}`) and rendered at run time from the resolved reference order, never from a fixed string. |
| .overlayDefaults | `lineFields`, font, colour, position, showAt | On `ffmpeg` steps. `lineFields` names the field keys drawn on the two lines, top first — the words always come from `fieldValues`, so they exist in one place. The style is the starting point until the user picks their own. |

**What the source file has to be**

Wan 3.0's reference-video limits, as enforced by the spike's preflight (`server/scripts/spike-fal.ts`). A template that violates any of these is rejected at submit, so validate at authoring time rather than discovering it on a user's first render.

```
clips        up to 5, totalling ≤ 15 s      we send one
frame rate   ≥ 16 fps
duration     a whole number of seconds, ≤ 15 for the source clip
size         no documented bound; 720p H.264 has been fine
audio        keep it — Wan carries the lines and room tone through the edit
```

**Whole seconds matters.** The vendor's `duration` takes an integer, and your overlay timings are written against the authored length. Wan itself returns a hair over — 15.02s for a 15s request — so the authoring step trims its output to exactly 15.000 before it becomes a template (`ffmpeg -t 15`, re-encode), and finalize does the same to the export.

Write this as an `ffprobe` assertion in the template authoring script. It is ten lines and it removes an entire class of production failure.

**Authoring cost.** One `wan-ref` call at prime 720p is $0.14/s — $2.10 for a 15s template — plus $0.04 for the location plate. Expect several takes per template; the take that ships is the one the studio README marks `sourced`.

### `assets`

The photos they upload. Separate from projects because the same photo gets reused across every video they make.

| Field | What it holds | Why it's there |
|---|---|---|
| userId _[index]_ | Owner | Every query is "this user's photos". Index it. |
| storageKey | `uploads/abc/photo3.jpg` | A path, not a full link. Links change if you switch to a CDN or a different bucket; the path never does. Build the link when you need it. |
| qualityPassed | Boolean or null | The quality check's verdict: usable or not. `null` until the check runs. Only the verdict is stored — the thresholds are ours and live in code, and nothing in the product reads the raw scores (decided 2026-09-30). |
| moderation _[trap]_ | `pending \| ok \| blocked` | Your product puts a person's face into a video. That's lovely for a family and it's also exactly the tool for putting someone into a video they never agreed to. One API call at upload. Easy to postpone, expensive to retrofit after an incident. |

**One API call does three jobs**

Rekognition's `DetectFaces` returns pose (yaw, pitch, roll), quality (brightness, sharpness), sunglasses, eyes open, and how many faces are in frame. That covers nearly your whole do/don't list — moderation and quality checking. The scores are turned into one `qualityPassed` verdict at check time. Pose is not stored: an `angle` field was dropped (2026-09-30) because nothing read it; add it back when an angle-spread check exists.

At roughly a dollar per thousand images, a user uploading a dozen photos costs about a cent. Not a cost to think about.

### `characters`

A named person, their photos, and the generated sheet that stands in for them. Not just convenience — the sheet is a paid artefact and the only thing the video vendor sees.

Without it, a user picks the same twelve files from a grid every time they make a video. With it, they pick "Me" or "Dad". Creatable from their profile or inline while making a video, so the create page has to handle "no characters yet" as a normal state rather than bouncing them elsewhere.

| Field | What it holds | Why it's there |
|---|---|---|
| userId _[index]_ | Owner | Characters are private. |
| label | `"Dad"` | What they see in the picker. Their words, not yours. |
| assetIds[] | References to the usable photos | Referenced, not embedded — one photo can belong to a character and still be used loose elsewhere. Only photos that passed checks are kept, so the length is the usable count: minimum three *after* quality checks, not three uploaded. Three blurry photos produce a blurry render and a refund request. |
| sheetKeys[] _[money]_ | Storage keys of the four panels, in order: face, front, side, back | What actually gets sent to the video vendor, as Image 1–4 in this order. Generated once from the photos, then reused for every render this character appears in. Order is load-bearing: the edit prompt says "Image 1 is the face, Image 2–4 are the same man from the front, the left side and the back". |
| status _[index]_ | `pending \| ready \| rejected \| failed` | Sheet generation is a paid, slow, asynchronous call like any other. A character isn't usable until it lands. `rejected` is the image model refusing the source photos, which is a different conversation with the user than `failed`. |
| generation | 1, 2, 3… | A version counter. A new sheet goes under a new folder (`characters/<id>/g2/`) and bumps this; it never overwrites. A re-render always uses the *current* sheet — characters exist so people can update them (decided 2026-09-25). Each render job records the sheet files it sent (their keys name the generation), so an old job stays explainable. Old sheet files are kept while the character exists. |
| consent _[trap]_ | `{ version, wording, acceptedAt }` | Captured at character creation, before any upload is accepted. Store the exact wording shown, not a boolean — a boolean tells you nothing about what they agreed to when someone disputes it eighteen months later. The text lives in one place (`characterConsent` in shared): the client shows it and sends back only the version; the server rejects an old version and stores its own copy of the wording, never the client's (decided 2026-09-30). This is also the closest thing you have to the vendors' "authorized real-person asset" paperwork. |
| deletedAt | Date or null | Soft delete. Projects point at characters, and a hard delete would orphan them mid-render. Thirty days later a sweep deletes every sheet generation from storage and then the document; the source photos stay in the user's library (decided 2026-09-30). |

### Character sheets

The load-bearing piece. Read this before designing the character flow.

**Why the sheet exists**

Consistency. Wan's own guidance for a character reference is a plain background, a clean silhouette, and three to five views of a person who turns. Users upload nothing like that — a selfie, a group shot, a wedding photo. The sheet turns whatever they have into exactly that, once, and then the *same four files* go into every render they ever make. Swap in a "same but slightly different" reference and the identity shifts; keep the files and it holds across templates.

It began as a moderation workaround: Seedance refused any photoreal human in any input, and an AI-drawn portrait passed. Wan accepts real photos, so that reason is gone. Raw-photos-straight-to-Wan was never tested and is not planned — the sheet works and there is nothing to gain from removing it yet. **Raw photos still never leave your storage.** They are the input to sheet generation and they are your consent evidence.

**What it is**

One `openai/gpt-image-2.5/flare/edit` call with the user's photos and `server/prompts/sheet.txt` (a copy of the spike's `sheet-wan.txt`, the last layout tested): four panels in a row — face close-up, front, left side, back — no labels, plain white, at 3840×2160 so each panel is 960×2160 and the face panel is the only full-resolution face the video model ever sees. FFmpeg crops the four panels apart with a 2% inset (`sheet-split` in the spike); the four PNGs are `sheetKeys[0..3]`. Wan reads four separate references better than one grid.

**It is a second paid call.** Photos → image model → sheet, at character creation, once. About $0.14 at `high`. Every render afterwards reuses it. That means `renderJobs` carries a `kind`, because a sheet job and a render job cost different amounts and fail in different ways.

**It takes about 40 seconds** (one data point, 2026-09-13). Short enough to sit through, long enough that a spinner mid-purchase feels like a failure — so push character creation to just after signup, while they're still browsing templates. Keep inline creation as a fallback, not the default path.

**Charge for every sheet, no free redo** (decided 2026-09-25)

```
every sheet        N credits   ≈ 3–4× your cost
```

Credits are the user's to spend, as on any credits-based service; a redo is another sheet. Still open: whether the *first* sheet is free. It costs about $0.14, and charging for a likeness of yourself before you have seen any value is where people leave. Decide after the breadth batch below shows how often a sheet comes out wrong through no fault of the photos.

**The risk that was, and the one that remains.** The image model's policy on drawing an identifiable person from a photo was the first thing P1 tested: gpt-image-2.5 accepted real photos and returned a usable sheet, twice (2026-09-13). What remains untested is breadth — both subjects so far were young men. Women, older faces, darker skin, glasses, beards and children are all unmeasured; run them as a batch once the pipeline can, and expect `sheet-wan.txt` to need per-case work.

### `projects`

One user's video. This is the thing they own and the thing the projects page lists.

| Field | What it holds | Why it's there |
|---|---|---|
| userId _[index]_ | Owner | Listing their projects is the most common query in the app. |
| templateId / templateVersion _[trap]_ | Which template, which version | Records what this was built from, so you can answer "how many projects are still on v1" without digging through pipeline objects. |
| pipelineSnapshot[] _[trap]_ | A copy of the recipe | Duplicated data, on purpose. In March they render and share a link with 200 guests. In June you improve the template. In July they hit re-render — without the snapshot they'd get a different video, and you couldn't reproduce the original if they complained. Same reason an invoice stores the price paid instead of pointing at today's price. Holds `fieldSchema` too, so editing a draft is checked against the fields this project's prompts and `lineFields` were written for. |
| characterIds[] | Who's in it | An array from day one, with one id in it for MVP. Order matters — the prompt refers to `{{face:0}}` and `{{face:1}}` — and a two-person template later is a data change, not a schema change. |
| fieldValues | `{ name: "Noam" }` | What they typed. Keys match `fieldSchema[].key`. A loose object rather than fixed columns, because every template asks for different things. The only copy of the words — the overlay reads them from here too. |
| overlayConfig | Font, colour, position, showAt | How the free layer looks. Change anything here and FFmpeg redraws over the existing master — no AI, no charge, about two seconds. Null until the first render fills it from the template's defaults. No text: the words are `fieldValues`, placed by the template's `lineFields`. |
| pending | `{ fieldValues, overlayConfig }` or null | A change to a project that already has a video, waiting for the job that makes it. Set by the claim, moved into `fieldValues` / `overlayConfig` in the same write as the new export, dropped if the job fails or stalls. Non-null only while `rendering`, so the two fields above always describe the video the project holds. A null field inside keeps what is stored. |
| activeJobId | ObjectId or null | The job of the latest claim, written by the claim itself (the id is made first). Only that job's collect may write the outputs and promote `pending`, so a slow worker whose job was already finished by a re-collect can't overwrite a newer render or redraw. The master can't serve as this check: a redraw keeps it. |
| masterKey | Storage key | The model's raw output, no text on it. Never modified. Every export is built from this. A paid re-render deletes the one it replaced once its export is saved: it holds the user's face and nothing points at it. A failed job's folder is deleted too, unless the project points into it. Accepted gap (decided 2026-11-30): nothing retries that delete, so a storage error or a crash right after the job is marked failed leaves the folder until the project is deleted. A reconciler retry would need a `filesDeletedAt` field on the job. |
| exportKey | Storage key | Master plus text. A new file under the job's folder (`projects/<id>/<jobId>/export.mp4`) each time they edit the overlay, so a stale worker can never overwrite the one the project points at. The export and poster it replaces are deleted at once: a share page still playing them fails until reloaded, which shows the new video. This is what they think the video is. Leaves the API as `videoUrl`, a signed URL the owner's player streams; `GET /:id/download` saves the same file. |
| posterKey | Storage key | One frame of the export. The share page needs a thumbnail before the video loads, and WhatsApp needs an image for its link card. Leaves the API as `posterUrl`, a signed URL; job-scoped, like `exportKey`, so a better thumbnail later only changes what the next export writes. |
| shareSlug _[index]_ | `noam-3fa9c1d2e4b70a6c` | The public link. Random suffix — eight bytes (64 bits) — for two reasons: two people called Noam will collide, and without it anyone could guess strangers' URLs by typing common names. Lives on the project, not the job, so re-rendering doesn't break a link already sent to 200 people. The name stays in the URL on purpose: it is drawn on the video the link opens. A collision retries with a new suffix instead of failing. |
| status | `draft \| rendering \| complete \| failed` | What the projects page shows. Copied from the latest job so listing twenty projects is one query instead of twenty-one. |
| failureCode | Enum or null | Why the last job failed, same codes as the job. Written together with `status`, so it clears on the next change. |

### `renderJobs`

One attempt at producing the video. A project is the order; a job is one trip to the kitchen. Most orders take one trip, some take three.

One collection, two shapes. `kind` is a Mongoose **discriminator key**: the base schema holds the fields every job has, and the `SheetJob` and `VideoJob` models each add only their own, all required, and every list non-empty. A sheet job never carries an empty `projectId`, and `job.kind === "sheet"` narrows the TypeScript type, so the manager needs no null checks for fields of the other kind. Reads that can return either kind go through the base `RenderJob` model; creates and kind-specific queries go through the kind's model, which sets `kind`, filters on it, and keeps the kind's fields (the base model would drop them in strict mode). All indexes sit on the base schema.

**Every job**

| Field | What it holds | Why it's there |
|---|---|---|
| kind | `sheet \| render` | The discriminator key. Two different paid operations with different costs, different vendors and different failure handling. One collection, one worker, one status machine — but the handler branches on this. A free text redraw is also a `render` job, with a single ffmpeg step. |
| userId _[index]_ | Who pays | Rate limiting and "how much has this person spent" both need it directly on the job. |
| provider | `providerNameSchema`: `fal-wan \| fake` | Which adapter submitted it. An enum in `server/src/video/provider.ts`, server-only; a new vendor is a new entry plus its adapter. A job is only ever asked about on that adapter: after a vendor switch, one still in flight fails as `vendor_failed` with "submitted on X, current provider is Y" rather than being polled against an API that never saw it. Let renders finish before switching. |
| status | `queued \| processing \| completed \| failed \| nsfw \| canceled` | Mirrors the vendor's own terminal states instead of inventing your own, so handling a webhook is a direct mapping with no translation layer. |
| creditsHeld _[money]_ | Credits reserved for this job | Charged when the render or sheet is requested, before the job is written; refunded in full if the job fails. Recorded here so a refund knows exactly what to give back — don't recompute from the template, its price may have changed since. |
| estimatedCostUsd / billableUnits | Sums of the steps' | Written when the job completes. The estimate is what the vendor quoted at submit; the units are what it billed. Together they tell you your real margin per template. |
| failureCode | Enum, see below | An enum rather than free text so you can query it. "How many nsfw blocks this week" is one line with an enum and impossible with prose. |
| failureDetail | Raw vendor message | For you, not the user. Whatever the vendor actually said, kept verbatim for debugging. |
| startedAt | Timestamp | When the first step went to the vendor. Stuck work is found through `renderSteps.submittedAt`, where the vendor request actually lives. |
| finishedAt | Timestamp | Render duration, which is what you'll quote users and what tells you when the vendor is slowing down. |

**`SheetJob`** (`kind: sheet`)

| Field | What it holds | Why it's there |
|---|---|---|
| characterId _[index]_ | Whose sheet it's making | Where the result lands, and how the orphan sweep finds a live sheet job for a pending character. |
| photoKeys[] | The source photos sent | Frozen at creation: moderation can change later, and this records what the vendor actually saw. |
| newGeneration | The sheet version this job creates | Fixed at creation, not when the result arrives, so collecting the same result twice writes the same generation instead of bumping it again. |

**`VideoJob`** (`kind: render`)

| Field | What it holds | Why it's there |
|---|---|---|
| projectId _[index]_ | What it's rendering | Job history per project, and how the worker knows what to build. |
| sourceVideoKey | The template clip sent as `Video 1` | Frozen, so an old render stays explainable after the template moves on. |
| characters[] | `{ characterId, sheetKeys[] }` per character | The exact panel files sent. A re-render is a new job with the current sheet; `sheetKeys` already names the generation used, so no separate generation is stored. `characterId` isn't read by the pipeline; it answers "whose face is in this render" for support and deletion requests without parsing storage paths. |

**Failure codes**

Only two of these come from the vendor. The rest are yours, and they're the ones you'll actually be debugging at 2am.

```
'nsfw'                  vendor blocked it — tell the user which photo
'vendor_failed'         vendor said failed, no detail — offer a retry
'vendor_timeout'        never came back, sweeper caught it — your fault, refund
'asset_missing'         a photo was deleted mid-render
'ffmpeg_error'          the overlay step broke — nothing to do with the vendor
'collect_failed'        the vendor delivered and billed, then storing the
                        result (download, storage) failed on
                        three collects in a row. Ours, and paid for.
'insufficient_credits'  lost a race on deduction
'duration_mismatch'     output length != the template's authored length,
                        so every overlay timing is wrong. Caught by an
                        assertion in finalize, not by the vendor.
'stalled'               a worker died mid-submit, or the queue lost the
                        job. Failed, never resubmitted — the vendor may
                        already have it, and resubmitting is a second
                        charge. Refund.
```

The user-facing difference is the point. "Your photo was rejected" is actionable. "We're retrying, no charge" is reassuring. Without the field all three read as "failed" and each one becomes a support email.

### `renderSteps`

One row per pipeline step. With only one paid step in the current design, this earns its place for a narrower reason than it used to.

**Why it's still separate from the job**

The original argument was that a render is a chain of several paid vendor calls, so retrying the whole job means re-paying for steps that already succeeded. That's now weaker — the pipeline is usually one edit call plus a free FFmpeg pass.

It stays for two reasons. First, if it turns out that swapping faces and rewriting a headline in a single prompt degrades both, you split them into two paid steps — and per-step records mean the worker doesn't change. Second, the webhook needs somewhere to land: it arrives carrying a vendor request id and nothing else, and it has to find the exact thing that finished.

If either stops being true, this collapses into the job. It isn't load-bearing the way `pipelineSnapshot` is.

| Field | What it holds | Why it's there |
|---|---|---|
| jobId _[index]_ | Parent job | Every lookup is "this job's steps". |
| stepIndex | 0, 1, 2… | Position in the pipeline. Retry means "find the lowest index that isn't finished". |
| type | `edit \| ffmpeg \| sheet` | Which handler runs it, and which queue it belongs in. |
| status _[index]_ | `queued \| submitting \| submitted \| collecting \| completed \| failed` | Makes every handler idempotent. `submitting` and `collecting` are claims: a worker takes one with a conditional update before paid or slow work, so a duplicate queue entry finds it taken and does nothing. The webhook only acts on `submitted`. Compound indexes with `submittedAt` and `claimedAt` for the reconciler. |
| model | Vendor model identifier | `alibaba/wan-3.0-prime/reference-to-video`, `openai/gpt-image-2.5/flare/edit`. Recorded per step because when quality shifts you need to know what actually ran — and fal needs it to look the request up. |
| vendorRequestId _[index]_ | Id the vendor returned | This index is not optional. Every incoming webhook looks up its step by this value — without it, every webhook scans the collection. Unique and sparse, with no default: a stored null would collide. |
| prompt | The exact text sent | After placeholders were filled. |
| actualPrompt | The prompt after the vendor's rewrite | Wan expands prompts before generation (`enable_prompt_expansion`). When the response carries `actual_prompt`, store it — it is the only way to tell whether the "Edit Video 1" phrasing survived. Often absent; nullable. |
| artifactKey | Storage key of the output | What the next step eats. Its presence is also how you know the step genuinely finished. |
| estimatedCostUsd / billableUnits | Vendor's quote at submit / what it billed | Summed onto the job when it completes. |
| error | Why it failed | For debugging. |
| submittedAt | Timestamp | The reconciler's input: a step quiet for two minutes is polled. Past twenty the vendor is asked first. One still in its queue fails as `vendor_timeout` after an hour; one running gets that hour plus twenty minutes, since we can't tell how long it queued first; one whose status can't be read at all gets six hours, because it may be done and billed. |
| claimedAt | Timestamp | When the current claim was taken. A `submitting` claim five minutes old means the worker died mid-call: failed as `stalled`, never resubmitted. A `collecting` claim ten minutes old is released and collected again, because collecting is free. |
| collectFailures | 0, 1, 2… | Collects that failed on our side: download, storage, a database error, ffmpeg that never started or was stopped, or a worker that died mid-collect. Each one releases the step to be collected again; a delivered one waits 10 minutes times the failures so far, counted from when the failed collect began, so a short storage outage never throws away a paid result. An overlay step is retried the same way unless ffmpeg itself rejected the input, which fails at once as `ffmpeg_error`. The third fails the job as `collect_failed` (`ffmpeg_error` for an overlay step) and deletes any half-written sheet generation. A status read that fails is not counted. A file the vendor sent that ffprobe or the sheet split rejects fails at once as `vendor_failed`. If workers kept dying before the vendor ever said done, giving up is `stalled` (full refund) instead. |
| deliveredAt | Timestamp or null | When the vendor first reported the result done: the fact that we were billed and the result exists. A delivered step is never timed out. Running out of collects on it, or still not having stored it six hours later (the vendor's status API down that long), is `collect_failed` (ours, partial refund), not `stalled`. |

### `creditLedger`

Append-only. Never update a row, never delete one.

| Field | What it holds | Why it's there |
|---|---|---|
| userId _[index]_ | Whose credits | Compound with `createdAt` for a chronological history. |
| delta _[money]_ | `+100`, `−20` | A change, not a total. The balance is the sum of every delta. Storing changes means you can always reconstruct how someone got where they are — "why do I have 3 credits" is answerable by reading rows. |
| reason | `purchase \| render \| sheet \| refund \| grant` | Every row explains itself. When someone disputes a charge you have a story, not a number. |
| jobId _[trap]_ | Reference or null | Ties a deduction to the render that caused it. Null on purchase rows. Unique together with `reason` (partial, only where `jobId` is set): a job has one charge row (`render` or `sheet`) and at most one `refund` row, so finalize and the reconciler both refunding the same job fails the second insert instead of paying twice. `creditLedger/manager.ts` `refund` treats that duplicate-key error as "already refunded". A plain `jobId` index sits beside it for reads, because Mongo only uses a partial index when the query repeats its filter. |
| stripePaymentId _[trap]_ | Stripe's id | Also your duplicate guard. Stripe delivers the same webhook more than once; a unique index here makes the second insert fail instead of double-crediting. Sparse, and **no default**: a sparse index skips a missing field but indexes a stored null, so a `default: null` would make every non-Stripe row collide with the first. |

**How to deduct safely**

Two requests arriving together can both read a balance of 20, both decide 20 is enough, and both deduct. Let Mongo do the check and the write in one operation:

```
const ok = await Users.findOneAndUpdate(
  { _id: userId, creditBalance: { $gte: cost } },
  { $inc: { creditBalance: -cost } },
  { returnDocument: 'after' }
);
if (!ok) throw new InsufficientCredits();
await CreditLedger.insertOne({ userId, delta: -cost, reason: 'render', jobId });
```

The filter and the update happen together, so the second request finds nothing matching and gets null.

**Reserve, then capture or release.** The vendors return an estimate at submit, not a final charge, and none of the shortlisted ones bill for a failed or content-rejected job. So the sequence is: deduct before the job is written (the job takes the charge's id), then on a terminal state either let it stand or write a compensating `+` row. **Every failed job is refunded in full**, whatever the code (decided 2026-11-18): on `ffmpeg_error` and `collect_failed` the paid call succeeded, but the user still got no video. A free re-export is never charged. Each credit move (ledger row + balance) is one transaction, which is why Mongo runs as a one-node replica set; a reconciler sweep (`settle`) refunds a charge whose job was never written and a failed job whose refund was lost.

## The vendor boundary

Two vendors fell through before the first line of app code. Everything below exists so that the third costs a config change instead of a rewrite.

**Decided (2026-09-13): Wan 3.0 on fal.** fal is the *gateway* — it hosts many models behind one key and one SDK. Wan 3.0 (`alibaba/wan-3.0-prime/reference-to-video`) is the *model*. The sheet comes from `openai/gpt-image-2.5/flare/edit`, also on fal. One key, one SDK, one adapter.

A fallback is therefore one of two things: another model on fal (Kling o3 worked, 2026-09-10) or Wan on another gateway. The interface has to make both cheap. Neither is written yet — the plan says one adapter now, the second before launch.

**How it was decided.** Seedance 2.5 was the original choice. It refuses any photoreal human in any input — the sheet, a plain portrait crop, even the source clip — with `partner_validation_failed`, ByteDance's own filter at the model layer (five-probe experiment, `server/scripts/probe-moderation.ts`, 2026-09-10). Every gateway resells the same weights, so no gateway routes around it. Kling o3 accepted the same references the next hour. Wan 3.0 was tried for quality and won: it authored the Santa clip from a prompt and a location plate, then edited it with a second person's sheet, and the cuts, the spoken lines and the sound survived the edit. Kling is the known-good fallback; it uses `@Element1` and an `elements` field, so its prompts do not port unchanged.

**The interface**

Lives in `server/src/video/`. Nothing outside that folder imports `@fal-ai/client`, ever — and nothing vendor-related goes in `shared/`, because the client imports that package.

```
export interface EditRequest {
  sourceVideoUrl:     string;          // signed, short TTL — Video 1
  referenceImageUrls: string[];        // the sheet panels, Image 1..N, in order
  prompt:             string;          // built at run time, edit-phrased
  durationSeconds:    number;          // template.durationSeconds, integer 2–30
  resolution:         '480p' | '720p' | '1080p';
  aspectRatio:        '9:16' | '16:9' | '1:1';
  audio:              boolean;
  seed:               number | null;
  vendorOptions?:     Record<string, unknown>;
}

export interface SheetRequest {
  photoUrls: string[];                  // signed, up to 16
  prompt:    string;                    // sheet-wan.txt
  size:      { width: number; height: number };
  quality:   'low' | 'medium' | 'high' | 'xhigh' | 'max';
}

export interface VideoProvider {
  submitEdit(req: EditRequest, webhookUrl: string | null):   Promise<Submitted>;
  submitSheet(req: SheetRequest, webhookUrl: string | null): Promise<Submitted>;
  getStatus(ref: JobRef): Promise<
    | { state: 'pending' | 'running' }
    | { state: 'done'; kind: 'video'; url: string; actualPrompt: string | null; billableUnits: number | null }
    | { state: 'done'; kind: 'image'; url: string; billableUnits: number | null }
    | { state: 'failed'; reason: string; refused: boolean }>;
  verifyWebhook(rawBody: Buffer, headers: Headers): Promise<{ providerJobId: string } | null>;
}
// Submitted = { providerJobId, model, estimatedCostUsd }: the estimate comes back with the submit.
// The returned clip's length is measured with ffprobe, never taken from the vendor.
```

`durationSeconds` is an integer, always. The earlier `'match-source'` word is gone: the template already knows its own length, and Wan's "smart duration" (`null`) is exactly the thing that makes overlay timings wrong.

`vendorOptions` is the escape hatch for parameters only one vendor has (`enable_prompt_expansion`, `enable_thinking`). Do not promote them into the interface.

**Wan 3.0 limits**

As enforced by the spike's preflight and fal's schema, 2026-09-13.

```
reference images   up to 10                 we send 4 (the sheet panels)
reference videos   up to 5, ≤ 15 s total    we send 1 (the source clip), ≥ 16 fps
duration           integer 2–30, or null for "smart" — never null
resolution         480p | 720p | 1080p
aspect             adaptive | 16:9 | 4:3 | 1:1 | 3:4 | 9:16
audio              boolean — on; the model produces ambient and speech
seed               0..2147483647
prompt expansion   boolean — on; response may carry actual_prompt
```

References are cited positionally in the prompt as `Image 1`, `Video 1` — numbered by their order in each array, no `@`. There is no way to name them, so the prompt must be assembled after the reference list is built.

**Prices** (prime tier, per second of output): $0.068 at 480p, $0.14 at 720p, $0.28 at 1080p. Standard tier is $0.05 / $0.10 / $0.20. A 15s Santa render at 720p prime is $2.10. The sheet is about $0.14 at `high`, 3840×2160.

**Two ways to be wrong that produce no error**

**Generation mode instead of editing mode.** Wan has no edit endpoint. `reference-to-video` *edits* only because the prompt reads as an edit of `Video 1` — "Edit Video 1. The man at CENTER is replaced by the person in Image 1–4 … Everything else exactly as in Video 1." Phrase it any other way and the model invents a new clip around your references — same endpoint, same parameters, silently different product. `studio/ideas/santa-fireplace-oops/edit.txt` is the proven grammar; the prompt builder fills its slots and changes nothing else. Prompt expansion can in principle rewrite that phrasing away — when the response carries `actual_prompt`, store it on the step and read it before blaming the model.

**A duration you didn't ask for.** Wan returned 15.02s for a 15s request. That is fine — within ±0.1s — and finalize trims it. Outside that window, every overlay timing is wrong and it reads as an FFmpeg bug. Send `duration` explicitly, assert on the returned file with the tolerance, fail `duration_mismatch` beyond it.

**What fal does that another gateway might not**

```
webhooks     webhookUrl argument on queue.submit; delivery signed with
             ED25519 over request_id / user_id / timestamp / sha256(body),
             public key at fal's JWKS endpoint, 5-minute timestamp window
uploads      fal.storage.upload() gives a URL the model can fetch;
             ours are signed R2 URLs instead — same thing, no upload step
output       { video: { url }, seed, actual_prompt? } — the URL expires,
             so finalize downloads before anything else
cost         a `x-fal-billable-units` style header per request;
             recorded on the job, multiplied by the model's rate
```

All of it is absorbed by the adapter. None of it should appear outside `server/src/video/`.

## Routes

Vertical slices, one folder per model, each its own ecosystem. **No controller layer** — in Express a controller is usually just a function that unwraps `req` and calls a service, which the router already does.

**Six files per model**

```
server/src/<model>/
  router.ts       Router(), validate() wrapper, calls Manager, responds
  manager.ts      export class Manager { static … }   business rules
  repo.ts         export class Repo    { static … }   Mongoose only
  model.ts        the Mongoose schema
  types.ts        types derived from the model
  validation.ts   one object keyed by handler: params / body / query
```

Classes are static — `Manager.getCharacters()`, never `new Manager()`. Names stay generic (`Manager`, `Repo`) because the import path namespaces them: `import { Repo } from './repo.js'`. Reaching across slices needs an alias, `import { Manager as ProjectManager } from '../projects/manager.js'`.

The chain runs one way: **router → manager → repo → model**. Repo is the only thing that touches Mongoose. Manager never sees `req` or `res`, which is what lets the worker call the same functions without faking an HTTP request.

`renderJobs`, `renderSteps` and `creditLedger` have no public routes — five files, no `router.ts`.

**validation.ts**

```
export const validation = {
  createCharacter: {
    params: z.object({}).strict(),
    body:   z.object({ label: z.string(), assetIds: z.array(objectIdString) }),
    query:  z.object({}),
  },
};
```

One object keyed by handler name, each with all three of `params`, `body` and `query` even when empty. A `validate()` middleware from `utils/` wraps the handler. `.strict()` on params rejects anything unexpected in the path.

**Where types live**

`shared/` is a built workspace package of Zod schemas, one folder per model, imported by both client and server. Single source of truth for the wire format.

It describes the **API response shape, not the Mongo document** — `_id` and dates are `z.string()` there, because that is what they are after serialisation. The Mongoose schema in `model.ts` stays separate and is not generated from it. Two definitions, deliberately, because they describe different things.

**Nothing vendor-related goes in `shared`.** The client imports that package, so the `VideoProvider` interface, the adapters, and anything near an API key stay server-only.

What follows is only the parts where a choice was made.

### Why `GET /templates/:slug` hides `pipeline` and `sourceVideoKey`

The prompts are your product, and the source footage *is* the template — the two things a competitor would most like to have. The client needs `fieldSchema` to build a form and `previewUrl` (signed from `previewKey`) to play the watermarked sample. It never needs to know how the video is made. Strip both in the manager, not the router, so every caller gets the same treatment.

### Why uploading takes two calls

`POST /assets/upload-url` returns a presigned URL, the browser sends the file straight to S3, then `POST /assets/:id/confirm` tells your API it landed. Photo bytes never pass through your server, so a slow upload doesn't tie up a Node process and a burst of uploads doesn't need bigger containers. The confirm step is where quality checks and moderation get queued — you can't inspect a file that hasn't finished arriving.

### `/api/characters`

List, create, rename, soft-delete. Reachable from the profile and from inside the create-video flow, because people won't set up characters before they know what they're for. Delete is soft — projects reference characters, and a hard delete orphans them.

Each character goes out with `faceUrl`, the face panel of its current sheet as a signed URL, `null` before the first sheet lands. It is the picture on the character's card (decided 2026-11-26); the other panels stay server-side. Regenerate takes an optional `newPhotos: { assetIds, consentVersion }`: the way out of `rejected` is other photos, and other photos may be another person, so consent is taken again and replaces the stored record. Only for a character that has never had a sheet (409 `character_has_sheet` otherwise): a character must never show one person's sheet under another person's consent, so one with a sheet is deleted and made again (decided 2026-11-26).

### Why `PATCH /projects/:id/overlay` returns 409 on a diegetic change _[money]_

This is the free path. If the request tries to change a field marked `diegetic` on a project that already has a video, the server refuses with `diegetic_change` and the client calls `/render` instead. Enforce it server-side, never in React: the free-versus-paid boundary is a business rule, and a business rule living only in the frontend is one anyone can bypass with curl.

`POST /projects/:id/render` takes an optional `fieldValues` body for exactly that case. The answers ride on the write that claims the project for rendering, so a diegetic value is stored only together with the render that pays for it. A draft's are saved there directly; once a video exists they wait in `pending` until the new video lands. An optional `overlayConfig` rides on the same write: a new font picked together with a new note is what the worker draws the text in when the video comes back, even if the page that asked is gone.

On a draft the overlay route only saves. Once there is a master it claims the project as `rendering` and creates a **re-export job**: a render job with one FFmpeg step and no vendor call, on its own `reexport` queue. The client polls `/status` exactly as for a render. A failed redraw marks the project `failed` (`ffmpeg_error`); the previous export stays where it was and the share link keeps working.

`masterKey` only ever names a master whose export was made: the edit step records its master on the step, and the overlay step points the project at master, export and poster in one write. A paid render that fails after its edit step therefore leaves the project on its last good video, and the free path can never finish a render that was refunded.

Once a project has a video, its `fieldValues` and `overlayConfig` are what that video shows. A render or redraw puts the answers and look it was started with in `pending`; the overlay step moves them in with the new export in one write, and a failed or stalled job drops them. So the project page, the edit form and the share card never show words the video doesn't contain, and after a failure the user's change shows as not yet made, so they can try it again. A draft has no video to disagree with, so its first render saves the answers directly. Decided 2026-11-29, replacing the 2026-11-16 choice to keep failed answers: a failed paid edit left the form showing the new words as already made, with no way to retry.

### Why the share page is server-rendered _[trap]_

WhatsApp, iMessage and Facebook fetch the URL and read its Open Graph tags to build a preview card. They don't run JavaScript. A client-rendered React page hands them an empty shell, so the link arrives as a bare blue URL with no thumbnail — and the thumbnail is what makes 200 guests tap it. Server-render `/s/:slug` with real `og:title`, `og:image` and `og:video`. The one page where rendering strategy is a growth decision rather than a preference.

### Why webhooks must be idempotent *and fast* _[trap]_

Vendors retry when they don't get a fast 200 — including when your handler succeeded but was slow. The same completion can arrive three times. If the handler blindly advances the pipeline, you enqueue the next step three times and pay for it three times. Check state first: if the step is already terminal, return 200 and do nothing.

### The route list

```
/api/auth        register · login · logout · me · verify-email
/api/templates   GET / · GET /featured · GET /:slug        public
/api/assets      POST /upload-url · POST /:id/confirm · DELETE /:id
                 PUT /upload/:token    ← dev only, ENABLE_DEV_UPLOAD
/api/characters  GET / · POST / · PATCH /:id · DELETE /:id
                 POST /:id/regenerate  ← a new sheet, charged
/api/projects    GET / · POST / · GET /:id · PATCH /:id
                 POST /:id/render      ← costs credits; optional fieldValues, overlayConfig
                 PATCH /:id/overlay    ← free, 409 on diegetic; redraws via a re-export job
                 GET /:id/status · GET /:id/download · DELETE /:id
                 GET /files/:token     ← dev only, ENABLE_DEV_DOWNLOAD
/s/:shareSlug    server-rendered public page
/api/share/:slug public project json
/api/billing     packs · checkout-session · ledger · webhooks/stripe
/api/credits     POST /dev-grant       ← dev only, ENABLE_DEV_CREDITS; +100 until Stripe
/api/webhooks    POST /vendor          ← signature verified, idempotent
```

### Middleware order

```
1.  helmet + cors
2.  express.raw()      ← stripe AND vendor webhook paths ONLY
3.  express.json()
4.  requestId + logger
5.  rateLimit          ← per route: register + login share 10/IP/15 min; /render later
6.  requireAuth        ← attaches req.userId (the id only, never the document)
7.  requireOwnership   ← project.userId === req.userId
8.  zod validate       ← body, params, query
9.  router
10. errorHandler       ← last, must take 4 args
```

Order matters at two points. Auth before ownership, obviously. And `errorHandler` must come after the routes and must declare four parameters — Express identifies error middleware by how many arguments it takes, so a three-argument function is silently treated as normal middleware and your error handling never runs.

## The three traps

Each costs hours, and each fails in a way that doesn't point at the cause.

### Stripe's webhook needs the raw body — and so does fal's

Stripe signs the exact bytes it sent, and verification recomputes that signature over the raw body. If `express.json()` has already parsed and thrown away the original bytes, the signature never matches. Every webhook fails, so purchases succeed in Stripe and credits never appear in your database.

```
app.post('/api/billing/webhooks/stripe',
  express.raw({ type: 'application/json' }),
  stripeWebhookHandler);

app.use(express.json());   // everything else, after
```

It passes in local dev because you're usually not testing real signatures. Test it with the Stripe CLI before launch.

fal's webhook is the same trap in a different coat: the ED25519 signature covers `sha256(raw body)`, so `/api/webhooks/vendor` mounts with `express.raw()` too. In dev there is no public URL for fal to call — run a tunnel (cloudflared) or rely on the reconciler polling `getStatus`; both paths have to work anyway.

### Three queues, not one

Edit steps are I/O-bound — you fire an HTTP request and then wait minutes doing nothing. Their limit is the vendor's concurrency cap. FFmpeg is CPU-bound and will happily eat every core you have.

In one queue they compete: a long encode holds a slot that an edit job needed only to sit waiting on a socket.

The free text redraw gets a third queue. It is the same FFmpeg collect as `finalize`, but a user is watching it and it takes two seconds, so it must not wait behind paid results being downloaded and stored.

```
renders:  concurrency = VENDOR_MAX_CONCURRENCY
finalize: concurrency = os.cpus().length - 2   (at least 1)
reexport: concurrency = 2                      (the two share the cores)
```

One extra line of setup, and it removes a whole category of "why is everything slow" days.

### Signed URLs are generated per render, not per request

The vendor fetches your source video and sheet panels over HTTPS, so every render mints signed URLs for them. Generate them once per job and pass them down; don't re-sign inside a loop over references. Give them a TTL comfortably longer than a render but shorter than a day — long enough to survive a queue backlog, short enough that a leaked URL expires before it matters.

Cache the signing per `(key, job)` rather than per call. It is a small thing that becomes a real one when a project has several characters and every one of them re-signs four panels.

### Denormalised status needs one writer

`projects.status` duplicates what you could work out from the latest job. That's deliberate — listing twenty projects should be one query. The risk is drift: a job finishes, nobody updates the project, and the page says "rendering" forever.

Put every write to `projects.status` inside one manager function that the job lifecycle calls. Never set it from a router. When it does drift you'll have one function to fix instead of nine call sites to hunt down.

## Parked for later

Considered, deliberately not built. Kept here so the reasoning isn't lost and so you don't re-litigate it from scratch.

**Public URLs for template images**

Template preview, poster and hero leave the API as signed URLs that expire after an hour (decided 2026-11-24), the same way a project's poster does. It cost nothing to build, because `signedBrowserUrl` already existed. The price: the URL changes on every request, so the browser and any CDN re-download the same image on every visit, and every gallery load pays for one signature per image.

These files are public anyway. The better shape is a public R2 path (`templates/`) behind a CDN with permanent URLs, so they can be cached for good. Only `Manager.toResponse` in `templates/` changes: it builds a URL instead of signing one. The response fields (`previewUrl`, `posterUrl`, `heroImageUrl`) and the client stay as they are.

Revisit if · before launch, or as soon as the gallery feels slow or R2 operation counts show up on the bill

**Still-image preview gate**

Before paying for the full video, edit a single extracted frame and show it: "is this you?" Roughly image cost instead of video cost, catching bad identity for cents.

Dropped because the gallery already shows motion and composition, and the extra step added a job `mode`, an `isGate` flag on pipeline steps, and a whole approval screen.

Revisit if · refund requests for "that doesn't look like us" become common

**Watermarked low-res preview tier**

Render at 1080p with a watermark, let them look, then charge to remove it. Tempting, but a second render at higher resolution produces a *different* video — different motion, slightly different faces — so they wouldn't get what they approved.

The version that works is one render at 1080p, watermark with FFmpeg, then upscale and strip the watermark after payment. Same file throughout, provably what they saw.

Revisit if · conversion turns out to be the bottleneck, and P1 shows upscaled 1080p holds up against native 4K

**Multiple approval gates per template**

An `isGate` boolean on pipeline steps would let a template stop twice — approve the faces, then approve the scene — as a data change rather than a code change.

Pointless with no gates at all. One boolean and one `if` when it's needed.

Revisit if · the preview gate comes back

**Per-project asset roles**

Assets carry no `kind` (removed 2026-10-15: nothing read it). If a template ever needs to know how a photo is used, the role belongs on the project's reference — `{ assetId, role }` instead of a bare id — not on the asset, so the same photo can be a face in one template and full-body in another.

Revisit if · a real template needs the same photo used two ways

**Attempt counting**

An `attempt` number on jobs, for spotting anomalies. Dropped because it can't distinguish "auto-retried after a crash" from "user didn't like it", and those mean opposite things. Counting jobs per project gives the same number without a field that can drift.

Revisit if · the worker starts capping automatic retries and needs to read the count at runtime

**Authorized real-person asset workflow**

*Moot since the move to Wan — this was ByteDance's route around its own filter. Kept for the record.*

The vendors document a route where a person completes identity verification, the material is accepted, and you submit an asset id instead of an image. It is the compliant way to use a real likeness, and your consent capture is already most of what it asks for.

Wrong shape for an MVP — it runs through enterprise channels and needs per-person verification, which for a consumer app means every user completing a KYC step before their first video. Character sheets get you the same result with no gate.

Revisit if · sheet fidelity proves too weak, or you move upmarket where per-account verification is acceptable

**Batch API for cheaper generation**

Some vendors halve the price for asynchronous jobs. You're already async, so the only cost is latency.

Revisit if · fal offers one for Wan and margins are tight

**Mixing Wan's audio with licensed music**

Wan now generates the room tone and the two spoken lines, and they survive the edit. FFmpeg was going to lay licensed music over a silent master. Two tracks now: keep Wan's and duck music under it, replace it, or let the template decide. Undecided; the first templates ship with Wan's track only.

Revisit if · a template needs music, or the generated audio is the weak part of a render

**Live multi-vendor failover**

Running two providers in production at once, health-checking both and falling over automatically mid-render. Real appeal after two vendors have already collapsed under you.

Not now. The `VideoProvider` interface already gives you the switch; what this adds is doing it without a deploy, at the cost of health checks, per-vendor cost reconciliation, and jobs whose provider changes underneath them. Ship with one adapter (fal + Wan) and write the second (Kling on fal is the proven candidate) before launch, not before MVP.

Revisit if · a vendor outage costs you a day, or a third vendor falls through

