// Renders the platform cards from the server's analysis. The server owns the
// rules; this file owns the look. Nothing here posts, stores or fetches a link.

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

const textarea = document.getElementById("post-text");
const previews = document.getElementById("previews");
const chips = document.getElementById("chips");
const template = document.getElementById("card-template");
const mediaInput = document.getElementById("media");
const clearMedia = document.getElementById("clear-media");
const mediaHint = document.getElementById("media-hint");
const limitTable = document.querySelector("#limit-table tbody");

let imageUrl = null;
let limitsRendered = false;
let timer = null;
let latest = null;

const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Escape first, then decorate. Everything the user typed is already inert.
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

function renderCard(platform) {
  const node = template.content.firstElementChild.cloneNode(true);
  node.classList.add(`p-${platform.key}`);
  node.dataset.platform = platform.key;

  const meta = META[platform.key] || { line1: () => PROFILE.name, badge: "" , line2: () => "now" };
  node.querySelector(".avatar span").textContent = PROFILE.initials;
  node.querySelector(".name").textContent = meta.line1();
  node.querySelector(".badge").textContent = meta.badge || "";
  node.querySelector(".line2").textContent = meta.line2 ? meta.line2() : "";
  node.querySelector(".platform-tag").textContent = platform.label;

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

  if (imageUrl) {
    const holder = node.querySelector(".media");
    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = "Attached image";
    holder.append(img);
  } else {
    node.querySelector(".media").remove();
  }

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
  if (platform.linkWeight && latest && latest.urls.length) {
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

  const copy = node.querySelector(".copy");
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(textarea.value);
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Select and copy";
    }
    setTimeout(() => (copy.textContent = "Copy text"), 1400);
  });

  return node;
}

function renderChips(data, text) {
  chips.replaceChildren();
  const add = (label, warn = false) => {
    const span = document.createElement("span");
    span.className = warn ? "chip warn" : "chip";
    span.textContent = label;
    chips.append(span);
  };
  if (!text.trim()) {
    add("nothing written yet");
    return;
  }
  add(`${data.chars.toLocaleString()} characters`);
  add(`${data.words.toLocaleString()} words`);
  if (data.urls.length) add(`${data.urls.length} link${data.urls.length > 1 ? "s" : ""}`);
  if (data.hashtags.length) add(`${data.hashtags.length} hashtag${data.hashtags.length > 1 ? "s" : ""}`);
  if (data.mentions.length) add(`${data.mentions.length} mention${data.mentions.length > 1 ? "s" : ""}`);
  const tightest = data.platforms.reduce((a, b) => (b.remaining < a.remaining ? b : a), data.platforms[0]);
  if (tightest) {
    const left = tightest.over ? `${Math.abs(tightest.remaining).toLocaleString()} over` : `${tightest.remaining.toLocaleString()} left`;
    add(`${tightest.label}: ${left}`, tightest.remaining < 30);
  }
}

function renderLimitTable(data) {
  if (limitsRendered) return;
  limitTable.replaceChildren();
  for (const platform of data.platforms) {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    name.textContent = platform.label;
    const value = document.createElement("td");
    value.textContent = `${platform.limit.toLocaleString()} chars · feed cut ~${platform.feedCut.toLocaleString()}`;
    row.append(name, value);
    limitTable.append(row);
  }
  limitsRendered = true;
}

function render(data) {
  latest = data;
  document.getElementById("meta-chars").textContent = `${data.chars.toLocaleString()} characters`;
  document.getElementById("meta-words").textContent = `${data.words.toLocaleString()} words`;
  renderChips(data, textarea.value);
  renderLimitTable(data);
  previews.replaceChildren(...data.platforms.map(renderCard));
}

async function update() {
  try {
    const response = await fetch("/api/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: textarea.value }),
    });
    if (!response.ok) throw new Error(`preview failed: ${response.status}`);
    render(await response.json());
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

textarea.addEventListener("input", schedule);

mediaInput.addEventListener("change", () => {
  const file = mediaInput.files && mediaInput.files[0];
  if (!file) return;
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = URL.createObjectURL(file);
  clearMedia.hidden = false;
  mediaHint.textContent = file.name;
  if (latest) render(latest);
});

clearMedia.addEventListener("click", () => {
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = null;
  mediaInput.value = "";
  clearMedia.hidden = true;
  mediaHint.textContent = "Images are drawn per platform's aspect ratio.";
  if (latest) render(latest);
});

update();
