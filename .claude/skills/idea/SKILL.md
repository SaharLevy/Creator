---
name: idea
description: Brainstorm and save video template ideas. /idea <seed> pitches 3–5 concepts that fit FILMCRAFT and the product (one replaceable character in a scene worth paying to be in), the user picks one, and it is saved to studio/ideas/<slug>/idea.md. /idea list prints the board by status. /idea publish renders the board to a read-only artifact for sharing.
---

# idea

Arguments: `$ARGUMENTS`

Three modes, chosen by the first word of the arguments.

## `list`

Glob `studio/ideas/*/idea.md`, read each file's frontmatter, and print one
table sorted by status then title:

| slug | title | status | characters | duration |

Statuses in order: `idea` → `story` → `prompts` → `sourced` → `rendered`.
Nothing else; no commentary unless a file is malformed.

## `publish`

Read every `studio/ideas/*/idea.md` (and `story.md` where it exists), then
load the `artifact-design` skill and publish a single read-only board:
title "Studio Ideas", one card per idea (title, status chip, logline or
premise, character count, duration), grouped by status, phone-width
friendly. No editing controls — the repo is the source of truth; this is
the view for people who cannot open the repo. Redeploy to the same file
path on later runs so the link stays stable. Favicon 🎬.

## Anything else — brainstorm

The arguments are a seed: a setting, a prop, a mood, a half-joke, or
nothing at all.

1. Read `studio/FILMCRAFT.md`. The product model and the dramaturgy section
   are the brief; the format is fixed.
2. Skim `studio/ideas/*/idea.md` titles so you do not pitch something that
   already exists.
3. Pitch **3–5 concepts**, each in exactly this shape and nothing more:

   ```
   N. <Title>
      Premise: <one sentence — the situation and the turn>
      Why it shares: <one sentence>
      Character 1: <role>, <the one wardrobe detail that defines them>
      Location: <the place in a phrase> — plate: yes | no
      Extras: none | <non-face extras>
      Hook: <what is already happening in frame one>
   ```

   "Plate" means a generated location image the authoring call will use as
   a reference (FILMCRAFT → Location). Say yes when the place has to be
   *specific* — a particular house at Christmas, a shop with a look. If the
   user's seed names a place or asks for a location image, it is yes.

   Every pitch must survive the FILMCRAFT gate on its face: one replaceable
   character, physical not verbal, fits 10–15s in one take, the customer
   ends up charming. Do not pad the list — three strong beats five weak.

4. Ask which one to save (or which two to combine, or to pitch again with a
   different seed). Use AskUserQuestion with the titles as options.
5. Write `studio/ideas/<slug>/idea.md`, slug = lowercase-hyphenated title,
   no articles:

   ```markdown
   ---
   title: <Title>
   slug: <slug>
   status: idea
   format: 9:16 · one take
   duration: <integer 10–15, your best guess>
   characters: 1
   seed: <the arguments, verbatim>
   created: <YYYY-MM-DD>
   ---

   **Premise:** …
   **Why it shares:** …
   **Character 1:** …
   **Location:** … — plate: yes | no
   **Extras:** …
   **Hook:** …

   ## Notes

   <anything the user said while choosing, verbatim>
   ```

6. End with one line: the path written, and that `/produce <slug>` is the
   next step. Do not run it.
