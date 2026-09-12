# studio

The authoring side of the product. Nothing here is served; it is where
templates are invented before they are filmed.

```
studio/
  FILMCRAFT.md          the rules — read by every agent and skill below
  ideas/<slug>/
    idea.md             /idea writes this; frontmatter carries the status
    story.md            storyteller agent
    location.txt        wan-prompter agent — a still of the place, only when the story asks for one
    generate.txt        wan-prompter agent — authors the source clip
    edit.txt            wan-prompter agent — a customer's edit of Video 1
```

| command | does |
| ------------------------ | ----------------------------------------------------------- |
| `/idea <seed>` | pitches 3–5 concepts, saves the one you pick |
| `/idea list` | the board, by status |
| `/idea publish` | a read-only artifact of the board, for people without the repo |
| `/produce <slug>` | storyteller → wan-prompter, prints the gate and the CONFIG.wan values |

`status` moves `idea → story → prompts → sourced → rendered`. The first
three are set by the tools; `sourced` means the clip from `generate.txt` is
in `server/scripts/fixtures/`, `rendered` means an `edit.txt` run produced
something worth keeping. Set those two by hand.

Prompts stay beside their idea. The spike reads them with a root-relative
path: `editPromptFile: "studio/ideas/<slug>/edit.txt"`.

Everything in here is tracked. The prompt that produced a render is part of
the render.
