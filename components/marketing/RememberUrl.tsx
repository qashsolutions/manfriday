"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

/** The landing hero sends `?url=` into signup; account creation is step 1 (D4),
 *  so the URL waits in localStorage for the onboarding brief to pick up. The
 *  same goes for `?start=idea` ("No website yet? Test your idea"). */
export function RememberUrl() {
  const params = useSearchParams();
  useEffect(() => {
    const url = params.get("url");
    const start = params.get("start");
    try {
      if (url) localStorage.setItem("mf-pending-url", url);
      if (start === "idea") localStorage.setItem("mf-pending-start", "idea");
    } catch {}
  }, [params]);
  return null;
}
