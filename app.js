// Just Search: search YouTube and play what you pick. No feed, no login,
// no recommendations of its own. Talks only to Google's YouTube API and
// YouTube's official embedded player.
"use strict";

const API = "https://www.googleapis.com/youtube/v3/";
const KEY_NAME = "justsearch.key";
const LIBRARY_NAME = "justsearch.library"; // saved videos and channels, on this device
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const REGION = "NO"; // results that can be watched in Norway
// On iPhone a video can open in the phone's own player, which shows no suggestions
const IPHONE = /iPhone|iPod/.test(navigator.userAgent);

const $ = (id) => document.getElementById(id);
const state = {
  page: { type: "home" }, // or "search" (key), "folder" (id), "channel" (id)
  player: null, playing: null, queue: null, speed: 1,
};
const searches = new Map(); // what each search has found so far
const channels = new Map(); // the same for each opened channel

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text; // text only, never HTML
  return node;
}

function button(text, className, onClick) {
  const node = element("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

// The key and the library stay in this browser's storage
function stored(name) {
  try { return localStorage.getItem(name) || ""; } catch { return ""; }
}
const savedKey = () => stored(KEY_NAME);

let library = Logic.readLibrary(stored(LIBRARY_NAME));

function keepLibrary() {
  try {
    localStorage.setItem(LIBRARY_NAME, JSON.stringify(library));
  } catch {
    say("This browser won't let the app save.");
  }
}

function say(text) {
  $("message").textContent = text || "";
  $("message").hidden = !text;
}

// ---------- YouTube's API ----------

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
  let why = error.message || "YouTube answered with error " + response.status + ".";
  if (/quotaExceeded|rateLimitExceeded|RATE_LIMIT_EXCEEDED/i.test(reasons)) {
    why = (path === "search" ? "Today's free searches are used up." : "Today's free YouTube lookups are used up.")
      + " They reset around 09:00 Norwegian time. Saved videos and pasted links still play.";
  } else if (/API_KEY_HTTP_REFERRER_BLOCKED|referer/i.test(reasons)) why = "Your search key doesn't allow this website.";
  else if (/API key not valid|API_KEY_INVALID|keyInvalid/i.test(reasons)) why = "YouTube didn't accept your search key. Check it under Search key.";
  else if (/accessNotConfigured|SERVICE_DISABLED|API_KEY_SERVICE_BLOCKED/i.test(reasons)) why = "Your key isn't set up for YouTube search yet.";
  throw Object.assign(new Error(why), { notFound: /playlistNotFound/.test(reasons) });
}

async function details(ids) {
  if (!ids.length) return [];
  const data = await api("videos", { part: "snippet,contentDetails,statistics,status", id: ids.join(",") });
  const byId = new Map(data.items.map((item) => [item.id, Logic.toVideo(item)]));
  return ids.map((id) => byId.get(id)).filter(Boolean); // keep the order asked for
}

const addNew = (list, more) => {
  const seen = new Set(list.map((item) => item.id));
  list.push(...more.filter((item) => !seen.has(item.id)));
};

// ---------- Pages ----------
// Each page is one step in the browser's history, so Back and the swipe work.

function go(page, replace) {
  if (!replace) history.replaceState({ ...history.state, scroll: window.scrollY }, "");
  history[replace ? "replaceState" : "pushState"]({ page }, "");
  show(page);
}

function show(page, scroll) {
  state.page = page;
  stopWatching();
  $("setup").hidden = true;
  render();
  window.scrollTo(0, scroll || 0);
}

// Redraws, unless something else has taken the screen in the meantime
function renderIfOn(type, id) {
  const page = state.page;
  if (!state.playing && page.type === type && (page.key || page.id) === id) render();
}

function render() {
  const { type, key, id } = state.page;
  $("home").hidden = type !== "home";
  $("pagehead").hidden = type === "home";
  $("options").hidden = type === "folder";
  $("order").hidden = type === "channel";
  $("pageActions").replaceChildren();
  $("renameForm").hidden = true;
  $("folderForm").hidden = true;
  $("results").replaceChildren();
  $("more").hidden = true;
  say("");
  if (type === "search" && searches.has(key)) return renderSearch(searches.get(key));
  if (type === "folder" && Logic.folder(library, id)) return renderFolder(Logic.folder(library, id));
  if (type === "channel" && channels.has(id)) return renderChannel(channels.get(id));
  if (type !== "home") return go({ type: "home" }, true); // the page is gone
  renderHome();
}

function listVideos(videos) {
  const hide = $("hideShort").checked;
  const shown = videos.filter((video) => !(hide && Logic.isShort(video)));
  $("results").append(...shown.map(videoRow));
  return shown.length;
}

const SHORTS_ONLY = "Only short videos here. Untick the box to see them.";

function videoRow(video) {
  const row = element("li");
  const link = button(null, "result", () => open(video, 0));
  const picture = element("span", "picture");
  if (video.thumbnail) {
    const image = element("img");
    image.src = video.thumbnail;
    image.alt = "";
    image.loading = "lazy";
    picture.append(image);
  }
  const length = video.live ? "LIVE" : video.upcoming ? "SOON" : video.length ? Logic.clock(video.length) : "";
  if (length) picture.append(element("span", video.live ? "length live" : "length", length));

  const words = element("span", "words");
  const facts = [video.views != null ? Logic.compact(video.views) + " views" : "", Logic.ago(video.published)];
  words.append(
    element("span", "name", video.gone ? "No longer on YouTube" : video.title || "Saved video"),
    element("span", "small", video.channel || ""),
    element("span", "small", facts.filter(Boolean).join(" · "))
  );
  if (video.playableHere === false) words.append(element("span", "small outside", "Plays on YouTube only"));
  link.append(picture, words);
  row.append(link);
  return row;
}

// A plain row that leads somewhere: a folder or a channel
function lineRow(name, note, onClick) {
  const row = element("li");
  const link = button(null, "", onClick);
  link.append(element("span", "name", name), element("span", "small", note));
  row.append(link);
  return row;
}

// ---------- Home: saved folders and channels ----------

function renderHome() {
  $("folders").replaceChildren(...library.folders.map((folder) =>
    lineRow(folder.name, folder.videos.length + " saved ›", () => go({ type: "folder", id: folder.id }))));
  const sorted = [...library.channels].sort((a, b) => a.title.localeCompare(b.title));
  $("channels").replaceChildren(...sorted.map((channel) =>
    lineRow(channel.title || "Channel no longer on YouTube", "›", () => openChannel(channel.id, channel.title))));
  $("noChannels").hidden = library.channels.length > 0;
}

const newFolderId = () => "f" + Date.now().toString(36);

// ---------- One folder ----------

function renderFolder(folder) {
  $("pageTitle").textContent = folder.name;
  const videos = Logic.folderVideos(library, folder.id);
  const actions = $("pageActions");
  if (Logic.playable(videos).length) actions.append(button("▶ Play all", "primary", () => playAll(folder)));
  actions.append(button("Rename", "", () => {
    $("renameForm").hidden = false;
    $("renameName").value = folder.name;
    $("renameName").focus();
  }));
  const remove = button("Delete folder", "", () => {
    if (!remove.dataset.sure) { // asks for a second tap
      remove.dataset.sure = "yes";
      remove.textContent = videos.length ? `Tap again to delete (${videos.length} saved)` : "Tap again to delete";
      return;
    }
    Logic.removeFolder(library, folder.id);
    keepLibrary();
    history.back();
  });
  actions.append(remove);
  $("results").append(...videos.map(videoRow));
  if (!videos.length) say(`Nothing saved here yet. Open a video and tap “+ ${folder.name}”.`);
}

// ---------- Search ----------

function runSearch(query, replace) {
  const order = $("order").value;
  const key = order + "|" + query;
  searches.set(key, { key, query, order, videos: [], channels: [], nextPage: null });
  go({ type: "search", key }, replace);
  loadSearch(searches.get(key));
}

async function loadSearch(search) {
  if (search.loading) return;
  search.loading = true;
  search.error = "";
  renderIfOn("search", search.key);
  try {
    const params = {
      part: "snippet", q: search.query, maxResults: "50", order: search.order, safeSearch: "none", regionCode: REGION,
      type: search.order === "relevance" ? "video,channel" : "video", // channels come along for free
    };
    if (search.nextPage) params.pageToken = search.nextPage;
    const found = await api("search", params);
    if (!search.nextPage) {
      search.channels = found.items.filter((item) => item.id.channelId).slice(0, 3)
        .map((item) => ({ id: item.id.channelId, title: Logic.plain(item.snippet.title) }));
    }
    addNew(search.videos, await details(found.items.map((item) => item.id.videoId).filter(Boolean)));
    search.nextPage = found.nextPageToken || null;
  } catch (error) {
    search.error = error.message;
  }
  search.loading = false;
  renderIfOn("search", search.key);
}

function renderSearch(search) {
  $("pageTitle").textContent = search.query;
  $("order").value = search.order;
  $("results").append(...search.channels.map((channel) => {
    const row = lineRow(channel.title, "Channel · newest videos ›", () => openChannel(channel.id, channel.title));
    row.className = "channel";
    return row;
  }));
  const shown = listVideos(search.videos);
  $("more").hidden = !search.nextPage || search.loading;
  if (search.loading) say("Searching…");
  else if (search.error) say(search.error);
  else if (!shown && search.videos.length) say(SHORTS_ONLY);
  else if (!shown && !search.channels.length) say("No videos found.");
}

// ---------- A channel's newest videos ----------
// Uses the channel's list of uploads, which doesn't count as a search.

function openChannel(id, title, replace) {
  channels.set(id, { id, title, uploads: "", videos: [], nextPage: null }); // fresh each time
  go({ type: "channel", id }, replace);
  loadChannel(channels.get(id));
}

async function loadChannel(channel) {
  if (channel.loading) return;
  channel.loading = true;
  channel.error = "";
  renderIfOn("channel", channel.id);
  try {
    if (!savedKey()) throw new Error("Add your search key to see a channel's videos.");
    if (!channel.uploads) {
      const data = await api("channels", { part: "snippet,contentDetails", id: channel.id });
      const item = (data.items || [])[0];
      if (!item) throw new Error("This channel is no longer on YouTube.");
      channel.title = item.snippet.title;
      channel.uploads = item.contentDetails.relatedPlaylists.uploads;
    }
    const params = { part: "contentDetails", playlistId: channel.uploads, maxResults: "50" };
    if (channel.nextPage) params.pageToken = channel.nextPage;
    const list = await api("playlistItems", params).catch((error) => {
      if (error.notFound) return { items: [] }; // a channel with nothing uploaded
      throw error;
    });
    const videos = await details(list.items.map((item) => item.contentDetails.videoId));
    videos.sort((a, b) => b.published.localeCompare(a.published));
    addNew(channel.videos, videos);
    channel.nextPage = list.nextPageToken || null;
  } catch (error) {
    channel.error = error.message;
  }
  channel.loading = false;
  renderIfOn("channel", channel.id);
}

function renderChannel(channel) {
  $("pageTitle").textContent = channel.title || "Channel";
  const saved = library.channels.some((c) => c.id === channel.id);
  const keep = button(saved ? "✓ Channel saved" : "+ Save channel", saved ? "" : "primary", () => {
    Logic.toggleChannel(library, channel, Date.now());
    keepLibrary();
    render();
  });
  $("pageActions").append(keep);
  const shown = listVideos(channel.videos);
  $("more").hidden = !channel.nextPage || channel.loading;
  if (channel.loading) say("Loading…");
  else if (channel.error) say(channel.error);
  else if (!shown) say(channel.videos.length ? SHORTS_ONLY : "No videos on this channel.");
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
  $("title").textContent = video.gone ? "No longer on YouTube" : video.title || "";
  $("channelLink").textContent = (video.channel || "") + " ›";
  $("channelLink").hidden = !video.channel || !video.channelId;
  const channel = $("channelLink").hidden ? video.channel : "";
  $("meta").textContent = [channel, video.published ? Logic.ago(video.published) : ""].filter(Boolean).join(" · ");
}

// Everything under the player that belongs to the video now chosen
function showVideo() {
  const { video } = state.playing;
  const queue = state.queue;
  $("queueRow").hidden = !queue;
  if (queue) {
    $("queuePlace").textContent = `${queue.name} · ${queue.index + 1} of ${queue.videos.length}`;
    $("previous").disabled = queue.index === 0;
    $("next").disabled = queue.index === queue.videos.length - 1;
  }
  $("external").href = "https://www.youtube.com/watch?v=" + encodeURIComponent(video.id);
  showVideoText(video);
  renderSave();
  lookUp(video);
}

// A pasted link comes without details; fetch them, so it can be saved properly
async function lookUp(video) {
  if (video.gone || video.channelId || !savedKey()) return;
  const [found] = await details([video.id]).catch(() => []);
  if (!found) return;
  Object.assign(video, found);
  if (Logic.update(library, video, Date.now())) keepLibrary();
  if (state.playing && state.playing.video === video) showVideoText(video);
}

function open(video, start, queue) {
  if (!state.playing) {
    history.replaceState({ ...history.state, scroll: window.scrollY }, "");
    history.pushState({ page: state.page, watching: true }, "");
  }
  state.playing = { video, start };
  state.queue = queue || null;
  document.body.classList.add("watching");
  $("setup").hidden = true;
  $("watch").hidden = false;
  say("");
  showVideo();
  window.scrollTo(0, 0);
  play();
}

function playAll(folder) {
  const videos = Logic.playable(Logic.folderVideos(library, folder.id));
  open(videos[0], 0, { name: folder.name, videos, index: 0 });
}

// Another video from the folder being played. It reuses the running player,
// because a phone won't let a new one start playing without a tap.
function playFromQueue(index) {
  const queue = state.queue;
  if (!queue || !queue.videos[index]) return;
  queue.back = index < queue.index;
  queue.index = index;
  state.playing = { video: queue.videos[index], start: 0 };
  showVideo();
  const player = state.player;
  if (!player || !player.heard) return play();
  problem("");
  player.speed = "unset";
  player.started = false;
  command("loadVideoById", state.playing.video.id);
}

async function play() {
  const { video, start } = state.playing;
  removePlayer();
  problem("");
  $("finished").hidden = true;
  $("frame").hidden = false;
  if (video.gone || video.playableHere === false) {
    $("frame").hidden = true;
    return problem(video.gone ? "This video is no longer on YouTube. Tap its folder below to remove it."
      : "The owner or YouTube only allows this video on YouTube itself. Use the link below.");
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
  const told = info.videoData;
  if (!video.title && !video.gone && told && told.title && (told.video_id || video.id) === video.id) {
    video.title = told.title;
    video.channel = told.author;
    showVideoText(video);
    if (Logic.update(library, video, Date.now())) keepLibrary();
  }
  if (info.playerState === PLAYING) player.started = true;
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
  // "Ended" counts once per video: the player repeats it while the next one loads
  if (info.playerState === ENDED && player.started) {
    player.started = false;
    const queue = state.queue;
    if (queue && queue.index < queue.videos.length - 1) playFromQueue(queue.index + 1);
    else finish(); // close the player, so no wall of suggested videos appears
  }
}

function playerFailed(code) {
  const queue = state.queue;
  const onward = queue ? queue.index + (queue.back ? -1 : 1) : -1; // keep going the same way
  if (queue && queue.videos[onward]) {
    playFromQueue(onward);
    const note = "Skipped a video that can't play here.";
    problem(note);
    return setTimeout(() => { if ($("problem").textContent === note) problem(""); }, 6000);
  }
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
  problem("");
  $("frame").hidden = true;
  $("finished").hidden = false;
  $("finishedText").textContent = state.queue ? "Folder finished." : "Video finished.";
}

function stopWatching() {
  state.playing = null;
  state.queue = null;
  removePlayer();
  document.body.classList.remove("watching");
  $("watch").hidden = true;
}

// The "save to folder" buttons under the player
function renderSave() {
  const { video } = state.playing;
  $("newChipForm").hidden = true;
  const chips = library.folders.map((folder) => {
    const inside = folder.videos.includes(video.id);
    const chip = button((inside ? "✓ " : "+ ") + folder.name, "", () => {
      Logic.toggleSaved(library, folder.id, video, Date.now());
      keepLibrary();
      renderSave();
    });
    chip.setAttribute("aria-pressed", String(inside));
    return chip;
  });
  chips.push(button("New folder…", "", () => {
    $("newChipForm").hidden = false;
    $("newChipName").focus();
  }));
  $("chips").replaceChildren(...chips);
}

function renderSpeeds() {
  $("speeds").replaceChildren(...SPEEDS.map((speed) => {
    const choice = button(speed + "×", "", () => {
      state.speed = speed;
      if (state.player) {
        state.player.speed = "asked";
        command("setPlaybackRate", speed);
      }
      renderSpeeds();
    });
    choice.setAttribute("aria-pressed", String(speed === state.speed));
    return choice;
  }));
}

// ---------- Keeping saved details current ----------

async function refreshSaved() {
  if (!savedKey()) return;
  const stale = Logic.stale(library, Date.now());
  if (!stale.videos.length && !stale.channels.length) return;
  try {
    for (let i = 0; i < stale.videos.length; i += 50) {
      const ids = stale.videos.slice(i, i + 50);
      Logic.refreshVideos(library, ids, await details(ids), Date.now());
    }
    for (let i = 0; i < stale.channels.length; i += 50) {
      const ids = stale.channels.slice(i, i + 50);
      const data = await api("channels", { part: "snippet", id: ids.join(","), maxResults: "50" });
      const found = (data.items || []).map((item) => ({ id: item.id, title: item.snippet.title }));
      Logic.refreshChannels(library, ids, found, Date.now());
    }
  } catch {} // tried again next time
  keepLibrary();
  if (!state.playing && (state.page.type === "home" || state.page.type === "folder")) render();
}

// ---------- Search key ----------

function showSetup() {
  if (state.playing) { // leave the video first, then show this
    state.wantsSetup = true;
    return history.back();
  }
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
  if (link) return open(library.videos[link.id] || { id: link.id, title: "", channel: "" }, link.start);
  if (!savedKey()) {
    state.waiting = text; // searched for as soon as a key is saved
    return showSetup();
  }
  runSearch(text, !!state.playing || state.page.type === "search");
});

$("order").addEventListener("change", () => {
  if (state.page.type === "search") runSearch(searches.get(state.page.key).query, true);
});
$("hideShort").addEventListener("change", () => {
  try { localStorage.setItem("justsearch.hideShort", $("hideShort").checked ? "1" : ""); } catch {}
  render();
});
$("more").addEventListener("click", () => {
  if (state.page.type === "search") loadSearch(searches.get(state.page.key));
  else loadChannel(channels.get(state.page.id));
});
$("up").addEventListener("click", () => history.back());
$("back").addEventListener("click", () => history.back());
$("again").addEventListener("click", () => {
  if (state.queue) Object.assign(state.queue, { index: 0, back: false });
  state.playing = { video: state.queue ? state.queue.videos[0] : state.playing.video, start: 0 };
  showVideo();
  play();
});
$("previous").addEventListener("click", () => playFromQueue(state.queue.index - 1));
$("next").addEventListener("click", () => playFromQueue(state.queue.index + 1));
$("channelLink").addEventListener("click", () => {
  const { channelId, channel } = state.playing.video;
  openChannel(channelId, channel, true); // Back then leads to the list, not the video
});

$("addFolder").addEventListener("click", () => {
  $("folderForm").hidden = false;
  $("folderName").focus();
});
$("folderForm").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!Logic.addFolder(library, $("folderName").value, newFolderId())) return;
  $("folderName").value = "";
  keepLibrary();
  render();
});
$("renameForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = $("renameName").value.trim();
  if (!name) return;
  Logic.folder(library, state.page.id).name = name;
  keepLibrary();
  render();
});
$("newChipForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const folder = Logic.addFolder(library, $("newChipName").value, newFolderId());
  if (!folder) return;
  $("newChipName").value = "";
  if (!folder.videos.includes(state.playing.video.id)) Logic.toggleSaved(library, folder.id, state.playing.video, Date.now());
  keepLibrary();
  renderSave();
});

window.addEventListener("popstate", () => {
  const entry = history.state || {};
  show(entry.page || { type: "home" }, entry.scroll);
  if (state.page.type === "home") $("q").value = "";
  const asked = state.wantsSetup;
  state.wantsSetup = false;
  if (asked || (!savedKey() && state.page.type === "home")) showSetup(); // nothing to search with yet
});
window.addEventListener("message", onPlayerMessage);
window.addEventListener("storage", (event) => { // saved in another tab
  if (event.key !== LIBRARY_NAME) return;
  library = Logic.readLibrary(event.newValue);
  if (state.playing) renderSave();
  else render();
});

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
  if (state.waiting) runSearch(state.waiting, state.page.type === "search");
  else if (state.page.type === "channel") loadChannel(channels.get(state.page.id));
  else say("Key saved. Search for something.");
  state.waiting = "";
  refreshSaved();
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
history.scrollRestoration = "manual";
history.replaceState({ page: state.page }, "");
renderSpeeds();
render();
if (!savedKey()) showSetup();
// Ask the browser not to clear saved videos when it tidies up storage
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
document.addEventListener("visibilitychange", () => {
  checkForUpdate();
  if (document.visibilityState === "visible") refreshSaved();
});
checkForUpdate();
refreshSaved();
