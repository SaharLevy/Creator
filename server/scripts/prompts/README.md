# Prompts

Plain text, one file per prompt. No quoting, no JSON escaping, newlines
wherever you want them — the whole file is sent as written, minus trailing
whitespace. There is no comment syntax, so every line goes to the model.

| File | Used by |
| ----------------- | -------------------------------------------- |
| `sheet.txt` | the `sheet` test |
| `sheetV2.txt` | the `sheet` test — standardised outfit, panels on a top row |
| `edit-cockpit.txt` | the `video` and `raw` tests — written against `source.mp4` |
| `edit-target.txt` | the `video` test on a TWO-person clip, one reference |
| `edit-pair.txt` | the `pair` and `swap` tests — two people, two references |

## How to word one

Settled while writing `edit-cockpit.txt`, and it applies to every prompt here
and to every real `promptTemplate` later.

**Do not describe the reference image.** "Replace the man with the man from
`@Image1`" already tells the model what `@Image1` is for. Describing its
contents costs tokens, has to be rewritten for every new reference, and does
not scale the moment a template carries wardrobe and prop references too.

**Do not inventory the scene.** "Change nothing else in `@Video1`" covers the
background, the props, the other characters, the camera and the lighting in
five words.

**Do specify anything attached to the character being replaced.** This is the
exception, and it is the one that matters: "change nothing else" cannot reach
inside the thing you are changing. When a character is swapped out, the model
must decide what the new person *wears* and what their face is *doing* in
every frame — and neither is answered by a catch-all, because the person is
the thing that changed. Wardrobe and performance therefore get stated
explicitly, inherited from the footage.

So: what comes from the reference, what the replaced character inherits from
the footage, then one catch-all. Three things, not a scene description.

If the sheet's white background, its panel labels or its black t-shirt ever
bleed into a render, that is a property of the **sheet format**, not of any
one template — the fix belongs in a preamble shared by every prompt, tested
once, never re-authored per template.

Point `spike-fal.ts` at a different file with `sheetPromptFile` /
`editPromptFile` in its CONFIG block.

## The two-person prompts

`edit-target.txt` and `edit-pair.txt` answer different questions and are meant
to be run in that order.

`edit-target.txt` sends one reference at a two-person clip and asks the model
to change one person and leave the other alone. It isolates whether the model
can **address** a subset of the frame at all. If it repaints both faces, or the
wrong one, nothing about two-reference mapping is worth testing yet.

`edit-pair.txt` sends two. Run it as `pair`, then run `swap` — the identical
call with the reference array reversed. If the two outputs are the same, the
model matched the people by appearance and never read the position, and
per-person targeting does not work.

Use two people of the **same gender**, similar age and build. With a man and a
woman the model maps them correctly on appearance alone and the test passes
without proving anything.

`edit-pair.txt` is also the prototype of a real `template.pipeline[].promptTemplate`.
Locators like "the person on the LEFT" are prose written against the actual
footage, by whoever authored it — not generated from a schema. In the real
thing the only substitution is the `@ImageN` numbering, because a character may
contribute more than one sheet image and the indices shift.

## Variants

One file per variant. To try a composite grid without losing what you have:

```
cp sheet.txt sheet-grid.txt
```

edit it, then set `sheetPromptFile: "sheet-grid.txt"` and run. Each output's
JSON sidecar records both the filename and the exact text sent, so a folder of
results stays attributable to the prompt that produced it.

These files are tracked in git — the prompt that produced a result is part of
the result. The images themselves are not.

## edit.txt has a hard constraint

It must stay phrased as an **edit of `@Video1`**. Worded as a generation, the
same endpoint quietly builds a new clip around the references instead of
editing the footage — same HTTP 200, wrong output, and nothing in the response
says so.

`@Image1` and `@Video1` are numbered per array, so `@Video1` is always the
first reference video no matter how many images are attached.
