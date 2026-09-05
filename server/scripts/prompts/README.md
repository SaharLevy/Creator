# Prompts

Plain text, one file per prompt. No quoting, no JSON escaping, newlines
wherever you want them — the whole file is sent as written, minus trailing
whitespace. There is no comment syntax, so every line goes to the model.

| File | Used by |
| ----------- | ---------------------------- |
| `sheet.txt` | the `sheet` test |
| `edit.txt` | the `video` and `raw` tests |

Point `spike-fal.ts` at a different file with `sheetPromptFile` /
`editPromptFile` in its CONFIG block.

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
