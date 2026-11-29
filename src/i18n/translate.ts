// Dictionary-free translation core, safe to bundle for the browser. The dictionaries themselves are
// imported only by ./index (server); the browser receives just the active language's dictionary.
export type TParams = Record<string, string | number | null | undefined>;
export type TFunction = (key: string, params?: TParams) => string;

export function lookup(messages: unknown, key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split('.')) {
    if (node && typeof node === 'object' && part in (node as Record<string, unknown>)) {
      node = (node as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof node === 'string' ? node : undefined;
}

/** Translator over one dictionary with an optional fallback; unknown keys return the key so gaps are visible, never blank. */
export function makeT(messages: unknown, fallback?: unknown): TFunction {
  return (key, params) => {
    let text = lookup(messages, key) ?? (fallback ? lookup(fallback, key) : undefined) ?? key;
    if (params) {
      for (const [name, value] of Object.entries(params)) {
        text = text.replaceAll(`{${name}}`, value === null || value === undefined ? '' : String(value));
      }
    }
    return text;
  };
}
