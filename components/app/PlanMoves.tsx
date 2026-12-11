"use client";

import { useEffect, useState } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { FOUNDING, TIERS } from "@/lib/site";
import { parseBillingError } from "@/lib/billing-copy";
import { noteError } from "@/lib/report-context";
import styles from "./SettingsPanel.module.css";

type Options = Awaited<ReturnType<ReturnType<typeof useAction<typeof api.billing.planOptions>>>>;

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const tierName = (id: string) => TIERS.find((t) => t.id === id)?.name ?? id;

/** Settings › Plan, for a paying member: move up to Founding with credit for
 *  the unused part of the current period, and leave a 3-month, yearly or
 *  Founding plan early (each month had at the monthly price; the rest back).
 *  Every number is shown before anything happens. */
export function PlanMoves({ stamp, busy, onCheckout }: { stamp: string; busy: string | null; onCheckout: (lookupKey: string) => void }) {
  const planOptions = useAction(api.billing.planOptions);
  const leavePlan = useAction(api.billing.leavePlan);
  const [opts, setOpts] = useState<Options | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => noteError(error), [error]);

  // Re-read whenever the plan itself changes (stamp), so the numbers stay true.
  useEffect(() => {
    let alive = true;
    planOptions({})
      .then((o) => alive && setOpts(o))
      .catch(() => alive && setOpts(null));
    return () => {
      alive = false;
    };
  }, [planOptions, stamp]);

  if (!opts) return null;
  const { leave, move } = opts;

  async function onLeave() {
    if (!leave) return;
    setLeaving(true);
    setError(null);
    try {
      await leavePlan({ expectBackCents: leave.backCents });
      setConfirming(false);
    } catch (err) {
      setError(parseBillingError(err)?.message ?? "Couldn't close your plan right now. Try again in a moment.");
      // The amount may have moved on: show the new one.
      planOptions({}).then(setOpts).catch(() => {});
    }
    setLeaving(false);
  }

  const math = leave
    ? `${leave.lines.map((l) => `${l.months} × ${usd(l.monthlyCents)}${leave.lines.length > 1 ? ` ${tierName(l.tier)}` : ""}`).join(" + ")} = ${usd(leave.owedCents)} · paid ${usd(leave.paidCents)}`
    : "";

  return (
    <>
      {move.map((m) => (
        <div key={m.lookupKey} className={styles.row}>
          <div>
            <p className={styles.rowTitle}>
              Move to Founding <span className={`mono ${styles.foundingChip}`}>{FOUNDING.label.toUpperCase()} · {opts.spotsLeft} LEFT</span>
            </p>
            <p className={styles.rowSub}>
              3 years of {tierName(m.tier)} for {usd(m.priceCents)}: pay for 2 years, the 3rd is free.
              {m.creditCents > 0 ? ` The unused ${usd(m.creditCents)} of your current plan comes off.` : ""}
            </p>
            {m.creditCents > 0 && (
              <p className={`mono ${styles.moveMath}`}>
                {usd(m.priceCents)} − {usd(m.creditCents)} credit = {usd(m.payCents)}
              </p>
            )}
          </div>
          <button className={styles.accentBtn} type="button" disabled={busy !== null} onClick={() => onCheckout(m.lookupKey)}>
            {busy === m.lookupKey ? "Opening…" : `Move for ${usd(m.payCents)}`}
          </button>
        </div>
      ))}

      {leave && (
        <div className={styles.row} data-stack={confirming || undefined}>
          <div>
            <p className={styles.rowTitle}>Leave early</p>
            <p className={styles.rowSub}>
              {leave.backCents > 0
                ? `If you leave today, ${usd(leave.backCents)} goes back to your card. Each month you've had is charged at the monthly price; the rest comes back.`
                : `Leaving today gives nothing back: the months you've had, at the monthly price, come to more than you paid.${leave.endsAt ? ` Your plan runs until ${day(leave.endsAt)}.` : ""}`}
            </p>
            <p className={`mono ${styles.moveMath}`}>
              {math} · back {usd(leave.backCents)}
            </p>
            {confirming && (
              <div className={styles.confirmBox}>
                <p>
                  Your plan ends now{leave.kind === "founding" ? " and your Founding spot goes back to the pool" : ""}.{" "}
                  <strong>{usd(leave.backCents)}</strong> goes back to your card; banks take 5–10 days. Unused top-up videos end with the plan.
                </p>
                <div className={styles.confirmActions}>
                  <button className={styles.dangerBtn} type="button" disabled={leaving} onClick={() => void onLeave()}>
                    {leaving ? "Closing…" : `Leave and get ${usd(leave.backCents)} back`}
                  </button>
                  <button className={styles.ghostBtn} type="button" disabled={leaving} onClick={() => setConfirming(false)}>
                    Keep my plan
                  </button>
                </div>
              </div>
            )}
            {error && <p className={styles.rowSub} style={{ color: "var(--accent)" }}>{error}</p>}
          </div>
          {leave.backCents > 0 && !confirming && (
            <button className={styles.ghostBtn} type="button" onClick={() => setConfirming(true)}>
              Leave · {usd(leave.backCents)} back
            </button>
          )}
        </div>
      )}
    </>
  );
}
