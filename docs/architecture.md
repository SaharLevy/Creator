# Schema and routes reference

Reference · read when you wonder why

## Every field and every route, and the reason it's there

Companion to the draw.io file. The diagrams say what; this says why, so future-you doesn't delete something load-bearing.

## How a render actually works

Read this first — every schema decision below follows from it.

**You author the footage.** Before any user sees a template, you generate a finished video yourself: a couple on a cliff at golden hour, a newspaper on a beach towel. That file is the template. It is real footage with real people in it.

**The user's render is an edit of that footage.** They upload photos of themselves. Those photos are turned into a *character sheet* once, at character creation. You then send the source video, the sheet, and an edit prompt to the model. It returns the same scene with them in it. One paid AI call per render.

**The raw photos never reach the video vendor.** Seedance rejects reference images it believes contain a real person, and the filter sits at the model layer — changing vendor does not change it. An AI-generated portrait passes. That is what the sheet is, and it is why the sheet is not optional.

**Then FFmpeg draws the text.** Names, date, colour — on top, afterwards, free.

```
their photos  →  character sheet     once, at character creation
                      ↓
source video  +  sheet  +  edit prompt
       ↓  (one AI call)
   master.mp4        their faces, same cinematography
       ↓  (ffmpeg, free)
   export.mp4        + names and date on top
```

Two consequences worth holding on to. Every customer gets *identical* cinematography, because it's literally the same footage — so your gallery sample is a promise, not an approximation. And the model can edit anything in the frame, including a newspaper headline, so in-world text is possible on any template.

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
| passwordHash | bcrypt or argon2 output | Called `hash` on purpose. The name reminds you never to store what they typed. |
| creditBalance _[money]_ | Credits they have now | A shortcut. The real answer is the sum of every row in creditLedger, but adding that up on every render request gets slow. If the two ever disagree, the ledger is right. |
| emailVerifiedAt | Date or null | A date instead of true/false, because storing "when" costs nothing and answers more questions later. Block renders until it's set — unverified emails are how people abuse free stuff. |
| createdAt | Signup time | You'll want it eventually. Free now. |

### `templates`

Your actual product. Everything else is machinery for running these.

| Field | What it holds | Why it's there |
|---|---|---|
| slug _[index]_ | `golden-hour-cliffs` | The readable name in the URL. Better than an ObjectId because you'll be reading it in logs and links all day. Unique, and never regenerate it — the title can change, the slug can't. |
| version _[trap]_ | 1, 2, 3… | Bump it whenever you change the footage or the prompt. It's how you know which recipe an old project was built with, and how you spot "everything broke starting at v3". |
| occasions[] | `['wedding','engagement']` | An array with an enum, because one template often suits several occasions. The enum stops `"Wedding"`, `"weddings"` and `"wedding "` from creeping in and quietly breaking your gallery filter. Multikey index — Mongo matches inside arrays natively. |
| sourceVideoKey _[trap]_ | Storage key of your footage | The video every render edits. This is the file that *is* the template. Keep it private — never serve it directly. |
| previewKey | Storage key of the gallery clip | The same footage, watermarked. What visitors watch. Watermark it once at authoring time, or an unwatermarked gallery is just a free download of your product. |
| status | `draft \| live \| retired` | Lets you build and test a template in production without it showing in the gallery. `retired` instead of deleting, because old projects still point at it. |
| costCredits _[money]_ | Price to the user | Resolved once at authoring time from the vendor's published rate, plus markup. Stored on the template, never recomputed at render time. Per-template because both the source and output duration are billed — a 30-second edit costs roughly three times a 10-second one. |
| fieldSchema[] | The blanks the user fills in | Each template asks for different things — a wedding needs names and a date, a birthday needs a name and an age. Your React form loops over this array and builds itself. One form component, every template, no new code when you add one. |
| .key | `coupleNames` | Matches the key in the project's `fieldValues`. That's how an answer finds its question. |
| .kind _[money]_ | `overlay \| diegetic` | The most important field in the schema. Decides whether editing it is free or costs a render. |
| .maxLength | Number | On diegetic fields this is a quality rule, not politeness. Long text comes out of the model as mush. |
| pipeline[] | The steps to run | Usually two: edit the video, then draw the text. Kept as an array rather than fixed fields so that if faces and headline text turn out to need separate passes, that's a data change and the worker never moves. |
| .type | `edit \| ffmpeg` | Which handler runs it. `ffmpeg` steps cost nothing and go to a different queue. |
| .promptTemplate _[trap]_ | The edit instruction | Where most of your quality lives. Treat writing these as real work, not a detail. Two hard rules: it must be phrased as an *edit of* `@Video1`, because that phrasing is what puts the model in editing mode rather than generation mode; and character slots are positional, so it is rendered at run time from the resolved reference order, not interpolated from a fixed string. |
| .durationSeconds | Integer, 4–30 | The authored length of `sourceVideoKey`, in whole seconds. Recorded because the vendor takes an integer and your overlay timings are written against it. |
| .resolution | `480p \| 720p \| 1080p` | Per-template because cost scales with pixels. 1080p is roughly 2.5× the price of 720p. |
| .inputsFrom | `["character:0","step:0"]` | What turns a list into a chain — how step 1 knows to use step 0's output. |

