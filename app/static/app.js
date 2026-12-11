// Renders the previews from the server's analysis. The server owns the limits;
// this file owns the look. The uploaded file never leaves the browser: it is
// shown from an object URL, and a video contributes a still frame.

const PROFILE = {
  name: "Your Name",
  handle: "@yourhandle",
  page: "Your Page",
  headline: "Job title",
  server: "@yourhandle@your.server",
  initials: "YN",
};

const META = {
  facebook: { line1: () => PROFILE.page, badge: "Page", line2: () => "Just now · Public" },
  instagram: { line1: () => PROFILE.handle.slice(1), badge: "", line2: () => "Just now" },
  x: { line1: () => PROFILE.name, badge: "", line2: () => `${PROFILE.handle} · now` },
  linkedin: { line1: () => PROFILE.name, badge: "1st", line2: () => `${PROFILE.headline} · now` },
  threads: { line1: () => PROFILE.handle, badge: "", line2: () => "now" },
  bluesky: { line1: () => "you.bsky.social", badge: "", line2: () => "now" },
  tiktok: { line1: () => PROFILE.handle, badge: "", line2: () => "now · original sound" },
  mastodon: { line1: () => PROFILE.server, badge: "", line2: () => "now" },
};

const SURFACE_HINT = {
  reels: "9:16 full screen, with the buttons and caption that sit on top of the media",
  feed: "the card as it appears in the timeline, cropped to the platform's shape",
};

const textarea = document.getElementById("post-text");
const previews = document.getElementById("previews");
const chips = document.getElementById("chips");
const cardTemplate = document.getElementById("card-template");
const reelTemplate = document.getElementById("reel-template");
const mediaInput = document.getElementById("media");
const dropzone = document.getElementById("dropzone");
const clearMedia = document.getElementById("clear-media");
const mediaHint = document.getElementById("media-hint");
const dropTitle = document.getElementById("drop-title");
const dropHint = document.getElementById("drop-hint");
const dropThumb = document.getElementById("drop-thumb");
const limitTable = document.querySelector("#limit-table tbody");
const guidesBox = document.getElementById("guides");
const surfaceHint = document.getElementById("surface-hint");

const themeToggle = document.getElementById("theme-toggle");

// The inline head script has already picked a theme; this keeps the button in
// step with it and remembers the choice for next time.
function paintTheme(mode) {
  document.documentElement.dataset.theme = mode;
  const dark = mode === "dark";
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.querySelector(".theme-label").textContent = dark ? "Light" : "Dark";
  themeToggle.title = dark ? "Switch to the light theme" : "Switch to the dark theme";
}

function chosenTheme() {
  const current = document.documentElement.dataset.theme;
  if (current === "dark" || current === "light") return current;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

paintTheme(chosenTheme());
themeToggle.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  paintTheme(next);
  try {
    localStorage.setItem("spp-theme", next);
  } catch (error) {
    /* private mode: the toggle still works for this visit */
  }
});

const state = { media: null, surface: "reels", guides: true, data: null, limitsRendered: false };
let timer = null;

