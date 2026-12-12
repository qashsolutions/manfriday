/* Real picks Friday made for Man Friday (our own product, brand on the live
   deployment), each beside the post it was modeled on. Nothing here is made
   up: the hooks are the concepts' own words, and the posts and view counts
   come from the curated trend library (refUrl + refStats, captured 23 Nov
   2026). Links only: no embeds and no frames from anyone else's video.

   If a reference post is taken down, swap the pair for another real one;
   never invent a pairing or round a number up. */

export type RealPick = {
  /** the post that worked */
  ref: { hook: string; handle: string; url: string; views: string };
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
  },
  pick: { hook: "Shipped the product but posted nothing? Do this FIRST", label: "Hook video" },
};

export const REAL_PICKS: RealPick[] = [
  {
    // concept …8jrhhh, template modeled on @taylorcutfilms
    ref: {
      hook: "I SELL COLOR GRADING PRESETS TO FILMMAKERS",
      handle: "@taylorcutfilms",
      url: "https://www.tiktok.com/@taylorcutfilms/video/7669084783649066254",
      views: "2.3M",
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
    },
    pick: {
      hook: "Dejamos de grabarnos explicando la página. Ahora la página se explica sola.",
      lang: "es",
      english: "We stopped filming ourselves explaining the page. Now the page explains itself.",
      label: "Hook video · Español",
    },
  },
];
