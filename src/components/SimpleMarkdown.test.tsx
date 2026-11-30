import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { SimpleMarkdown, toBlocks } from "./SimpleMarkdown";

describe("SimpleMarkdown", () => {
  it("标题、列表、段落", () => {
    expect(toBlocks("# T\n\n- a\n- b\n\npara\nline2").map((b) => b.kind)).toEqual(["h", "ul", "p"]);
  });
  it("HTML 和 javascript 链接按纯文本显示", () => {
    const { container } = render(<SimpleMarkdown text={'<img src=x onerror="alert(1)"> **b** [ok](https://example.com) [bad](javascript:alert(1))'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("strong")?.textContent).toBe("b");
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("https://example.com");
    expect(links[0]!.getAttribute("rel")).toContain("noopener");
  });
});
