// Checks the helpers in logic.js.  Usage: node tools/test.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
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

// The update check compares the ?v= numbers of the open page and the published one
check(Logic.appVersion(`<link href="style.css?v=3"><script src="logic.js?v=1"></script><script src="app.js?v=12"></script>`),
  "style.css?v=3 logic.js?v=1 app.js?v=12");
check(Logic.appVersion("<h1>Not found</h1>"), "");
check(Logic.appVersion(readFileSync(new URL("../index.html", import.meta.url), "utf8")).split(" ").length, 3);

check(Logic.toVideo(item({ snippet: { channelId: "UC1" } })).channelId, "UC1");
check(Logic.plain("Tom &amp; Jerry&#39;s &quot;best&quot; &lt;3"), `Tom & Jerry's "best" <3`);

// Saved videos and channels
check(Logic.readLibrary("").folders.map((f) => f.name), ["Songs", "Videos"]);
check(Logic.readLibrary("{broken").channels, []);
const library = Logic.newLibrary();
const song = { id, title: "Song", channel: "Singer", channelId: "UC1", length: 200, views: "99" };
check(Logic.toggleSaved(library, "songs", song, 1000), true);
check(Logic.toggleSaved(library, "videos", song, 2000), true);
check(Logic.folderVideos(library, "songs").map((v) => v.title), ["Song"]);
check("views" in library.videos[id], false); // view counts are not kept
check(library.videos[id].checked, 1000);
check(library.videos[id].thumbnail, `https://i.ytimg.com/vi/${id}/mqdefault.jpg`);
check(Logic.readLibrary(JSON.stringify(library)), library); // survives being stored
Logic.toggleSaved(library, "songs", { id: "second", title: "Newer" }, 3000);
check(Logic.folder(library, "songs").videos, ["second", id]); // newest first
check(Logic.toggleSaved(library, "songs", song, 4000), false); // second tap takes it out
check(Object.keys(library.videos).sort(), [id, "second"].sort()); // still in "videos"
Logic.toggleSaved(library, "videos", song, 4000);
check(Object.keys(library.videos), ["second"]); // in no folder: forgotten
check(Logic.addFolder(library, "  songs ", "f1").id, "songs"); // no two folders with one name
check(Logic.addFolder(library, "   ", "f2"), null);
check(Logic.addFolder(library, "Gym", "f3").name, "Gym");
Logic.removeFolder(library, "songs");
check([library.folders.map((f) => f.id), library.videos], [["videos", "f3"], {}]);

check(Logic.toggleChannel(library, { id: "UC1", title: "Singer" }, 1000), true);
Logic.toggleSaved(library, "f3", song, 1000);
const day = 86400000;
check(Logic.stale(library, 1000 + 24 * day), { videos: [], channels: [] });
check(Logic.stale(library, 1000 + 26 * day), { videos: [id], channels: ["UC1"] });
Logic.refreshVideos(library, [id], [{ ...song, title: "Renamed" }], 5000);
check([library.videos[id].title, library.videos[id].checked], ["Renamed", 5000]);
Logic.refreshVideos(library, [id], [], 6000); // removed from YouTube
check(library.videos[id], { id, gone: true, title: "", checked: 6000 });
check(Logic.playable(Logic.folderVideos(library, "f3")), []);
check(Logic.playable([{ id: "a" }, { id: "b", playableHere: false }]).map((v) => v.id), ["a"]);
Logic.refreshChannels(library, ["UC1"], [{ id: "UC1", title: "New name" }], 7000);
check(library.channels, [{ id: "UC1", title: "New name", checked: 7000 }]);
check(Logic.toggleChannel(library, { id: "UC1" }, 8000), false);

console.log(`${count} checks passed`);
