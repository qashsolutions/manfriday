import { expect, test, type Page } from "@playwright/test";
import { HERO_PICK, REAL_PICKS } from "../../components/marketing/pickPairs";
import { FOUNDING, FOUNDING_TIERS, FREE, TIERS } from "../../lib/site";
import { TERMS, money, termView } from "../../lib/pricing";

/* The home page (Home v3, rewritten 11 Dec 2026). Public, no sign-in, safe to
   run against the live site: it never submits anything but the URL box, which
   only moves to /signup.

   Positive: every section is there, the real picks link to the real posts,
   the numbers match lib/site, the video and its controls work.
   Negative and destructive: hostile input in the URL box, a hostile ?url= on
   sign-up, widths from 320 to 2560, no JavaScript, no backend, keyboard only. */

const HEADINGS = [
  "You build. Friday posts.",
  "You ship. Nobody hears about it.",
  "It starts with a video that worked.",
  "See which video sent people to you.",
  "Talk to buyers in their own language.",
  "Your accounts. Your call.",
  "Start free. Pay when it works.",
  "Before you start.",
  "See your first videos today.",
];

/** Lines that were once on the page and are not true of the product. */
const RETIRED_CLAIMS = [
  /every morning/i,
  /\bWATCHED\b/,
  /drafted \d+ more/i,
  /retires what/i,
  /makes more of what/i,
  /unused part comes back/i,
  /Founding 200/i,
  /millions of views/i,
  /View counts are from November/i, // they were captured in September (TikTok) and December (YouTube)
  /\[[A-Z][A-Z _-]{3,}\]/, // a bracketed placeholder
];

function failOnDialog(page: Page) {
  const dialogs: string[] = [];
  page.on("dialog", async (d) => {
    dialogs.push(d.message());
    await d.dismiss();
  });
  return dialogs;
}

const urlBox = (page: Page) => page.getByRole("textbox", { name: "Your product's URL" }).first();
// The fine-print line under the box (it also carries the refusal). Not "the last
// paragraph": the "No website yet?" link sits below it.
const fine = (page: Page) => page.locator("form").first().locator("p.mono");

test.describe("home page · what it says", () => {
  test("every section is there, in order", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const texts = (await page.locator("main h1, main h2").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
    const found = HEADINGS.map((h) => texts.indexOf(h));
    expect(found, `headings on the page: ${texts.join(" | ")}`).not.toContain(-1);
    expect([...found].sort((a, b) => a - b), "sections out of order").toEqual(found);
  });

  test("no line the product can't keep is on the page", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const text = await page.locator("body").innerText();
    for (const claim of RETIRED_CLAIMS) expect(text, String(claim)).not.toMatch(claim);
  });

  test("the real picks link to the real posts they were modeled on", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    for (const { ref, pick } of [HERO_PICK, ...REAL_PICKS]) {
      const link = page.locator(`a[href="${ref.url}"]`).first();
      await expect(link, ref.url).toHaveCount(1);
      await expect(link).toHaveAttribute("target", "_blank");
      const rel = (await link.getAttribute("rel")) ?? "";
      expect(rel, `${ref.url} rel`).toContain("noopener");
      expect(rel, `${ref.url} rel`).toContain("noreferrer");
      await expect(link).toContainText(`${ref.handle} on ${ref.platform}`);
      // Links go to the post itself, on the platform the card names, and nowhere else.
      const host = new URL(ref.url).hostname;
      expect(host, ref.url).toBe(ref.platform === "YouTube" ? "www.youtube.com" : "www.tiktok.com");
      if (ref.platform === "YouTube") expect(new URL(ref.url).pathname, "a Short, not a channel").toMatch(/^\/shorts\/[\w-]{11}$/);
      // The hook of the post and of Friday's pick are both shown, word for word.
      await expect(page.getByText(`“${ref.hook}”`).first()).toBeAttached();
      if (pick !== HERO_PICK.pick) await expect(page.getByText(`“${pick.hook}”`).first()).toBeAttached();
    }
    // Both platforms are there, and the section's claims fit every card.
    expect(REAL_PICKS.some((p) => p.ref.platform === "YouTube"), "a YouTube pair").toBe(true);
    expect(REAL_PICKS.some((p) => p.ref.platform === "TikTok"), "a TikTok pair").toBe(true);
    await expect(page.locator("#how-friday-picks")).not.toContainText("millions of views");
    // No one else's video is embedded: no iframes, and the only video is ours.
    await expect(page.locator("iframe")).toHaveCount(0);
    const sources = await page.locator("video").evaluateAll((vs) => vs.map((v) => (v as HTMLVideoElement).getAttribute("src")));
    expect(sources).toEqual(["/home/friday-pick.mp4"]);
  });

  test("made-up numbers are marked as an example and add up", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const post = page.getByRole("article", { name: "Example post" });
    await expect(post.getByText("EXAMPLE", { exact: true })).toBeVisible();
    await expect(post).toContainText("12.4K");
    const week = page.getByRole("article", { name: "Example week" });
    const counts = (await week.locator("ol li").allInnerTexts()).map((t) => Number(t.match(/(\d+)\s*$/)?.[1]));
    expect(counts.every(Number.isFinite), `bar counts ${counts}`).toBe(true);
    const total = counts.reduce((a, b) => a + b, 0);
    await expect(week).toContainText(`${total} TOTAL`);
    // The language cards show the same made-up product: also marked.
    await expect(page.getByText(/EXAMPLE · ONE IDEA, THREE LANGUAGES/)).toBeVisible();
  });
});

