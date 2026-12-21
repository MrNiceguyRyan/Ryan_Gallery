/** JSON embedded in a script is parsed by HTML before it is parsed as JSON.
 * Escape "<" so a CMS caption containing </script> cannot end the data block.
 * JSON.parse restores the original text; the visible page stays unchanged. */
export function serializeJsonLd(value: Record<string, unknown>): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
