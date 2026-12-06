import MarkdownIt from "markdown-it";
import DOMPurify from "dompurify";

/**
 * Single shared render configuration. Raw HTML in the source is disabled (it is shown as
 * escaped text) and the output is additionally sanitised, so preview never executes scripts.
 * Phase 3 HTML export must reuse this function so preview and export agree.
 */
const md = new MarkdownIt({ html: false, linkify: true, breaks: false, typographer: false });

// Open external links safely.
const defaultLinkOpen =
  md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet("rel", "noopener noreferrer");
  tokens[idx].attrSet("target", "_blank");
  return defaultLinkOpen(tokens, idx, options, env, self);
};

const PURIFY_CONFIG = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ["style", "form", "input", "button", "iframe", "object", "embed"],
  FORBID_ATTR: ["style", "srcset"],
  ADD_ATTR: ["target"],
};

let lastParse: { source: string; tokens: ReturnType<typeof md.parse> } | undefined;

/**
 * Token stream from the same parser, for exporters that need structure (e.g. plain text).
 * The last result is reused, so the preview, outline and image scan of one document share one parse.
 * Callers must treat the tokens as read-only.
 */
export const parseMarkdown = (source: string) => {
  if (lastParse?.source !== source) lastParse = { source, tokens: md.parse(source, {}) };
  return lastParse.tokens;
};

export function renderMarkdown(source: string): string {
  return DOMPurify.sanitize(md.render(source), PURIFY_CONFIG) as unknown as string;
}

/** A reference definition (`[id]: url`) can affect other blocks, so such documents are rendered whole. */
const HAS_REFERENCE_DEF = /^ {0,3}\[[^\]\n]+\]:/m;

/** Cache capacity is measured in characters (key + html), so one huge document cannot thrash it. */
const BLOCK_CACHE_CHARS = 24_000_000;
const blockCache = new Map<string, string>();
let blockCacheChars = 0;

function remember(key: string, html: string): string {
  blockCacheChars += key.length + html.length;
  blockCache.set(key, html);
  for (const [oldKey, oldHtml] of blockCache) {
    if (blockCacheChars <= BLOCK_CACHE_CHARS || oldKey === key) break;
    blockCache.delete(oldKey);
    blockCacheChars -= oldKey.length + oldHtml.length;
  }
  return html;
}

/**
 * Render for the live preview, block by block. Each top-level block is rendered, sanitised and
 * post-processed (`finish`) only if its source text has not been seen before, so an edit costs time
 * proportional to the blocks it touched instead of the whole document (parsing stays linear but is cheap;
 * sanitising is what dominates). `variant` names anything `finish` depends on (e.g. the UI language).
 * The result equals `finish(renderMarkdown(source))` because top-level blocks are independent.
 */
export function renderMarkdownBlocks(source: string, finish: (html: string) => string = (h) => h, variant = ""): string {
  const starts = HAS_REFERENCE_DEF.test(source)
    ? []
    : parseMarkdown(source)
        .filter((tok) => tok.level === 0 && tok.map && tok.nesting >= 0 && tok.block)
        .map((tok) => tok.map![0]);
  const unique = [...new Set(starts)];
  if (unique.length < 2) return finish(renderMarkdown(source));

  const lines = source.split("\n");
  unique[0] = 0; // leading blank lines belong to the first block
  const out: string[] = [];
  for (let i = 0; i < unique.length; i++) {
    const chunk = lines.slice(unique[i], unique[i + 1] ?? lines.length).join("\n");
    const key = `${variant}\u0000${chunk}`;
    const hit = blockCache.get(key);
    if (hit !== undefined) {
      // Refresh recency.
      blockCache.delete(key);
      blockCache.set(key, hit);
      out.push(hit);
    } else {
      out.push(remember(key, finish(renderMarkdown(chunk))));
    }
  }
  return out.join("");
}
