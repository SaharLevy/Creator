/**
 * ESM Jest. Source imports carry the `.js` extension (NodeNext) while the
 * files on disk are `.ts`, so the mapper strips it and swc transpiles the
 * `.ts` it finds. Run through `node --experimental-vm-modules` — see the
 * `test` script — because Jest's ESM support still sits behind that flag.
 */
export default {
  testEnvironment: "node",
  roots: ["<rootDir>/test"],
  testMatch: ["**/*.test.ts"],
  extensionsToTreatAsEsm: [".ts"],
  moduleNameMapper: {
    "^(\\.{1,2}/.*)\\.js$": "$1",
  },
  transform: {
    "^.+\\.ts$": [
      "@swc/jest",
      {
        jsc: { parser: { syntax: "typescript" }, target: "es2022" },
        module: { type: "es6" },
      },
    ],
  },
};
