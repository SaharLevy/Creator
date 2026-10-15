import { SHEET_PANELS, type SheetPanel } from "../media/sheetSplit.js";

/**
 * Turns a template's prompt into the exact text sent with a render.
 *
 * References are positional — Wan cites `Image 1`, `Image 2` by their order
 * in `reference_image_urls` — so the template never writes a number. It
 * writes `{{face:0}}`, `{{front:0}}`, `{{side:0}}`, `{{back:0}}` for the
 * first character's panels and the builder resolves them against the
 * reference list it is also building. `{{field:key}}` is a diegetic field
 * value. Anything left unresolved is an error, not silently blank.
 *
 * The prompt must read as an edit of Video 1 — that phrasing is what puts
 * the model in editing mode — so a template that never says "Video 1" is
 * refused here rather than paid for.
 */
export interface PromptCharacter {
  sheetKeys: string[];
}

export interface BuiltPrompt {
  prompt: string;
  /** Storage keys in the order they must be sent, i.e. `Image n` is `referenceKeys[n-1]`. */
  referenceKeys: string[];
}

const PLACEHOLDER = /\{\{(\w+):([^}]+)\}\}/g;

export function buildEditPrompt(
  promptTemplate: string,
  characters: PromptCharacter[],
  fieldValues: Record<string, string>
): BuiltPrompt {
  const referenceKeys: string[] = [];
  const imageNumber = new Map<string, number>();

  characters.forEach((character, index) => {
    if (character.sheetKeys.length !== SHEET_PANELS.length) {
      throw new Error(
        `Character ${index} has ${character.sheetKeys.length} sheet panels; expected ${SHEET_PANELS.length}.`
      );
    }
    SHEET_PANELS.forEach((panel, panelIndex) => {
      referenceKeys.push(character.sheetKeys[panelIndex] as string);
      imageNumber.set(`${panel}:${index}`, referenceKeys.length);
    });
  });

  const prompt = promptTemplate.replace(PLACEHOLDER, (whole, kind: string, arg: string) => {
    if (kind === "field") {
      const value = fieldValues[arg];
      if (value === undefined) {
        throw new Error(`Prompt needs field "${arg}" but the project has no value for it.`);
      }
      return value;
    }
    if ((SHEET_PANELS as readonly string[]).includes(kind)) {
      const n = imageNumber.get(`${kind as SheetPanel}:${arg}`);
      if (n === undefined) {
        throw new Error(
          `Prompt refers to character ${arg} (${kind}) but the project has no such character.`
        );
      }
      return `Image ${n}`;
    }
    throw new Error(`Unknown prompt placeholder ${whole}.`);
  });

  if (!/\bVideo 1\b/.test(prompt)) {
    throw new Error(
      "Prompt never mentions Video 1 — it would generate a new clip instead of editing the source."
    );
  }

  return { prompt, referenceKeys };
}
