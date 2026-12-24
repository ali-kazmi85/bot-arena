/** Keeps the texts that were used last, up to so many characters together, keys included. */
export function createTextCache(limit: number) {
  const texts = new Map<string, string>();
  let size = 0;
  const remove = (key: string) => {
    size -= key.length + (texts.get(key)?.length ?? -key.length);
    texts.delete(key);
  };
  return {
    get: (key: string): string | undefined => {
      const text = texts.get(key);
      if (text === undefined) return undefined;
      // A Map keeps the order in which its keys were added, so this one goes to the end.
      texts.delete(key);
      texts.set(key, text);
      return text;
    },
    set: (key: string, text: string): void => {
      remove(key);
      texts.set(key, text);
      size += key.length + text.length;
      for (const oldest of texts.keys()) {
        if (size <= limit) break;
        remove(oldest);
      }
    },
  };
}
