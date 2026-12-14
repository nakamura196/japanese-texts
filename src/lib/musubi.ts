const MUSUBI_BASE = 'https://musubi.ldas.jp/?u=';

/**
 * Return a Musubi Linked Data viewer URL for an absolute RDF URL.
 */
export function musubiHref(absUrl: string): string {
  return `${MUSUBI_BASE}${encodeURIComponent(absUrl)}`;
}

/**
 * Build a Musubi viewer URL for a site-relative path using Astro.site and BASE_URL.
 */
export function musubiForPath(
  site: URL | undefined,
  baseUrl: string,
  relPath: string,
): string {
  if (!site) {
    throw new Error('Astro.site must be configured in astro.config.mjs');
  }
  const base = baseUrl.replace(/\/$/, '');
  const path = relPath.replace(/^\//, '');
  const absUrl = new URL(`${base}/${path}`, site).toString();
  return musubiHref(absUrl);
}
