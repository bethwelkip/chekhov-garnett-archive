import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const repoRoot = path.resolve(import.meta.dirname, "..");

test("build-reader repairs truncated long-form duplicate stories", () => {
  execFileSync("node", ["scripts/build-reader.mjs"], {
    cwd: repoRoot,
    stdio: "pipe",
  });

  const data = JSON.parse(fs.readFileSync(path.join(repoRoot, "data/stories.json"), "utf8"));
  const chronologicalWard = data.documents.find(
    (document) => document.route === "/stories/ward-no-6-w6-01.html",
  );

  assert.ok(chronologicalWard, "expected chronological Ward No. 6 route to exist");
  assert.equal(chronologicalWard.contentSourcePath, "site/166.htm");
  assert.equal(chronologicalWard.repairReason, "missing-continuation");
  assert.ok(chronologicalWard.bodyWordCount > 20000);
  assert.match(chronologicalWard.bodyHtml, /<P>XIX\b/i);
  assert.ok(!chronologicalWard.bodyHtml.includes("[Return to the index]"));
  assert.ok(!chronologicalWard.bodyHtml.includes("<P>NOTES"));
});
