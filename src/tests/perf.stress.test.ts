import { describe, expect, it } from "vitest";
import { buildOutline } from "../markdown/outline";
import { localImageSrcs } from "../markdown/imageRefs";
import { renderMarkdown, renderMarkdownBlocks } from "../markdown/render";
import { htmlToMarkdown } from "../importers/html";

const time = (label: string, fn: () => void) => {
  const s = performance.now();
  fn();
  const ms = performance.now() - s;
  console.log(`${label.padEnd(46)} ${ms.toFixed(0).padStart(7)} ms`);
  return ms;
};
const para = (i: number) => `## Heading ${i}\n\nSome **bold** and *italic* text with a [link](https://example.com/${i}) and \`code\`.\n\n- item a\n- item b\n\n![img](./img/${i}.png)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n`;
const doc = (n: number) => Array.from({ length: n }, (_, i) => para(i)).join("");

describe("stress", { timeout: 60000 }, () => {
  for (const n of [500, 2000, 8000]) {
    it(`scaling @ ${n} sections`, () => {
      const d = doc(n);
      console.log(`-- ${n} sections, ${(d.length / 1024).toFixed(0)} KB`);
      time("renderMarkdown", () => renderMarkdown(d));
      time("buildOutline", () => buildOutline(d));
      time("localImageSrcs", () => localImageSrcs(d));
    });
  }
  it("an edit re-renders only the touched block (incremental preview)", () => {
    const d = doc(2000);
    const cold = time("cold block render (2000 sections)", () => renderMarkdownBlocks(d, (h) => h, "x"));
    const edited = d.replace("Heading 1000", "Heading 1000!");
    const warm = time("after editing one heading", () => renderMarkdownBlocks(edited, (h) => h, "x"));
    expect(warm).toBeLessThan(cold / 3);
  });
  const cases: Record<string, string> = {
    "deep nesting quotes (2000)": "> ".repeat(2000) + "x",
    "deep nested lists (500)": Array.from({ length: 500 }, (_, i) => " ".repeat(i * 2) + "- x").join("\n"),
    "many emphasis delimiters (20k)": "*a ".repeat(20000),
    "many brackets (20k)": "[".repeat(20000),
    "link ref def multi-line (5k)": "[a]:\n" + "<x>\n".repeat(5000),
    "long line 1MB": "a".repeat(1_000_000),
    "many backticks (20k)": "`a ".repeat(20000),
  };
  for (const [name, src] of Object.entries(cases)) {
    it(`pathological: ${name}`, () => {
      const ms = time(name, () => renderMarkdown(src));
      expect(ms).toBeLessThan(5000);
    });
  }
  it("html import large table", () => {
    const html = "<table>" + "<tr><td>a</td><td>b</td></tr>".repeat(10000) + "</table>";
    const ms = time("htmlToMarkdown 10k-row table", () => htmlToMarkdown(html));
    expect(ms).toBeLessThan(30000);
  });
  it("html import deep nesting", () => {
    expect(() => htmlToMarkdown("<div>".repeat(3000) + "x")).toThrow();
  });
});