test.describe("home page · the hero video", () => {
  test("is our file, served to a player, with a poster", async ({ page, request }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const video = page.locator("video");
    await expect(video).toHaveAttribute("poster", "/home/friday-pick.jpg");
    await expect(video).toHaveJSProperty("muted", true);
    const full = await request.get("/home/friday-pick.mp4");
    expect(full.status()).toBe(200);
    expect(full.headers()["content-type"]).toContain("video/mp4");
    // Players seek with range requests; a server that ignores them breaks scrubbing on iOS.
    const part = await request.get("/home/friday-pick.mp4", { headers: { Range: "bytes=0-1023" } });
    expect(part.status()).toBe(206);
    expect((await request.get("/home/friday-pick.jpg")).status()).toBe(200);
  });

  test("plays muted, pauses, and turns the sound on and off", async ({ page }) => {
    await page.goto("/", { waitUntil: "load" });
    const video = page.locator("video");
    // On a phone it sits below the first screen and starts once it's in view.
    await video.scrollIntoViewIfNeeded();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);

    await page.getByRole("button", { name: "Pause the video" }).click();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    await expect(page.getByRole("button", { name: "Play the video" })).toBeVisible();

    const sound = page.getByRole("button", { name: "Turn the sound on" });
    await expect(sound).toHaveAttribute("aria-pressed", "false");
    await sound.click();
    const off = page.getByRole("button", { name: "Turn the sound off" });
    await expect(off).toHaveAttribute("aria-pressed", "true");
    await expect(video).toHaveJSProperty("muted", false);
    // Turning the sound on also plays it: sound on a paused video would do nothing.
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
    await off.click();
    await expect(video).toHaveJSProperty("muted", true);
  });

  test("stops when scrolled away and doesn't restart after a pause", async ({ page }) => {
    await page.goto("/", { waitUntil: "load" });
    const video = page.locator("video");
    await video.scrollIntoViewIfNeeded();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
    await page.locator("#questions").scrollIntoViewIfNeeded();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    await video.scrollIntoViewIfNeeded();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
    // A pause the person chose holds through scrolling.
    await page.getByRole("button", { name: "Pause the video" }).click();
    await page.locator("#questions").scrollIntoViewIfNeeded();
    await video.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  });

  test("with reduced motion it waits for a press of play", async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ reducedMotion: "reduce", baseURL });
    const page = await ctx.newPage();
    await page.goto("/", { waitUntil: "load" });
    const video = page.locator("video");
    await page.waitForTimeout(1200);
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused), "autoplayed despite reduced motion").toBe(true);
    await page.getByRole("button", { name: "Play the video" }).click();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
    await ctx.close();
  });

  test("screen readers get the video's words", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const video = page.locator("video");
    const id = await video.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    await expect(page.locator(`#${id}`)).toContainText("Swipe left to skip, right to keep");
  });
});

