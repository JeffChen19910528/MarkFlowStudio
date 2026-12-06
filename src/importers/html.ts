import DOMPurify from "dompurify";
import { t } from "../i18n";
import TurndownService from "turndown";
import { FileError } from "../shared/errors";

const DROPPED_TAGS = ["script", "style", "iframe", "object", "embed", "svg", "math", "video", "audio", "canvas", "form", "input", "button", "select", "textarea", "noscript"];

export interface HtmlConversion {
  markdown: string;
  warnings: string[];
}

/** Inspect the untrusted document (inert: parsed with DOMParser, never inserted into the page). */
function auditSource(doc: Document): { dropped: number; styled: boolean; merged: boolean; nested: boolean } {
  const dropped = doc.querySelectorAll(DROPPED_TAGS.join(",")).length;
  const styled = doc.querySelector("[style], font, [color], [bgcolor], [class*='color']") !== null;
  const merged = doc.querySelector("td[colspan], td[rowspan], th[colspan], th[rowspan]") !== null;
  const nested = doc.querySelector("table table") !== null;
  return { dropped, styled, merged, nested };
}

const escapeCell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();

const TABLE_MARK = "data-mf-table";

/**
 * Convert every table to a GFM table up front, innermost first, and empty it. Turndown would otherwise walk
 * all of a table's cells once as ordinary content (wasted, and superlinear on big tables) before handing the
 * table to the rule. The result is stored in `tables` and the element keeps only an index marker.
 */
function flattenTables(body: HTMLElement, service: TurndownService, tables: string[]): void {
  for (const table of [...body.querySelectorAll("table")].reverse()) {
    const rows = [...table.querySelectorAll("tr")].filter((tr) => tr.closest("table") === table);
    let markdown = "";
    if (rows.length > 0) {
      const toCells = (tr: Element) =>
        [...tr.children]
          .filter((c) => c.tagName === "TH" || c.tagName === "TD")
          .map((c) => escapeCell(service.turndown(c as HTMLElement)));
      const grid = rows.map(toCells);
      const width = Math.max(1, ...grid.map((r) => r.length));
      const pad = (r: string[]) => [...r, ...Array(width - r.length).fill("")];
      const line = (r: string[]) => `| ${pad(r).join(" | ")} |`;
      const [head, ...rest] = grid;
      markdown = `\n\n${[line(head), line(Array(width).fill("---")), ...rest.map(line)].join("\n")}\n\n`;
    }
    table.setAttribute(TABLE_MARK, String(tables.length));
    tables.push(markdown);
    table.replaceChildren();
  }
}

function createService(counters: { dataImages: number; relativeImages: number }, tables: string[]): TurndownService {
  const service = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "*",
    strongDelimiter: "**",
    hr: "---",
    linkStyle: "inlined",
  });

  service.addRule("strikethrough", {
    filter: ["del", "s", "strike" as keyof HTMLElementTagNameMap],
    replacement: (content) => `~~${content}~~`,
  });

  // Tables are converted ahead of the main pass (see `flattenTables`), which leaves a marker behind.
  service.addRule("gfmTable", {
    filter: (node) => node.nodeName === "TABLE" && (node as Element).hasAttribute(TABLE_MARK),
    replacement: (_content, node) => tables[Number((node as Element).getAttribute(TABLE_MARK))] ?? "",
  });

  service.addRule("images", {
    filter: "img",
    replacement: (_c, node) => {
      const img = node as HTMLImageElement;
      const src = img.getAttribute("src") ?? "";
      const alt = (img.getAttribute("alt") ?? "").replace(/[[\]]/g, "");
      if (src === "" || /^data:/i.test(src)) {
        counters.dataImages++;
        return alt ? t("common.imageAlt", { alt }) : "";
      }
      if (!/^https?:/i.test(src)) counters.relativeImages++;
      return `![${alt}](${src.replace(/ /g, "%20").replace(/\)/g, "%29")})`;
    },
  });

  return service;
}

/** Deeper trees overflow the recursive converter's stack (a crash an attacker could trigger on purpose). */
const MAX_NESTING_DEPTH = 200;

function assertShallow(root: HTMLElement): void {
  // Iterative on purpose: the check itself must not recurse.
  const stack: [Element, number][] = [[root, 0]];
  while (stack.length > 0) {
    const [el, depth] = stack.pop()!;
    if (depth > MAX_NESTING_DEPTH) throw new FileError("too-large", t("import.htmlTooDeep"));
    for (const child of el.children) stack.push([child, depth + 1]);
  }
}

/** Convert an HTML document or fragment to Markdown, sanitising first and reporting what was lost. */
export function htmlToMarkdown(html: string): HtmlConversion {
  const source = new DOMParser().parseFromString(html, "text/html");
  const audit = auditSource(source);

  const body = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: DROPPED_TAGS,
    FORBID_ATTR: ["style"],
    RETURN_DOM: true,
  }) as unknown as HTMLElement;

  assertShallow(body);

  const counters = { dataImages: 0, relativeImages: 0 };
  const tables: string[] = [];
  const service = createService(counters, tables);
  flattenTables(body, service, tables);
  const markdown = service.turndown(body.innerHTML).replace(/\n{3,}/g, "\n\n").trim();

  const warnings: string[] = [];
  if (audit.dropped > 0) warnings.push(t("import.warnDropped", { n: audit.dropped }));
  if (audit.styled) warnings.push(t("import.warnStyles"));
  if (audit.merged) warnings.push(t("import.warnMerged"));
  if (audit.nested) warnings.push(t("import.warnNested"));
  if (counters.dataImages > 0) warnings.push(t("import.warnDataImages", { n: counters.dataImages }));
  if (counters.relativeImages > 0) warnings.push(t("import.warnRelativeImages", { n: counters.relativeImages }));
  if (markdown === "") warnings.push(t("import.warnNoText"));

  return { markdown: markdown === "" ? "" : markdown + "\n", warnings };
}
