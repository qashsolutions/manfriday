import { setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test, type Page } from "@playwright/test";
import { PUBLIC_FEEDS, PUBLIC_PAGES } from "./routes";

/** Noise every page emits that says nothing about our code. */
const IGNORED_CONSOLE = [
  /Download the React DevTools/i,
  /clerk.*development/i,
  /\[Fast Refresh\]/i,
  /Failed to load resource.*favicon/i,
  // Next's dev-only hot-reload socket. Never present in a production build.
  /_next\/hmr/i,
  /WebSocket connection to .*failed/i,
];

function watchConsole(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = m.text();
    if (IGNORED_CONSOLE.some((r) => r.test(text))) return;
    errors.push(text);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

test.describe("public pages", () => {
  for (const { path, name } of PUBLIC_PAGES) {
    test(`${name} renders, titles itself and logs no errors`, async ({ page }) => {
      const errors = watchConsole(page);
      const res = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(res?.status(), `${path} status`).toBeLessThan(400);

      await expect(page).toHaveTitle(/.{3,}/);
      // Something has to be the page's headline.
      await expect(page.locator("h1, h2").first()).toBeVisible();
      // The brand always gets the viewer home.
      await expect(page.getByRole("link", { name: /man friday home/i })).toBeVisible();

      await page.waitForTimeout(600);
      expect(errors, `console errors on ${path}`).toEqual([]);
    });
  }

  for (const feed of PUBLIC_FEEDS) {
    test(`${feed} is served`, async ({ request }) => {
      const res = await request.get(feed);
      expect(res.status(), feed).toBeLessThan(400);
      expect((await res.text()).length, `${feed} is empty`).toBeGreaterThan(20);
    });
  }

  test("no internal link anywhere public is broken", async ({ page, request }) => {
    const seen = new Set<string>();
    for (const { path } of PUBLIC_PAGES) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      const hrefs = await page.locator("a[href]").evaluateAll((as) =>
        as.map((a) => (a as HTMLAnchorElement).getAttribute("href") ?? ""),
      );
      for (const h of hrefs) {
        if (!h.startsWith("/") || h.startsWith("//")) continue;
        seen.add(h.split("#")[0] || "/");
      }
    }
    expect(seen.size, "found no internal links at all").toBeGreaterThan(5);

    const broken: string[] = [];
    for (const href of seen) {
      const res = await request.get(href, { maxRedirects: 5 });
      // Signed-out app routes answer 404 by design (auth.protect).
      const ok = res.status() < 400 || res.status() === 404;
      if (!ok) broken.push(`${href} → ${res.status()}`);
    }
    expect(broken, "broken internal links").toEqual([]);
  });

  test("the landing page's primary call to action accepts a URL", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const input = page.locator('input[type="url"], input[placeholder*="yourproduct" i]').first();
    await expect(input).toBeVisible();
    await input.fill("https://example.com");
    await expect(input).toHaveValue("https://example.com");
  });

  test("the theme toggle flips the document and remembers the choice", async ({ page }) => {
    await page.goto("/", { waitUntil: "load" });
    const mode = () => page.evaluate(() => document.documentElement.dataset.mode ?? "dark");
    // Dark is the absence of the attribute; light stamps data-mode="light".
    const toggle = page.getByRole("button", { name: /switch to (light|dark) mode/i });
    await expect(toggle).toBeVisible();

    const before = await mode();
    // A click before React hydrates is swallowed, so retry until one lands.
    let after = before;
    for (let attempt = 0; attempt < 5 && after === before; attempt++) {
      await toggle.click();
      await page.waitForTimeout(400);
      after = await mode();
    }
    expect(after, "toggle never changed the document mode").not.toBe(before);

    // The choice survives a reload.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect.poll(mode).toBe(after);
  });
});

test.describe("invitation flow", () => {
  test("a ticket aimed at a protected page lands on sign-up", async ({ page }) => {
    await page.goto("/onboarding?__clerk_ticket=playwright-probe", { waitUntil: "domcontentloaded" });
    expect(new URL(page.url()).pathname).toBe("/signup");
    expect(new URL(page.url()).searchParams.get("__clerk_ticket")).toBe("playwright-probe");
    await expect(page.getByText(/you.re invited/i)).toBeVisible();
  });

  test("without a ticket sign-up is open: the form, not the waitlist", async ({ page }) => {
    await page.goto("/signup", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/you.re invited/i)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await expect(page.getByText(/join the waitlist/i)).toHaveCount(0);
  });
});

