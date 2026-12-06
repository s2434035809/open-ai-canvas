import { strToU8, zipSync } from "fflate";

export const CLIPPER_EXTENSION_VERSION = "1.4.3";

export function normalizeAppOrigin(appOrigin?: string): string {
    const raw = (appOrigin || (typeof window !== "undefined" ? window.location.origin : "http://localhost:13000")).trim();
    return raw.replace(/\/+$/, "");
}

export function buildClipperBookmarkletHref(appOrigin?: string): string {
    const origin = normalizeAppOrigin(appOrigin);
    return `javascript:void(window.open('${origin}/art/canvas?clipUrl='+encodeURIComponent(location.href),'_blank'))`;
}

async function renderExtensionPngIcon(size: number): Promise<Uint8Array | null> {
    if (typeof globalThis.document === "undefined") return null;
    try {
        const canvas = globalThis.document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;

        ctx.fillStyle = "#111114";
        ctx.beginPath();
        const r = Math.round(size * 0.24);
        ctx.roundRect(0, 0, size, size, r);
        ctx.fill();

        ctx.strokeStyle = "rgba(255,255,255,0.22)";
        ctx.lineWidth = Math.max(2, size * 0.04);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size * 0.28, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#111114";
        ctx.font = `700 ${Math.round(size * 0.28)}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("Lō", size / 2, size / 2 + size * 0.02);

        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!blob) return null;
        return new Uint8Array(await blob.arrayBuffer());
    } catch {
        return null;
    }
}

export async function buildYingceClipperExtensionFiles(appOrigin?: string): Promise<Record<string, Uint8Array>> {
    const origin = normalizeAppOrigin(appOrigin);
    const originJson = JSON.stringify(origin);
    const verJson = JSON.stringify(CLIPPER_EXTENSION_VERSION);

    const icon48 = await renderExtensionPngIcon(48);
    const icon128 = await renderExtensionPngIcon(128);

    let hostPerms: string[] = [`${origin}/*`];
    try {
        const parsedOrigin = new URL(origin);
        if (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1") {
            hostPerms = Array.from(new Set([`${origin}/*`, "http://localhost/*", "http://127.0.0.1/*"]));
        }
    } catch {
        /* ignore malformed origin */
    }

    const manifest: Record<string, unknown> = {
        manifest_version: 3,
        name: "影策小影剪藏 · Save to Yingce",
        version: CLIPPER_EXTENSION_VERSION,
        description: "悬停图片显示左下角 Save to 影策 按钮（不遮挡点击查看大图），支持穿透遮罩右键「存进影策画板」与整页批量采集。",
        permissions: ["activeTab", "scripting", "tabs", "contextMenus"],
        host_permissions: hostPerms,
        background: {
            service_worker: "background.js",
        },
        action: {
            default_popup: "popup.html",
            default_title: "影策小影剪藏（悬停选取 / 批量抓图）",
        },
        content_scripts: [
            {
                matches: ["<all_urls>"],
                js: ["content.js"],
                css: ["content.css"],
                all_frames: true,
                run_at: "document_idle",
            },
        ],
    };

    if (icon48 && icon128) {
        manifest.icons = { "48": "icon-48.png", "128": "icon-128.png" };
    }

    const backgroundJs = `const APP_ORIGIN = ${originJson};
const lastContextByTab = new Map();

function findBestYingceTab(allTabs) {
  let appUrl = null;
  try { appUrl = new URL(APP_ORIGIN); } catch {}
  const appHost = appUrl ? appUrl.host : "";
  const appPort = appUrl ? (appUrl.port || (appUrl.protocol === "https:" ? "443" : "80")) : "";
  const isLocalHost = (h) => /^(localhost|127\\.0\\.0\\.1)(:\\d+)?$/.test(h);
  const candidates = [];
  for (const t of allTabs || []) {
    if (!t || !t.id || !t.url) continue;
    try {
      const u = new URL(t.url);
      const uPort = u.port || (u.protocol === "https:" ? "443" : "80");
      const sameOrigin = u.origin === APP_ORIGIN || (isLocalHost(u.host) && isLocalHost(appHost) && uPort === appPort);
      if (!sameOrigin) continue;
      if (u.pathname.startsWith("/art/canvas")) {
        candidates.push({ tab: t, rank: t.active ? 4 : 3 });
      } else if (u.pathname === "/art" || u.pathname.startsWith("/art/")) {
        candidates.push({ tab: t, rank: t.active ? 2 : 1 });
      }
    } catch {}
  }
  candidates.sort((a, b) => (b.rank - a.rank) || ((b.tab.lastAccessed || 0) - (a.tab.lastAccessed || 0)));
  return candidates.length ? candidates[0].tab : null;
}

async function dispatchClipToCanvas(items, pageTitle, pageUrl, focusTab) {
  const cleanItems = Array.isArray(items) ? items.filter((it) => it && it.url) : [];
  if (!cleanItems.length) return { ok: false };
  try {
    const allTabs = await chrome.tabs.query({});
    const targetTab = findBestYingceTab(allTabs);
    if (targetTab && targetTab.id) {
      let delivered = false;
      try {
        const ack = await chrome.tabs.sendMessage(targetTab.id, {
          type: "YINGCE_CLIPPER_PUSH",
          items: cleanItems,
          pageTitle,
          pageUrl,
        });
        if (ack && ack.ok) delivered = true;
      } catch {
        /* tab may predate extension reload; fall through to scripting injection */
      }
      if (!delivered) {
        await chrome.scripting.executeScript({
          target: { tabId: targetTab.id },
          func: (payload) => {
            window.postMessage({ type: "yingce:clipper-push", ...payload }, "*");
          },
          args: [{ items: cleanItems, pageTitle, pageUrl }],
        });
      }
      if (focusTab) await chrome.tabs.update(targetTab.id, { active: true });
      return { ok: true, mode: "streamed" };
    }
  } catch {
    /* fallback to opening canvas tab below */
  }
  const q = new URLSearchParams();
  if (cleanItems.length === 1) {
    q.set("clipImg", cleanItems[0].url);
  } else {
    q.set("clipImgs", JSON.stringify(cleanItems.slice(0, 12)));
  }
  q.set("clipTitle", pageTitle || "网页采集参考");
  if (pageUrl) q.set("clipPage", pageUrl);
  await chrome.tabs.create({ url: APP_ORIGIN + "/art/canvas?" + q.toString(), active: Boolean(focusTab !== false) });
  return { ok: true, mode: "opened" };
}

async function notifyTabToast(tabId, message, ok) {
  if (!tabId) return;
  try {
    await chrome.tabs.sendMessage(tabId, { type: "YINGCE_CLIP_TOAST", message, ok });
  } catch {
    /* tab may not have listener */
  }
}

chrome.runtime.onInstalled.addListener(() => {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: "yingce-save-image",
        title: "✦ 存进影策画板（Save to 影策）",
        contexts: ["image", "link", "page", "frame"],
      });
    });
  } catch {}
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "yingce-save-image") return;
  const tabId = tab && tab.id;
  const cached = tabId ? lastContextByTab.get(tabId) : null;
  const freshCached = cached && Date.now() - cached.ts < 20000 ? cached : null;

  let resolvedUrl = info.srcUrl || "";
  let resolvedName = (tab && tab.title) || "右键采集参考";

  // Prefer high-res srcset / data-original hit at right-click position (works even behind Pinterest/overlay masks)
  if (freshCached && freshCached.url) {
    if (!resolvedUrl || (Date.now() - freshCached.ts < 8000)) {
      resolvedUrl = freshCached.url;
      if (freshCached.name) resolvedName = freshCached.name;
    }
  }

  if (!resolvedUrl && tabId) {
    try {
      const resp = await chrome.tabs.sendMessage(tabId, { type: "YINGCE_GET_CONTEXT_IMAGE" });
      if (resp && resp.url) {
        resolvedUrl = resp.url;
        if (resp.name) resolvedName = resp.name;
      }
    } catch {
      /* ignore */
    }
  }

  if (!resolvedUrl) {
    await notifyTabToast(tabId, "右键位置未检测到图片，可悬停图片点左下角按钮", false);
    return;
  }

  const res = await dispatchClipToCanvas(
    [{ url: resolvedUrl, name: resolvedName }],
    (tab && tab.title) || "右键采集参考",
    info.pageUrl || (tab && tab.url) || "",
    false
  );
  if (res && res.ok) {
    await notifyTabToast(tabId, "✓ 已存进影策画板", true);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return false;
  if (msg.type === "YINGCE_CONTEXT_TARGET" && sender && sender.tab && sender.tab.id) {
    if (msg.url) {
      lastContextByTab.set(sender.tab.id, { url: msg.url, name: msg.name || "", ts: Date.now() });
    } else {
      lastContextByTab.delete(sender.tab.id);
    }
    return false;
  }
  if (msg.type !== "YINGCE_CLIP_SEND") return false;
  void dispatchClipToCanvas(msg.items, msg.pageTitle || "网页采集参考", msg.pageUrl || "", msg.focusTab).then(sendResponse);
  return true;
});
`;

    const contentCss = `
#__yingce_clipper_box__ {
  position: fixed;
  z-index: 2147483645;
  pointer-events: none;
  border-radius: 10px;
  border: 1.5px dashed rgba(255, 255, 255, 0.78);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
  background: transparent;
  opacity: 0;
  visibility: hidden;
  transition: opacity 0.12s ease, visibility 0.12s ease;
}
#__yingce_clipper_box__.is-visible {
  opacity: 1;
  visibility: visible;
}
#__yingce_clipper_box__.is-picker {
  border-style: solid;
  border-width: 2px;
  border-color: #38bdf8;
  background: rgba(56, 189, 248, 0.14);
  box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.42), 0 12px 32px rgba(0, 0, 0, 0.35);
}
#__yingce_clipper_toast__ {
  position: fixed;
  bottom: 22px;
  left: 50%;
  transform: translateX(-50%) translateY(8px);
  z-index: 2147483647;
  pointer-events: none;
  padding: 8px 16px;
  border-radius: 999px;
  background: rgba(18, 18, 22, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.22);
  color: #f4f4f5;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
  font-size: 12.5px;
  font-weight: 600;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
  opacity: 0;
  visibility: hidden;
  transition: opacity 0.16s ease, transform 0.16s ease, visibility 0.16s ease;
}
#__yingce_clipper_toast__.is-visible {
  opacity: 1;
  visibility: visible;
  transform: translateX(-50%) translateY(0);
}
#__yingce_clipper_toast__.is-ok {
  background: rgba(20, 83, 45, 0.96);
  border-color: rgba(134, 239, 172, 0.55);
  color: #dcfce7;
}
#__yingce_clipper_btn__ {
  position: fixed;
  z-index: 2147483647;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 12px 0 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  background: rgba(18, 18, 22, 0.9);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  color: #ffffff;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5);
  pointer-events: auto;
  user-select: none;
  white-space: nowrap;
  opacity: 0;
  visibility: hidden;
  transition: opacity 0.1s ease, background 0.12s ease;
}
#__yingce_clipper_btn__.is-visible {
  opacity: 1;
  visibility: visible;
}
#__yingce_clipper_btn__:hover {
  background: rgba(24, 24, 30, 0.98);
  border-color: rgba(255, 255, 255, 0.46);
}
#__yingce_clipper_btn__ .yc-dot {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: #ffffff;
  color: #111114;
  font-size: 9px;
  font-weight: 800;
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
}
#__yingce_clipper_btn__ .yc-dim {
  font-size: 10.5px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.58);
  margin-left: 1px;
}
#__yingce_clipper_btn__.is-saved {
  background: rgba(22, 163, 74, 0.96);
  border-color: rgba(134, 239, 172, 0.72);
}
#__yingce_clipper_banner__ {
  position: fixed;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2147483647;
  display: none;
  align-items: center;
  gap: 10px;
  padding: 8px 16px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.94);
  border: 1px solid rgba(56, 189, 248, 0.55);
  color: #f8fafc;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
  font-size: 12.5px;
  font-weight: 600;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.52);
  pointer-events: auto;
}
#__yingce_clipper_banner__.is-active {
  display: inline-flex;
}
#__yingce_clipper_banner__ button {
  border: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
  font-size: 11.5px;
  padding: 3px 10px;
  cursor: pointer;
}
html.__yingce_picker_cursor__,
html.__yingce_picker_cursor__ * {
  cursor: crosshair !important;
}
`;

    const contentJs = `(function () {
  const APP_ORIGIN = ${originJson};
  const EXT_VERSION = ${verJson};

  // Announce presence & forward pushed images into open Yingce tabs (runs even on /art/canvas before early UI skip)
  if (window.top === window && !window.__yingceBridgeMounted__) {
    window.__yingceBridgeMounted__ = true;
    try {
      document.documentElement.setAttribute("data-yingce-clipper", EXT_VERSION);
      window.postMessage({ type: "yingce:clipper-installed", version: EXT_VERSION }, "*");
      window.addEventListener("message", (ev) => {
        if (ev && ev.data && ev.data.type === "yingce:clipper-ping") {
          window.postMessage({ type: "yingce:clipper-installed", version: EXT_VERSION }, "*");
        }
      });
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
        chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
          if (msg && msg.type === "YINGCE_CLIPPER_PUSH") {
            window.postMessage({ type: "yingce:clipper-push", items: msg.items, pageTitle: msg.pageTitle, pageUrl: msg.pageUrl }, "*");
            sendResponse({ ok: true });
            return true;
          }
          return false;
        });
      }
    } catch {}
  }

  let isYingceHost = false;
  try {
    const appUrl = new URL(APP_ORIGIN);
    isYingceHost =
      window.location.origin === APP_ORIGIN ||
      window.location.host === appUrl.host ||
      (/^(localhost|127\\.0\\.0\\.1)(:\\d+)?$/.test(window.location.host) &&
        /^(localhost|127\\.0\\.0\\.1)(:\\d+)?$/.test(appUrl.host) &&
        (window.location.port || "80") === (appUrl.port || "80"));
  } catch {
    isYingceHost = window.location.origin === APP_ORIGIN;
  }
  if (isYingceHost) return;
  if (window.__yingceClipperMounted__) return;
  window.__yingceClipperMounted__ = true;

  const box = document.createElement("div");
  box.id = "__yingce_clipper_box__";
  document.documentElement.appendChild(box);

  const btn = document.createElement("button");
  btn.id = "__yingce_clipper_btn__";
  btn.type = "button";
  btn.title = "存进影策画布（不影响左键点击图片查看大图）";
  btn.innerHTML = '<span class="yc-dot">Lō</span><span class="yc-txt">Save to 影策</span><span class="yc-dim"></span>';
  document.documentElement.appendChild(btn);

  const toast = document.createElement("div");
  toast.id = "__yingce_clipper_toast__";
  document.documentElement.appendChild(toast);

  const banner = document.createElement("div");
  banner.id = "__yingce_clipper_banner__";
  banner.innerHTML = '<span>🎯 连续框选模式已开启（此模式下左键点击图片直接存入，按 Esc 退出即可恢复点击查看大图）</span><button type="button" id="__yingce_picker_exit__">退出 (Esc)</button>';
  document.documentElement.appendChild(banner);

  const labelEl = btn.querySelector(".yc-txt");
  const dimEl = btn.querySelector(".yc-dim");
  const exitBtn = banner.querySelector("#__yingce_picker_exit__");

  let activeUrl = "";
  let activeEl = null;
  let hideTimer = null;
  let toastTimer = null;
  let rafId = 0;
  let lastMouse = { x: -1, y: -1 };
  let isOverBtn = false;
  let pickerMode = false;
  let lastContextClip = null;

  function showToast(message, ok) {
    if (!toast) return;
    if (toastTimer) clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle("is-ok", Boolean(ok));
    toast.classList.add("is-visible");
    toastTimer = setTimeout(() => {
      toast.classList.remove("is-visible");
    }, 1800);
  }

  function setPickerMode(next) {
    pickerMode = Boolean(next);
    document.documentElement.classList.toggle("__yingce_picker_cursor__", pickerMode);
    box.classList.toggle("is-picker", pickerMode);
    banner.classList.toggle("is-active", pickerMode);
    if (!pickerMode) {
      box.classList.remove("is-visible");
      btn.classList.remove("is-visible");
    }
  }

  if (exitBtn) {
    exitBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      setPickerMode(false);
    });
  }

  function bestFromSrcset(raw) {
    if (!raw || typeof raw !== "string") return "";
    let bestUrl = "";
    let bestScore = -1;
    raw.split(",").forEach((entry) => {
      const parts = entry.trim().split(/\\s+/);
      const u = parts[0];
      if (!u || u.startsWith("data:image/svg")) return;
      const descriptor = parts[1] || "1x";
      const num = parseFloat(descriptor);
      const score = descriptor.endsWith("w") ? num : descriptor.endsWith("x") ? num * 1000 : 1;
      if (score >= bestScore) {
        bestScore = score;
        bestUrl = u;
      }
    });
    return bestUrl;
  }

  function resolveUrl(el) {
    if (!el || el === btn || el === box || el === banner) return "";
    if (el.tagName === "IMG") {
      const srcsetBest = bestFromSrcset(el.getAttribute("srcset") || el.getAttribute("data-srcset") || "");
      const candidates = [
        el.getAttribute("data-original"),
        el.getAttribute("data-orig-file"),
        el.getAttribute("data-large-file"),
        srcsetBest,
        el.getAttribute("data-src"),
        el.currentSrc,
        el.getAttribute("src"),
      ];
      for (const c of candidates) {
        if (c && !c.startsWith("data:image/svg")) {
          try {
            return new URL(c, location.href).href;
          } catch {
            return c;
          }
        }
      }
      return "";
    }
    if (el.tagName === "CANVAS") {
      try {
        return el.toDataURL("image/png");
      } catch {
        return "";
      }
    }
    if (el.tagName === "VIDEO") {
      const poster = el.getAttribute("poster");
      if (poster) {
        try { return new URL(poster, location.href).href; } catch { return poster; }
      }
    }
    if (el.tagName === "BODY" || el.tagName === "HTML") return "";
    const bg = window.getComputedStyle(el).backgroundImage;
    if (bg && bg.startsWith("url(")) {
      const m = bg.match(/url\\(["']?(.*?)["']?\\)/);
      if (m && m[1] && !m[1].startsWith("data:image/svg")) {
        try {
          return new URL(m[1], location.href).href;
        } catch {
          return m[1];
        }
      }
    }
    return "";
  }

  function bgAlpha(color) {
    if (!color || color === "transparent") return 0;
    const m = color.match(/rgba?\\(([^)]+)\\)/i);
    if (!m) return 1;
    const parts = m[1].split(/[,\\s/]+/).filter(Boolean);
    if (parts.length >= 4) {
      const a = parseFloat(parts[3]);
      return Number.isNaN(a) ? 1 : a;
    }
    return 1;
  }

  function isOccludingPanel(el, style) {
    if (!el || el.tagName === "BODY" || el.tagName === "HTML") return false;
    if (el.tagName === "DIALOG" || el.getAttribute("role") === "dialog" || el.getAttribute("aria-modal") === "true") return true;
    if (style.backdropFilter && style.backdropFilter !== "none") return true;
    return bgAlpha(style.backgroundColor) >= 0.45;
  }

  function isFormControl(el) {
    if (!el || !el.tagName) return false;
    const t = el.tagName;
    if (t === "INPUT" || t === "TEXTAREA" || t === "SELECT" || t === "OPTION") return true;
    if (el.isContentEditable) return true;
    const role = el.getAttribute && el.getAttribute("role");
    return role === "textbox" || role === "combobox" || role === "listbox";
  }

  function collectDeepMedia(root, out, depth) {
    if (!root || depth > 2 || out.length > 40 || root.tagName === "BODY" || root.tagName === "HTML") return;
    if (root.querySelectorAll) {
      root.querySelectorAll("img, canvas, video[poster]").forEach((n) => out.push(n));
    }
    if (root.shadowRoot && root.shadowRoot.querySelectorAll) {
      root.shadowRoot.querySelectorAll("img, canvas, video[poster]").forEach((n) => out.push(n));
    }
  }

  function evalCandidate(el, x, y) {
    if (!el || el === btn || btn.contains(el) || el === box || el === banner || banner.contains(el) || el === toast) return null;
    const url = resolveUrl(el);
    if (!url) return null;
    if (el.tagName === "IMG" && el.complete && el.naturalWidth > 0 && (el.naturalWidth < 64 || el.naturalHeight < 64)) return null;
    if (el.tagName === "IMG" && el.complete && el.naturalWidth === 0) return null;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity || "1") < 0.05) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 72 || rect.height < 72) return null;
    if (rect.width > window.innerWidth * 0.94 && rect.height > window.innerHeight * 0.94 && el.tagName !== "IMG") return null;
    if (x < rect.left - 3 || x > rect.right + 3 || y < rect.top - 3 || y > rect.bottom + 3) return null;
    return { el, url, rect };
  }

  function isPointOccludedOrForm(x, y, targetEl) {
    const stack = document.elementsFromPoint(x, y);
    if (!stack || !stack.length) return true;
    for (const el of stack) {
      if (el === btn || btn.contains(el) || el === box || el === banner || banner.contains(el) || el === toast) continue;
      if (isFormControl(el)) return true;
      if (el === targetEl || (targetEl && el.contains(targetEl))) return false;
      const st = window.getComputedStyle(el);
      if (isOccludingPanel(el, st) && (!targetEl || !targetEl.contains(el))) return true;
    }
    return false;
  }

  function findImageAtPoint(x, y) {
    if (document.querySelector('[data-testid="lovart-art-hub"], .lovart-studio-root')) return null;

    // 1) Target Lock Hysteresis: while cursor stays inside current valid image rect (not covered by modal/form), keep steady without jumping!
    if (!pickerMode && activeEl && activeEl.isConnected) {
      const locked = evalCandidate(activeEl, x, y);
      if (locked && !isPointOccludedOrForm(x, y, activeEl)) {
        // Only switch if directly hovering a strictly smaller nested IMG inside activeEl
        const topStack = document.elementsFromPoint(x, y);
        const directSmallerImg = topStack.find(
          (n) => n !== activeEl && n.tagName === "IMG" && activeEl.contains(n) && evalCandidate(n, x, y),
        );
        if (!directSmallerImg) return locked;
      }
    }

    const stack = document.elementsFromPoint(x, y);
    if (!stack || !stack.length) return null;

    // Never show hover clip UI when pointer is over an interactive form field or editable control
    for (const topEl of stack) {
      if (topEl === btn || btn.contains(topEl) || topEl === box || topEl === banner || banner.contains(topEl) || topEl === toast) continue;
      if (isFormControl(topEl)) return null;
      break;
    }

    const seen = new Set();
    const check = (el) => {
      if (!el || seen.has(el)) return null;
      seen.add(el);
      return evalCandidate(el, x, y);
    };

    for (const el of stack) {
      if (el === btn || btn.contains(el) || el === box || el === banner || banner.contains(el) || el === toast) continue;
      if (isFormControl(el)) return null;

      // Direct IMG / CANVAS / VIDEO hit always takes priority
      if (el.tagName === "IMG" || el.tagName === "CANVAS" || el.tagName === "VIDEO") {
        const directHit = check(el);
        if (directHit) return directHit;
      }

      const style = window.getComputedStyle(el);
      const elRect = el.getBoundingClientRect();
      const withinCardSize = elRect.width <= window.innerWidth * 0.92 && elRect.height <= window.innerHeight * 0.92;

      // Only pierce transparent/non-occluding overlays inside the same hovered element (never scan sibling cards in parentElement!)
      if (el.tagName !== "BODY" && el.tagName !== "HTML" && withinCardSize && !isOccludingPanel(el, style)) {
        const localCandidates = [];
        collectDeepMedia(el, localCandidates, 0);
        let bestLocal = null;
        let bestArea = Infinity;
        for (const node of localCandidates) {
          const hit = check(node);
          if (hit) {
            const area = hit.rect.width * hit.rect.height;
            if (area < bestArea) {
              bestArea = area;
              bestLocal = hit;
            }
          }
        }
        if (bestLocal) return bestLocal;
      }

      const bgHit = check(el);
      if (bgHit) return bgHit;

      // Stop traversing downward once an opaque surface or modal dialog covers whatever is underneath
      if (isOccludingPanel(el, style)) {
        return null;
      }
    }
    return null;
  }

  let lastAnchorRect = null;

  function positionOverlay(rect) {
    const roundedTop = Math.round(rect.top);
    const roundedLeft = Math.round(rect.left);
    const roundedWidth = Math.round(rect.width);
    const roundedHeight = Math.round(rect.height);
    if (
      lastAnchorRect &&
      Math.abs(lastAnchorRect.top - roundedTop) <= 1 &&
      Math.abs(lastAnchorRect.left - roundedLeft) <= 1 &&
      Math.abs(lastAnchorRect.width - roundedWidth) <= 1 &&
      Math.abs(lastAnchorRect.height - roundedHeight) <= 1 &&
      btn.classList.contains("is-visible")
    ) {
      return;
    }
    lastAnchorRect = { top: roundedTop, left: roundedLeft, width: roundedWidth, height: roundedHeight };

    box.style.top = roundedTop + "px";
    box.style.left = roundedLeft + "px";
    box.style.width = roundedWidth + "px";
    box.style.height = roundedHeight + "px";

    const margin = 10;
    const btnH = 32;
    const btnW = btn.offsetWidth || 148;
    const rawTop = Math.min(rect.bottom, window.innerHeight - 6) - btnH - margin;
    const clampedTop = Math.max(8, Math.min(window.innerHeight - btnH - 8, rawTop));
    const clampedLeft = Math.max(8, Math.min(window.innerWidth - btnW - 8, rect.left + margin));
    btn.style.top = Math.round(clampedTop) + "px";
    btn.style.left = Math.round(clampedLeft) + "px";
  }

  function showCandidate(hit) {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    const sameEl = activeEl === hit.el;
    activeUrl = hit.url;
    activeEl = hit.el;
    if (!sameEl) {
      lastAnchorRect = null;
      const w = hit.el.naturalWidth || Math.round(hit.rect.width);
      const h = hit.el.naturalHeight || Math.round(hit.rect.height);
      if (dimEl) dimEl.textContent = w >= 100 && h >= 100 ? w + "×" + h : "";
    }
    positionOverlay(hit.rect);
    box.classList.toggle("is-visible", pickerMode || isOverBtn);
    btn.classList.add("is-visible");
  }

  function scheduleHide() {
    if (hideTimer || isOverBtn) return;
    hideTimer = setTimeout(() => {
      if (!isOverBtn) {
        box.classList.remove("is-visible");
        btn.classList.remove("is-visible");
        activeEl = null;
        lastAnchorRect = null;
      }
    }, 180);
  }

  function sendActiveImage() {
    if (!activeUrl) return;
    const payload = {
      type: "YINGCE_CLIP_SEND",
      items: [{ url: activeUrl, name: (activeEl && activeEl.getAttribute && activeEl.getAttribute("alt")) || document.title || "网页采集参考" }],
      pageTitle: document.title || "网页采集",
      pageUrl: location.href,
      focusTab: false,
    };
    const markSaved = () => {
      btn.classList.add("is-saved");
      if (labelEl) labelEl.textContent = "已存入当前画布 ✓";
      setTimeout(() => {
        btn.classList.remove("is-saved");
        if (labelEl) labelEl.textContent = "Save to 影策";
      }, 1500);
    };
    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage(payload, () => markSaved());
    } else {
      const target = APP_ORIGIN + "/art/canvas?clipImg=" + encodeURIComponent(activeUrl) + "&clipTitle=" + encodeURIComponent(document.title || "网页采集") + "&clipPage=" + encodeURIComponent(location.href);
      window.open(target, "_blank", "noopener");
      markSaved();
    }
  }

  document.addEventListener("mousemove", (e) => {
    lastMouse = { x: e.clientX, y: e.clientY };
    if (isOverBtn) return;
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (isOverBtn) return;
      const hit = findImageAtPoint(lastMouse.x, lastMouse.y);
      if (hit) showCandidate(hit);
      else scheduleHide();
    });
  }, { passive: true, capture: true });

  document.addEventListener("click", (e) => {
    if (!pickerMode) return;
    if (e.target === banner || (e.target instanceof Node && banner.contains(e.target))) return;
    const hit = findImageAtPoint(e.clientX, e.clientY);
    if (hit) {
      e.preventDefault();
      e.stopPropagation();
      showCandidate(hit);
      sendActiveImage();
    }
  }, true);

  document.addEventListener("keydown", (e) => {
    if (e.altKey && e.shiftKey && e.code === "KeyC") {
      e.preventDefault();
      setPickerMode(!pickerMode);
    } else if (e.key === "Escape" && pickerMode) {
      e.preventDefault();
      setPickerMode(false);
    }
  }, true);

  window.addEventListener("scroll", () => {
    if (!activeEl || !btn.classList.contains("is-visible")) return;
    const rect = activeEl.getBoundingClientRect();
    if (rect.bottom < 40 || rect.top > window.innerHeight - 20) {
      box.classList.remove("is-visible");
      btn.classList.remove("is-visible");
      return;
    }
    positionOverlay(rect);
  }, { passive: true, capture: true });

  const recordRightClickHit = (e) => {
    const hit = findImageAtPoint(e.clientX, e.clientY);
    if (hit && hit.url) {
      const name = (hit.el && hit.el.getAttribute && hit.el.getAttribute("alt")) || document.title || "右键采集参考";
      lastContextClip = { url: hit.url, name, ts: Date.now() };
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        try { chrome.runtime.sendMessage({ type: "YINGCE_CONTEXT_TARGET", url: hit.url, name }); } catch {}
      }
    } else {
      lastContextClip = null;
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        try { chrome.runtime.sendMessage({ type: "YINGCE_CONTEXT_TARGET", url: "" }); } catch {}
      }
    }
  };
  document.addEventListener("contextmenu", recordRightClickHit, true);
  document.addEventListener("mousedown", (e) => {
    if (e.button === 2) recordRightClickHit(e);
  }, true);

  btn.addEventListener("mouseenter", () => {
    isOverBtn = true;
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    if (activeEl) box.classList.add("is-visible");
  });
  btn.addEventListener("mouseleave", () => {
    isOverBtn = false;
    if (!pickerMode) box.classList.remove("is-visible");
    scheduleHide();
  });

  btn.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
  });
  btn.addEventListener("mousedown", (e) => {
    e.stopPropagation();
  });
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    sendActiveImage();
  });

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg) return false;
      if (msg.type === "YINGCE_TOGGLE_PICKER") {
        setPickerMode(msg.enabled !== undefined ? msg.enabled : !pickerMode);
        return false;
      }
      if (msg.type === "YINGCE_GET_CONTEXT_IMAGE") {
        const fresh = lastContextClip && Date.now() - lastContextClip.ts < 20000 ? lastContextClip : null;
        sendResponse(fresh || { url: "" });
        return false;
      }
      if (msg.type === "YINGCE_CLIP_TOAST" && msg.message) {
        showToast(msg.message, msg.ok);
        return false;
      }
      return false;
    });
  }
})();
`;

    const popupHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>影策小影剪藏</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; width: 400px; min-height: 410px; max-height: 580px; background: #141417; color: #f4f4f5; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; display: flex; flex-direction: column; }
    header { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px; border-bottom: 1px solid rgba(255,255,255,0.08); }
    header h1 { margin: 0; font-size: 14px; font-weight: 600; }
    header small { color: rgba(255,255,255,0.52); font-size: 11px; }
    .picker-bar { padding: 10px 14px 4px; }
    .picker-btn { width: 100%; height: 34px; border-radius: 10px; border: 1px solid rgba(56,189,248,0.45); background: rgba(56,189,248,0.14); color: #e0f2fe; font-size: 12.5px; font-weight: 600; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; }
    .picker-btn:hover { background: rgba(56,189,248,0.24); }
    main { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 14px 12px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-rows: 114px; align-content: start; gap: 8px; }
    .card { position: relative; width: 100%; height: 114px; min-height: 114px; border-radius: 9px; overflow: hidden; border: 2px solid transparent; background: #1f1f24; cursor: pointer; }
    .card.checked { border-color: #ffffff; }
    .card img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .card span { position: absolute; left: 5px; bottom: 5px; padding: 1px 5px; border-radius: 4px; background: rgba(0,0,0,0.68); font-size: 10px; color: #e4e4e7; }
    .card span:empty { display: none; }
    .dot { position: absolute; top: 5px; right: 5px; width: 18px; height: 18px; border-radius: 999px; border: 1.5px solid rgba(255,255,255,0.75); background: rgba(0,0,0,0.55); color: #111; font-size: 11px; font-weight: 700; display: grid; place-items: center; }
    .card.checked .dot { background: #ffffff; border-color: #ffffff; }
    footer { padding: 10px 14px; border-top: 1px solid rgba(255,255,255,0.08); display: flex; gap: 8px; align-items: center; }
    button { height: 34px; border-radius: 999px; border: 0; cursor: pointer; font-size: 12.5px; font-weight: 600; }
    .ghost { padding: 0 12px; background: rgba(255,255,255,0.08); color: #f4f4f5; }
    .primary { flex: 1; background: #ffffff; color: #111113; }
    .primary:disabled { opacity: 0.4; cursor: default; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>影策小影剪藏</h1>
      <small id="meta">正在扫描当前页面高清图片…</small>
    </div>
    <button id="toggleAll" class="ghost" type="button">全选</button>
  </header>
  <div class="picker-bar">
    <div style="font-size:11px;color:rgba(255,255,255,0.62);margin:0 0 7px;line-height:1.45;">悬停网页图片会在左下角出现「Save to 影策」按钮，或直接 <strong>右键图片 →「存进影策画板」</strong>（不挡点击查看大图）</div>
    <button id="pickerModeBtn" class="picker-btn" type="button">🎯 连续左键框选模式 (Alt+Shift+C · Esc 退出)</button>
  </div>
  <main id="grid"></main>
  <footer>
    <button id="sendBtn" class="primary" type="button" disabled>传入参考素材</button>
  </footer>
  <script src="popup.js"></script>
</body>
</html>
`;

    const popupJs = `(async function () {
  const grid = document.getElementById("grid");
  const meta = document.getElementById("meta");
  const sendBtn = document.getElementById("sendBtn");
  const toggleAllBtn = document.getElementById("toggleAll");
  const pickerModeBtn = document.getElementById("pickerModeBtn");
  let activeTabId = null;
  let pageTitle = "网页采集";
  let pageUrl = "";
  let found = [];
  const selected = new Set();

  function render() {
    grid.innerHTML = "";
    found.forEach((item) => {
      const card = document.createElement("div");
      card.className = "card" + (selected.has(item.url) ? " checked" : "");
      card.innerHTML = '<img loading="lazy" alt="" /><div class="dot"></div><span>' + (item.w || "") + '</span>';
      card.querySelector("img").src = item.url;
      card.querySelector(".dot").textContent = selected.has(item.url) ? "✓" : "";
      card.onclick = () => {
        if (selected.has(item.url)) selected.delete(item.url);
        else if (selected.size < 12) selected.add(item.url);
        render();
      };
      grid.appendChild(card);
    });
    sendBtn.disabled = selected.size === 0;
    sendBtn.textContent = selected.size > 0 ? "传入参考素材（" + selected.size + " 张）" : "请点击选择图片";
  }

  toggleAllBtn.onclick = () => {
    if (selected.size > 0) selected.clear();
    else found.slice(0, 12).forEach((it) => selected.add(it.url));
    render();
  };

  pickerModeBtn.onclick = async () => {
    if (!activeTabId) return;
    try {
      await chrome.tabs.sendMessage(activeTabId, { type: "YINGCE_TOGGLE_PICKER" });
      window.close();
    } catch {
      // Tab was already open before installing extension — inject content script & CSS on-demand immediately!
      try {
        await chrome.scripting.insertCSS({ target: { tabId: activeTabId, allFrames: true }, files: ["content.css"] });
        await chrome.scripting.executeScript({ target: { tabId: activeTabId, allFrames: true }, files: ["content.js"] });
        await chrome.tabs.sendMessage(activeTabId, { type: "YINGCE_TOGGLE_PICKER", enabled: true });
        window.close();
      } catch {
        meta.textContent = "系统浏览器内置页（如 chrome://）不支持脚本注入，请切换至普通网页";
      }
    }
  };

  sendBtn.onclick = () => {
    const urls = Array.from(selected);
    if (!urls.length) return;
    chrome.runtime.sendMessage(
      {
        type: "YINGCE_CLIP_SEND",
        items: urls.map((u, idx) => ({ url: u, name: pageTitle + " " + (idx + 1) })),
        pageTitle,
        pageUrl,
        focusTab: true,
      },
      () => {
        window.close();
      }
    );
  };

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error("未找到活动标签页");
    activeTabId = tab.id;
    pageTitle = tab.title || "网页采集";
    pageUrl = tab.url || "";
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const seen = new Set();
        const out = [];
        const add = (raw, w, h) => {
          if (!raw || raw.startsWith("data:image/svg") || raw.length > 1500) return;
          try {
            const abs = new URL(raw, location.href).href;
            if (seen.has(abs)) return;
            seen.add(abs);
            out.push({ url: abs, w: w && h ? w + "×" + h : "" });
          } catch {}
        };
        document.querySelectorAll("img").forEach((img) => {
          const r = img.getBoundingClientRect();
          const w = img.naturalWidth || Math.round(r.width);
          const h = img.naturalHeight || Math.round(r.height);
          if (w >= 64 && h >= 64) {
            add(img.getAttribute("data-original") || img.currentSrc || img.getAttribute("src") || img.getAttribute("data-src"), w, h);
          }
        });
        document.querySelectorAll("*").forEach((el) => {
          if (out.length >= 60) return;
          const bg = getComputedStyle(el).backgroundImage;
          if (bg && bg.startsWith("url(")) {
            const m = bg.match(/url\\(["']?(.*?)["']?\\)/);
            const r = el.getBoundingClientRect();
            if (m && m[1] && r.width >= 80 && r.height >= 80) add(m[1], Math.round(r.width), Math.round(r.height));
          }
        });
        return out.slice(0, 48);
      },
    });
    found = Array.isArray(result) ? result : [];
    meta.textContent = found.length ? "已提取 " + found.length + " 张清晰图片（最多勾选 12 张）" : "当前页面未检测到清晰图片，可点下方「开启悬停选取」直接点选";
    if (found.length) found.slice(0, 4).forEach((it) => selected.add(it.url));
    render();
  } catch (err) {
    meta.textContent = "无法扫描系统受保护内置页，请切换至普通网页";
  }
})();
`;

    const files: Record<string, Uint8Array> = {
        "yingce-clipper-extension/manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
        "yingce-clipper-extension/background.js": strToU8(backgroundJs.trimStart()),
        "yingce-clipper-extension/content.css": strToU8(contentCss.trimStart()),
        "yingce-clipper-extension/content.js": strToU8(contentJs.trimStart()),
        "yingce-clipper-extension/popup.html": strToU8(popupHtml.trimStart()),
        "yingce-clipper-extension/popup.js": strToU8(popupJs.trimStart()),
    };
    if (icon48) files["yingce-clipper-extension/icon-48.png"] = icon48;
    if (icon128) files["yingce-clipper-extension/icon-128.png"] = icon128;
    return files;
}

export async function downloadYingceClipperExtension(appOrigin?: string): Promise<void> {
    const files = await buildYingceClipperExtensionFiles(appOrigin);
    const zipped = zipSync(files, { level: 6 });
    const bytes = new Uint8Array(zipped.byteLength);
    bytes.set(zipped);
    const blob = new Blob([bytes.buffer], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "yingce-clipper-extension.zip";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
}