const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Escape first, then decorate. Everything typed is already inert.
function decorate(text) {
  return escapeHtml(text)
    .replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`)
    .replace(/(^|\s)#([\p{L}\p{N}_]{1,100})/gu, '$1<a href="#" tabindex="-1">#$2</a>')
    .replace(/(^|\s)@([\p{L}\p{N}_]{1,64})/gu, '$1<a href="#" tabindex="-1">@$2</a>');
}

function counterClass(platform) {
  if (platform.over) return "bad";
  if (platform.remaining < platform.limit * 0.1) return "warn";
  return "ok";
}

function mediaNode() {
  if (!state.media) {
    const ph = document.createElement("div");
    ph.className = "reel-placeholder";
    ph.textContent = "your artwork, cropped to 9:16";
    return ph;
  }
  const img = document.createElement("img");
  img.src = state.media.src;
  img.alt = state.media.name;
  return img;
}

function adaptCardChrome(node, platform) {
  node.classList.add(`p-${platform.key}`);
  node.dataset.platform = platform.key;

  const meta = META[platform.key] || { line1: () => PROFILE.name, badge: "", line2: () => "now" };
  // Reel cards carry their identity inside the frame, feed cards in a header.
  const avatar = node.querySelector(".avatar span");
  if (avatar) avatar.textContent = PROFILE.initials;
  const name = node.querySelector(".name");
  if (name) name.textContent = meta.line1();
  const badge = node.querySelector(".badge");
  if (badge) badge.textContent = meta.badge || "";
  const line2 = node.querySelector(".line2");
  if (line2) line2.textContent = meta.line2 ? meta.line2() : "";
  const tag = node.querySelector(".platform-tag");
  if (tag && !tag.classList.contains("reel-tag")) tag.textContent = platform.label;

  const counter = node.querySelector(".counter");
  counter.textContent = `${platform.chars.toLocaleString()} / ${platform.limit.toLocaleString()}`;
  counter.classList.add(counterClass(platform));

  const notes = node.querySelector(".notes");
  for (const message of platform.blocking) {
    const li = document.createElement("li");
    li.className = "blocking";
    li.textContent = message;
    notes.append(li);
  }
  if (platform.linkWeight && state.data && state.data.urls.length) {
    const li = document.createElement("li");
    li.textContent = `links count as ${platform.linkWeight} characters here, not their length`;
    notes.append(li);
  }
  for (const message of platform.advisory) {
    const li = document.createElement("li");
    li.textContent = message;
    notes.append(li);
  }
  if (!notes.children.length) notes.remove();

  node.querySelector(".copy").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    try {
      await navigator.clipboard.writeText(textarea.value);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select and copy";
    }
    setTimeout(() => (button.textContent = "Copy caption"), 1400);
  });
}

function renderReelCard(platform) {
  const node = reelTemplate.content.firstElementChild.cloneNode(true);
  adaptCardChrome(node, platform);

  const frame = node.querySelector(".reel-frame");
  frame.classList.add(`p-${platform.key}`);
  node.querySelector(".reel-tag").textContent = `${platform.label} Reels`;
  node.querySelector(".reel-wordmark").textContent = platform.key === "tiktok" ? "TikTok" : "Reels";
  node.querySelector(".reel-media").append(mediaNode());

  const body = node.querySelector(".cap-text");
  body.innerHTML = decorate(platform.feedText);
  if (platform.truncated) {
    const more = document.createElement("span");
    more.className = "seemore";
    more.textContent = " more";
    body.append(more);
  }
  node.querySelector(".cap-handle").textContent =
    platform.key === "facebook" ? "Mom's Originals" : PROFILE.handle.slice(1);
  node.querySelector(".cap-owner").textContent =
    platform.key === "facebook" ? "Mom's Originals" : "momsoriginals";
  node.querySelector(".cap-avatar").textContent = PROFILE.initials;

  node.querySelector(".guides").hidden = !state.guides;
  return node;
}

function renderFeedCard(platform) {
  const node = cardTemplate.content.firstElementChild.cloneNode(true);
  adaptCardChrome(node, platform);

  const body = node.querySelector(".body");
  if (platform.key === "instagram") {
    const handle = document.createElement("span");
    handle.className = "handle";
    handle.textContent = PROFILE.handle;
    body.append(handle);
  }
  const text = document.createElement("span");
  text.innerHTML = decorate(platform.feedText);
  body.append(text);
  if (platform.truncated) {
    const more = document.createElement("span");
    more.className = "seemore";
    more.textContent = " See more";
    body.append(more);
  }

  const holder = node.querySelector(".media");
  if (state.media) {
    const img = document.createElement("img");
    img.src = state.media.src;
    img.alt = state.media.name;
    holder.append(img);
  } else {
    holder.remove();
  }
  return node;
}

function renderChips(data) {
  chips.replaceChildren();
  const add = (label, warn = false) => {
    const span = document.createElement("span");
    span.className = warn ? "chip warn" : "chip";
    span.textContent = label;
    chips.append(span);
  };
  if (!textarea.value.trim()) {
    add("no caption yet");
  } else {
    add(`${data.chars.toLocaleString()} characters`);
    add(`${data.words.toLocaleString()} words`);
    if (data.urls.length) add(`${data.urls.length} link${data.urls.length > 1 ? "s" : ""}`);
    if (data.hashtags.length) add(`${data.hashtags.length} hashtag${data.hashtags.length > 1 ? "s" : ""}`);
    if (data.mentions.length) add(`${data.mentions.length} mention${data.mentions.length > 1 ? "s" : ""}`);
    const pool = state.surface === "reels" ? data.platforms.filter((p) => p.reels) : data.platforms;
    const tightest = pool.reduce((a, b) => (b.remaining < a.remaining ? b : a), pool[0]);
    if (tightest) {
      const left = tightest.over
        ? `${Math.abs(tightest.remaining).toLocaleString()} over`
        : `${tightest.remaining.toLocaleString()} left`;
      add(`${tightest.label}: ${left}`, tightest.remaining < 30);
    }
  }
  add(state.media ? `media: ${state.media.kind}` : "no media yet", !state.media);
}

function renderLimitTable(data) {
  if (state.limitsRendered) return;
  limitTable.replaceChildren();
  for (const platform of data.platforms) {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    name.textContent = platform.label + (platform.reels ? " · reels" : "");
    const value = document.createElement("td");
    value.textContent = `${platform.limit.toLocaleString()} chars · feed cut ~${platform.feedCut.toLocaleString()}`;
    row.append(name, value);
    limitTable.append(row);
  }
  state.limitsRendered = true;
}

function render() {
  const data = state.data;
  if (!data) return;
  document.getElementById("meta-chars").textContent = `${data.chars.toLocaleString()} characters`;
  document.getElementById("meta-words").textContent = `${data.words.toLocaleString()} words`;
  renderChips(data);
  renderLimitTable(data);
  surfaceHint.textContent = SURFACE_HINT[state.surface];

  const shown = state.surface === "reels" ? data.platforms.filter((p) => p.reels) : data.platforms;
  previews.classList.toggle("reels-mode", state.surface === "reels");
  document.querySelector(".previews-bar").classList.toggle("hide-legend", state.surface !== "reels");
  previews.replaceChildren(
    ...shown.map((p) => (state.surface === "reels" ? renderReelCard(p) : renderFeedCard(p))),
  );
}

async function update() {
  try {
    const response = await fetch("/api/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: textarea.value }),
    });
    if (!response.ok) throw new Error(`preview failed: ${response.status}`);
    state.data = await response.json();
    render();
  } catch (error) {
    previews.replaceChildren();
    const note = document.createElement("p");
    note.className = "hint";
    note.textContent = "The preview service did not answer. Reload when it is back.";
    previews.append(note);
    console.error(error);
  }
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(update, 120);
}

// ---- media -----------------------------------------------------------------
const VIDEO_OK = ["video/mp4", "video/webm", "video/quicktime", ""];

async function stillFromVideo(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  await new Promise((resolve, reject) => {
    video.onloadeddata = resolve;
    video.onerror = () => reject(new Error("could not read that video"));
  });
  if (!video.videoWidth) throw new Error("could not read that video");
  const at = Number.isFinite(video.duration) && video.duration > 2 ? Math.min(1, video.duration / 3) : 0;
  video.currentTime = at;
  await new Promise((resolve, reject) => {
    video.onseeked = resolve;
    video.onerror = () => reject(new Error("could not seek that video"));
  });
  const width = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.round(width * (video.videoHeight / video.videoWidth));
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(url);
  return canvas.toDataURL("image/jpeg", 0.9);
}

async function acceptFile(file) {
  if (!file) return;
  const isVideo = file.type.startsWith("video/");
  if (isVideo && !VIDEO_OK.includes(file.type)) {
    mediaHint.textContent = "unsupported video type — mp4 or webm please";
    return;
  }
  try {
    const src = isVideo ? await stillFromVideo(file) : URL.createObjectURL(file);
    state.media = { kind: isVideo ? "video still" : "image", src, name: file.name, type: file.type };
    clearMedia.hidden = false;
    dropThumb.src = src;   // for a video this is the still frame
    dropThumb.hidden = false;
    dropTitle.textContent = file.name;
    dropHint.textContent = isVideo
      ? "video preview uses a still frame — that is the frame the caption sits over"
      : `${Math.round(file.size / 1024).toLocaleString()} KB`;
    mediaHint.textContent = "";
    render();
  } catch (error) {
    mediaHint.textContent = error.message;
  }
}

mediaInput.addEventListener("change", () => acceptFile(mediaInput.files && mediaInput.files[0]));

["dragenter", "dragover"].forEach((name) =>
  dropzone.addEventListener(name, (event) => {
    event.preventDefault();
    dropzone.classList.add("over");
  }),
);
["dragleave", "drop"].forEach((name) =>
  dropzone.addEventListener(name, (event) => {
    event.preventDefault();
    dropzone.classList.remove("over");
  }),
);
dropzone.addEventListener("drop", (event) => {
  const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
  acceptFile(file);
});

clearMedia.addEventListener("click", () => {
  if (state.media && state.media.src.startsWith("blob:")) URL.revokeObjectURL(state.media.src);
  state.media = null;
  mediaInput.value = "";
  clearMedia.hidden = true;
  dropThumb.hidden = true;
  dropThumb.removeAttribute("src");
  dropTitle.textContent = "Drop an image or video, or choose a file";
  dropHint.textContent = "Any shape — the platforms crop it, and this shows where.";
  mediaHint.textContent = "";
  render();
});

// ---- controls ---------------------------------------------------------------
document.querySelectorAll("[data-surface]").forEach((button) =>
  button.addEventListener("click", () => {
    state.surface = button.dataset.surface;
    document.querySelectorAll("[data-surface]").forEach((other) =>
      other.setAttribute("aria-selected", String(other === button)),
    );
    render();
  }),
);

guidesBox.addEventListener("change", () => {
  state.guides = guidesBox.checked;
  document.querySelectorAll(".guides").forEach((guides) => (guides.hidden = !state.guides));
});

textarea.addEventListener("input", schedule);

update();