test.describe("sign-up", () => {
  // The test account already exists in Clerk, so its email is "taken". Nothing
  // is created: Clerk refuses the sign-up before it starts.
  const EMAIL = process.env.E2E_TEST_EMAIL;
  test.skip(!EMAIL, "set E2E_TEST_EMAIL in .env.test.local");

  test("a taken email offers sign-in or a different email", async ({ page }) => {
    await setupClerkTestingToken({ page });
    await page.goto("/signup", { waitUntil: "load" });
    await page.getByLabel(/email address/i).fill(EMAIL!);
    await page.getByLabel(/^password/i).fill(`Mf-${crypto.randomUUID()}`);
    await page.getByRole("button", { name: /^continue$/i }).click();

    // Clerk also writes the message into a screen-reader-only live region, so
    // check the visible one under the field.
    const error = page.locator("#error-emailAddress");
    await expect(error).toHaveText("This email already has an account. Sign in with it, or use a different email.");
    await expect(error).toBeVisible();
    await expect(page.getByText(/is taken/i)).toHaveCount(0);

    const signIn = page.getByRole("link", { name: /^sign in$/i });
    await expect(signIn).toBeVisible();
    await signIn.click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("the code step shows where the code went, with a way to fix it", async ({ page }) => {
    // A "+clerk_test" address is Clerk's test address: no email is sent, and
    // stopping at the code step leaves no account behind.
    const fresh = `mf-${Date.now()}+clerk_test@example.com`;
    await setupClerkTestingToken({ page });
    await page.goto("/signup", { waitUntil: "load" });
    // First step: our panel's title only, not Clerk's own heading too.
    await expect(page.getByRole("heading", { name: "Create your account" })).toHaveCount(1);
    await page.getByLabel(/email address/i).fill(fresh);
    await page.getByLabel(/^password/i).fill(`Mf-${crypto.randomUUID()}`);
    await page.getByRole("button", { name: /^continue$/i }).click();

    await expect(page.getByRole("heading", { name: /verify your email/i })).toBeVisible();
    await expect(page.locator(".cl-identityPreviewText")).toHaveText(fresh);
    await expect(page.getByRole("button", { name: /edit email address/i })).toBeVisible();
  });

  test("a weak password is refused, a strong one is not", async ({ page }) => {
    // Clerk's strength check (user, 14 Dec 2026). "summer2026" has letters and
    // numbers and 10 characters, and is still easy to guess.
    await setupClerkTestingToken({ page });
    await page.goto("/signup", { waitUntil: "load" });
    await page.getByLabel(/email address/i).fill(`mf-${Date.now()}+clerk_test@example.com`);
    const password = page.getByLabel(/^password/i);

    await password.fill(`Mf-${crypto.randomUUID()}`);
    await expect(page.getByText(/meets all the necessary requirements/i).first()).toBeVisible();

    await password.fill("summer2026");
    await expect(page.getByText(/not strong enough/i).first()).toBeVisible();
    await page.getByRole("button", { name: /^continue$/i }).click();
    await expect(page.getByText(/not strong enough/i).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /verify your email/i })).toHaveCount(0);
  });

  test("nothing on either step is cut off at the card's edge", async ({ page }) => {
    // 14 Dec 2026: the card clipped what touched its edge, so the GitHub
    // button lost its top border and focus ring, and the code boxes their tops.
    // A control plus its 4px focus ring must fit inside every box that clips.
    const cutOff = (selector: string) =>
      page.locator(selector).evaluateAll((els) => {
        const RING = 4;
        const found: string[] = [];
        for (const el of els) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
            const cs = getComputedStyle(a);
            if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
            const b = a.getBoundingClientRect();
            if (r.top - RING < b.top || r.left - RING < b.left || r.right + RING > b.right || r.bottom + RING > b.bottom)
              found.push(`${el.className.split(" ")[0]} inside ${a.className.split(" ")[0]}`);
          }
        }
        return found;
      });

    await setupClerkTestingToken({ page });
    await page.goto("/signup", { waitUntil: "load" });
    await expect(page.locator(".cl-socialButtonsBlockButton").first()).toBeVisible();
    expect(await cutOff(".cl-cardBox button, .cl-cardBox input")).toEqual([]);

    await page.getByLabel(/email address/i).fill(`mf-${Date.now()}+clerk_test@example.com`);
    await page.getByLabel(/^password/i).fill(`Mf-${crypto.randomUUID()}`);
    await page.getByRole("button", { name: /^continue$/i }).click();
    await expect(page.locator(".cl-otpCodeFieldInput").first()).toBeVisible();
    expect(await cutOff(".cl-otpCodeFieldInput")).toEqual([]);
  });
});
