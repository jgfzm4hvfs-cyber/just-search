// Small helpers with no page or network access, so they can be tested with Node.
"use strict";

const Logic = {
  // A pasted YouTube address -> { id, start }, anything else -> null
  videoFromLink(text) {
    let url;
    try {
      const trimmed = String(text).trim();
      if (/\s/.test(trimmed)) return null;
      url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : "https://" + trimmed);
    } catch {
      return null;
    }
    const host = url.hostname.replace(/^(www|m|music)\./, "");
    let id = null;
    if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (url.pathname === "/watch") id = url.searchParams.get("v");
      else id = (url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/) || [])[1];
    }
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
    return { id, start: Logic.startSeconds(url.searchParams.get("t") || url.searchParams.get("start")) };
  },

  // "90", "90s" or "1m30s" -> 90
  startSeconds(value) {
    if (!value) return 0;
    if (/^\d+$/.test(value)) return Number(value);
    const m = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    return m ? (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0) : 0;
  },

  // YouTube's "PT1H2M3S" -> seconds
  seconds(iso) {
    const m = String(iso).match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
    if (!m) return 0;
    const [days, hours, minutes, secs] = m.slice(1).map((n) => Number(n) || 0);
    return days * 86400 + hours * 3600 + minutes * 60 + secs;
  },

  clock(total) {
    const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    const two = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
  },

  compact(number) {
    const n = Number(number);
    if (!Number.isFinite(n)) return "";
    for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
      if (n >= size) {
        const value = n / size;
        return (value < 10 ? Math.floor(value * 10) / 10 : Math.floor(value)) + unit;
      }
    }
    return String(n);
  },

  ago(date, now = Date.now()) {
    const days = Math.floor((now - Date.parse(date)) / 86400000);
    if (!Number.isFinite(days) || days < 0) return "";
    if (days === 0) return "today";
    const say = (n, word) => `${n} ${word}${n === 1 ? "" : "s"} ago`;
    if (days < 31) return say(days, "day");
    if (days < 365) return say(Math.floor(days / 30.44), "month");
    return say(Math.floor(days / 365.25), "year");
  },

  // One entry from YouTube's videos.list -> what the app shows
  toVideo(item) {
    const details = item.contentDetails || {};
    const snippet = item.snippet || {};
    const length = Logic.seconds(details.duration);
    const live = snippet.liveBroadcastContent === "live";
    const ageLimited = (details.contentRating || {}).ytRating === "ytAgeRestricted";
    const thumbs = snippet.thumbnails || {};
    return {
      id: item.id,
      title: snippet.title || "Untitled",
      channel: snippet.channelTitle || "",
      channelId: snippet.channelId || "",
      published: snippet.publishedAt || "",
      views: (item.statistics || {}).viewCount,
      thumbnail: (thumbs.medium || thumbs.default || {}).url || "",
      length,
      live,
      upcoming: snippet.liveBroadcastContent === "upcoming",
      // Some videos may only be watched on YouTube itself
      playableHere: (item.status || {}).embeddable !== false && !ageLimited,
    };
  },

  isShort: (video) => !video.live && !video.upcoming && video.length > 0 && video.length <= 180,

  // Which version of the app a page loads, read from its ?v= numbers
  appVersion: (html) => (String(html).match(/(?:style\.css|logic\.js|app\.js)\?v=\d+/g) || []).join(" "),

  // Search results give some names with HTML codes in them ("Tom &amp; Jerry")
  plain: (text) => String(text).replace(/&(#\d{1,6}|amp|lt|gt|quot|apos);/g, (all, code) =>
    code[0] === "#" ? String.fromCodePoint(Number(code.slice(1))) : { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[code]),

  // ---------- Saved videos and channels ----------
  // { folders: [{ id, name, videos: [video ids] }], videos: { id: details }, channels: [] }

  newLibrary: () => ({
    folders: [{ id: "songs", name: "Songs", videos: [] }, { id: "videos", name: "Videos", videos: [] }],
    videos: {},
    channels: [],
  }),

  readLibrary(text) {
    try {
      const data = JSON.parse(text);
      if (Array.isArray(data.folders) && data.videos && Array.isArray(data.channels)) return data;
    } catch {}
    return Logic.newLibrary();
  },

  // What is kept about a saved video. No view counts: YouTube limits storing them.
  stored(video, now) {
    if (video.gone) return { id: video.id, gone: true, title: "", checked: video.checked || now };
    return {
      id: video.id,
      title: video.title || "",
      channel: video.channel || "",
      channelId: video.channelId || "",
      published: video.published || "",
      length: video.length || 0,
      thumbnail: video.thumbnail || `https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`,
      playableHere: video.playableHere !== false,
      checked: video.checked || now,
    };
  },

  folder: (library, id) => library.folders.find((folder) => folder.id === id),

  // A name that is already taken gives back that folder
  addFolder(library, name, id) {
    const wanted = String(name).trim().slice(0, 40);
    if (!wanted) return null;
    let folder = library.folders.find((f) => f.name.toLowerCase() === wanted.toLowerCase());
    if (!folder) library.folders.push((folder = { id, name: wanted, videos: [] }));
    return folder;
  },

  removeFolder(library, id) {
    library.folders = library.folders.filter((folder) => folder.id !== id);
    Logic.tidy(library);
  },

  // Forget details of videos that no folder holds any more
  tidy(library) {
    const used = new Set(library.folders.flatMap((folder) => folder.videos));
    for (const id of Object.keys(library.videos)) if (!used.has(id)) delete library.videos[id];
  },

  // Puts a video in a folder, or takes it out. Says whether it is in there now.
  toggleSaved(library, folderId, video, now) {
    const folder = Logic.folder(library, folderId);
    if (!folder) return false;
    const had = folder.videos.includes(video.id);
    folder.videos = folder.videos.filter((id) => id !== video.id);
    if (!had) {
      folder.videos.unshift(video.id); // newest first
      library.videos[video.id] = library.videos[video.id] || Logic.stored(video, now);
    }
    Logic.tidy(library);
    return !had;
  },

  // Newer details for a video, kept only if it is saved
  update(library, video, now) {
    if (!library.videos[video.id]) return false;
    library.videos[video.id] = Logic.stored({ ...video, checked: now }, now);
    return true;
  },

  folderVideos(library, id) {
    const folder = Logic.folder(library, id);
    return folder ? folder.videos.map((video) => library.videos[video]).filter(Boolean) : [];
  },

  playable: (videos) => videos.filter((video) => !video.gone && video.playableHere !== false),

  toggleChannel(library, channel, now) {
    const had = library.channels.some((c) => c.id === channel.id);
    library.channels = library.channels.filter((c) => c.id !== channel.id);
    if (!had) library.channels.push({ id: channel.id, title: channel.title, checked: now });
    return !had;
  },

  // YouTube allows keeping its details for 30 days; they are fetched again before that
  stale(library, now) {
    const old = (item) => !(now - item.checked < 25 * 86400000);
    return {
      videos: Object.values(library.videos).filter(old).map((video) => video.id),
      channels: library.channels.filter(old).map((channel) => channel.id),
    };
  },

  // A video YouTube no longer returns keeps its place, but loses its old details
  refreshVideos(library, ids, found, now) {
    const byId = new Map(found.map((video) => [video.id, video]));
    for (const id of ids) {
      if (library.videos[id]) library.videos[id] = Logic.stored(byId.get(id) || { id, gone: true }, now);
    }
  },

  refreshChannels(library, ids, found, now) {
    const byId = new Map(found.map((channel) => [channel.id, channel]));
    for (const channel of library.channels) {
      if (!ids.includes(channel.id)) continue;
      channel.title = byId.has(channel.id) ? byId.get(channel.id).title : "";
      channel.checked = now;
    }
  },
};

if (typeof module !== "undefined") module.exports = Logic;
