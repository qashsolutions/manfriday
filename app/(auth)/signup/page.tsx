import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SignUp, Waitlist } from "@clerk/nextjs";
import { RememberUrl } from "@/components/marketing/RememberUrl";
import { FoundingSpots } from "@/components/marketing/FoundingSpots";
import { FREE, FOUNDING, LEAVE_EARLY, SIGNUP_OPEN, foundingLine } from "@/lib/site";
import styles from "../auth.module.css";

export const metadata: Metadata = {
  title: "Hire Friday",
  description: `Create your Man Friday account free — no card, ${FREE.videosTotal} videos on us. ${FOUNDING.label}: ${foundingLine()}.`,
};

const PITCH = [
  {
    title: "Videos about your product",
    body: "Friday reads your site and makes short videos from it: slides, a strong first line, or your own photo. No camera needed.",
  },
  {
    title: "Built on videos that worked",
    body: "Friday\u2019s ideas follow videos that already worked. Tap \u201cWhy it works\u201d on a pick to see the proof.",
  },
  {
    title: "Nothing posts without you",
    body: "You keep the ones you like and tap Approve. YouTube Shorts post for you; TikTok videos go to your TikTok inbox.",
  },
  {
    title: "See who came",
    body: "Every video gets its own link, so you see which videos bring people to your product.",
  },
] as const;

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // An invited guest arrives with a ticket, which only <SignUp/> can redeem.
  // Everyone else gets <SignUp/> too while sign-up is open (SIGNUP_OPEN), else
  // the waitlist. Who may register is Clerk's Access mode; keep the two in step.
  const raw = (await searchParams).__clerk_ticket;
  const invited = typeof raw === "string" && raw.length > 0;
  const form = invited || SIGNUP_OPEN;
  return (
    <div className={styles.grid}>
      <Suspense fallback={null}>
        <RememberUrl />
      </Suspense>
      <section className={styles.pitch}>
        <p className="eyebrow">Hire Friday</p>
        <h1 className={`display ${styles.title}`}>Friday starts today.</h1>
        <p className={styles.sub}>
          Make your account. It&apos;s free, with no card. Friday learns your product and makes
          your first {FREE.videosTotal} videos free. Pay only when you want more.
        </p>
        <div className={styles.points}>
          {PITCH.map((p) => (
            <div key={p.title} className={styles.point}>
              <h2 className={styles.pointTitle}>{p.title}</h2>
              <p className={styles.pointBody}>{p.body}</p>
            </div>
          ))}
        </div>
        <p className={`mono ${styles.founding}`}>
          <span className={styles.dot} />
          {FOUNDING.label.toUpperCase()} · {foundingLine().toUpperCase()} <FoundingSpots separator />
        </p>
      </section>

      <section className={styles.authCol}>
        <div className={`panel ${styles.card}`}>
          <div>
            <h2 className={styles.cardTitle}>
              {invited ? "You\u2019re invited" : form ? "Create your account" : "Join the waitlist"}
            </h2>
            <p className={styles.cardSub}>
              {invited
                ? `Finish your account and Friday gets to work \u00b7 no card`
                : form
                  ? `Free \u00b7 ${FREE.videosTotal} videos on us \u00b7 no card`
                  : `Friday is letting people in a few at a time. Leave your email and we\u2019ll write when it\u2019s your turn.`}
            </p>
          </div>
          {form ? (
            <SignUp routing="hash" signInUrl="/login" fallbackRedirectUrl="/onboarding" />
          ) : (
            <Waitlist />
          )}
          <p className={styles.cardFine}>
            {invited
              ? "Your place is held for this address. Sign in any way you like: passkey, Google, GitHub, or a password."
              : form
                ? "Sign in any way you like: passkey, Google, GitHub, or your email."
                : "Your link is saved on this device, so Friday can start on it once you\u2019re in."}
          </p>
          <div className={`mono ${styles.steps}`}>
            <span className={styles.stepDone}>1 ACCOUNT</span>
            <span>→</span>
            <span>2 FRIDAY&apos;S BRIEF</span>
            <span>→</span>
            <span>3 FIRST VIDEOS FREE</span>
          </div>
          <p className={styles.cardFine}>
            No card until you subscribe. The 3-year {FOUNDING.label} plan is paid today, for the
            first {FOUNDING.cap} customers; {LEAVE_EARLY}.
          </p>
        </div>
        <p className={`mono ${styles.security}`}>
          Secured by Clerk · passkeys · Google · GitHub · any email · 2FA in Settings → Security
        </p>
        {/* Clerk's form carries its own "Sign in" link; the waitlist doesn't. */}
        {!form && (
          <p className={styles.signin}>
            Already hired Friday? <Link href="/login">Sign in</Link>
          </p>
        )}
      </section>
    </div>
  );
}
