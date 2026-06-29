import fs from "node:fs";
import path from "node:path";

const ENTITY_MAP = new Map([
  ["amp", "&"],
  ["apos", "'"],
  ["quot", '"'],
  ["lt", "<"],
  ["gt", ">"],
  ["nbsp", " "],
  ["mdash", "—"],
  ["ndash", "–"],
  ["hellip", "…"],
  ["copy", "©"],
  ["raquo", "»"],
  ["laquo", "«"],
  ["eacute", "é"],
  ["Eacute", "É"],
  ["uuml", "ü"],
  ["Uuml", "Ü"],
  ["ouml", "ö"],
  ["Ouml", "Ö"],
  ["auml", "ä"],
  ["Auml", "Ä"],
  ["iuml", "ï"],
  ["Iuml", "Ï"],
]);

export function readSourceText(rootDir, relativePath) {
  const filePath = path.join(rootDir, relativePath);
  return fs.readFileSync(filePath, "utf8").replace(/\0/g, "");
}

export function decodeHtmlEntities(value) {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    }

    if (entity.startsWith("#")) {
      return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    }

    return ENTITY_MAP.get(entity) ?? match;
  });
}

export function stripTags(value) {
  return decodeHtmlEntities(value.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function slugify(value) {
  return stripTags(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function extractFirstBlock(html, pattern) {
  const match = html.match(pattern);
  return match?.[1] ?? "";
}

function yearFromLabel(yearLabel) {
  const match = yearLabel.match(/\d{4}/);
  return match ? Number.parseInt(match[0], 10) : null;
}

function cleanTitle(rawTitle) {
  return stripTags(rawTitle)
    .replace(/\s+/g, " ")
    .replace(/\s+,/g, ",")
    .trim();
}

export function extractChronologicalStories(html) {
  const listHtml = extractFirstBlock(
    html,
    /composition\.<\/p>\s*<ol>([\s\S]*?)<\/ol>/i,
  );

  const stories = [];
  const itemPattern = /<li>\s*<a href="([^"]+)">([\s\S]*?)<\/a>\s*([\s\S]*?)<\/li>/gi;

  for (const match of listHtml.matchAll(itemPattern)) {
    const [, file, rawTitle, remainder] = match;
    const yearCandidates = [...remainder.matchAll(/\((\d{4}\??|\?)\)/g)];
    const yearLabel = yearCandidates.at(-1)?.[1] ?? "?";

    stories.push({
      file,
      title: cleanTitle(rawTitle),
      year: yearFromLabel(yearLabel),
      yearLabel,
      slug: slugify(`${cleanTitle(rawTitle)} ${path.parse(file).name}`),
      note: stripTags(remainder),
    });
  }

  return stories;
}

export function extractGarnettCollections(html) {
  const collections = [];
  const sectionPattern = /<h2[^>]*>([\s\S]*?)<\/h2>\s*<table[^>]*>([\s\S]*?)<\/table>/gi;

  for (const match of html.matchAll(sectionPattern)) {
    const headingText = stripTags(match[1]).replace(/\s+/g, " ").trim();
    const yearMatch = headingText.match(/^(.*)\((\d{4})\)\s*$/);

    if (!yearMatch) {
      continue;
    }

    const tableHtml = match[2];
    const rowPattern =
      /<tr[^>]*>\s*<td[^>]*>\s*<p[^>]*>(\d+)<\/p>\s*<\/td>\s*<td[^>]*>\s*<p[^>]*><a href="([^"]+)">([\s\S]*?)<\/a><\/p>\s*<\/td>\s*<\/tr>/gi;

    const items = [];
    for (const row of tableHtml.matchAll(rowPattern)) {
      const [, order, file, rawTitle] = row;
      items.push({
        order: Number.parseInt(order, 10),
        title: cleanTitle(rawTitle),
        file,
      });
    }

    collections.push({
      title: yearMatch[1].trim(),
      publicationYear: Number.parseInt(yearMatch[2], 10),
      slug: slugify(yearMatch[1].trim()),
      items,
    });
  }

  return collections;
}

