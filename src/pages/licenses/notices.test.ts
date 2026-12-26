import { describe, expect, it } from "vitest";
import { parseNotices } from "./notices";

const MD = [
  "# Third-party licenses (facesec-web abc1234)",
  "",
  "2 production dependencies, generated from the SBOM. Identical license texts are printed once.",
  "",
  "## Packages",
  "",
  "- @x/scoped@1.0.0 — Apache-2.0 — text [L1] (the package ships no license file; standard text attached) — notice [N1]",
  "- a@2.0.0 — MIT — text [L2]",
  "- b@0.1.0 — MIT — the package ships no license file and no standard text is available; see https://spdx.org/licenses/MIT.html",
  "",
  "## License texts",
  "",
  "### [L1] — 1 package: @x/scoped@1.0.0",
  "",
  "```",
  "Apache License",
  "  Version 2.0",
  "```",
  "",
  "### [L2] — 1 package: a@2.0.0",
  "",
  "```",
  "MIT License",
  "```",
  "",
  "## Notices",
  "",
  "### [N1] — @x/scoped@1.0.0",
  "",
  "```",
  "Copyright Example",
  "```",
  "",
].join("\n");

describe("第三方许可清单", () => {
  it("包、原文、NOTICE 都读出来", () => {
    const n = parseNotices(MD)!;
    expect(n.packages).toHaveLength(3);
    expect(n.packages[0]).toEqual({ name: "@x/scoped", version: "1.0.0", license: "Apache-2.0", textId: "L1", noticeId: "N1", note: "the package ships no license file; standard text attached" });
    expect(n.packages[1]).toMatchObject({ name: "a", textId: "L2", noticeId: null, note: null });
    expect(n.packages[2]).toMatchObject({ name: "b", textId: null, note: expect.stringContaining("spdx.org") });
    expect(n.texts.L1).toBe("Apache License\n  Version 2.0");
    expect(n.texts.N1).toBe("Copyright Example");
  });
  it("不是清单（开发服务器回了 index.html）→ null", () => {
    expect(parseNotices("<!doctype html><html></html>")).toBeNull();
  });
});
