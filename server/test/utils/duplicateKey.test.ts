import { isDuplicateKeyError } from "../../src/utils/duplicateKey.js";

describe("isDuplicateKeyError", () => {
  it("matches a duplicate on the named field", () => {
    expect(isDuplicateKeyError({ code: 11000, keyPattern: { shareSlug: 1 } }, "shareSlug")).toBe(
      true
    );
  });

  it("ignores a duplicate on a different field", () => {
    expect(isDuplicateKeyError({ code: 11000, keyPattern: { email: 1 } }, "shareSlug")).toBe(false);
  });

  it("ignores other errors", () => {
    expect(isDuplicateKeyError(new Error("boom"), "shareSlug")).toBe(false);
    expect(isDuplicateKeyError(null, "shareSlug")).toBe(false);
  });
});