test.describe("home page · finding your way", () => {
  test("the header and anchors land on their sections", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "How it works" }).click();
    await expect(page).toHaveURL(/#how-it-works$/);
    await expect(page.locator("#how-it-works")).toBeInViewport();
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Questions" }).click();
    await expect(page.locator("#questions")).toBeInViewport();
  });

  test("a shared link to a section opens on that section", async ({ browser, baseURL }) => {
    for (const id of ["how-it-works", "how-friday-picks", "questions"]) {
      const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      await page.goto(`/#${id}`, { waitUntil: "load" });
      await expect(page.locator(`#${id}`), id).toBeInViewport();
      await ctx.close();
    }
  });

  test("questions start closed, open on a tap, and match the plans", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const items = page.locator("#questions details");
    await expect(items).toHaveCount(6);
    for (let i = 0; i < 6; i++) await expect(items.nth(i)).not.toHaveAttribute("open", "");
    const free = items.filter({ hasText: `What happens after ${FREE.videosTotal} free videos?` });
    await free.locator("summary").click();
    await expect(free).toHaveAttribute("open", "");
    for (const t of TIERS) await expect(free).toContainText(`${t.name} (${t.videos} a month)`);
    await free.locator("summary").click();
    await expect(free).not.toHaveAttribute("open", "");
  });

  test("plan prices match lib/site, for every way to pay", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "load" });
    const plans = page.locator("section", { has: page.getByRole("heading", { name: "Start free. Pay when it works." }) });
    for (const { key, label } of TERMS) {
      const radio = plans.getByRole("radio", { name: new RegExp(`^${label}`) });
      await radio.click();
      await expect(radio).toHaveAttribute("aria-checked", "true");
      for (const t of TIERS) await expect(plans, `${t.name} ${key}`).toContainText(money(termView(t, key).perMonth));
    }
    for (const t of FOUNDING_TIERS) await expect(plans).toContainText(`${t.name} ${money(t.threeYear)}`);
    await expect(plans).toContainText(FOUNDING.label.toUpperCase());
    await plans.getByRole("link", { name: /See Founding/ }).click();
    await expect(page).toHaveURL(/\/pricing#founding$/);
    await expect(page.locator("#founding")).toBeInViewport();
  });
});

