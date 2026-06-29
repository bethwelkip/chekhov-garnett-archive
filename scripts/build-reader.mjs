import fs from "node:fs";
import path from "node:path";
import {
  decodeHtmlEntities,
  extractChronologicalStories,
  extractGarnettCollections,
  markdownToHtml,
  parseClosureManifest,
  readSourceText,
  sanitizeDocumentHtml,
  slugify,
} from "./lib/reader-data.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..");

const RESOURCE_DOCUMENTS = [
  {
    title: "Source & Attribution",
    description: "Where the archive came from, how it was mirrored, and the baseline copyright note.",
    sourcePath: "SOURCE.md",
    format: "markdown",
    route: "/resources/source-attribution.html",
    kind: "Reference note",
    author: "Archive notes",
  },
  {
    title: "Archive Catalog",
    description: "Inventory of the core Garnett set, additional titles, and reference materials.",
    sourcePath: "CATALOG.md",
    format: "markdown",
    route: "/resources/archive-catalog.html",
    kind: "Reference note",
    author: "Archive notes",
  },
  {
    title: "Reminiscences of Chekhov - Maxim Gorky",
    description: "Maxim Gorky's account of Chekhov, preserved from the local archive.",
    sourcePath: "site/gorky.htm",
    format: "html",
    route: "/resources/reminiscences-gorky.html",
    kind: "Reminiscence",
    author: "Maxim Gorky",
  },
  {
    title: "Reminiscences of Chekhov - Alexander Kuprin",
    description: "Alexander Kuprin on Chekhov, recast in the new reading layout.",
    sourcePath: "site/kuprin.htm",
    format: "html",
    route: "/resources/reminiscences-kuprin.html",
    kind: "Reminiscence",
    author: "Alexander Kuprin",
  },
  {
    title: "Reminiscences of Chekhov - I. A. Bunin",
    description: "I. A. Bunin's recollections in the shared reading template.",
    sourcePath: "site/bunin.htm",
    format: "html",
    route: "/resources/reminiscences-bunin.html",
    kind: "Reminiscence",
    author: "I. A. Bunin",
  },
  {
    title: "Oblomov",
    description: "Supplemental non-Chekhov text retained in the archive and surfaced in the new reader.",
    sourcePath: "site/oblomov.htm",
    format: "html",
    route: "/resources/oblomov.html",
    kind: "Supplemental text",
    author: "Ivan Goncharov",
  },
];

const RAW_RESOURCE_LINKS = [
  {
    title: "Anton Chekhov Essay Hub",
    description: "Archived essay and quotes hub retained in its original raw HTML form.",
    href: "/site/resources/anton_chekhov_essay.html",
    kind: "Raw archive page",
  },
  {
    title: "NYU LitMed Chekhov",
    description: "Medical humanities reference page preserved from the archive source.",
    href: "/site/resources/litmed_chekhov.html",
    kind: "Raw archive page",
  },
  {
    title: "Original Local Library",
    description: "The original index page preserved alongside the new reader front end.",
    href: "/site/library.html",
    kind: "Raw archive page",
  },
];

const FEATURED_TITLES = [
  "The Lady with a Dog",
  "Ward No. 6",
  "The Steppe",
  "The Black Monk",
  "Gooseberries",
  "The Darling",
];

const SPECIAL_ROUTE_MAP = new Map([
  ["index.html", "/"],
  ["site/library.html", "/site/library.html"],
  ["library.html", "/"],
  ["garnett.htm", "/stories/index.html#core-garnett"],
  ["site/garnett.htm", "/stories/index.html#core-garnett"],
  ["chekhov.html", "/stories/index.html#chronological-archive"],
  ["site/chekhov.html", "/stories/index.html#chronological-archive"],
  ["closure/index.html", "/archive/index.html"],
  ["site/closure/index.html", "/archive/index.html"],
]);

function ensureDir(relativePath) {
  fs.mkdirSync(path.join(repoRoot, relativePath), { recursive: true });
}

