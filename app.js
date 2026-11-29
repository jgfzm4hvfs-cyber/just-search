// Just Search: search YouTube and play what you pick. No feed, no login,
// no recommendations of its own. Talks only to Google's search API and
// YouTube's official embedded player.
"use strict";

const API = "https://www.googleapis.com/youtube/v3/";
const KEY_NAME = "justsearch.key";
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const REGION = "NO"; // results that can be watched in Norway
// On iPhone a video can open in the phone's own player, which shows no suggestions
const IPHONE = /iPhone|iPod/.test(navigator.userAgent);

const $ = (id) => document.getElementById(id);
const state = { videos: [], query: "", nextPage: null, request: 0, player: null, playing: null, speed: 1, scroll: 0 };

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text; // text only, never HTML
  return node;
}

// The key stays in this browser's storage
const savedKey = () => {
  try { return localStorage.getItem(KEY_NAME) || ""; } catch { return ""; }
};

function say(text) {
  $("message").textContent = text || "";
  $("message").hidden = !text;
}

// ---------- Search ----------

async function api(path, params) {
  const url = new URL(path, API);
  url.search = new URLSearchParams({ ...params, key: savedKey() });
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error("Couldn't reach YouTube. Check your connection.");
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  const error = data.error || {};
  const reasons = JSON.stringify(error);
  if (/quotaExceeded|rateLimitExceeded|RATE_LIMIT_EXCEEDED/i.test(reasons)) {
    throw new Error("Today's free searches are used up. They reset around 09:00 Norwegian time. Pasted links still play.");
  }
  if (/API_KEY_HTTP_REFERRER_BLOCKED|referer/i.test(reasons)) throw new Error("Your search key doesn't allow this website.");
  if (/API key not valid|API_KEY_INVALID|keyInvalid/i.test(reasons)) throw new Error("YouTube didn't accept your search key. Check it under Search key.");
  if (/accessNotConfigured|SERVICE_DISABLED|API_KEY_SERVICE_BLOCKED/i.test(reasons)) throw new Error("Your key isn't set up for YouTube search yet.");
  throw new Error(error.message || "YouTube answered with error " + response.status + ".");
}

async function details(ids) {
  if (!ids.length) return [];
  const data = await api("videos", { part: "snippet,contentDetails,statistics,status", id: ids.join(",") });
  const byId = new Map(data.items.map((item) => [item.id, Logic.toVideo(item)]));
  return ids.map((id) => byId.get(id)).filter(Boolean); // keep the search order
}

async function search(more) {
  if (!savedKey()) return showSetup();
  const mine = ++state.request; // a newer search makes this one outdated
  if (!more) {
    state.videos = [];
    state.nextPage = null;
  }
  say("Searching…");
  $("more").hidden = true;
  if (!more) $("results").replaceChildren();
  try {
    const params = {
      part: "snippet", type: "video", q: state.query, maxResults: "50",
      order: $("order").value, safeSearch: "none", regionCode: REGION,
    };
    if (more) params.pageToken = state.nextPage;
    const found = await api("search", params);
    const videos = await details(found.items.map((item) => item.id.videoId).filter(Boolean));
    if (mine !== state.request) return;
    const seen = new Set(state.videos.map((v) => v.id));
    state.videos.push(...videos.filter((v) => !seen.has(v.id)));
    state.nextPage = found.nextPageToken || null;
    renderResults();
  } catch (error) {
    if (mine !== state.request) return;
    renderResults();
    say(error.message);
  }
}

function renderResults() {
  const hide = $("hideShort").checked;
  const shown = state.videos.filter((video) => !(hide && Logic.isShort(video)));
  $("results").replaceChildren(...shown.map(resultRow));
  $("more").hidden = !state.nextPage;
  if (shown.length) say("");
  else if (state.videos.length) say("Only short videos here. Untick the box to see them.");
  else say(state.query ? "No videos found." : "");
}

function resultRow(video) {
  const row = element("li");
  const button = element("button", "result");
  button.type = "button";
  const picture = element("span", "picture");
  const image = element("img");
  image.src = video.thumbnail;
  image.alt = "";
  image.loading = "lazy";
  picture.append(image);
  const length = video.live ? "LIVE" : video.upcoming ? "SOON" : video.length ? Logic.clock(video.length) : "";
  if (length) picture.append(element("span", video.live ? "length live" : "length", length));

  const words = element("span", "words");
  const facts = [video.views != null ? Logic.compact(video.views) + " views" : "", Logic.ago(video.published)];
  words.append(
    element("span", "name", video.title),
    element("span", "small", video.channel),
    element("span", "small", facts.filter(Boolean).join(" · "))
  );
  if (!video.playableHere) words.append(element("span", "small outside", "Plays on YouTube only"));
  button.append(picture, words);
  button.addEventListener("click", () => open(video, 0));
  row.append(button);
  return row;
}