**What the source file has to be**

Seedance 2.5's reference-video limits, verified against fal's published schema. A template that violates any of these is rejected at submit, so validate at authoring time rather than discovering it on a user's first render.

```
container    MP4 or MOV
codec        H.264 or H.265        both fine, no transcode needed
duration     1.8 – 30.2 s          and a whole number of seconds
size         ≤ 200 MB
dimensions   300 – 6000 px per side
pixels       409,600 – 8,295,044   (W × H)
aspect       0.4 – 2.5 (W / H)
frame rate   24 – 60 FPS
audio        strip it — you lay licensed music yourself
```

**Whole seconds matters.** The vendor's `duration` takes an integer, and your overlay timings are written against the authored length. A 15.072-second source has no exact integer to ask for. Trim to 15.000 before it becomes a template.

Write this as an `ffprobe` assertion in the template authoring script. It is ten lines and it removes an entire class of production failure.

### `assets`

The photos they upload. Separate from projects because the same photo gets reused across every video they make.

| Field | What it holds | Why it's there |
|---|---|---|
| userId _[index]_ | Owner | Every query is "this user's photos". Index it. |
| storageKey | `uploads/abc/photo3.jpg` | A path, not a full link. Links change if you switch to a CDN or a different bucket; the path never does. Build the link when you need it. |
| kind | `face \| fullBody \| object \| scene` | An enum so adding a kind later is one line. Only add values a template actually uses — an unused enum value is a label nothing acts on. |
| angle | `front \| semiProfile \| profile \| couple` | You want a spread of angles, not five copies of the same pose. Recording the angle is the only way to check they have one. Rekognition's yaw reading fills this in automatically. |
| qualityChecks | Sharpness, brightness, face count… | Stored rather than recalculated so the UI can say *why* a photo was rejected, months later. |
| moderation _[trap]_ | `pending \| ok \| blocked` | Your product puts a person's face into a video. That's lovely for a couple and it's also exactly the tool for putting someone into a video they never agreed to. One API call at upload. Easy to postpone, expensive to retrofit after an incident. |

**One API call does three jobs**

Rekognition's `DetectFaces` returns pose (yaw, pitch, roll), quality (brightness, sharpness), sunglasses, eyes open, and how many faces are in frame. That covers nearly your whole do/don't list — moderation, quality checking, *and* auto-sorting front from profile.

At roughly a dollar per thousand images, a couple uploading a dozen photos costs about a cent. Not a cost to think about.

### `characters`

A named person, their photos, and the generated sheet that stands in for them. Not just convenience — the sheet is a paid artefact and the only thing the video vendor is allowed to see.

Without it, a couple picks the same twelve files from a grid every time they make a video. With it, they pick "Sarah" and "David". Creatable from their profile or inline while making a video, so the create page has to handle "no characters yet" as a normal state rather than bouncing them elsewhere.

