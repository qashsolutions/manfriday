/** Is a product URL safe for the render worker to fetch and screenshot?
 *  The worker runs inside Railway's network, and the screenshots come back to
 *  the user as video b-roll, so a URL aimed at a loopback, private, link-local
 *  or cloud-metadata address would show the user what's on our side of the
 *  wall. Pure: checks the host as written (WHATWG URL already turns decimal,
 *  hex and octal IPv4 forms into dotted quads). A name that only RESOLVES to
 *  such an address is the worker's to refuse (worker/pipeline/scrape.py). */

const BLOCKED_NAMES = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa)$/i;

function ipv4Private(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 || // this-network, private, loopback, multicast/reserved
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) // benchmarking
  );
}

function ipv6Private(host: string): boolean {
  if (!host.startsWith("[")) return false;
  const h = host.slice(1, -1).toLowerCase();
  if (h === "::" || h === "::1") return true;
  if (/^f[cd]/.test(h) || /^fe[89ab]/.test(h)) return true; // unique-local, link-local
  const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Private(mapped[1]);
  if (/^::ffff:/.test(h)) return true; // mapped, hex form: refuse rather than decode
  return false;
}

/** Why this URL can't be used, or null when it's a public web address. */
export function publicUrlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "That doesn't look like a URL — try yourproduct.com";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "That doesn't look like a URL — try yourproduct.com";
  if (u.username || u.password) return "Leave the username and password out of the address.";
  const host = u.hostname;
  if (!host || !host.includes(".") || host.endsWith(".")) return "That doesn't look like a public website — try yourproduct.com";
  if (BLOCKED_NAMES.test(host) || ipv4Private(host) || ipv6Private(host)) {
    return "That address isn't on the public internet — use your product's public website.";
  }
  if (u.port && !["80", "443", "8080", "8443"].includes(u.port)) return "Use your product's normal web address, without an unusual port.";
  return null;
}
