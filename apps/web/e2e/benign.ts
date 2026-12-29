/**
 * Console errors that are network noise rather than app bugs.
 *
 * Firefox logs a failed font download when a navigation cancels one still in
 * flight. 2152398850 is NS_BINDING_ABORTED, so a font that is really missing or
 * broken carries another status and still fails the test.
 */
const BENIGN =
  /favicon|net::ERR_|Failed to load resource|downloadable font: download failed.*status=2152398850\b/i;

export const benign = (text: string): boolean => BENIGN.test(text);
