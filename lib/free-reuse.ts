/** The same inbox, however it's written: lower-case, "+tag" dropped, and for
 *  Gmail the dots too (Gmail ignores them) with googlemail.com as gmail.com.
 *  Used only to recognise a returning free-tier user (convex/freeReuse.ts). */
export function sameInbox(raw: string): string {
  const email = raw.normalize("NFKC").trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at <= 0) return email;
  let local = email.slice(0, at);
  let domain = email.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  local = local.split("+")[0];
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}