| Field | What it holds | Why it's there |
|---|---|---|
| userId _[index]_ | Owner | Characters are private. |
| label | `"Sarah"` | What they see in the picker. Their words, not yours. |
| assetIds[] | References to photos | Referenced, not embedded — one photo can belong to a character and still be used loose elsewhere. |
| photoCount | Number of usable photos | Minimum three *after* quality checks, not three uploaded. Three blurry photos produce a blurry render and a refund request. |
| sheetKeys[] _[money]_ | Storage keys of the generated sheet | What actually gets sent to the video vendor. Generated once from the photos, then reused for every render this character appears in. An array because a sheet may turn out to need several angles rather than one composite grid — P1 settles which. |
| status _[index]_ | `pending \| ready \| rejected \| failed` | Sheet generation is a paid, slow, asynchronous call like any other. A character isn't usable until it lands. `rejected` is the image model refusing the source photos, which is a different conversation with the user than `failed`. |
| generation _[trap]_ | 1, 2, 3… | Sheets are immutable. Regenerating writes a new key and bumps this; it never overwrites. Projects record the generation they used, so re-rendering an old project reproduces the same person rather than whoever the model invented this week. |
| consent _[trap]_ | `{ acceptedAt, wording }` | Captured at character creation, before any upload is accepted. Store the exact wording shown, not a boolean — a boolean tells you nothing about what they agreed to when someone disputes it eighteen months later. This is also the closest thing you have to the vendors' "authorized real-person asset" paperwork. |
| deletedAt | Date or null | Soft delete. Projects point at characters, and a hard delete would orphan them mid-render. |

### Character sheets

The load-bearing piece. Read this before designing the character flow.

**Why the sheet exists**

Seedance rejects reference images its classifier believes contain a real person. The check runs at the model layer, not the vendor's, so no gateway can turn it off and switching vendor does not route around it. The documented path is an AI-generated portrait, which passes reliably.

So the sheet is not a quality nicety. It is the input format. **Raw photos never leave your storage.** They are the input to sheet generation and they are your consent evidence; they are not sent to the video vendor.

**It is a second paid call.** Photos → image model → sheet, at character creation, once. Every render afterwards reuses it. That means `renderJobs` carries a `kind`, because a sheet job and a render job cost different amounts and fail in different ways.

**It is slow.** Around two minutes. That lands in the worst place in the funnel if it happens mid-purchase, so push character creation to just after signup, while they're still browsing templates. Keep inline creation as a fallback, not the default path.

**Charge for it, and include one redo**

```
sheet costs        N credits   ≈ 3–4× your cost
includes           1 redo
further redos      N credits each
```

The included redo is the important half. A bad sheet is usually the model having an off run, not the user being fussy, and charging someone twice to get a usable likeness of *themselves* before they have seen any value is exactly where they leave.

**The unresolved risk.** You have moved the real-face problem one step upstream rather than removing it: the image model has its own policy on generating identifiable people from a photo. If it refuses, the architecture needs rethinking rather than adjusting. This is the first thing P1 tests, before anything else is built.

### `projects`

One couple's video. This is the thing they own and the thing the projects page lists.

| Field | What it holds | Why it's there |
|---|---|---|
| userId _[index]_ | Owner | Listing their projects is the most common query in the app. |
| templateId / templateVersion _[trap]_ | Which template, which version | Records what this was built from, so you can answer "how many projects are still on v1" without digging through pipeline objects. |
| pipelineSnapshot[] _[trap]_ | A copy of the recipe | Duplicated data, on purpose. In March they render and share a link with 200 guests. In June you improve the template. In July they hit re-render — without the snapshot they'd get a different video, and you couldn't reproduce the original if they complained. Same reason an invoice stores the price paid instead of pointing at today's price. |
| characterIds[] | Who's in it | Order matters — the prompt refers to `character:0` and `character:1`. |
| fieldValues | `{ coupleNames: "Sarah & David" }` | What they typed. Keys match `fieldSchema[].key`. A loose object rather than fixed columns, because every template asks for different things. |
| overlayConfig | Text, font, colour, position, fadeInAt | The free layer. Change anything here and FFmpeg redraws over the existing master — no AI, no charge, about two seconds. |
| masterKey | Storage key | The model's raw output, no text on it. Never modified. Every export is built from this. |
| exportKey | Storage key | Master plus text. Overwritten each time they edit the overlay. This is what they think the video is. |
| posterKey | Storage key | One frame of the export. The share page needs a thumbnail before the video loads, and WhatsApp needs an image for its link card. |
| shareSlug _[index]_ | `sarah-and-david-4k2p` | The public link. Random suffix for two reasons: two couples called Sarah and David will collide, and without it anyone could guess strangers' URLs by typing common names. Lives on the project, not the job, so re-rendering doesn't break a link already sent to 200 people. |
| status | `draft \| rendering \| complete \| failed` | What the projects page shows. Copied from the latest job so listing twenty projects is one query instead of twenty-one. |

