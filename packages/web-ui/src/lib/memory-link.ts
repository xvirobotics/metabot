/** Build a shareable browser URL for a logical MetaMemory document path. */
export function memoryDocumentUrl(path: string, origin = window.location.origin): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const encodedPath = normalized
    .split('/')
    .map((segment) => encodeURIComponent(segment).replace(/%40/g, '@'))
    .join('/');
  return new URL(`/memory${encodedPath}`, origin).href;
}

/**
 * React Router decodes a wildcard once, while the OAuth/Caddy chain can add
 * another percent-encoding layer. Decode each segment to a stable value so a
 * full address-bar link resolves to the stored logical path.
 */
export function decodeMemoryRouteSplat(splat: string): string {
  return splat
    .split('/')
    .map((segment) => {
      let current = segment;
      for (let i = 0; i < 5; i++) {
        let next: string;
        try {
          next = decodeURIComponent(current);
        } catch {
          return current;
        }
        if (next === current) return current;
        current = next;
      }
      return current;
    })
    .join('/');
}
