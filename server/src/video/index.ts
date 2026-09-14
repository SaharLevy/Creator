import { FakeProvider } from "./fake.js";
import { FalProvider } from "./fal.js";
import type { VideoProvider } from "./provider.js";

export type * from "./provider.js";

/**
 * The one instance the rest of the app talks to. `VIDEO_PROVIDER` names the
 * adapter; `fake` needs no key and is what tests and dry runs use. Resolved
 * lazily so importing this module in a test never demands a vendor key.
 */
let instance: VideoProvider | null = null;

export function getProvider(): VideoProvider {
  if (instance === null) instance = createProvider(process.env.VIDEO_PROVIDER ?? "fal-wan");
  return instance;
}

/** Tests call this to install a `FakeProvider` they can script and inspect. */
export function setProvider(provider: VideoProvider | null): void {
  instance = provider;
}

function createProvider(name: string): VideoProvider {
  switch (name) {
    case "fal-wan": {
      const key = process.env.VENDOR_API_KEY;
      if (!key) throw new Error("VENDOR_API_KEY is not set");
      return new FalProvider(key);
    }
    case "fake":
      return new FakeProvider();
    default:
      throw new Error(`Unknown VIDEO_PROVIDER "${name}". Known: fal-wan, fake.`);
  }
}