### `renderJobs`

One attempt at producing the video. A project is the order; a job is one trip to the kitchen. Most orders take one trip, some take three.

| Field | What it holds | Why it's there |
|---|---|---|
| projectId _[index]_ | What it's rendering | Job history per project, and how the worker knows what to build. |
| userId _[index]_ | Who pays | Rate limiting and "how much has this person spent" both need it directly on the job. |
| kind | `sheet \| render` | Two different paid operations with different costs, different vendors and different failure handling. One collection, one worker, one status machine — but the handler branches on this. |
| provider | `'fal' \| 'evolink' \| …` | Which adapter submitted it. Stored so that jobs already in flight still resolve correctly after you switch vendors, instead of being polled against an API that never saw them. |
| providerJobId _[index]_ | Their id for it | What arrives on the webhook. Indexed because every callback looks the job up by it. |
| status _[index]_ | `queued \| processing \| completed \| failed \| nsfw \| canceled` | Mirrors the vendor's own terminal states instead of inventing your own, so handling a webhook is a direct mapping with no translation layer. Compound index with `startedAt` for the stuck-job sweeper. |
| creditsHeld _[money]_ | Credits reserved for this job | Reserved at submit, captured on success, released on failure. Recorded here so a refund knows exactly what to give back — don't recompute from the template, its price may have changed since. |
| failureCode | Enum, see below | An enum rather than free text so you can query it. "How many nsfw blocks this week" is one line with an enum and impossible with prose. |
| failureDetail | Raw vendor message | For you, not the user. Whatever the vendor actually said, kept verbatim for debugging. |
| startedAt _[index]_ | Timestamp | The sweeper's input — anything still `processing` after fifteen minutes gets polled directly. Without this field there's no way to find stuck jobs. |
| finishedAt | Timestamp | Render duration, which is what you'll quote users and what tells you when the vendor is slowing down. |

**Failure codes**

Only two of these come from the vendor. The rest are yours, and they're the ones you'll actually be debugging at 2am.