export function parseClosureManifest(tsv) {
  const lines = tsv.trim().split(/\r?\n/);
  const [header, ...rows] = lines;
  const columns = header.split("\t");

  return rows.map((line) => {
    const values = line.split("\t");
    const record = {};

    columns.forEach((column, index) => {
      const value = values[index] ?? "";
      const key =
        column === "original_url"
          ? "originalUrl"
          : column === "snapshot_ts"
            ? "snapshotTs"
            : column === "local_page"
              ? "localPage"
              : column === "fetch_status"
                ? "fetchStatus"
                : column;
      record[key] = value;
    });

    return record;
  });
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripLeadingChrome(bodyHtml) {
  let output = bodyHtml;
  let previous;

  do {
    previous = output;
    output = output
      .replace(
        /^\s*<p[^>]*>\s*(?:<font[^>]*>\s*)?(?:<strong>\s*)?(?:(?:<a[^>]*>[^<]*<\/a>|[|&nbsp;\s])+)(?:<\/strong>\s*)?(?:<\/font>\s*)?<\/p>\s*/i,
        "",
      )
      .replace(
        /^\s*<tt[\s\S]*?(?:Next&gt;|&lt;Prev|End|\^Top)[\s\S]*?<\/tt>\s*/i,
        "",
      )
      .replace(
        /^\s*<strong>[\s\S]*?(?:Next&gt;|&lt;Prev|End|\^Top)[\s\S]*?<\/strong>\s*/i,
        "",
      )
      .replace(/^\s*(?:<hr[^>]*>\s*)+/i, "")
      .replace(
        /^\s*(?:<font[^>]*>\s*)?<p[^>]*class=["']?s["']?[^>]*>[\s\S]*?<\/p>\s*(?:<\/font>\s*)?/i,
        "",
      )
      .replace(
        /^\s*(?:<font[^>]*>\s*)?<p[^>]*>\s*from\s+<cite[\s\S]*?<\/p>\s*(?:<\/font>\s*)?/i,
        "",
      )
      .replace(/^\s*<p[^>]*>\s*\[[\s\S]*?<\/p>\s*/i, "")
      .replace(/^\s*(?:<pre>\s*(?:\.)?\s*<\/pre>\s*)+/i, "")
      .replace(/^\s*(?:<blockquote>\s*){1,2}/i, "")
      .replace(/^\s*(?:<br[^>]*>\s*)+/i, "")
      .replace(/^\s*<h2[^>]*>[\s\S]*?\b\d{4}\b[\s\S]*?<\/h2>\s*/i, "");
  } while (output !== previous);

  return output;
}

function stripTrailingChrome(bodyHtml) {
  let output = bodyHtml;
  let previous;

  do {
    previous = output;
    output = output
      .replace(/\s*(?:<pre>\s*(?:\.)?\s*<\/pre>|<br[^>]*>|<p[^>]*>\s*<\/p>)+\s*$/i, "")
      .replace(
        /\s*<p[^>]*>\s*(?:<font[^>]*>\s*)?(?:<strong>\s*)?(?:(?:<a[^>]*>[^<]*<\/a>|<br[^>]*>|[|&nbsp;\s])+)(?:<\/strong>\s*)?(?:<\/font>\s*)?<\/p>\s*$/i,
        "",
      )
      .replace(
        /\s*(?:<tt[\s\S]*?(?:Next&gt;|&lt;Prev|End|\^Top)[\s\S]*?<\/tt>|<strong>[\s\S]*?(?:Next&gt;|&lt;Prev|End|\^Top)[\s\S]*?<\/strong>)\s*$/i,
        "",
      )
      .replace(/\s*(?:<\/blockquote>\s*)+(?:<hr[^>]*>\s*)*$/i, "")
      .replace(/\s*(?:<hr[^>]*>\s*)+(?:<\/blockquote>\s*)*$/i, "")
      .replace(/\s*(?:<p[^>]*>\s*)?<hr[^>]*>\s*(?:<\/p>\s*)*$/i, "")
      .replace(/\s*(?:<\/blockquote>\s*){1,3}\s*$/i, "");
  } while (output !== previous);

  return output;
}

function stripDocumentHeadings(bodyHtml, title) {
  let output = bodyHtml;
  const titlePattern = escapeRegex(title).replace(/\s+/g, "\\s+");

  output = output.replace(
    new RegExp(
      `<h[12][^>]*>\\s*(?:<center>)?\\s*${titlePattern}\\s*(?:<\\/center>)?\\s*<\\/h[12]>`,
      "i",
    ),
    "",
  );
  output = output.replace(
    /(?:<p[^>]*>\s*)?<h[23][^>]*>\s*(?:<center>)?\s*by[\s\S]*?Anton\s+Chekhov[\s\S]*?<\/h[23]>\s*(?:<\/center>)?\s*(?:<\/p>)?/i,
    "",
  );
  output = output.replace(
    /<h2[^>]*>\s*By[\s\S]*?Anton\s+Chekhov[\s\S]*?<\/h2>/i,
    "",
  );
  output = output.replace(
    /<h1[^>]*>\s*Lady with Lapdog\s*<\/h1>/i,
    "",
  );

  return output;
}

function stripPresentationalNoise(bodyHtml) {
  return bodyHtml
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .replace(/<\/?(html|body)[^>]*>/gi, "")
    .replace(/<\/?font[^>]*>/gi, "")
    .replace(/<\/?center>/gi, "")
    .replace(/<pre>\s*<\/pre>/gi, "")
    .replace(/<pb[^>]*><\/pb>/gi, "")
    .replace(/<a\s+name=(["'])([^"'#]+)\1\s+href=(["'])[^"']*#\2\3[^>]*>([\s\S]*?)<\/a>/gi, '<span id="$2">$4</span>')
    .replace(/<a\s+href=(["'])#([^"']+)\1\s+name=(["'])\2\3[^>]*>([\s\S]*?)<\/a>/gi, '<span id="$2">$4</span>')
    .replace(/\s(?:align|bgcolor|text|link|alink|vlink|width|height|border|cellpadding|cellspacing|summary|nowrap|marginwidth|marginheight|leftmargin|topmargin|valign)="[^"]*"/gi, "")
    .replace(/\s(?:align|bgcolor|text|link|alink|vlink|width|height|border|cellpadding|cellspacing|summary|nowrap|marginwidth|marginheight|leftmargin|topmargin|valign)='[^']*'/gi, "")
    .replace(/\r/g, "")
    .trim();
}

export function sanitizeDocumentHtml(html, { title }) {
  const bodyHtml = extractFirstBlock(html, /<body[^>]*>([\s\S]*?)<\/body>/i) || html;
  const withoutChrome = stripLeadingChrome(bodyHtml);
  const withoutHeadings = stripDocumentHeadings(withoutChrome, title).replace(
    /^\s*<h2[^>]*>[\s\S]*?\b\d{4}\b[\s\S]*?<\/h2>\s*/i,
    "",
  );
  return stripPresentationalNoise(stripTrailingChrome(withoutHeadings))
    .replace(/\s*(?:<\/blockquote>\s*)+(?:<hr[^>]*>\s*)*$/i, "")
    .replace(/\s*(?:<hr[^>]*>\s*)+(?:<\/blockquote>\s*)*$/i, "")
    .replace(/\s*(?:<hr[^>]*>\s*)+$/i, "")
    .trim();
}

export function markdownToHtml(markdown) {
  const lines = markdown.replace(/\r/g, "").trim().split("\n");
  const html = [];
  let inList = false;
  let inCode = false;

  function closeList() {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  }

  function closeCode() {
    if (inCode) {
      html.push("</code></pre>");
      inCode = false;
    }
  }

  for (const line of lines) {
    if (line.startsWith("```")) {
      closeList();
      if (inCode) {
        closeCode();
      } else {
        html.push("<pre><code>");
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      html.push(
        line
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;"),
      );
      html.push("\n");
      continue;
    }

    if (!line.trim()) {
      closeList();
      continue;
    }

    if (line.startsWith("# ")) {
      closeList();
      html.push(`<h2>${line.slice(2)}</h2>`);
      continue;
    }

    if (line.startsWith("## ")) {
      closeList();
      html.push(`<h3>${line.slice(3)}</h3>`);
      continue;
    }

    if (line.startsWith("- ")) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${line.slice(2)}</li>`);
      continue;
    }

    closeList();
    if (line.startsWith("```")) {
      continue;
    }

    const paragraph = line
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html.push(`<p>${paragraph}</p>`);
  }

  closeList();
  closeCode();

  return html.join("\n");
}
