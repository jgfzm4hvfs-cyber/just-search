// Checks the helpers in logic.js.  Usage: node tools/test.mjs
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const Logic = createRequire(import.meta.url)("../logic.js");
let count = 0;
const check = (got, want) => { assert.deepEqual(got, want); count++; };

const id = "dQw4w9WgXcQ";
for (const link of [
  `https://www.youtube.com/watch?v=${id}`, `youtube.com/watch?v=${id}&list=abc`, `https://youtu.be/${id}?si=xyz`,
  `https://m.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}`, `https://music.youtube.com/watch?v=${id}`,
]) check(Logic.videoFromLink(link), { id, start: 0 });
check(Logic.videoFromLink(`https://youtu.be/${id}?t=1m30s`), { id, start: 90 });
check(Logic.videoFromLink(`https://www.youtube.com/watch?v=${id}&t=42`), { id, start: 42 });
// Ordinary searches must stay searches
for (const text of ["how to fix a bike", "photosynthesis", "node.js", "https://example.com/watch?v=" + id,
  "https://evil.com/youtube.com/watch?v=" + id, "youtube.com", "youtu.be/short"]) check(Logic.videoFromLink(text), null);

check(Logic.seconds("PT1H2M3S"), 3723);
check(Logic.seconds("PT45S"), 45);
check(Logic.seconds("P1DT1M"), 86460);
check(Logic.seconds("P0D"), 0);
check(Logic.clock(3723), "1:02:03");
check(Logic.clock(65), "1:05");
check([Logic.compact(999), Logic.compact(1500), Logic.compact(25400), Logic.compact(3200000), Logic.compact(undefined)],
  ["999", "1.5K", "25K", "3.2M", ""]);
const now = Date.parse("2026-11-29T12:00:00Z");
check([Logic.ago("2026-11-29T01:00:00Z", now), Logic.ago("2026-11-28T01:00:00Z", now), Logic.ago("2026-08-01T00:00:00Z", now), Logic.ago("2021-01-01T00:00:00Z", now)],
  ["today", "1 day ago", "3 months ago", "5 years ago"]);

const item = (extra = {}) => ({ id, snippet: { title: "A & B", liveBroadcastContent: "none" }, contentDetails: { duration: "PT2M" }, status: { embeddable: true }, ...extra });
check(Logic.toVideo(item()).playableHere, true);
check(Logic.toVideo(item({ status: { embeddable: false } })).playableHere, false);
check(Logic.toVideo(item({ contentDetails: { duration: "PT9M", contentRating: { ytRating: "ytAgeRestricted" } } })).playableHere, false);
check(Logic.isShort(Logic.toVideo(item())), true);
check(Logic.isShort(Logic.toVideo(item({ contentDetails: { duration: "PT3M1S" } }))), false);
check(Logic.isShort(Logic.toVideo(item({ snippet: { liveBroadcastContent: "live" }, contentDetails: { duration: "P0D" } }))), false);

console.log(`${count} checks passed`);