function write(relativePath, content) {
  const filePath = path.join(repoRoot, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function copyTemplateAsset(fileName) {
  const source = path.join(repoRoot, "templates", "reader", fileName);
  const target = path.join(repoRoot, "assets", fileName);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}

function normalizeTitle(value) {
  return decodeHtmlEntities(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function titleVariants(title) {
  const variants = new Set([normalizeTitle(title)]);

  variants.add(normalizeTitle(title.replace(/\ba\b/gi, "the")));
  variants.add(normalizeTitle(title.replace(/\bthe\b/gi, "a")));
  variants.add(normalizeTitle(title.replace(/\bwith a dog\b/gi, "with the dog")));
  variants.add(normalizeTitle(title.replace(/\bwith the dog\b/gi, "with a dog")));
  variants.add(normalizeTitle(title.replace(/\blady with lapdog\b/gi, "the lady with a dog")));
  variants.add(normalizeTitle(title.replace(/\blady with a dog\b/gi, "lady with lapdog")));

  return variants;
}

function relativeSource(file) {
  return file.startsWith("site/") ? file : `site/${file}`;
}

function htmlWordCount(html) {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " "))
    .split(/\s+/)
    .filter(Boolean).length;
}

function extractLocalNextTargets(sourceHtml, sourcePath) {
  const sourceDirectory = path.posix.dirname(sourcePath);

  return [
    ...new Set(
      [...sourceHtml.matchAll(/<a href="([^"]+)">Next&gt;<\/a>/gi)]
        .map((match) => match[1])
        .filter((target) => target && !/^(?:https?:|mailto:|javascript:|data:|#)/i.test(target))
        .map((target) => path.posix.normalize(path.posix.join(sourceDirectory, target.replace(/^\.\//, "")))),
    ),
  ];
}

function stripStoryAppendix(bodyHtml) {
  const stripped = /\[Return to the index\]/i.test(bodyHtml)
    ? bodyHtml
        .replace(/\s*<p>\s*notes\b[\s\S]*$/i, "")
        .replace(/\s*<a[^>]*>\[Return to the index\][\s\S]*$/i, "")
    : bodyHtml;

  return stripped.replace(/\s*<p>\s*<hr[^>]*>\s*$/i, "").trim();
}

function buildStoryDocument(entry) {
  const sourcePath = relativeSource(entry.file);
  const sourceHtml = readSourceText(repoRoot, sourcePath);
  const sourceBase = path.parse(entry.file).name;
  const slug = slugify(`${entry.title} ${sourceBase}`);
  const bodyHtml = stripStoryAppendix(sanitizeDocumentHtml(sourceHtml, { title: entry.title }));

  return {
    slug,
    route: `/stories/${slug}.html`,
    title: entry.title,
    kind: entry.kind ?? "Story",
    sourcePath,
    description: entry.description ?? "",
    author: "Anton Chekhov",
    translator: entry.translator ?? "Constance Garnett",
    year: entry.year ?? null,
    yearLabel: entry.yearLabel ?? "",
    collectionTitle: entry.collectionTitle ?? null,
    collectionYear: entry.collectionYear ?? null,
    section: entry.section,
    contentSourcePath: sourcePath,
    bodyHtml,
    bodyWordCount: htmlWordCount(bodyHtml),
    missingNextTargets: extractLocalNextTargets(sourceHtml, sourcePath).filter(
      (target) => !fs.existsSync(path.join(repoRoot, target)),
    ),
  };
}

function reconcileDuplicateStoryDocuments(storyDocuments) {
  const groups = new Map();

  for (const document of storyDocuments) {
    const key = normalizeTitle(document.title);
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(document);
  }

  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }

    const best = [...group].sort((left, right) => right.bodyWordCount - left.bodyWordCount)[0];
    if (!best || best.bodyWordCount < 5000) {
      continue;
    }

    for (const document of group) {
      if (document === best) {
        continue;
      }

      const substantiallyShorter = document.bodyWordCount < best.bodyWordCount * 0.5;
      const hasMissingContinuation = document.missingNextTargets.length > 0;

      if (!substantiallyShorter && !hasMissingContinuation) {
        continue;
      }

      document.contentSourcePath = best.contentSourcePath;
      document.bodyHtml = best.bodyHtml;
      document.bodyWordCount = best.bodyWordCount;
      document.repairReason = hasMissingContinuation ? "missing-continuation" : "short-duplicate";
    }
  }
}

function buildResourceDocument(config) {
  const sourceText = readSourceText(repoRoot, config.sourcePath);
  const slug = path.posix.basename(config.route, ".html");
  const bodyHtml =
    config.format === "markdown"
      ? markdownToHtml(sourceText)
      : sanitizeDocumentHtml(sourceText, { title: config.title });

  return {
    slug,
    route: config.route,
    title: config.title,
    kind: config.kind,
    sourcePath: config.sourcePath,
    description: config.description,
    author: config.author,
    bodyHtml,
  };
}

function buildStoryIndexData() {
  const chronological = extractChronologicalStories(readSourceText(repoRoot, "site/chekhov.html")).map(
    (entry) =>
      buildStoryDocument({
        ...entry,
        kind: "Story",
        section: "chronological",
        translator: "Archived translation",
      }),
  );

  const garnettCollections = extractGarnettCollections(readSourceText(repoRoot, "site/garnett.htm"));
  const garnettDocuments = garnettCollections.flatMap((collection) =>
    collection.items.map((item) =>
      buildStoryDocument({
        ...item,
        kind: "Story",
        section: "garnett",
        collectionTitle: collection.title,
        collectionYear: collection.publicationYear,
      }),
    ),
  );

  return { chronological, garnettCollections, garnettDocuments };
}

function decadeLabel(year) {
  if (!year) {
    return "Undated";
  }

  return `${Math.floor(year / 10) * 10}s`;
}

function groupChronologicalStories(stories) {
  const groups = new Map();

  for (const story of stories) {
    const label = decadeLabel(story.year);
    if (!groups.has(label)) {
      groups.set(label, []);
    }
    groups.get(label).push(story);
  }

  return [...groups.entries()];
}

function formatWaybackTimestamp(value) {
  if (!value || value === "-") {
    return "-";
  }

  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

function statusLabel(value) {
  return value === "ok" ? "Recovered" : "Missing";
}

function statusClass(value) {
  return value === "ok" ? "status-good" : "status-muted";
}

function routeToFilePath(route) {
  return route === "/" ? "index.html" : route.replace(/^\//, "");
}

function relativeHref(fromRoute, toRoute) {
  if (!toRoute || /^(?:[a-z]+:|#)/i.test(toRoute)) {
    return toRoute;
  }

  const [baseRoute, rawHash] = toRoute.split("#");
  const hash = rawHash ? `#${rawHash}` : "";
  const fromFile = routeToFilePath(fromRoute);
  const targetFile = routeToFilePath(baseRoute || fromRoute);
  const fromDirectory = path.posix.dirname(fromFile);
  const relativePath = path.posix.relative(fromDirectory, targetFile) || path.posix.basename(targetFile);
  return `${relativePath}${hash}`;
}

function localizeContentLinks(html, currentRoute) {
  return html.replace(/href=(["'])(\/[^"']*)\1/gi, (match, quote, href) => {
    return `href=${quote}${relativeHref(currentRoute, href)}${quote}`;
  });
}

function renderNav(activeNav, currentRoute) {
  const items = [
    { href: "/", label: "Library", key: "library" },
    { href: "/stories/index.html", label: "Stories", key: "stories" },
    { href: "/archive/index.html", label: "Archive", key: "archive" },
    { href: "/resources/index.html", label: "Resources", key: "resources" },
  ];

  return `
    <header class="site-header">
      <div class="shell topbar">
        <a class="brand" href="${relativeHref(currentRoute, "/")}">
          <span class="brand-mark">Chekhov</span>
          <span class="brand-subtitle">Stories Archive</span>
        </a>
        <nav class="primary-nav" aria-label="Primary">
          <ul>
            ${items
              .map(
                (item) => `
                  <li>
                    <a href="${relativeHref(currentRoute, item.href)}" class="${item.key === activeNav ? "active" : ""}">${item.label}</a>
                  </li>
                `,
              )
              .join("")}
          </ul>
          <button
            type="button"
            class="theme-toggle"
            data-theme-toggle
            aria-label="Toggle light and dark mode"
          >
            <span class="theme-toggle-sun" aria-hidden="true">Light</span>
            <span class="theme-toggle-moon" aria-hidden="true">Dark</span>
          </button>
        </nav>
      </div>
    </header>
  `;
}

function renderFooter(currentRoute) {
  return `
    <footer class="site-footer">
      <div class="shell footer-grid">
        <section>
          <h2>Chekhov Stories Archive</h2>
          <p>
            A reading room for the stories, essays, and letters of Anton Pavlovich Chekhov
            (1860-1904), rebuilt from the local archive with a reusable reading interface.
          </p>
        </section>
        <section>
          <p class="eyebrow">Read</p>
          <ul class="footer-links">
            <li><a href="${relativeHref(currentRoute, "/stories/index.html")}">Story index</a></li>
            <li><a href="${relativeHref(currentRoute, "/archive/index.html")}">External archive</a></li>
            <li><a href="${relativeHref(currentRoute, "/resources/index.html")}">Editorial notes</a></li>
          </ul>
        </section>
        <section>
          <p class="eyebrow">About</p>
          <p>
            The raw archive remains in <code>site/</code>. The reader pages are generated from modular
            data files so the same UI can render every story consistently.
          </p>
        </section>
      </div>
    </footer>
  `;
}

function renderLayout({
  pageTitle,
  description,
  activeNav,
  routePath,
  content,
  showProgress = false,
  bodyClass = "",
}) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${pageTitle}</title>
  <meta name="description" content="${description}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link
    rel="stylesheet"
    href="https://fonts.googleapis.com/css2?family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,500;0,8..60,600;1,8..60,400;1,8..60,500&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&family=Atkinson+Hyperlegible:wght@400;700&display=swap"
  />
  <link rel="stylesheet" href="${relativeHref(routePath, "/assets/styles.css")}" />
  <script>
    (function () {
      try {
        var stored = localStorage.getItem("chekhov-theme");
        var dark = stored ? stored === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
        if (dark) document.documentElement.classList.add("dark");
      } catch (error) {}
    })();
  </script>
</head>
<body class="${bodyClass}" data-progress-page="${showProgress ? "true" : "false"}">
  <div class="reading-progress" data-reading-progress aria-hidden="true"><span></span></div>
  ${renderNav(activeNav, routePath)}
  <main class="page-main">
    ${content}
  </main>
  ${renderFooter(routePath)}
  <script src="${relativeHref(routePath, "/assets/app.js")}"></script>
</body>
</html>`;
}

function renderBreadcrumbs(items, currentRoute) {
  return `
    <nav class="breadcrumbs" aria-label="Breadcrumb">
      <ol>
        ${items
          .map((item, index) => {
            const node = item.href
              ? `<a href="${relativeHref(currentRoute, item.href)}">${item.label}</a>`
              : `<span>${item.label}</span>`;
            return `
              <li>
                ${index > 0 ? '<span class="crumb-separator">/</span>' : ""}
                ${node}
              </li>
            `;
          })
          .join("")}
      </ol>
    </nav>
  `;
}

function renderStoryRow(document, trailing, currentRoute) {
  return `
    <li>
      <a class="story-row" href="${relativeHref(currentRoute, document.route)}">
        <span class="story-row-main">
          <span class="story-title">${document.title}</span>
          ${
            document.collectionTitle
              ? `<span class="story-note">${document.collectionTitle}</span>`
              : document.description
                ? `<span class="story-note">${document.description}</span>`
                : ""
          }
        </span>
        <span class="story-trailing">${trailing}</span>
      </a>
    </li>
  `;
}

function renderHomePage({ featured, chronological, garnettCount, archiveCount, resourceCount }) {
  return renderLayout({
    pageTitle: "Chekhov Stories Archive",
    description:
      "A quiet reading room for Chekhov stories, essays, reminiscences, and archive notes.",
    activeNav: "library",
    routePath: "/",
    content: `
      <section class="hero shell">
        <h1>Chekhov <span>Stories Archive</span></h1>
        <p class="hero-copy">
          Public-domain translations, archive notes, and recovered reference pages recast in a
          reading-first interface with light and dark mode.
        </p>
        <div class="hero-stats">
          <div><strong>${garnettCount}</strong><span>Garnett stories</span></div>
          <div><strong>${chronological.length}</strong><span>dated archive texts</span></div>
          <div><strong>${archiveCount}</strong><span>closure records</span></div>
        </div>
      </section>

      <section class="shell section-block">
        <h2 class="eyebrow">Selected stories</h2>
        <div class="featured-grid">
          ${featured
            .map(
              (story) => `
                <a class="featured-card" href="${relativeHref("/", story.route)}">
                  <span class="featured-title">${story.title}</span>
                  <span class="featured-year">${story.yearLabel || story.collectionYear || ""}</span>
                </a>
              `,
            )
            .join("")}
        </div>
        <div class="section-action">
          <a class="ghost-button" href="${relativeHref("/", "/stories/index.html")}">Browse the full collection</a>
        </div>
      </section>

      <section class="section-grid-wrap">
        <div class="shell section-grid">
          <a class="section-card" href="${relativeHref("/", "/stories/index.html")}">
            <p class="eyebrow">Story index</p>
            <h3>Browse the archive</h3>
            <p>
              Dated story listings from the broader archive, plus the complete 201-story Garnett
              collection grouped by English publication volume.
            </p>
          </a>
          <a class="section-card" href="${relativeHref("/", "/archive/index.html")}">
            <p class="eyebrow">External archive</p>
            <h3>Recovered references</h3>
            <p>
              ${archiveCount} Wayback and closure records, with local copies and recovery status.
            </p>
          </a>
          <a class="section-card" href="${relativeHref("/", "/resources/index.html")}">
            <p class="eyebrow">Resources</p>
            <h3>Notes and reminiscences</h3>
            <p>
              Archive notes, source attribution, memoirs by Gorky, Kuprin, and Bunin, plus
              supplemental reading.
            </p>
          </a>
        </div>
      </section>

      <section class="shell epigraph-block">
        <blockquote>
          "Don't tell me the moon is shining; show me the glint of light on broken glass."
        </blockquote>
        <p>- Anton Chekhov</p>
      </section>
    `,
  });
}

function renderStoriesPage({ chronological, garnettCollections }) {
  const chronologicalGroups = groupChronologicalStories(chronological);
  const currentRoute = "/stories/index.html";

  return renderLayout({
    pageTitle: "Stories & Essays - Chekhov Stories Archive",
    description:
      "Chronological archive entries and the complete Garnett collection, presented in a reading-first index.",
    activeNav: "stories",
    routePath: currentRoute,
    content: `
      <section class="shell page-section">
        ${renderBreadcrumbs([
          { label: "Library", href: "/" },
          { label: "Story index" },
        ], currentRoute)}
        <header class="page-header">
          <h1>Stories & Essays</h1>
          <p>
            ${chronological.length + garnettCollections.reduce((sum, group) => sum + group.items.length, 0)}
            readable documents, rendered through the same archive UI.
          </p>
        </header>

        <section class="list-section" id="chronological-archive">
          <div class="section-heading">
            <p class="eyebrow">Chronological archive</p>
            <h2>Dated stories from the wider Chekhov archive</h2>
          </div>
          ${chronologicalGroups
            .map(
              ([label, stories]) => `
                <section class="story-group">
                  <h3 class="group-label">${label}</h3>
                  <ul class="story-list">
                    ${stories
                      .map((story) => renderStoryRow(story, story.yearLabel || "Undated", currentRoute))
                      .join("")}
                  </ul>
                </section>
              `,
            )
            .join("")}
        </section>

        <section class="list-section" id="core-garnett">
          <div class="section-heading">
            <p class="eyebrow">Core collection</p>
            <h2>The 201-story Garnett archive</h2>
          </div>
          ${garnettCollections
            .map(
              (collection) => `
                <section class="story-group">
                  <h3 class="group-label">${collection.title} <span>${collection.publicationYear}</span></h3>
                  <ul class="story-list">
                    ${collection.items
                      .map((item) => renderStoryRow(item.document, `No. ${item.order}`, currentRoute))
                      .join("")}
                  </ul>
                </section>
              `,
            )
            .join("")}
        </section>
      </section>
    `,
  });
}

function renderStoryPage(document, navigation) {
  const currentRoute = document.route;
  const metadata = [
    document.author,
    document.yearLabel ? `Year: ${document.yearLabel}` : null,
    document.translator ? `Translation: ${document.translator}` : null,
    document.collectionTitle
      ? `Collection: ${document.collectionTitle}${document.collectionYear ? ` (${document.collectionYear})` : ""}`
      : null,
  ].filter(Boolean);

  return renderLayout({
    pageTitle: `${document.title} - Chekhov Stories Archive`,
    description: document.description || `Read ${document.title} in the Chekhov Stories Archive.`,
    activeNav: "stories",
    routePath: currentRoute,
    showProgress: true,
    bodyClass: "page-story",
    content: `
      <section class="shell story-page">
        ${renderBreadcrumbs([
          { label: "Library", href: "/" },
          { label: "Story index", href: "/stories/index.html" },
          { label: document.title },
        ], currentRoute)}
        <article class="story-article">
          <header class="story-header">
            <p class="eyebrow">${document.kind}</p>
            <h1>${document.title}</h1>
            <ul class="story-metadata">
              ${metadata.map((item) => `<li>${item}</li>`).join("")}
            </ul>
            <p class="source-note">
              Source file:
              <a href="${relativeHref(currentRoute, `/${document.contentSourcePath ?? document.sourcePath}`)}">${document.contentSourcePath ?? document.sourcePath}</a>
            </p>
          </header>

          <div class="prose-reading">
            ${localizeContentLinks(document.bodyHtml, currentRoute)}
          </div>

          <nav class="story-pagination" aria-label="Story navigation">
            <a href="${relativeHref(currentRoute, "/stories/index.html")}">Back to story index</a>
            ${
              navigation.next
                ? `<a href="${relativeHref(currentRoute, navigation.next.route)}">Next: ${navigation.next.title}</a>`
                : '<span class="story-pagination-end">End of collection</span>'
            }
          </nav>
        </article>
      </section>
    `,
  });
}

function renderResourcesPage({ resourceDocuments }) {
  const currentRoute = "/resources/index.html";
  const editorialCards = resourceDocuments.filter((document) =>
    document.kind === "Reference note" || document.kind === "Supplemental text",
  );
  const reminiscenceCards = resourceDocuments.filter((document) => document.kind === "Reminiscence");

  return renderLayout({
    pageTitle: "Resources - Chekhov Stories Archive",
    description:
      "Reference notes, source attribution, reminiscences, and supplemental reading for the Chekhov archive.",
    activeNav: "resources",
    routePath: currentRoute,
    content: `
      <section class="shell page-section">
        ${renderBreadcrumbs([
          { label: "Library", href: "/" },
          { label: "Resources" },
        ], currentRoute)}
        <header class="page-header">
          <h1>Secondary Resources</h1>
          <p>
            Notes about the archive itself, memoirs about Chekhov, and preserved raw reference pages.
          </p>
        </header>

        <section class="resource-section">
          <div class="section-heading">
            <p class="eyebrow">Editorial notes</p>
            <h2>Archive context and documentation</h2>
          </div>
          <div class="resource-grid">
            ${editorialCards
              .map(
                (document) => `
                  <article class="resource-card">
                    <p class="eyebrow">${document.kind}</p>
                    <h3>${document.title}</h3>
                    <p>${document.description}</p>
                    <a href="${relativeHref(currentRoute, document.route)}">Open resource</a>
                  </article>
                `,
              )
              .join("")}
          </div>
        </section>

        <section class="resource-section">
          <div class="section-heading">
            <p class="eyebrow">Reminiscences</p>
            <h2>Voices around Chekhov</h2>
          </div>
          <div class="resource-grid">
            ${reminiscenceCards
              .map(
                (document) => `
                  <article class="resource-card">
                    <p class="eyebrow">${document.author}</p>
                    <h3>${document.title}</h3>
                    <p>${document.description}</p>
                    <a href="${relativeHref(currentRoute, document.route)}">Read memoir</a>
                  </article>
                `,
              )
              .join("")}
          </div>
        </section>

        <section class="resource-section">
          <div class="section-heading">
            <p class="eyebrow">Raw archive pages</p>
            <h2>Preserved original reference surfaces</h2>
          </div>
          <div class="resource-grid">
            ${RAW_RESOURCE_LINKS
              .map(
                (link) => `
                  <article class="resource-card">
                    <p class="eyebrow">${link.kind}</p>
                    <h3>${link.title}</h3>
                    <p>${link.description}</p>
                    <a href="${relativeHref(currentRoute, link.href)}">Open original page</a>
                  </article>
                `,
              )
              .join("")}
          </div>
        </section>

        <aside class="note-panel">
          <p class="eyebrow">Citation format</p>
          <p>
            For archive citations, include the story title, translator when known, the preserved source
            file, and the access date for any recovered external references.
          </p>
          <a href="${relativeHref(currentRoute, "/archive/index.html")}">View closure records</a>
        </aside>
      </section>
    `,
  });
}

function renderResourceDocumentPage(document) {
  const currentRoute = document.route;
  return renderLayout({
    pageTitle: `${document.title} - Chekhov Stories Archive`,
    description: document.description,
    activeNav: "resources",
    routePath: currentRoute,
    showProgress: true,
    bodyClass: "page-story",
    content: `
      <section class="shell story-page">
        ${renderBreadcrumbs([
          { label: "Library", href: "/" },
          { label: "Resources", href: "/resources/index.html" },
          { label: document.title },
        ], currentRoute)}
        <article class="story-article">
          <header class="story-header">
            <p class="eyebrow">${document.kind}</p>
            <h1>${document.title}</h1>
            <ul class="story-metadata">
              <li>${document.author}</li>
            </ul>
            <p class="source-note">
              Source file:
              <a href="${relativeHref(currentRoute, `/${document.sourcePath}`)}">${document.sourcePath}</a>
            </p>
          </header>

          <div class="prose-reading">
            ${localizeContentLinks(document.bodyHtml, currentRoute)}
          </div>

          <nav class="story-pagination" aria-label="Resource navigation">
            <a href="${relativeHref(currentRoute, "/resources/index.html")}">Back to resources</a>
          </nav>
        </article>
      </section>
    `,
  });
}

function renderArchivePage(rows) {
  const currentRoute = "/archive/index.html";
  return renderLayout({
    pageTitle: "External Sources Archive - Chekhov Stories Archive",
    description:
      "Wayback and closure records for the preserved external references in the Chekhov archive.",
    activeNav: "archive",
    routePath: currentRoute,
    content: `
      <section class="shell page-section">
        ${renderBreadcrumbs([
          { label: "Library", href: "/" },
          { label: "External archive" },
        ], currentRoute)}
        <header class="page-header">
          <h1>External Sources Archive</h1>
          <p>
            Recovery records for essays, quotes, and external references mirrored into the local archive.
          </p>
        </header>

        <div class="archive-table-wrap">
          <table class="archive-table">
            <caption class="sr-only">External archive rows and recovery status</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Category</th>
                <th scope="col">Title</th>
                <th scope="col">Local copy</th>
                <th scope="col">Source</th>
                <th scope="col">Snapshot</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (row) => `
                    <tr>
                      <td>${row.id}</td>
                      <td class="archive-category">${row.category}</td>
                      <td class="archive-title">${row.title}</td>
                      <td><a href="${relativeHref(currentRoute, `/site/closure/${row.localPage}`)}">Open</a></td>
                      <td>${row.source}</td>
                      <td>${formatWaybackTimestamp(row.snapshotTs)}</td>
                      <td><span class="status-badge ${statusClass(row.fetchStatus)}">${statusLabel(row.fetchStatus)}</span></td>
                    </tr>
                  `,
                )
                .join("")}
            </tbody>
          </table>
        </div>

        <p class="archive-footnote">
          "Recovered" means the closure page exists locally. "Missing" marks records that still only
          have metadata.
        </p>
      </section>
    `,
  });
}

function rewriteHref(target, sourcePath, routeLookup) {
  if (
    !target ||
    target.startsWith("http://") ||
    target.startsWith("https://") ||
    target.startsWith("mailto:") ||
    target.startsWith("javascript:") ||
    target.startsWith("data:")
  ) {
    return target;
  }

  const [rawBase, rawHash] = target.split("#");
  const hash = rawHash ? `#${rawHash}` : "";

  if (!rawBase) {
    return target;
  }

  const base = rawBase.replace(/^\.\//, "");

  if (SPECIAL_ROUTE_MAP.has(base)) {
    return `${SPECIAL_ROUTE_MAP.get(base)}${hash}`;
  }

  const sourceDirectory = path.posix.dirname(sourcePath);
  const resolved = path.posix.normalize(path.posix.join(sourceDirectory, base));
  const candidates = [
    resolved,
    base,
    path.posix.join("site", base),
    path.posix.join("site/resources", base),
    path.posix.join("site/closure", base),
  ];

  for (const candidate of candidates) {
    if (SPECIAL_ROUTE_MAP.has(candidate)) {
      return `${SPECIAL_ROUTE_MAP.get(candidate)}${hash}`;
    }

    if (routeLookup.has(candidate)) {
      return `${routeLookup.get(candidate)}${hash}`;
    }
  }

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(repoRoot, candidate))) {
      return `/${candidate}${hash}`;
    }
  }

  return target;
}

function rewriteInternalLinks(html, sourcePath, routeLookup) {
  return html.replace(/href=(["'])([^"']+)\1/gi, (match, quote, value) => {
    const rewritten = rewriteHref(value, sourcePath, routeLookup);
    return `href=${quote}${rewritten}${quote}`;
  });
}

function buildFeaturedStories(allStories) {
  return FEATURED_TITLES.map((title) => {
    const match = allStories.find((story) =>
      [...titleVariants(title)].some((variant) => variant === normalizeTitle(story.title)),
    );

    return match;
  }).filter(Boolean);
}

function buildRouteLookup(storyDocuments, resourceDocuments) {
  const lookup = new Map();

  for (const document of [...storyDocuments, ...resourceDocuments]) {
    lookup.set(document.sourcePath, document.route);
  }

  return lookup;
}

function writeDataFiles({ chronological, garnettCollections, storyDocuments, resourceDocuments, archiveRows }) {
  write(
    "data/stories.json",
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        chronological: chronological.map((story) => ({
          slug: story.slug,
          route: story.route,
          title: story.title,
          year: story.year,
          yearLabel: story.yearLabel,
          translator: story.translator,
          sourcePath: story.sourcePath,
          contentSourcePath: story.contentSourcePath,
          bodyWordCount: story.bodyWordCount,
          repairReason: story.repairReason ?? null,
        })),
        garnettCollections: garnettCollections.map((collection) => ({
          title: collection.title,
          publicationYear: collection.publicationYear,
          items: collection.items.map((item) => ({
            title: item.document.title,
            slug: item.document.slug,
            route: item.document.route,
            sourcePath: item.document.sourcePath,
            contentSourcePath: item.document.contentSourcePath,
            order: item.order,
          })),
        })),
        documents: storyDocuments.map((document) => ({
          slug: document.slug,
          route: document.route,
          title: document.title,
          kind: document.kind,
          year: document.year,
          yearLabel: document.yearLabel,
          sourcePath: document.sourcePath,
          contentSourcePath: document.contentSourcePath,
          translator: document.translator,
          collectionTitle: document.collectionTitle,
          collectionYear: document.collectionYear,
          bodyWordCount: document.bodyWordCount,
          repairReason: document.repairReason ?? null,
          bodyHtml: document.bodyHtml,
        })),
      },
      null,
      2,
    ),
  );

  write(
    "data/resources.json",
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        documents: resourceDocuments.map((document) => ({
          title: document.title,
          route: document.route,
          kind: document.kind,
          sourcePath: document.sourcePath,
          description: document.description,
          author: document.author,
          bodyHtml: document.bodyHtml,
        })),
        rawLinks: RAW_RESOURCE_LINKS,
      },
      null,
      2,
    ),
  );

  write(
    "data/archive-records.json",
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        records: archiveRows,
      },
      null,
      2,
    ),
  );
}

