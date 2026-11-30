import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { FakeProvider } from "./fake.js";
import { FalProvider } from "./fal.js";
import { providerNameSchema, type VideoProvider } from "./provider.js";

export type * from "./provider.js";
export {
  jobStateSchema,
  providerNameSchema,
  resultKindSchema,
  sheetQualitySchema,
} from "./provider.js";

/**
 * The one instance the rest of the app talks to. `VIDEO_PROVIDER` names the
 * adapter; `fake` needs no key and is what tests and dry runs use, and its
 * sheets come back as the image at `FAKE_SHEET_PATH` when set. Resolved
 * lazily so importing this module in a test never demands a vendor key.
 */
let instance: VideoProvider | null = null;

export function getProvider(): VideoProvider {
  if (instance === null) {
    instance = createProvider(process.env.VIDEO_PROVIDER ?? providerNameSchema.enum["fal-wan"]);
  }
  return instance;
}

/** Tests call this to install a `FakeProvider` they can script and inspect. */
export function setProvider(provider: VideoProvider | null): void {
  instance = provider;
}

function createProvider(name: string): VideoProvider {
  const parsed = providerNameSchema.safeParse(name);
  if (!parsed.success) {
    throw new Error(
      `Unknown VIDEO_PROVIDER "${name}". Known: ${providerNameSchema.options.join(", ")}.`
    );
  }
  switch (parsed.data) {
    case providerNameSchema.enum["fal-wan"]: {
      const key = process.env.VENDOR_API_KEY;
      if (!key) throw new Error("VENDOR_API_KEY is not set");
      return new FalProvider(key);
    }
    case providerNameSchema.enum.fake: {
      const fake = new FakeProvider();
      const sheet = process.env.FAKE_SHEET_PATH;
      if (sheet) fake.sheetUrl = pathToFileURL(resolve(sheet)).href;
      return fake;
    }
  }
}
