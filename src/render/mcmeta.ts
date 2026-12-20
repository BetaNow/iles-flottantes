/**
 * Access to the game data that misode/mcmeta publishes for each version. Textures and models belong to Mojang,
 * so this project stores none of them: the page reads them when it needs them.
 */
const VERSION = '1.21.11';
const HOSTS = [
  (branch: string) => `https://cdn.jsdelivr.net/gh/misode/mcmeta@${VERSION}-${branch}`,
  (branch: string) => `https://raw.githubusercontent.com/misode/mcmeta/${VERSION}-${branch}`,
];
/** The first host is cached for a year, so it gets a short lead; the second steps in when it is slow or down. */
const HEAD_START_MS = 700;
const GIVE_UP_MS = 12_000;

/** Runs `read` against whichever host answers first. */
export async function fromMirror<T>(
  branch: 'atlas' | 'summary' | 'assets', read: (get: (file: string) => Promise<Response>) => Promise<T>,
): Promise<T> {
  const settled = new AbortController();
  const signal = AbortSignal.any([settled.signal, AbortSignal.timeout(GIVE_UP_MS)]);
  try {
    return await Promise.any(HOSTS.map(async (host, rank) => {
      if (rank > 0) await new Promise((resolve) => setTimeout(resolve, rank * HEAD_START_MS));
      return read(async (file) => {
        const response = await fetch(`${host(branch)}/${file}`, { signal });
        if (!response.ok) throw new Error(`${response.status} for ${file}`);
        return response;
      });
    }));
  } finally {
    // Whoever lost the race stops downloading, or never starts.
    settled.abort();
  }
}
