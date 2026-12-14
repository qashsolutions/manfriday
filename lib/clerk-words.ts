import type { LocalizationResource } from "@clerk/types";

type Words = Partial<Omit<LocalizationResource, "unstable__errors">> & {
  unstable__errors?: Partial<LocalizationResource["unstable__errors"]>;
};

/** Where Clerk's own words don't help, ours replace them. Plain words, and
 *  every message says what to do next.
 *
 *  Taken email (user, 14 Dec 2026): Clerk said only "That email address is
 *  taken. Please try another." The person may simply have an account already,
 *  so we offer both ways forward. The form's own "Sign in" link sits right
 *  under it. The same message shows if someone adds an email in their profile
 *  that another account uses, so it doesn't say "below". */
export const clerkWords: Words = {
  unstable__errors: {
    form_identifier_exists__email_address:
      "This email already has an account. Sign in with it, or use a different email.",
  },
};
