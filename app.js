// Browser LLM Chat — runs an open-source LLM 100% in the browser via WebGPU.
// No backend, no API key. The model weights are fetched once from a CDN,
// cached locally, and all inference happens on the visitor's own GPU.
//
// Library: WebLLM (https://github.com/mlc-ai/web-llm)

const REPO_URL = "https://github.com/tongchen2010/browser-llm-chat";
const WEBLLM_URL = "https://esm.run/@mlc-ai/web-llm@0.2.84";

// Models shown at the top of the dropdown, smallest first. We resolve each
// name against whatever the loaded WebLLM version actually ships, so a version
// bump can never leave a dead option in the menu.
const PREFERRED = [
  "Qwen2.5-0.5B-Instruct",
  "Llama-3.2-1B-Instruct",
  "Qwen2.5-1.5B-Instruct",
  "SmolLM2-1.7B-Instruct",
  "gemma-2-2b-it",
  "Phi-3.5-mini-instruct",
  "Llama-3.2-3B-Instruct",
];

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const gpuDot = $("gpu-dot");
const gpuStatus = $("gpu-status");
const setupControls = $("setup-controls");
const unsupported = $("unsupported");
const modelSelect = $("model-select");
const loadBtn = $("load-btn");
const progressWrap = $("progress-wrap");
const progressFill = $("progress-fill");
const progressText = $("progress-text");
const chat = $("chat");
const messagesEl = $("messages");
const emptyState = $("empty-state");
const input = $("input");
const sendBtn = $("send-btn");
const stopBtn = $("stop-btn");
const statsEl = $("stats");
const systemPrompt = $("system-prompt");
const tempInput = $("temperature");
const tempVal = $("temp-val");

$("repo-link").href = REPO_URL;

// ---------- State ----------
let webllm = null;
let engine = null;
let history = []; // [{role:"user"|"assistant", content}]
let generating = false;

// ---------- Boot ----------
init();

async function init() {
  wireUI();

  // 1) WebGPU is the hard requirement.
  if (!navigator.gpu) {
    gpuDot.classList.add("err");
    gpuStatus.textContent = "WebGPU is not available.";
    unsupported.hidden = false;
    return;
  }
  gpuDot.classList.add("ok");
  gpuStatus.textContent = "WebGPU detected — your browser can run a model locally.";

  // 2) Load the WebLLM library (dynamic import so we can fail gracefully offline).
  try {
    webllm = await import(WEBLLM_URL);
  } catch (err) {
    gpuDot.classList.remove("ok");
    gpuDot.classList.add("err");
    gpuStatus.textContent = "Couldn't load the WebLLM library — are you online?";
    console.error(err);
    return;
  }

  // 3) Populate the model menu from the library's prebuilt config.
  buildModelMenu();
  setupControls.hidden = false;
}

function buildModelMenu() {
  const list = webllm.prebuiltAppConfig?.model_list ?? [];
  const byId = new Map(list.map((m) => [m.model_id, m]));
  const used = new Set();

  const recommended = document.createElement("optgroup");
  recommended.label = "Recommended (small & fast)";
  for (const name of PREFERRED) {
    const match = pickVariant(list, name);
    if (match && !used.has(match.model_id)) {
      recommended.appendChild(makeOption(match));
      used.add(match.model_id);
    }
  }
  if (recommended.children.length) modelSelect.appendChild(recommended);

  const more = document.createElement("optgroup");
  more.label = "All models";
  list
    .filter((m) => !used.has(m.model_id))
    .sort((a, b) => (a.vram_required_MB || 1e9) - (b.vram_required_MB || 1e9))
    .forEach((m) => more.appendChild(makeOption(m)));
  if (more.children.length) modelSelect.appendChild(more);

  // Fallback: if the config was empty for some reason, don't leave a dead menu.
  if (!modelSelect.options.length) {
    const opt = document.createElement("option");
    opt.textContent = "No models found";
    opt.disabled = true;
    modelSelect.appendChild(opt);
    loadBtn.disabled = true;
  }
}

// Prefer the f32 build: it runs on ANY WebGPU GPU, including ones that lack the
// "shader-f16" feature. Weights are 4-bit either way, so the download is the
// same size; f16 variants (faster on capable GPUs) stay listed under "All models".
function pickVariant(list, name) {
  const hits = list.filter((m) => m.model_id.startsWith(name + "-"));
  if (!hits.length) return null;
  return (
    hits.find((m) => m.model_id.includes("q4f32_1")) ||
    hits.find((m) => m.model_id.includes("q4f16_1")) ||
    hits[0]
  );
}

function makeOption(m) {
  const opt = document.createElement("option");
  opt.value = m.model_id;
  const gb = m.vram_required_MB ? ` · ~${(m.vram_required_MB / 1024).toFixed(1)} GB VRAM` : "";
  opt.textContent = m.model_id + gb;
  return opt;
}

