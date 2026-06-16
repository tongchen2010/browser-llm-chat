# Browser LLM Chat

A ChatGPT-style chat assistant that runs an open-source language model **100% in your browser** — no backend, no API key, nothing sent to any server. All inference happens on **your own GPU** via [WebGPU](https://developer.mozilla.org/docs/Web/API/WebGPU_API).

> **Live demo:** https://tongchen2010.github.io/browser-llm-chat/
>
> *(Open in desktop Chrome or Edge. First load downloads the model once; after that it's instant.)*

![screenshot](docs/screenshot.png)

---

## Why this is interesting

People assume a chatbot needs a big GPU server somewhere. This one doesn't. When you open the page:

1. A small open-source model (e.g. **Llama-3.2-1B**, **Qwen2.5-0.5B**) is downloaded **once** from a public CDN and cached in your browser — like downloading a video file.
2. The model is compiled to run on your machine's graphics card through **WebGPU**.
3. Every message is generated **locally**. Your conversation never leaves your device.

So it's free to host (static files), free to run (the visitor's hardware does the work), and completely private.

## How it works

```
 index.html ──┐
 style.css    │   static files served by GitHub Pages
 app.js ──────┘
     │
     ├─ import WebLLM  ──────────►  https://esm.run  (CDN, loaded once)
     │
     ├─ download model weights ──►  Hugging Face CDN  (cached in browser)
     │
     └─ run inference ───────────►  YOUR GPU via WebGPU   (no server involved)
```

The entire app is **three static files plus a CDN import** — no build step, no `node_modules`, no bundler. The heavy lifting is done by [WebLLM](https://github.com/mlc-ai/web-llm), which handles model download, WebGPU compilation, and a streaming OpenAI-style chat API.

## Features

- 🧠 Pick from several small instruct-tuned models (menu is built from whatever WebLLM ships).
- ⌁ Token-by-token **streaming** responses with a live tokens/second readout.
- 🎛 Adjustable **system prompt** and **temperature**.
- ⏹ **Stop** generation mid-stream.
- 🔒 Fully **offline-capable** after the first model download. No telemetry, no keys.

## Run locally

It's just static files, so any static server works:

```bash
# Python (built in)
python3 -m http.server 8000
# then open http://localhost:8000/

# or Node
npx serve .
```

> WebGPU requires a *secure context*: `http://localhost` and `https://` both qualify, so local dev works out of the box.

## Deploy to GitHub Pages

1. Create a repo named `browser-llm-chat` and push these files.
2. **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder `/ (root)`.
3. Your demo is live at `https://<username>.github.io/browser-llm-chat/`.

The included `.nojekyll` file tells Pages to serve the files as-is.

## Embed it in your personal site

Drop it into any page with an `iframe`:

```html
<iframe
  src="https://<username>.github.io/browser-llm-chat/"
  style="width:100%; height:700px; border:0; border-radius:12px;"
  title="Browser LLM Chat"></iframe>
```

## Browser support & requirements

| | |
|---|---|
| **Best** | Desktop Chrome / Edge (latest) |
| **Works** | Any browser with WebGPU enabled |
| **Linux** | May need to launch the browser with `--enable-unsafe-webgpu` |
| **Check** | [webgpureport.org](https://webgpureport.org) |

If WebGPU isn't available, the page detects it and explains what to do instead of failing silently.

## Limitations (be honest)

- These are **small** models (~0.5B–3B params). Great for the "wow, it runs locally" factor, casual chat, and simple tasks — **not** a GPT-4 replacement for hard reasoning.
- **First load is slow** (downloading hundreds of MB to ~2 GB). It's cached afterward.
- Needs a reasonably modern GPU; large models may be too heavy for phones.

Want GPT-4-level quality on a static site instead? Swap the on-device engine for a *bring-your-own-key* flow (the visitor pastes their own API key, stored only in `localStorage`).

## Customize

- **Models:** edit the `PREFERRED` list in `app.js`.
- **Default persona:** edit the system prompt in `index.html`.
- **Pin a WebLLM version:** change `WEBLLM_URL` in `app.js`.
- **Your repo link:** update `REPO_URL` in `app.js`.

## Tech stack

Vanilla HTML/CSS/JS · [WebLLM](https://github.com/mlc-ai/web-llm) · WebGPU · zero build tooling.

## License

MIT © Tong Chen
