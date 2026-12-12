/* Real picks Friday made for Man Friday (our own product, brand on the live
   deployment), each beside the post it was modeled on. Nothing here is made
   up: the hooks are the concepts' own words, and the posts and view counts
   come from the curated trend library (refUrl + views; the TikTok counts were
   captured 11 Sep 2026, the YouTube one 12 Dec 2026, by vidIQ). Links only: no
   embeds and no frames from anyone else's video. A YouTube channel is named
   as YouTube shows it (vidIQ gives no @handle).

   If a reference post is taken down, swap the pair for another real one;
   never invent a pairing or round a number up. */

export type RealPick = {
  /** the post that worked */
  ref: { hook: string; handle: string; url: string; views: string; platform: "TikTok" | "YouTube" };
  /** Friday's pick for Man Friday */
  pick: { hook: string; lang?: string; english?: string; label: string };
};

/** The pick playing in the hero (concept j97e5890…, template
 *  tool-demo-hook-video-lissalumutenga). Its video is rendered with the
 *  concept's own words over phone-width shots of this site, by
 *  scripts/hero-video.py (see docs/scratchpad.md, 11 Dec 2026). */
export const HERO_PICK: RealPick = {
  ref: {
    hook: "Got a business idea?? Do this FIRST",
    handle: "@lissalumutenga",
    url: "https://www.tiktok.com/@lissalumutenga/video/7657217241527684382",
    views: "2.8M",
    platform: "TikTok",
  },
  pick: { hook: "Shipped the product but posted nothing? Do this FIRST", label: "Hook video" },
};

export const REAL_PICKS: RealPick[] = [
  {
    // concept …hh8ky6eq (12 Dec 2026, a normal "more picks" batch: the matcher
    // chose it for Man Friday's goals), template
    // curiosity-gap-reveal-hook-video-hollow-beak-games
    ref: {
      hook: "The hardest part about making an indie game isn’t the art",
      handle: "Hollow Beak Games",
      url: "https://www.youtube.com/shorts/K-zdWt2aVtI",
      views: "43K",
      platform: "YouTube",
    },
    pick: { hook: "The hardest part of marketing a solo SaaS isn't the video", label: "Hook video" },
  },
  {
    // concept …8jrhhh, template modeled on @taylorcutfilms
    ref: {
      hook: "I SELL COLOR GRADING PRESETS TO FILMMAKERS",
      handle: "@taylorcutfilms",
      url: "https://www.tiktok.com/@taylorcutfilms/video/7669084783649066254",
      views: "2.3M",
      platform: "TikTok",
    },
    pick: { hook: "WE MAKE THE SHORT VIDEOS FOR PRODUCTS NOBODY HAS HEARD OF YET", label: "Hook video" },
  },
  {
    // concept …8kxwa4, template modeled on @design4me_
    ref: {
      hook: "I’m gonna build a vintage photo booth with me",
      handle: "@design4me_",
      url: "https://www.tiktok.com/@design4me_/video/7652345210499910933",
      views: "38.3M",
      platform: "TikTok",
    },
    pick: { hook: "Making a week of TikToks out of one product URL, start to finish.", label: "Hook video" },
  },
  {
    // concept …8kwxfz (rendered), template modeled on @alberta.nyc
    ref: {
      hook: "I built an app to laugh at my jokes",
      handle: "@alberta.nyc",
      url: "https://www.tiktok.com/@alberta.nyc/video/7668383333537041677",
      views: "7.3M",
      platform: "TikTok",
    },
    pick: {
      hook: "Dejamos de grabarnos explicando la página. Ahora la página se explica sola.",
      lang: "es",
      english: "We stopped filming ourselves explaining the page. Now the page explains itself.",
      label: "Hook video · Español",
    },
  },
];