// ---------- Loading a model ----------
async function loadModel() {
  const modelId = modelSelect.value;
  if (!modelId) return;

  loadBtn.disabled = true;
  modelSelect.disabled = true;
  progressWrap.hidden = false;
  setProgress(0, "Initializing…");

  try {
    engine = new webllm.MLCEngine();
    engine.setInitProgressCallback((r) => {
      setProgress(Math.round((r.progress || 0) * 100), r.text || "Loading…");
    });
    await engine.reload(modelId);

    // Ready — reveal the chat and collapse the setup panel.
    setProgress(100, "Ready.");
    $("setup").hidden = true;
    chat.hidden = false;
    sendBtn.disabled = false;
    statsEl.textContent = shortName(modelId);
    input.focus();
    setTimeout(() => (progressWrap.hidden = true), 800);
  } catch (err) {
    console.error(err);
    setProgress(0, "");
    const msg = String(err?.message || err);
    const hint = /f16|feature|shader/i.test(msg)
      ? "<br>Your GPU may not support half-precision — pick a <strong>q4f32_1</strong> model from the list."
      : "";
    progressText.innerHTML =
      `<span style="color:var(--err)">Failed to load: ${escapeHtml(msg)}${hint}</span>`;
    loadBtn.disabled = false;
    modelSelect.disabled = false;
  }
}

function setProgress(pct, text) {
  progressFill.style.width = pct + "%";
  if (text !== undefined) progressText.textContent = text;
}

// ---------- Chatting ----------
async function send() {
  const text = input.value.trim();
  if (!text || generating || !engine) return;

  emptyState.hidden = true;
  history.push({ role: "user", content: text });
  addMessage("user", text);
  input.value = "";
  autoGrow();

  const bubble = addMessage("assistant", "");
  bubble.classList.add("cursor");

  generating = true;
  sendBtn.disabled = true;
  stopBtn.hidden = false;
  input.disabled = true;

  const messages = [
    { role: "system", content: systemPrompt.value.trim() || "You are a helpful assistant." },
    ...history,
  ];

  let reply = "";
  let usage = null;
  try {
    const completion = await engine.chat.completions.create({
      stream: true,
      stream_options: { include_usage: true },
      temperature: parseFloat(tempInput.value),
      messages,
    });
    for await (const chunk of completion) {
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        reply += delta;
        bubble.innerHTML = renderMarkdown(reply);
        scrollToBottom();
      }
      if (chunk.usage) usage = chunk.usage;
    }
  } catch (err) {
    console.error(err);
    reply = reply || `⚠️ ${escapeHtml(String(err?.message || err))}`;
    bubble.innerHTML = renderMarkdown(reply);
  }

  bubble.classList.remove("cursor");
  history.push({ role: "assistant", content: reply });

  const tps = usage?.extra?.decode_tokens_per_s;
  statsEl.textContent =
    shortName(modelSelect.value) + (tps ? ` · ${tps.toFixed(1)} tok/s` : "");

  generating = false;
  sendBtn.disabled = false;
  stopBtn.hidden = true;
  input.disabled = false;
  input.focus();
}

function stop() {
  if (engine && generating) engine.interruptGenerate();
}

// ---------- UI plumbing ----------
function wireUI() {
  loadBtn.addEventListener("click", loadModel);
  sendBtn.addEventListener("click", send);
  stopBtn.addEventListener("click", stop);

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
  input.addEventListener("input", autoGrow);

  tempInput.addEventListener("input", () => (tempVal.textContent = tempInput.value));

  $("settings-toggle").addEventListener("click", () => {
    const s = $("settings");
    s.hidden = !s.hidden;
  });
  $("clear-btn").addEventListener("click", () => {
    history = [];
    messagesEl.querySelectorAll(".msg").forEach((n) => n.remove());
    emptyState.hidden = false;
    statsEl.textContent = engine ? shortName(modelSelect.value) : "";
  });

  document.querySelectorAll(".chip").forEach((chip) =>
    chip.addEventListener("click", () => {
      input.value = chip.textContent;
      autoGrow();
      send();
    })
  );
}

function addMessage(role, text) {
  const wrap = document.createElement("div");
  wrap.className = `msg ${role}`;
  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = role === "user" ? "You" : "◐";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.innerHTML = text ? renderMarkdown(text) : "";
  wrap.append(avatar, bubble);
  messagesEl.appendChild(wrap);
  scrollToBottom();
  return bubble;
}

function autoGrow() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 160) + "px";
}

function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function shortName(id) {
  return id.replace(/-q4f(16|32)_1-MLC$/, "").replace(/-MLC$/, "");
}

// ---------- Tiny, safe Markdown ----------
// Always escape first, then re-introduce a small, fixed set of tags, so model
// output can never inject HTML. Handles fenced code, headings, bullets, inline
// code and bold — enough to make chat output read well.
function renderMarkdown(text) {
  const escaped = escapeHtml(text);
  // Pull fenced code blocks out first so we never format inside them.
  return escaped
    .split(/(```[\s\S]*?```)/)
    .map((seg) => {
      if (seg.startsWith("```")) {
        const code = seg.replace(/^```\w*\n?/, "").replace(/```$/, "").replace(/\n+$/, "");
        return `<pre><code>${code}</code></pre>`;
      }
      return formatProse(seg);
    })
    .join("");
}

function formatProse(s) {
  const lines = s.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1];
    // Setext heading: a line of text underlined by === or ---
    if (next !== undefined && /^\s*(={2,}|-{2,})\s*$/.test(next) && line.trim()) {
      out.push(`<strong class="md-h">${formatInline(line.trim())}</strong>`);
      i++; // consume the underline
      continue;
    }
    // ATX heading: # … ###### text
    const h = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (h) { out.push(`<strong class="md-h">${formatInline(h[2])}</strong>`); continue; }
    // Bullet list item
    const b = line.match(/^\s*[-*]\s+(.*)$/);
    if (b) { out.push(`<span class="md-li">• ${formatInline(b[1])}</span>`); continue; }
    out.push(formatInline(line));
  }
  return out.join("<br>");
}

function formatInline(s) {
  return s
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
