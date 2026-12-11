import { Hero } from "@/components/marketing/Hero";
import { Problem } from "@/components/marketing/Problem";
import { HowItWorks } from "@/components/marketing/HowItWorks";
import { Attribution } from "@/components/marketing/Attribution";
import { Markets } from "@/components/marketing/Markets";
import { Trust } from "@/components/marketing/Trust";
import { HomePricing } from "@/components/marketing/HomePricing";
import { Faq } from "@/components/marketing/Faq";
import { FinalCta } from "@/components/marketing/FinalCta";

/* Home v3 (design/HomeV3.dc.html, signed off 11 Dec 2026). One job: turn a
   solo builder who has never heard of Friday into someone who pastes their
   URL. Each section answers one question they have before doing that: what is
   it, is it for me, how does it work, what's different, what do I get, can I
   trust it, what does it cost, and the rest. */
export default function LandingPage() {
  return (
    <>
      <Hero />
      <Problem />
      <HowItWorks />
      <Attribution />
      <Markets />
      <Trust />
      <HomePricing />
      <Faq />
      <FinalCta />
    </>
  );
}