```
'nsfw'                  vendor blocked it — tell the user which photo
'vendor_failed'         vendor said failed, no detail — offer a retry
'vendor_timeout'        never came back, sweeper caught it — your fault, refund
'asset_missing'         a photo was deleted mid-render
'ffmpeg_error'          the overlay step broke — nothing to do with the vendor
'insufficient_credits'  lost a race on deduction
'duration_mismatch'     output length != the template's authored length,
                        so every overlay timing is wrong. Caught by an
                        assertion in finalize, not by the vendor.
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
| type | `edit \| ffmpeg` | Which handler runs it, and which queue it belongs in. |
| model | Vendor model identifier | Recorded per step because when quality shifts you need to know what actually ran. |
| vendorRequestId _[index]_ | Id the vendor returned | This index is not optional. Every incoming webhook looks up its step by this value — without it, every webhook scans the collection. |
| artifactKey | Storage key of the output | What the next step eats. Its presence is also how you know the step genuinely finished. |

### `creditLedger`

Append-only. Never update a row, never delete one.

| Field | What it holds | Why it's there |
|---|---|---|
| userId _[index]_ | Whose credits | Compound with `createdAt` for a chronological history. |
| delta _[money]_ | `+100`, `−20` | A change, not a total. The balance is the sum of every delta. Storing changes means you can always reconstruct how someone got where they are — "why do I have 3 credits" is answerable by reading rows. |
| reason | `purchase \| render \| refund \| grant` | Every row explains itself. When someone disputes a charge you have a story, not a number. |
| jobId | Reference, sparse index | Ties a deduction to the render that caused it. Sparse because purchase rows have no job. |
| stripePaymentId _[trap]_ | Stripe's id | Also your duplicate guard. Stripe delivers the same webhook more than once; a unique index here makes the second insert fail instead of double-crediting. |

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

**Reserve, then capture or release.** The vendors return an estimate at submit, not a final charge, and none of the shortlisted ones bill for a failed or content-rejected job. So the sequence is: deduct before queueing, then on a terminal state either let it stand or write a compensating `+` row. Refund on `vendor_failed`, `nsfw`, `vendor_timeout` and `duration_mismatch`. On `ffmpeg_error` the paid call already succeeded, so refund the difference rather than the whole amount — that is the case `renderSteps` exists for.

## The vendor boundary

Two vendors have now fallen through mid-build. Assume a third will. Everything below exists so that costs a config change instead of a rewrite.

The video model is **Seedance 2.5**, and every candidate gateway resells the identical ByteDance weights. Output quality does not vary between them. What varies is price, billing arithmetic, parameter names, and whether the company is still trading next year — which is exactly the set of things an adapter should absorb.

**The interface**

Lives in `server/src/video/`. Nothing outside that folder imports a vendor SDK, ever — and nothing vendor-related goes in `shared/`, because the client imports that package.

```
export interface EditRequest {
  sourceVideoUrl:     string;          // signed, short TTL
  referenceImageUrls: string[];        // sheets only, never raw photos
  prompt:             string;          // built at run time, edit-phrased
  durationSeconds:    number | 'match-source';
  resolution:         '480p' | '720p' | '1080p';
  aspectRatio:        '9:16' | '16:9' | '1:1';
  generateAudio:      false;
  endUserId:          string;
  vendorOptions?:     Record<string, unknown>;
}

export interface VideoProvider {
  submitEdit(req: EditRequest): Promise<{ providerJobId: string }>;
  getStatus(id: string): Promise<
    | { state: 'pending' | 'running' }
    | { state: 'done'; videoUrl: string; durationSeconds: number }
    | { state: 'failed'; reason: string; billable: boolean }>;
  verifyWebhook(rawBody: Buffer, headers: Headers): Promise<boolean>;
  estimateCostUsd(req: EditRequest): Promise<number>;
}
```

`'match-source'` is the one that earns its keep. The vendors disagree about how to say "keep the input's length" — one takes `"auto"`, another requires `-1`, and the semantics are documented differently. Keeping that word in your own vocabulary means the disagreement lives in one adapter file rather than in your business logic.

`vendorOptions` is the escape hatch for parameters only one vendor has. Do not promote them into the interface.

**Seedance 2.5 limits**

Verified against fal's published schema. These are the model's, so they hold across gateways.

```
images       up to 30    ≤ 30 MB each
videos       up to 10    1.8–30.2 s each, ≤ 200 MB
audio        up to 10    1.8–30.2 s each, ≤ 15 MB
total files  50 across all modalities
duration     4–30 s, integer, or 'auto'
resolution   480p | 720p | 1080p
aspect       9:16 | 16:9 | 1:1 | 4:3 | 3:4 | 21:9 | auto
```

References are cited positionally in the prompt as `@Image1`, `@Video1`, numbered by their order in each array. There is no way to name them, so the prompt must be assembled after the reference list is built.

Cost is unchanged by `generate_audio`, so setting it `false` is a correctness decision, not a saving.

**Two ways to be wrong that produce no error**

**Generation mode instead of editing mode.** Editing is triggered by the prompt reading as an edit of `@Video1`. Phrase it any other way and the model invents a new clip around your references — same endpoint, same parameters, silently different product. Your prompt templates are mode-critical, not just quality-critical.

**A duration you didn't ask for.** `duration` defaults to `"auto"`. If the result comes back shorter than the source, every overlay timing is wrong and it reads as an FFmpeg bug. Send the value explicitly, then assert on the returned file in finalize and fail with `duration_mismatch` if it disagrees.

**What differs between gateways**

```
webhooks     fal: webhookUrl argument on queue.submit
             others: callback_url in the request body