// ---------- Player ----------
// YouTube's embedded player in a plain frame, controlled by messages. No script
// from anywhere else runs in this page, so nothing else can read the saved key.

const PLAYER = "https://www.youtube-nocookie.com";
const ENDED = 0, PLAYING = 1;

function removePlayer() {
  if (state.player) {
    clearInterval(state.player.hello);
    clearTimeout(state.player.giveUp);
    state.player = null;
  }
  $("frame").replaceChildren();
}

function problem(text) {
  $("problem").textContent = text || "";
  $("problem").hidden = !text;
}

function showVideoText(video) {
  $("title").textContent = video.title || "";
  $("meta").textContent = [video.channel, video.published ? Logic.ago(video.published) : ""].filter(Boolean).join(" · ");
}

function open(video, start) {
  if ($("watch").hidden) {
    state.scroll = window.scrollY;
    history.pushState({ watching: true }, "");
  }
  state.playing = { video, start };
  document.body.classList.add("watching");
  $("setup").hidden = true;
  $("watch").hidden = false;
  say("");
  showVideoText(video);
  $("external").href = "https://www.youtube.com/watch?v=" + encodeURIComponent(video.id);
  window.scrollTo(0, 0);
  play();
}

async function play() {
  const { video, start } = state.playing;
  removePlayer();
  problem("");
  $("finished").hidden = true;
  $("frame").hidden = false;
  if (video.playableHere === false) {
    $("frame").hidden = true;
    return problem("The owner or YouTube only allows this video on YouTube itself. Use the link below.");
  }
  const params = new URLSearchParams({
    autoplay: "1", playsinline: IPHONE && $("native").checked ? "0" : "1", rel: "0", iv_load_policy: "3", enablejsapi: "1",
    origin: location.origin, start: String(start || 0),
  });
  const frame = element("iframe");
  frame.title = "Video player";
  frame.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
  frame.allowFullscreen = true;
  frame.referrerPolicy = "strict-origin-when-cross-origin"; // the player requires it
  frame.src = `${PLAYER}/embed/${encodeURIComponent(video.id)}?${params}`;
  const player = { frame, speed: "unset" };
  state.player = player;
  // The player starts reporting once it has heard from us
  frame.addEventListener("load", () => {
    clearInterval(player.hello);
    player.hello = setInterval(() => tell({ event: "listening" }), 300);
  });
  player.giveUp = setTimeout(() => {
    problem("YouTube's player isn't answering. Check your connection or content blocker.");
  }, 12000);
  $("frame").append(frame);
}

function tell(message) {
  if (!state.player || !state.player.frame.contentWindow) return;
  state.player.frame.contentWindow.postMessage(JSON.stringify({ ...message, id: "just-search", channel: "widget" }), PLAYER);
}

const command = (func, ...args) => tell({ event: "command", func, args });

function onPlayerMessage(event) {
  const player = state.player;
  if (!player || event.origin !== PLAYER || event.source !== player.frame.contentWindow) return;
  let data;
  try { data = JSON.parse(event.data); } catch { return; }
  if (!player.heard) {
    player.heard = true;
    clearInterval(player.hello);
    clearTimeout(player.giveUp);
    problem("");
    command("addEventListener", "onStateChange");
    command("addEventListener", "onError");
  }
  if (data.event === "onError") return playerFailed(data.info);
  const info = data.event === "onStateChange" ? { playerState: data.info } : data.info;
  if (!info || typeof info !== "object") return;

  // A pasted link may have no title yet; the player knows it
  const video = state.playing.video;
  if (!video.title && info.videoData && info.videoData.title) {
    video.title = info.videoData.title;
    video.channel = info.videoData.author;
    showVideoText(video);
  }
  if (info.playerState === PLAYING && player.speed === "unset") {
    player.speed = "asked";
    command("setPlaybackRate", state.speed);
  }
  if (typeof info.playbackRate === "number" && player.speed !== "unset") {
    if (info.playbackRate === state.speed) player.speed = "set";
    else if (player.speed === "set") { // changed in the player's own menu
      state.speed = info.playbackRate;
      renderSpeeds();
    }
  }
  // Close the player at the end, so no wall of suggested videos appears
  if (info.playerState === ENDED) finish();
}

function playerFailed(code) {
  removePlayer();
  $("frame").hidden = true;
  const why = code === 101 || code === 150
    ? "The owner only allows this video on YouTube itself."
    : code === 100 ? "This video is private or has been removed."
    : "The player couldn't play this video (error " + code + ").";
  problem(why + " You can try the link below.");
}

