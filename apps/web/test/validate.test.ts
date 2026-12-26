import { describe, expect, it } from "vitest";
import { webLink } from "../server/utils/validate";

// References are shown as links people click, in the app and in the report.
describe("a link in a finding", () => {
  it.each(["https://owasp.org/API-Security/", "http://10.0.0.8:8080/status?x=1#y", "  https://a.example "])("takes %s", (v) => {
    expect(webLink.parse(v)).toBe(v.trim());
  });
  it.each(["javascript:alert(1)", "JavaScript:alert(1)", "java\tscript:alert(1)", "data:text/html,<script>", "vbscript:x", "file:///etc/passwd", "ftp://a.example", "//a.example", "owasp.org", "", `https://a.example/${"x".repeat(1000)}`])("refuses %s", (v) => {
    expect(webLink.safeParse(v).success).toBe(false);
  });
});