duration     fal: strings "4".."30" | "auto"
             others: integers, and -1 for match-source
cost         fal: pricing API endpoint
             others: rate card, or credits_reserved on the task
output       fal: { video: { url }, seed }
             others: a task object with usage and timing
extras       bitrate_mode is fal-only
             content_filter is EvoLink-only
```

All of it is absorbed by the adapter. None of it should appear outside `server/src/video/`.

**Vendor: undecided.** Two candidates carry both Seedance 2.5 and the image model needed for sheets, under one key. Pick after the P1 spike, on measured moderation pass rate and cost per *usable* render — not on headline price per second. Keep the losing adapter in the repo, tested; that is the insurance neither previous failure gave you.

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

The prompts are your product, and the source footage *is* the template — the two things a competitor would most like to have. The client needs `fieldSchema` to build a form and `previewKey` to play the watermarked sample. It never needs to know how the video is made. Strip both in the manager, not the router, so every caller gets the same treatment.

### Why uploading takes two calls

`POST /assets/upload-url` returns a presigned URL, the browser sends the file straight to S3, then `POST /assets/:id/confirm` tells your API it landed. Photo bytes never pass through your server, so a slow upload doesn't tie up a Node process and a burst of uploads doesn't need bigger containers. The confirm step is where quality checks and moderation get queued — you can't inspect a file that hasn't finished arriving.

### `/api/characters`

List, create, rename, soft-delete. Reachable from the profile and from inside the create-video flow, because people won't set up characters before they know what they're for. Delete is soft — projects reference characters, and a hard delete orphans them.

### Why `PATCH /projects/:id/overlay` returns 409 on a diegetic change _[money]_

This is the free path. If the request tries to change a field marked `diegetic`, the server refuses and tells the client to call `/render` instead. Enforce it server-side, never in React: the free-versus-paid boundary is a business rule, and a business rule living only in the frontend is one anyone can bypass with curl.

### Why the share page is server-rendered _[trap]_

WhatsApp, iMessage and Facebook fetch the URL and read its Open Graph tags to build a preview card. They don't run JavaScript. A client-rendered React page hands them an empty shell, so the link arrives as a bare blue URL with no thumbnail — and the thumbnail is what makes 200 guests tap it. Server-render `/s/:slug` with real `og:title`, `og:image` and `og:video`. The one page where rendering strategy is a growth decision rather than a preference.

### Why webhooks must be idempotent *and fast* _[trap]_

Vendors retry when they don't get a fast 200 — including when your handler succeeded but was slow. The same completion can arrive three times. If the handler blindly advances the pipeline, you enqueue the next step three times and pay for it three times. Check state first: if the step is already terminal, return 200 and do nothing.

### The route list

```
/api/auth        register · login · logout · me · verify-email
/api/templates   GET / · GET /:slug                        public
/api/assets      POST /upload-url · POST /:id/confirm · DELETE /:id
/api/characters  GET / · POST / · PATCH /:id · DELETE /:id
/api/projects    GET / · POST / · GET /:id · PATCH /:id
                 POST /:id/render      ← costs credits
                 PATCH /:id/overlay    ← free, 409 on diegetic
                 GET /:id/status · GET /:id/download · DELETE /:id
