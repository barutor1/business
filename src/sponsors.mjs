// Is a GitHub Sponsors page open to the public? GitHub opens it once it has approved the sign-up.
// Until then its address shows the ordinary profile page, where nobody can sponsor anything. Every
// build looks, so the support box appears by itself as soon as there is a page to lead to.

/** What one answer for github.com/sponsors/NAME says: open (true), not open (false), or neither
 *  (null): an error, a sign-in page, a design that this code does not know. */
export function readAnswer(name, { status, url, html }) {
  if (status === 404 || status === 410) return false; // no such account
  if (status !== 200) return null;
  const me = name.toLowerCase(), at = new URL(url).pathname.toLowerCase().replace(/\/+$/, '');
  if (at === `/${me}`) return false; // sent on to the profile page
  if (at !== `/sponsors/${me}`) return null;
  const title = (/<title[^>]*>([^<]*)/i.exec(html)?.[1] ?? '').trim().toLowerCase();
  if (title.startsWith(me) && !/[a-z0-9-]/.test(title.charAt(me.length))) return false; // the profile page under this address
  return title.includes('sponsor') || null;
}

/** Looks the page up; `before` tells whether it was open the last time. An open page counts as
 *  closed only when every answer says so, and null means that nothing certain was found out. */
export async function sponsorsPageOpen(name, before, { get = fetch, tries = 3, pause = 5000 } = {}) {
  const answers = [];
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((resolve) => { setTimeout(resolve, pause); });
    let open = null;
    try {
      const res = await get(`https://github.com/sponsors/${encodeURIComponent(name)}`, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(20000) });
      open = readAnswer(name, { status: res.status, url: res.url, html: await res.text() });
    } catch { /* no connection, or no answer in time */ }
    if (open || (open === false && !before)) return open;
    answers.push(open);
  }
  return answers.every((a) => a === false) ? false : null;
}