function finish() {
  removePlayer();
  $("frame").hidden = true;
  $("finished").hidden = false;
}

function closeWatch() {
  state.playing = null;
  removePlayer();
  document.body.classList.remove("watching");
  $("watch").hidden = true;
  renderResults();
  if (!savedKey()) return showSetup(); // nothing to search with yet
  window.scrollTo(0, state.scroll);
}

function renderSpeeds() {
  $("speeds").replaceChildren(...SPEEDS.map((speed) => {
    const button = element("button", "", speed + "×");
    button.type = "button";
    button.setAttribute("aria-pressed", String(speed === state.speed));
    button.addEventListener("click", () => {
      state.speed = speed;
      if (state.player) {
        state.player.speed = "asked";
        command("setPlaybackRate", speed);
      }
      renderSpeeds();
    });
    return button;
  }));
}

// ---------- Search key ----------

function showSetup() {
  if (!$("watch").hidden) history.back();
  $("setup").hidden = false;
  $("forget").hidden = !savedKey();
  say("");
  window.scrollTo(0, 0);
}

// ---------- Updates ----------
// A home screen app can stay open in the background for days. On coming back to
// it, it asks its own site for a newer version and loads that.

const VERSION = Logic.appVersion(document.documentElement.innerHTML);

async function checkForUpdate() {
  const busy = () => document.body.classList.contains("watching"); // never cut off a video
  if (document.visibilityState !== "visible" || busy()) return;
  try {
    const response = await fetch(location.pathname, { cache: "no-cache" });
    if (!response.ok) return;
    const latest = Logic.appVersion(await response.text());
    if (!latest || latest === VERSION || busy()) return;
    // Reload only once per version, so an old copy that sticks can't cause a loop
    if (sessionStorage.getItem("justsearch.updated") === latest) return;
    sessionStorage.setItem("justsearch.updated", latest);
    location.reload();
  } catch {} // offline: keep the version that is open
}

// ---------- Wiring ----------

$("search").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = $("q").value.trim();
  if (!text) return;
  $("q").blur();
  const link = Logic.videoFromLink(text);
  if (link) return open({ id: link.id, title: "", channel: "" }, link.start);
  if (!$("watch").hidden) {
    state.playing = null;
    removePlayer();
    document.body.classList.remove("watching");
    $("watch").hidden = true;
    history.replaceState(null, "");
  }
  $("setup").hidden = true;
  state.query = text;
  window.scrollTo(0, 0);
  search(false);
});

$("order").addEventListener("change", () => { if (state.query) search(false); });
$("hideShort").addEventListener("change", () => {
  try { localStorage.setItem("justsearch.hideShort", $("hideShort").checked ? "1" : ""); } catch {}
  if (state.videos.length) renderResults();
});
$("more").addEventListener("click", () => search(true));
$("back").addEventListener("click", () => history.back());
$("again").addEventListener("click", () => { state.playing.start = 0; play(); });
window.addEventListener("popstate", () => { if (!$("watch").hidden) closeWatch(); });
window.addEventListener("message", onPlayerMessage);

$("settings").addEventListener("click", () => ($("setup").hidden ? showSetup() : ($("setup").hidden = true)));
$("keyForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const key = $("key").value.trim();
  if (!key) return;
  try {
    localStorage.setItem(KEY_NAME, key);
  } catch {
    return say("This browser won't let the app save the key.");
  }
  $("key").value = "";
  $("setup").hidden = true;
  if (state.query) search(false);
  else say("Key saved. Search for something.");
});
$("forget").addEventListener("click", () => {
  try { localStorage.removeItem(KEY_NAME); } catch {}
  $("forget").hidden = true;
  say("Key removed.");
});

try { $("hideShort").checked = localStorage.getItem("justsearch.hideShort") === "1"; } catch {}

function showPlayerHint() {
  $("hint").textContent = IPHONE && $("native").checked
    ? "Close the full-screen video, then tap Back."
    : "Resolution: use the gear in the player.";
}
$("nativeRow").hidden = !IPHONE;
$("native").checked = true;
try { $("native").checked = localStorage.getItem("justsearch.inline") !== "1"; } catch {}
$("native").addEventListener("change", () => {
  try { localStorage.setItem("justsearch.inline", $("native").checked ? "" : "1"); } catch {}
  showPlayerHint();
  if (state.playing) play();
});
showPlayerHint();
history.replaceState(null, "");
renderSpeeds();
if (!savedKey()) showSetup();
document.addEventListener("visibilitychange", checkForUpdate);
checkForUpdate();
