/** What the Calendar tells the user about one scheduled/published attempt.
 *
 * Split out of the page so it can be tested: this copy is the only place the
 * product explains that a TikTok post lands as a draft in their inbox (the
 * pre-audit path) rather than going straight to their profile, and that a
 * quota-deferred upload moved by itself.
 */

export type QueueChip = {
  platform: string;
  status: string;
  publishAt: number;
  deferred: boolean;
  held?: boolean;
  approved?: boolean;
  /** TikTok drafts: the founder said they posted it. */
  posted?: boolean;
  /** YouTube only: how the upload goes (or went) up. */
  visibility?: "public" | "unlisted" | "private";
};

export const STATUS_LABEL: Record<string, string> = {
  queued: "SCHEDULED",
  awaiting: "NEEDS YOUR OK",
  publishing: "POSTING…",
  live: "LIVE",
  draft_fallback: "DRAFT IN TIKTOK",
  failed: "FAILED",
};

/** Said once above the queue, so the per-row line can stay short. */
export const TIKTOK_INBOX_NOTE =
  "TikTok posts land as drafts in your TikTok app: open TikTok → Inbox → Notifications, tap the draft, paste the caption Friday wrote (Copy caption, below), then post it and tap Posted it here, so the video shows on your link page. Friday can't publish to TikTok directly until TikTok approves our app.";

/** The chip on a queue row. A private YouTube upload is never called "live":
 *  nobody but the owner can see it. */
export function statusLabel(p: QueueChip): string {
  if (p.status === "queued" && p.approved === false) return STATUS_LABEL.awaiting;
  if (p.platform === "tiktok" && p.status === "draft_fallback" && p.posted) return "POSTED";
  if (p.platform === "youtube" && p.status === "live") {
    if (p.visibility === "private") return "UPLOADED · PRIVATE";
    if (p.visibility === "unlisted") return "LIVE · UNLISTED";
    if (p.visibility === "public") return "LIVE · PUBLIC";
  }
  return STATUS_LABEL[p.status] ?? p.status.toUpperCase();
}

/** One plain sentence: where this went, and what (if anything) the user does. */
export function destination(p: QueueChip, now = Date.now()): string | null {
  const when = new Date(p.publishAt).toLocaleString();
  void now;
  // A pause slides the whole calendar back by its length, one a day as before.
  if (p.held) return `Your plan is paused, so Friday moved this to ${when}, after the pause.`;
  // The approval gate: nothing goes out until the user confirms this post.
  if (p.approved === false && p.status === "queued") {
    return `Waiting for your approval. Friday will post it at ${when} once you approve — nothing goes out before that.`;
  }
  if (p.platform === "tiktok") {
    if (p.status === "draft_fallback" && p.posted) return "Posted on TikTok. It's on your link page now.";
    if (p.status === "draft_fallback") return "Waiting in your TikTok inbox — tap the draft to post it, then Posted it.";
    if (p.status === "queued") return `Friday sends this to your TikTok inbox at ${when}, then you tap post.`;
    if (p.status === "publishing") return "Friday is sending this to your TikTok inbox now.";
  }
  if (p.platform === "youtube") {
    if (p.deferred)
      return `YouTube's upload limit for that day was already used, so Friday moved this to ${when}. Nothing to do — it goes out then.`;
    if (p.status === "queued") return `Friday uploads this to YouTube at ${when}${p.visibility ? `, ${p.visibility}` : ""}.`;
    if (p.status === "publishing") return "Friday is uploading this to YouTube now.";
    if (p.status === "live") {
      if (p.visibility === "private") return "Uploaded as private: only you can see it. Make it public in YouTube Studio to get views.";
      if (p.visibility === "unlisted") return "On YouTube as unlisted: only people with the link can find it.";
      return "Live on your channel. Views land here every morning.";
    }
  }
  return null;
}
