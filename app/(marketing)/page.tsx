import { Hero } from "@/components/marketing/Hero";
import { HowItWorks } from "@/components/marketing/HowItWorks";
import { RealPicks } from "@/components/marketing/RealPicks";
import { Attribution } from "@/components/marketing/Attribution";
import { Markets } from "@/components/marketing/Markets";
import { Trust } from "@/components/marketing/Trust";
import { HomePricing } from "@/components/marketing/HomePricing";
import { Faq } from "@/components/marketing/Faq";
import { FinalCta } from "@/components/marketing/FinalCta";

/* Home v3 (design/HomeV3.dc.html, signed off 11 Dec 2026; rewritten the same
   day to the user's standard: grade-5 words, headline first, the product
   shown, nothing invented). One job: turn a solo builder who has never heard
   of Friday into someone who pastes their URL. Each section answers one
   question: what is it (a real pick, playing), is it for me and how does it
   work, why would the videos be any good (real posts that worked), does it
   bring people, what do I get, can I trust it, what does it cost, the rest. */
export default function LandingPage() {
  return (
    <>
      <Hero />
      <HowItWorks />
      <RealPicks />
      <Attribution />
      <Markets />
      <Trust />
      <HomePricing />
      <Faq />
      <FinalCta />
    </>
  );
}
