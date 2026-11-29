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
};

if (typeof module !== "undefined") module.exports = Logic;
