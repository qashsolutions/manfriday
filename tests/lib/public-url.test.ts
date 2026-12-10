import { describe, expect, test } from "vitest";
import { publicUrlProblem } from "../../lib/public-url";

describe("product URLs the render worker may fetch", () => {
  test("ordinary public sites pass", () => {
    for (const url of [
      "https://example.com",
      "https://www.loopnote.app/pricing?x=1",
      "http://shop.example.co.uk/",
      "https://xn--bcher-kva.example/",
      "https://1.1.1.1/",
      "https://example.com:8443/app",
      "https://my-app.vercel.app",
    ]) {
      expect(publicUrlProblem(url), url).toBeNull();
    }
  });

  test("anything on our side of the wall is refused", () => {
    for (const url of [
      "http://localhost:3000",
      "http://app.localhost",
      "http://printer.local",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://127.0.0.1",
      "http://2130706433/", // 127.0.0.1 as a decimal
      "http://0x7f000001/", // and as hex
      "http://0177.0.0.1/", // and octal
      "http://10.0.0.5",
      "http://172.16.0.1",
      "http://192.168.1.1",
      "http://100.64.0.1",
      "http://0.0.0.0",
      "http://[::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[fd00::1]/",
      "http://[fe80::1]/",
      "http://intranet/",
      "https://user:pass@example.com",
      "https://example.com:22",
      "ftp://example.com",
      "javascript:alert(1)",
      "file:///etc/passwd",
    ]) {
      expect(publicUrlProblem(url), url).not.toBeNull();
    }
  });
});