/s/:shareSlug    server-rendered public page
/api/share/:slug public project json
/api/billing     packs · checkout-session · ledger · webhooks/stripe
/api/webhooks    POST /vendor          ← signature verified, idempotent
```

### Middleware order

```
1.  helmet + cors
2.  express.raw()      ← stripe webhook path ONLY
3.  express.json()
4.  requestId + logger
5.  rateLimit          ← global, stricter on /render
6.  requireAuth        ← attaches req.user
7.  requireOwnership   ← project.userId === req.user._id
8.  zod validate       ← body, params, query
9.  router
10. errorHandler       ← last, must take 4 args
```

Order matters at two points. Auth before ownership, obviously. And `errorHandler` must come after the routes and must declare four parameters — Express identifies error middleware by how many arguments it takes, so a three-argument function is silently treated as normal middleware and your error handling never runs.

## The three traps

Each costs hours, and each fails in a way that doesn't point at the cause.

### Stripe's webhook needs the raw body

Stripe signs the exact bytes it sent, and verification recomputes that signature over the raw body. If `express.json()` has already parsed and thrown away the original bytes, the signature never matches. Every webhook fails, so purchases succeed in Stripe and credits never appear in your database.

```
app.post('/api/billing/webhooks/stripe',
  express.raw({ type: 'application/json' }),
  stripeWebhookHandler);

app.use(express.json());   // everything else, after
```

It passes in local dev because you're usually not testing real signatures. Test it with the Stripe CLI before launch.

### Two queues, not one

Edit steps are I/O-bound — you fire an HTTP request and then wait minutes doing nothing. Their limit is the vendor's concurrency cap. FFmpeg is CPU-bound and will happily eat every core you have.

In one queue they compete: a long encode holds a slot that an edit job needed only to sit waiting on a socket.

```
renders:  concurrency = VENDOR_MAX_CONCURRENCY
finalize: concurrency = os.cpus().length
```

One extra line of setup, and it removes a whole category of "why is everything slow" days.

### Signed URLs are generated per render, not per request

The vendor fetches your source video and sheets over HTTPS, so every render mints signed URLs for them. Generate them once per job and pass them down; don't re-sign inside a loop over references. Give them a TTL comfortably longer than a render but shorter than a day — long enough to survive a queue backlog, short enough that a leaked URL expires before it matters.

Cache the signing per `(key, job)` rather than per call. It is a small thing that becomes a real one when a project has eight characters and every one of them re-signs.

### Denormalised status needs one writer

`projects.status` duplicates what you could work out from the latest job. That's deliberate — listing twenty projects should be one query. The risk is drift: a job finishes, nobody updates the project, and the page says "rendering" forever.

Put every write to `projects.status` inside one manager function that the job lifecycle calls. Never set it from a router. When it does drift you'll have one function to fix instead of nine call sites to hunt down.

## Parked for later

Considered, deliberately not built. Kept here so the reasoning isn't lost and so you don't re-litigate it from scratch.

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

`kind` lives on the asset, so the same photo can't be a face reference in one template and full-body in another without re-uploading. The fix is moving `kind` onto the project's reference: `{ assetId, role }` instead of a bare id.

Revisit if · a real template needs the same photo used two ways

**Attempt counting**

An `attempt` number on jobs, for spotting anomalies. Dropped because it can't distinguish "auto-retried after a crash" from "user didn't like it", and those mean opposite things. Counting jobs per project gives the same number without a field that can drift.

Revisit if · the worker starts capping automatic retries and needs to read the count at runtime

**Authorized real-person asset workflow**

The vendors document a route where a person completes identity verification, the material is accepted, and you submit an asset id instead of an image. It is the compliant way to use a real likeness, and your consent capture is already most of what it asks for.

Wrong shape for an MVP — it runs through enterprise channels and needs per-person verification, which for a consumer app means every user completing a KYC step before their first video. Character sheets get you the same result with no gate.

Revisit if · sheet fidelity proves too weak, or you move upmarket where per-account verification is acceptable

**Batch API for cheaper generation**

Some vendors halve the price for asynchronous jobs. You're already async, so the only cost is latency.

Revisit if · P1 shows batch turnaround is tolerable and margins are tight

**Live multi-vendor failover**

Running two providers in production at once, health-checking both and falling over automatically mid-render. Real appeal after two vendors have already collapsed under you.

Not now. The `VideoProvider` interface already gives you the switch; what this adds is doing it without a deploy, at the cost of health checks, per-vendor cost reconciliation, and jobs whose provider changes underneath them. Ship with both adapters written and one active.

Revisit if · a vendor outage costs you a day, or a third vendor falls through

