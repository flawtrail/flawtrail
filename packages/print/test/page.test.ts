import { describe, expect, it } from "vitest";
import { mayLoad } from "../src/page";

describe("what a page being printed may load", () => {
  it.each(["https://flawtrail.example.com/api/assets/1", "data:image/png,x", "blob:https://flawtrail.example.com/1"])("allows %s", (u) => expect(mayLoad(u, "https://flawtrail.example.com")).toBe(true));
  it.each(["https://flawtrail.example.com.evil.example/x", "https://flawtrail.example.com@evil.example/x", "http://flawtrail.example.com/x", "https://flawtrail.example.com:8443/x", "file:///etc/passwd", "nonsense"])("refuses %s", (u) =>
    expect(mayLoad(u, "https://flawtrail.example.com")).toBe(false),
  );
});
