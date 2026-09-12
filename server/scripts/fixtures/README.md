# Spike fixtures

Input files for `spike-fal.ts`. Everything here is gitignored except this
README — including the `out/` folder the script writes to.

## What each test needs

| Test | Files | Also needs |
| ----- | -------------------------------- | ----------------- |
| `sheet` | the photos in `CONFIG.photos` | just the fal key |
| `sheet-split` | a sheet — `SHEET_PATHS[0]` or `sheet` earlier in the list | `ffmpeg` on PATH; no key, no cost |
| `location` | `CONFIG.location.promptFile` — a text-to-image prompt, no inputs | just the fal key (~$0.04) |
| `video` | `source.mp4` + a sheet | `ffprobe` on PATH |
| `raw` | `CONFIG.photos[0]` + `source.mp4` | `ffprobe` on PATH |
| `kling` | `CONFIG.kling.elementFrontal` + `elementReferences` + `source720.mp4` | `ffprobe` on PATH |
| `wan` | `CONFIG.wan.references` + `CONFIG.wan.source` | `ffprobe` on PATH |
| `wan-ref` | `CONFIG.wan.referenceOnlyImages` (a location plate, or empty) — no source clip. The authoring call. | `ffprobe` on PATH (to measure the output) |

## Authoring a source clip

The order for a new idea, after `/produce <slug>` has written its prompts:

```
npm run spike:fal -w server -- location          # only if the story asked for a plate
npm run spike:fal -w server -- wan-ref           # the source clip, from generate.txt
npm run spike:fal -w server -- sheet,sheet-split # the customer's references
npm run spike:fal -w server -- wan               # the edit
```

Between steps, move the outputs into CONFIG: the plate into
`wan.referenceOnlyImages`, the clip into `fixtures/` and `wan.source`, the
four panels into `wan.references`.

Run from the **repo root** — that is where the workspace is defined.

```
npm run spike:fal -w server                  # prints the options
npm run spike:fal -w server -- sheet
npm run spike:fal -w server -- sheet,video
```

The test is a bare word, not `--test=sheet`: npm parses `--key=value` as one of
its own config flags even after `--`, warns "Unknown cli config", and the
script never sees it.

`sheet` is the one you can run with nothing installed.

## The files

| File | What it is |
| ------------ | ------------------------------------------------------------- |
| `photo1.jpg` | One real photo of one person. Face front-on, clearly visible. |
| `source.mp4` | A short source clip, the kind a template is authored from. |

Add `photo2.jpg`, `photo3.jpg` and so on if you want to feed several photos
into one sheet, then list them in `CONFIG.photos`. gpt-image-2.5 takes up to 16.

## Wan references

Wan reads separate images better than one grid, so the Wan sheet
(`prompts/sheet-wan.txt`) is four panels in a row — face, front, left side,
back — and `sheet-split` cuts it into four PNGs in `out/`:

```
npm run spike:fal -w server -- sheet,sheet-split
```

List the four files in `CONFIG.wan.references` in that order; the prompt
preamble cites them as Image 1..4. Once a set works, keep using the exact
same files — a regenerated "same" sheet is a slightly different person.

`source.mp4` must be **1.8–30.2 seconds**, MP4 or MOV, H.264 or H.265, under
200 MB. Outside that window Seedance returns a 422. Preflight checks it and
prints the trim command. Keep it short — the video tests are paid and cost
scales with duration and resolution.

## Prompts

Prompts are not in this folder — they live in `../prompts/` as plain `.txt`
files, one per variant, named in the script's CONFIG block. See the README
there.

## Reusing a sheet

The video test does not chain off a previous run. To iterate on video prompts
without buying a new sheet each time, set `SHEET_PATH` at the top of
`spike-fal.ts` to one of the files in `out/`:

```ts
const SHEET_PATH = "out/20260905-101500-sheet.png";
```

With it set, the image call is skipped entirely. With it empty, `sheet` has to
appear in `--test` before `video`.

## out/

Every run writes `<timestamp>-<test>.<ext>` plus a matching `.json` sidecar
recording the exact prompt, parameters, input paths, request id, billable units
and the raw vendor response. Nothing is ever overwritten, so prompt variants
stay comparable — and a refusal's sidecar is the most useful artifact the `raw`
test produces.
