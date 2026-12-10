/** How a connect attempt ended, as the ?connect=<platform>_<outcome> code the
 *  callback routes send back to Settings. */
export type ConnectOutcome = "ok" | "mfa" | "signin" | "wrong_account" | "failed";

export function connectOutcome(result: { ok: boolean; error?: string }): ConnectOutcome {
  if (result.ok) return "ok";
  switch (result.error) {
    case "MFA_REQUIRED":
      return "mfa"; // neither a passkey nor 2FA (auth policy v2)
    case "SIGNED_OUT":
      return "signin"; // no Man Friday session came back with the redirect
    case "WRONG_ACCOUNT":
      return "wrong_account"; // signed in as someone other than who started it
    default:
      return "failed";
  }
}
