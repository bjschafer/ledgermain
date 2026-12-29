/**
 * Tests never reach the network: a slow or down third party would fail them.
 * Assigned directly rather than through `vi.stubGlobal`, so this is what
 * `vi.unstubAllGlobals()` restores after a test that used `stubFetch`.
 */
globalThis.fetch = (input) => {
  const url = input instanceof Request ? input.url : String(input);
  return Promise.reject(new Error(`Unstubbed fetch to ${url}: use stubFetch (test/helpers.ts)`));
};
