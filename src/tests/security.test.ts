import { describe, expect, it } from "vitest";
import { htmlToMarkdown } from "../importers/html";
import { renderMarkdown } from "../markdown/render";
import { prepareImages } from "../preview/Preview";

const XSS = [
  "<script>window.__x=1</script>",
  "<img src=x onerror=window.__x=1>",
  "[a](javascript:window.__x=1)",
  "[a](JaVaScRiPt:window.__x=1)",
  "[a](&#106;avascript:window.__x=1)",
  "[a](data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4=)",
  "![x](javascript:window.__x=1)",
  "<svg onload=window.__x=1>",
  "<iframe src=javascript:1></iframe>",
  "<a href=\"x\" onclick=\"window.__x=1\">k</a>",
  "<form action=//evil><input name=a></form>",
  "<style>@import url(//evil)</style>",
  "<math><mi//xlink:href=\"data:x,<script>1</script>\">",
  "<details open ontoggle=window.__x=1>",
  "```\n</code></pre><script>1</script>\n```",
  "[x](<javascript:1>)",
  "<meta http-equiv=refresh content=\"0;url=//evil\">",
  "<base href=//evil>",
];

const BAD_TAGS = "script,iframe,form,style,svg,math,meta,base,object,embed,input,button,link";

/** Inspect the parsed DOM: text that merely *shows* "<script>" or "onerror=" is harmless and allowed. */
function assertInert(html: string) {
  const box = document.createElement("template");
  box.innerHTML = html;
  expect(box.content.querySelectorAll(BAD_TAGS)).toHaveLength(0);
  for (const el of box.content.querySelectorAll("*")) {
    for (const a of el.attributes) {
      expect(a.name.startsWith("on")).toBe(false);
      expect(a.name).not.toBe("style");
      if (a.name === "href" || a.name === "src") expect(a.value).not.toMatch(/^\s*(javascript|vbscript|data:text)/i);
    }
  }
}

describe("XSS: Markdown → preview HTML", () => {
  for (const payload of XSS) {
    it(`neutralises ${JSON.stringify(payload).slice(0, 50)}`, () => {
      assertInert(prepareImages(renderMarkdown(payload)));
    });
  }

  it("keeps rel=noopener on _blank links", () => {
    expect(renderMarkdown("[a](https://example.com)")).toContain('rel="noopener noreferrer"');
  });
});

describe("XSS: HTML import", () => {
  for (const payload of XSS) {
    it(`drops active content from ${JSON.stringify(payload).slice(0, 40)}`, () => {
      const { markdown } = htmlToMarkdown(payload);
      assertInert(renderMarkdown(markdown));
    });
  }
});

describe("DoS guards", () => {
  it("refuses HTML nested deeper than the converter can handle instead of crashing", () => {
    expect(() => htmlToMarkdown("<div>".repeat(3000) + "x")).toThrow(/nested|巢狀/);
  });
  it("still converts ordinarily nested HTML", () => {
    expect(htmlToMarkdown("<div>".repeat(50) + "hello").markdown).toContain("hello");
  });
});
