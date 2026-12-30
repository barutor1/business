// site.config.json is written by hand. A link without "https://", a user name with an "@" or a
// pasted meta tag means what it looks like; none of them may stop the site from building.

/** "ko-fi.com/name" -> "https://ko-fi.com/name"; empty stays empty. */
export function webAddress(value) {
  const s = String(value ?? '').trim();
  return !s || /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`;
}

/** The site's own address in the one form that is used everywhere: no slash at the end, and an
 *  international domain name the way browsers send it. Empty when it is no address at all. */
export function siteAddress(value) {
  try {
    const url = new URL(webAddress(value));
    return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  } catch { return ''; }
}

/** "@name" or "https://github.com/sponsors/name" -> "name". */
export function githubName(value) {
  return String(value ?? '').trim().replace(/^(https?:\/\/)?(www\.)?github\.com\/(sponsors\/)?/i, '').replace(/^@/, '').replace(/[/?#\s].*$/, '');
}

/** The code itself, whether the code or the whole <meta> tag was pasted. */
export function verificationCode(value) {
  const s = String(value ?? '').trim();
  return /\bcontent\s*=\s*["']([^"']*)["']/i.exec(s)?.[1] ?? s;
}
