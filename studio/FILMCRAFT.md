# FILMCRAFT

The rules every idea, story and prompt in `studio/` is held to. The
`storyteller` and `wan-prompter` agents read this before they write anything;
`/idea` reads it before it brainstorms. If a rule here and a rule in a prompt
disagree, this file wins — fix the prompt.

## What we are making

A **template** is one source clip, authored once, in which exactly one thing
is variable: the people. A customer's render is an *edit* of that clip with
their character sheet swapped in. Everything else — the room, the camera, the
timing, the joke — is identical for every customer. That is the product.

So a good idea is a scene **worth paying to be in**. The customer is the star;
the scene makes them look funny, heroic, glamorous or absurd. The scene has to
work with *any* face in it, which means the comedy or the spectacle lives in
the situation and the performance, never in who the person is.

## Format (fixed)

- One scene, one to three shots. A cut is allowed between beats — each shot
  is its own beat with its own camera — but no montage and no second
  location. Everything happens in one place in real time.
- 9:16 portrait. 10–15 seconds, whole seconds only — the API takes an integer.
- The model generates the sound: ambient, effects, and up to **two short
  spoken lines** (five words or fewer each). Licensed music and on-screen
  names are still added later by FFmpeg. Never ask the model for text,
  captions, titles, subtitles or logos.
- 720p at authoring; 1080p is a rerender, not a redesign.

## Dramaturgy — the six things a clip must have

1. **Hook in the first 1.5 seconds.** Something is already wrong, already
   moving, or already absurd in frame one. Nobody waits for a setup.
2. **One premise.** State it in a sentence. If it needs "and also", cut the
   "also".
3. **Escalation.** The premise gets worse, bigger or faster at least twice.
4. **A turn in the last two seconds.** A reversal, a payoff, a look to camera.
   The clip ends on the turn, not after it.
5. **Physical comedy or physical spectacle first.** Bodies, props and the
   environment carry the joke; it must still land with the sound off. Lines
   are a garnish: at most two, five words or fewer each, written in quotes
   inside the beat they belong to, with the mouth moving on the words.
6. **The customer wins.** They can be embarrassed, but they end up charming.
   Nobody pays to look pathetic.

Sources for the gate idea: `smixs/visual-skills` (dramaturgy gates, CC BY
4.0), `aicontentskills/ai-video-storyboard-skill` (MIT).

## Characters

- **Exactly one replaceable character** until the pair/swap test says
  otherwise. Extras are fine if they are not people (animals, mannequins,
  robots) or if they are people whose faces never read (backs, distance,
  helmets).
- Every character gets: a **slot** (`character 1`), a **role**, a
  **position** in frame (LEFT / RIGHT / CENTER, foreground / background), a
  **wardrobe** stated in full (top, bottom, shoes, headwear, anything
  carried), and any **props** with the hand that holds them.
- Wardrobe is authored into the footage and inherited by every render. Make
  it distinctive and describable — "orange hi-vis vest over a grey hoodie"
  survives a swap; "casual clothes" does not.
- Props never change hands unless the story says so, and then say when.

## Location