test.describe("home page · the URL box under attack", () => {
  const REFUSED: [string, RegExp][] = [
    ["", /Paste your product's URL to start/],
    ["     ", /Paste your product's URL to start/],
    ["hello", /doesn't look like a URL/],
    ["localhost", /doesn't look like a URL/],
    ["javascript:alert(1)", /doesn't look like a URL/],
    ["ftp://example.com", /doesn't look like a URL/],
    ["data:text/html,<script>alert(1)</script>", /doesn't look like a URL/],
    ["<img src=x onerror=alert(1)>.com", /doesn't look like a URL/],
    ["user:pass@example.com", /Leave out the user name and password/],
    ["https://admin@example.com", /Leave out the user name and password/],
  ];
  for (const [input, message] of REFUSED) {
    test(`refuses ${JSON.stringify(input.slice(0, 40))} with a plain message`, async ({ page }) => {
      const dialogs = failOnDialog(page);
      await page.goto("/", { waitUntil: "load" });
      await urlBox(page).fill(input);
      await urlBox(page).press("Enter");
      await expect(fine(page)).toHaveText(message);
      await expect(fine(page)).toHaveAttribute("role", "alert");
      await expect(urlBox(page)).toHaveAttribute("aria-invalid", "true");
      expect(new URL(page.url()).pathname).toBe("/");
      expect(dialogs).toEqual([]);
      // Typing again clears the error.
      await urlBox(page).press("a");
      await expect(fine(page)).toHaveText(`${FREE.videosTotal} free videos · no card needed`);
    });
  }

  const ACCEPTED: [string, string][] = [
    ["example.com", "https://example.com/"],
    ["  https://example.com/pricing?x=1#top  ", "https://example.com/pricing?x=1#top"],
    ["HTTP://Example.COM", "http://example.com/"],
    ["https://bücher.de", "https://xn--bcher-kva.de/"],
    // Passes the box; the server refuses private addresses before any fetch (lib/public-url.ts).
    ["127.0.0.1", "https://127.0.0.1/"],
  ];
  for (const [input, carried] of ACCEPTED) {
    test(`carries ${JSON.stringify(input.trim())} to sign-up, encoded`, async ({ page }) => {
      const dialogs = failOnDialog(page);
      await page.goto("/", { waitUntil: "load" });
      await urlBox(page).fill(input);
      await urlBox(page).press("Enter");
      await page.waitForURL(/\/signup\?/);
      expect(new URL(page.url()).searchParams.get("url")).toBe(carried);
      // Sign-up keeps it for onboarding, as text.
      await expect.poll(() => page.evaluate(() => localStorage.getItem("mf-pending-url"))).toBe(carried);
      expect(dialogs).toEqual([]);
    });
  }

  test("a 5,000-character paste is cut at 2,048", async ({ page }) => {
    await page.goto("/", { waitUntil: "load" });
    await urlBox(page).fill(`https://example.com/${"a".repeat(5000)}`);
    expect((await urlBox(page).inputValue()).length).toBeLessThanOrEqual(2048);
  });

  test("a hostile ?url= on sign-up never becomes a link or a script", async ({ page }) => {
    const dialogs = failOnDialog(page);
    for (const evil of ["javascript:alert(1)", "\"><img src=x onerror=alert(1)>", "data:text/html,<script>alert(1)</script>"]) {
      await page.goto(`/signup?url=${encodeURIComponent(evil)}`, { waitUntil: "load" });
      await page.waitForTimeout(400);
      const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
      expect(hrefs.filter((h) => /^\s*(javascript|data):/i.test(h)), evil).toEqual([]);
      await expect(page.locator("img[src='x']")).toHaveCount(0);
    }
    expect(dialogs).toEqual([]);
  });

  test("keyboard only: tab to the box, type, press Enter", async ({ page }) => {
    await page.goto("/", { waitUntil: "load" });
    let reached = false;
    for (let i = 0; i < 20 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Your product's URL");
    }
    expect(reached, "the URL box is not reachable by Tab").toBe(true);
    await page.keyboard.type("example.com");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/signup\?url=https%3A%2F%2Fexample\.com%2F/);
  });
});

test.describe("home page · hard conditions", () => {
  test("no width from 320 to 2560 scrolls sideways", async ({ page }) => {
    for (const width of [320, 360, 375, 380, 390, 414, 430, 600, 768, 820, 1024, 1280, 1440, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/", { waitUntil: "load" });
      const { scrollW, clientW } = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      }));
      expect(scrollW, `${width}px: ${scrollW - clientW}px too wide`).toBeLessThanOrEqual(clientW + 1);
    }
  });

  test("the phone page stays short: about 5,500px at 390", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "load" });
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(h, "the phone page grew; promised about 5,500px").toBeLessThanOrEqual(5800);
  });

  test("without JavaScript it still says what it is and links out", async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await ctx.newPage();
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const texts = (await page.locator("main h1, main h2").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
    for (const h of HEADINGS) expect(texts, h).toContain(h);
    for (const { ref } of [HERO_PICK, ...REAL_PICKS]) await expect(page.locator(`a[href="${ref.url}"]`).first()).toBeAttached();
    await expect(page.locator("video")).toHaveAttribute("poster", "/home/friday-pick.jpg");
    await ctx.close();
  });

  test("with the backend unreachable the page still works and shows no broken counter", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/convex\.(cloud|site)|127\.0\.0\.1:3210/, (r) => r.abort());
    await page.goto("/", { waitUntil: "load" });
    await expect(page.getByRole("heading", { name: "Start free. Pay when it works." })).toBeVisible();
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/undefined|NaN|null of/);
    expect(text).not.toMatch(/spots left/);
    // The URL box doesn't need the backend.
    await urlBox(page).fill("example.com");
    await urlBox(page).press("Enter");
    await page.waitForURL(/\/signup\?/);
    expect(errors).toEqual([]);
  });

  test("light mode keeps the dark phone and readable text", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("mf-mode", "light"));
    await page.goto("/", { waitUntil: "load" });
    const screenBg = await page.locator("video").evaluate((v) => getComputedStyle(v.parentElement!).backgroundColor);
    expect(screenBg).toBe("rgb(12, 11, 16)");
    const h1 = await page.locator("h1").evaluate((e) => getComputedStyle(e).color);
    expect(h1).toBe("rgb(22, 21, 28)");
  });
});
