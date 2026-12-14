import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { SIGNUP_LISTS_OPEN_MS } from "../../convex/signupLock";
import { CLERK_ID, OTHER_CLERK_ID, harness, seed } from "./setup";

/** Sign-up lists are other people's emails: reading one (the CSV, or the lists
 *  in Download your data) needs a passkey or an authenticator app, checked
 *  with Clerk on the server (user decision, 14 Dec 2026). */

type ClerkUser = { two_factor_enabled?: boolean; passkeys?: unknown[] } | "down";

function stubClerk(byId: Record<string, ClerkUser>) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = String(input);
      const id = decodeURIComponent(url.split("/v1/users/")[1] ?? "");
      asked.push(id);
      const u = byId[id];
      if (!u || u === "down") return new Response("unavailable", { status: 503 });
      return Response.json(u);
    }),
  );
  return asked;
}

async function withList(t: ReturnType<typeof harness>) {
  const s = await seed(t);
  await t.run(async (ctx) => {
    await ctx.db.patch("brands", s.brandId, { linkHandle: "demo", linkEmails: true });
    await ctx.db.insert("linkSignups", { brandId: s.brandId, email: "fan@example.com" });
    const otherId = await ctx.db.insert("users", { clerkId: OTHER_CLERK_ID, email: "other@example.com", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" });
    await ctx.db.insert("brands", {
      userId: otherId, url: "https://other.example.com", name: "Other", oneLiner: "x", audience: [], tone: [], niche: "solo-saas",
      language: "en", screenshotIds: [], status: "ready", briefVersion: 1, linkHandle: "other", linkEmails: true,
    });
  });
  const me = t.withIdentity({ subject: CLERK_ID });
  const readCsv = () => me.query(api.linkPage.mySignups, {});
  const readExport = () =>
    me.query(api.dataExport.exportRows, { part: "signups", of: s.brandId, paginationOpts: { numItems: 50, cursor: null } });
  return { s, me, readCsv, readExport };
}

describe("sign-up lists need a passkey or an authenticator app", () => {
  beforeEach(() => {
    process.env.CLERK_SECRET_KEY = "sk_test_fake";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  test("shut until checked: the CSV gives nothing and the download refuses", async () => {
    const t = harness();
    const { readCsv, readExport } = await withList(t);
    expect(await readCsv()).toBeNull();
    await expect(readExport()).rejects.toThrow(/locked/);
  });

  test("no passkey and no authenticator app: refused in plain words, still shut", async () => {
    const t = harness();
    const { me, readCsv } = await withList(t);
    const asked = stubClerk({ [CLERK_ID]: { two_factor_enabled: false, passkeys: [] } });
    const r = await me.action(api.signupLock.openSignupLists, {});
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/passkey or an authenticator app/) });
    expect(asked).toEqual([CLERK_ID]); // the person asking, nobody else
    expect(await readCsv()).toBeNull();
  });

  test("fails closed: Clerk down, or no key to ask with", async () => {
    const t = harness();
    const { me, readCsv } = await withList(t);
    stubClerk({ [CLERK_ID]: "down" });
    expect(await me.action(api.signupLock.openSignupLists, {})).toEqual({ ok: false, error: expect.stringMatching(/couldn’t check/) });
    stubClerk({ [CLERK_ID]: { two_factor_enabled: true } });
    delete process.env.CLERK_SECRET_KEY;
    expect(await me.action(api.signupLock.openSignupLists, {})).toEqual({ ok: false, error: expect.stringMatching(/couldn’t check/) });
    expect(await readCsv()).toBeNull();
  });

  test("a passkey opens them for 15 minutes, then they shut by themselves", async () => {
    vi.useFakeTimers();
    const t = harness();
    const { me, readCsv, readExport } = await withList(t);
    stubClerk({ [CLERK_ID]: { two_factor_enabled: false, passkeys: [{ id: "pk1" }] } });
    expect(await me.action(api.signupLock.openSignupLists, {})).toEqual({ ok: true });
    expect((await readCsv())!.map((r) => r.email)).toEqual(["fan@example.com"]);
    expect((await readExport()).page).toEqual([expect.objectContaining({ email: "fan@example.com" })]);

    vi.advanceTimersByTime(SIGNUP_LISTS_OPEN_MS - 1000);
    await t.finishInProgressScheduledFunctions();
    expect(await readCsv()).not.toBeNull(); // still open a moment before
    vi.advanceTimersByTime(2000);
    await t.finishInProgressScheduledFunctions();
    expect(await readCsv()).toBeNull();
    await expect(readExport()).rejects.toThrow(/locked/);
  });

  test("an authenticator app opens them too; asking again later keeps them open past the first timer", async () => {
    vi.useFakeTimers();
    const t = harness();
    const { me, readCsv } = await withList(t);
    stubClerk({ [CLERK_ID]: { two_factor_enabled: true } });
    expect(await me.action(api.signupLock.openSignupLists, {})).toEqual({ ok: true });
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(await me.action(api.signupLock.openSignupLists, {})).toEqual({ ok: true }); // open until minute 25 now
    vi.advanceTimersByTime(6 * 60 * 1000); // the first timer (minute 15) fires
    await t.finishInProgressScheduledFunctions();
    expect(await readCsv()).not.toBeNull();
    vi.advanceTimersByTime(10 * 60 * 1000); // past minute 25
    await t.finishInProgressScheduledFunctions();
    expect(await readCsv()).toBeNull();
  });

  test("someone else's yes opens only their own lists; signed out and deleting accounts are refused", async () => {
    const t = harness();
    const { me, readCsv } = await withList(t);
    stubClerk({ [OTHER_CLERK_ID]: { two_factor_enabled: true }, [CLERK_ID]: { two_factor_enabled: true } });
    const other = t.withIdentity({ subject: OTHER_CLERK_ID });
    expect(await other.action(api.signupLock.openSignupLists, {})).toEqual({ ok: true });
    expect(await readCsv()).toBeNull(); // mine stay shut
    expect(await other.query(api.linkPage.mySignups, {})).toEqual([]); // theirs is open (and empty)

    expect(await t.action(api.signupLock.openSignupLists, {})).toEqual({ ok: false, error: expect.stringMatching(/signed out/) });
    await t.run(async (ctx) => {
      const u = (await ctx.db.query("users").withIndex("by_clerkId", (q) => q.eq("clerkId", CLERK_ID)).unique())!;
      await ctx.db.patch("users", u._id, { deletingAt: Date.now() });
    });
    expect(await me.action(api.signupLock.openSignupLists, {})).toEqual({ ok: false, error: "This account is being deleted." });
  });

  test("deleting a list needs no check: it lets nothing out", async () => {
    const t = harness();
    const { me, s } = await withList(t);
    await me.mutation(api.linkPage.deleteMySignups, {});
    const left = await t.run((ctx) => ctx.db.query("linkSignups").withIndex("by_brandId", (q) => q.eq("brandId", s.brandId)).collect());
    expect(left).toEqual([]);
  });
});