Every story names its location in prose. Some locations also need a
**location plate** — a still image, generated from text, that the authoring
call takes as a reference so the place is the one you chose and not one the
model imagined. Ask for one when the place is *specific*: a particular
house dressed for Christmas, a shop with a look, a room whose layout the
beats depend on. Do not ask for one when prose does the job ("a snowy
street at night").

A plate is described like a set, not a shot: what is built, what it is made
of, where the light comes from, time of day, weather, season, dressing and
props. It contains **no people** — the placeholder character comes from
`generate.txt`, and a person in the plate fights that. Portrait, 9:16-ish,
the whole playable space visible.

The plate is cited only in `generate.txt` (as `Image 1`) and scoped as a
**place, not a shot**: "Image 1 is the location — its architecture,
dressing and light. Do not copy its framing or viewpoint; the camera moves
through this space, not around this picture. It contains no person." At
least one beat puts the camera somewhere the plate could not have been
taken from, so the clip is a scene in the room and not the still animated.
The plate is never sent with `edit.txt` — by then the place is in Video 1.

## Camera

Name the shot and the move, in this vocabulary and no other:

- Shot size: wide · medium · medium close-up · close-up
- Height: eye level · low angle · high angle
- Move: static · handheld · slow push in · slow pull back · tracking (follow)
  · pan left/right · tilt up/down
- Lens feel: shallow depth of field · deep focus
- Always: a physical, human-operated camera present in the space. Never
  GoPro, security-camera, drone or screen-recording perspectives.

One camera, one move at a time. A move that changes mid-clip is written as
its own beat. **The camera is alive:** at least two different moves across
the clip, and handheld or tracking is the default — "static" is a choice
you justify, not a habit. A cut between beats is allowed (up to three shots
in total); write the new shot's size, height and move in that beat, and
keep the geography obvious so the viewer never wonders where they are.

## Realism

Photoreal live action. Real skin with pores, real fabric, real weight and
momentum, real contact between feet and floor, believable shadows. Physics
sells the comedy — a boot that sticks in honey has to visibly resist. Say
what "no" looks like too: no cartoon, CGI, plastic skin, floating feet,
extra fingers, duplicated props.

## Beats

Write timing as beats with timestamps that sum to the duration:

```
0:00–0:02 — HOOK — <what is in frame, what the character does, the camera>
0:02–0:06 — ESCALATION — …
0:06–0:10 — TURN — …
```

Three to five beats. Under twenty words of action per beat. The camera is
named in every beat, even when it is "static, unchanged".

**Effects are caused, not scheduled.** A puff, splash, flash or crash is
written in the same sentence as the action that triggers it, trigger first:
"his fingers snap and the ash erupts from the firebox" — never as its own
sentence, never with its own timestamp. One effect per beat at most, and
the action that triggers it gets at least two seconds of its own.

**Lines** go inside the beat, in double quotes, after the action that
prompts them: `… freezes, and says "Oops."` The mouth moves on the words.

## What a prompt is allowed to say — Wan 3.0 on fal

- References are cited positionally: `Image 1`, `Video 1`. No `@`.
- Up to 10 reference images, 5 reference videos totalling ≤15s, ≥16 fps.
- No negative-prompt field. Exclusions are plain sentences in the body.
- The vendor rewrites the prompt before generation (`actual_prompt` comes
  back in the response). Put the important instruction first and repeat it
  once at the end — a rewrite keeps what it sees twice.
- Duration is an integer field, not prose. Aspect ratio is a field. Do not
  write "13 seconds · 9:16 · 720p" in the prompt.
- Audio is a field (`CONFIG.wan.audio: true`). Lines are written in the
  prompt in double quotes, inside the beat, as `he says "Oops."`; the prompt
  says the mouth moves on the words and names what else is heard (the
  ambient, the effects). Nothing about music.

### Two prompts per idea, three when the location needs a plate

**`location.txt`** (only when the story says a plate is needed) is a
text-to-image prompt for gpt-image-2.5: the set description from the
Location section, no people, portrait. The spike's `location` test turns it
into a PNG.

**`generate.txt`** authors the source clip. It describes the whole scene —
character, wardrobe, location, props, camera, beats, realism, exclusions —
because nothing exists yet. The character here is a *placeholder person*,
described just enough to be filmed (build, hair, wardrobe) and never as a
real or named individual. If there is a plate, the prompt opens by scoping
it as `Image 1` (see Location) and the LOCATION section says "as in
Image 1" rather than re-describing the set.

**`edit.txt`** is what a customer's render sends. It must:

1. Open with the Wan preamble, verbatim from `server/scripts/prompts/README.md`
   ("Image 1 is the man's face. Image 2, Image 3 and Image 4 …"). Gendered
   words in the preamble are substituted per character at run time — write
   `the man` / `the woman` per the story's character.
2. Say `Edit Video 1.` and name the one change: *character 1 is replaced by
   the person in Image 1–4*.
3. State what the replaced character **inherits from Video 1**: wardrobe,
   props, position, and the performance beat by beat — the catch-all cannot
   reach inside the thing being changed.
4. Say what stays: "Everything else — the room, the camera, the timing, the
   other characters — is exactly as in Video 1. Change nothing else."
5. Repeat the beats with timestamps as they are in the footage, phrased as
   "as in Video 1", so a regenerating model has a timing anchor.
6. Close with exclusions as plain sentences and one last "Change nothing
   else in Video 1."

Do **not** describe the reference images' contents beyond the preamble. Do
**not** inventory the scene beyond what the replaced character touches.
See `server/scripts/prompts/README.md` → "How to word one" for the reasoning.

## The gate

`wan-prompter` refuses to write files until every line below is true. It
returns this list, ticked, with its output.

- [ ] Exactly one replaceable character; every character has slot, role,
      position, full wardrobe, props with hand
- [ ] Duration is a whole number 10–15 and the beats sum to it
- [ ] 3–5 beats, camera named in each, one move per beat, at least two
      different moves across the clip, at most three shots
- [ ] Hook ≤ 1.5s, escalation ×2, turn in the last 2s
- [ ] Every effect is in the same sentence as its trigger, trigger first;
      one effect per beat; the triggering action has ≥ 2s
- [ ] The joke lands with the sound off; at most two lines, ≤ 5 words each,
      in quotes inside a beat; no on-screen text requested
- [ ] `edit.txt` opens with the preamble, says `Edit Video 1.`, states what
      character 1 inherits, ends with "Change nothing else in Video 1."
- [ ] Citations are `Image N` / `Video 1`, never `@`
- [ ] No reference image described; no scene inventory beyond the character
- [ ] No "13 seconds · 9:16 · 720p" style header — those are API fields
- [ ] If the story asks for a location plate: `location.txt` exists, has no
      people in it, `generate.txt` scopes it as `Image 1` as a place not a
      shot, at least one beat is off the plate's axis; `edit.txt` does not
      mention it
