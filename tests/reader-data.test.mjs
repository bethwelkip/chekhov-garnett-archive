import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  extractChronologicalStories,
  extractGarnettCollections,
  parseClosureManifest,
  sanitizeDocumentHtml,
} from "../scripts/lib/reader-data.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(repoRoot, relativePath), "utf8");
}

test("extractChronologicalStories parses dated entries from chekhov home", () => {
  const stories = extractChronologicalStories(read("site/chekhov.html"));

  assert.ok(stories.length > 60);

  const lapdog = stories.find((story) => story.file === "lapdog.html");
  assert.deepEqual(
    {
      title: lapdog?.title,
      year: lapdog?.year,
      yearLabel: lapdog?.yearLabel,
    },
    {
      title: "Lady with Lapdog",
      year: 1899,
      yearLabel: "1899",
    },
  );

  const boys = stories.find((story) => story.file === "theboys.htm");
  assert.equal(boys?.year, 1887);
  assert.equal(boys?.yearLabel, "1887?");
});

test("extractGarnettCollections returns the full 201-story core set", () => {
  const collections = extractGarnettCollections(read("site/garnett.htm"));
  const itemCount = collections.reduce((sum, collection) => sum + collection.items.length, 0);

  assert.ok(collections.length > 10);
  assert.equal(itemCount, 201);
  assert.equal(collections[0]?.title, "The Darling and Other Stories");
  assert.equal(collections[0]?.publicationYear, 1916);
  assert.deepEqual(collections[0]?.items[0], {
    order: 1,
    title: "The Darling",
    file: "194.htm",
  });
});

test("sanitizeDocumentHtml removes archive chrome while keeping story content", () => {
  const html = sanitizeDocumentHtml(read("site/194.htm"), { title: "The Darling" });

  assert.ok(html.includes("OLENKA"));
  assert.ok(!html.includes("Next&gt;"));
  assert.ok(!html.includes("<body"));
  assert.ok(!html.includes("<head"));
  assert.ok(!html.includes("THE DARLING</h2>"));
});

test("sanitizeDocumentHtml removes Ward No. 6 source chrome and self-link anchors", () => {
  const html = sanitizeDocumentHtml(read("site/w6-01.html"), { title: "Ward No. 6" });

  assert.ok(!html.includes("Longer Stories from the Last Decade"));
  assert.ok(!html.includes("<h2>\n1892"));
  assert.ok(!html.includes('href="/stories/ward-no-6-w6-01.html#g01"'));
  assert.match(html, /<span id="g01">\s*In\s*<\/span>/);
});

test("sanitizeDocumentHtml removes chorus page nav chrome and wrapper blockquotes", () => {
  const html = sanitizeDocumentHtml(read("site/chorus.htm"), { title: "The Chorus Girl" });

  assert.ok(!html.includes("Next&gt;"));
  assert.ok(!html.includes("From <CITE>The Chorus Girl and Other Stories"));
  assert.ok(!html.includes("<BLOCKQUOTE>"));
  assert.ok(!html.includes("<TT>"));
  assert.match(html, /<P>ONE day when she was younger/i);
});

test("parseClosureManifest returns archive rows with expected fields", () => {
  const rows = parseClosureManifest(read("site/closure/manifest.tsv"));

  assert.equal(rows.length, 50);
  assert.deepEqual(rows[0], {
    id: "001",
    category: "story",
    title: "Eldritch Press has many",
    originalUrl: "http://eldred.ne.mediaone.net/ac/chekhov.html",
    source: "wayback-retry",
    snapshotTs: "19990427234653",
    localPage: "pages/001-story-eldritch-press-has-many.html",
    fetchStatus: "ok",
  });
});