function main() {
  ensureDir("assets");
  ensureDir("stories");
  ensureDir("archive");
  ensureDir("resources");
  ensureDir("data");

  copyTemplateAsset("styles.css");
  copyTemplateAsset("app.js");

  const archiveRows = parseClosureManifest(readSourceText(repoRoot, "site/closure/manifest.tsv"));
  const { chronological, garnettCollections, garnettDocuments } = buildStoryIndexData();
  const resourceDocuments = RESOURCE_DOCUMENTS.map(buildResourceDocument);
  const storyDocuments = [...chronological, ...garnettDocuments];
  reconcileDuplicateStoryDocuments(storyDocuments);
  const routeLookup = buildRouteLookup(storyDocuments, resourceDocuments);

  for (const document of [...storyDocuments, ...resourceDocuments]) {
    document.bodyHtml = rewriteInternalLinks(
      document.bodyHtml,
      document.contentSourcePath ?? document.sourcePath,
      routeLookup,
    );
  }

  for (const collection of garnettCollections) {
    collection.items = collection.items.map((item) => ({
      ...item,
      document: storyDocuments.find((document) => document.sourcePath === relativeSource(item.file)),
    }));
  }

  const featured = buildFeaturedStories(storyDocuments);

  writeDataFiles({
    chronological,
    garnettCollections,
    storyDocuments,
    resourceDocuments,
    archiveRows,
  });

  write(
    "index.html",
    renderHomePage({
      featured,
      chronological,
      garnettCount: garnettDocuments.length,
      archiveCount: archiveRows.length,
      resourceCount: resourceDocuments.length,
    }),
  );

  write(
    "stories/index.html",
    renderStoriesPage({
      chronological,
      garnettCollections,
    }),
  );

  storyDocuments.forEach((document, index) => {
    write(
      document.route.slice(1),
      renderStoryPage(document, {
        next: storyDocuments[index + 1] ?? null,
      }),
    );
  });

  write("archive/index.html", renderArchivePage(archiveRows));
  write("resources/index.html", renderResourcesPage({ resourceDocuments }));
  resourceDocuments.forEach((document) => {
    write(document.route.slice(1), renderResourceDocumentPage(document));
  });
}

main();
