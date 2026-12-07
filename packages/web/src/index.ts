/// <reference lib="dom" />
// The Osonai web script (@osonai/web): shows the Osonai chat page (<runtimeUrl>/chat.html) in a frame on a
// website, and runs the website's own tool functions for it, over the bridge of docs/mobile.md (one JSON
// string per message, "v": 1). The options are the options of <OsonaiChat> (packages/react-native).

/** One website function per tool. It gets the arguments the Harness bound (app names, for example productId). */
export type OsonaiTool = (args: Record<string, any>) => unknown;

export interface OsonaiTheme {
  primary?: string;
  mode?: "light" | "dark" | "system";
}

/** Keeps the user id the Osonai server issued (docs/mobile.md, "User identity"). The id works like a password. */
export interface OsonaiUserIdStore {
  load(): Promise<string | null | undefined>;
  save(id: string): Promise<void>;
}

export interface OsonaiWebOptions {
  runtimeUrl: string;
  appKey: string;
  /** The app's harness/manifest.json. */
  manifest: object;
  tools: Record<string, OsonaiTool>;
  /** The box the chat fills. Without it, a floating chat button opens the chat. */
  container?: HTMLElement;
  /** What is on screen now. setContext() sends a change. */
  context?: Record<string, unknown>;
  title?: string;
  greeting?: string;
  suggestions?: string[];
  placeholder?: string;
  /** Replaces built-in texts of the chat screen by key, for example { notNow: "Hozir emas" } (docs/mobile.md). */
  strings?: Record<string, string>;
  theme?: OsonaiTheme;
  showClose?: boolean;
  /** Trace lines from the chat go to console.log. */
  debug?: boolean;
  /** Where the user id is kept. Without it, the website's localStorage keeps it (key "osonai.user_id"). */
  userIdStore?: OsonaiUserIdStore;
  /** The model may answer with views (HTML it writes) that the chat shows and the user can tap (docs/mobile.md). */
  views?: boolean;
  /** The app's harness/design.json: the colors, font and style of those views. */
  design?: object;
  /** Origins those views may load pictures from, for example ["https://cdn.example.com"]. Nothing else loads. */
  imageOrigins?: string[];
  onTurnEnd?: (turn: { text: string; tools: string[] }) => void;
  onClose?: () => void;
  onError?: (message: string) => void;
  /** A tap on a chat card: open the website's page of that kind for that item, for example ("product", "p_101"). */
  onOpen?: (kind: string, id: string) => void;
}

export interface OsonaiWebChat {
  /** Sends a user message, as if typed. */
  send(text: string): void;
  /** Starts a new conversation. */
  reset(): void;
  /** What is on screen now. */
  setContext(context: Record<string, unknown>): void;
  /** Floating chat button: opens the chat. In a box: does nothing. */
  open(): void;
  /** Floating chat button: closes the chat. In a box: does nothing. */
  close(): void;
  /** Removes the frame, the button and the message listener. */
  destroy(): void;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A random key for one chat frame. The chat page sends it with every message; a view's script can't read it. */
function newBridgeKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The default user id store: the website's own localStorage. The chat page's storage is not used, because a
 * browser partitions the storage of a frame from another site. localStorage can be missing or throw.
 */
const USER_ID_KEY = "osonai.user_id";
const pageStore: OsonaiUserIdStore = {
  load: async () => {
    try {
      return localStorage.getItem(USER_ID_KEY);
    } catch {
      return null;
    }
  },
  save: async (id) => {
    try {
      localStorage.setItem(USER_ID_KEY, id);
    } catch {
      // no copy: the Osonai server issues a new id next time
    }
  },
};

/** The saved user id, or undefined. A failing or slow store must not stop the chat: the server then issues a new id. */
async function loadUserId(store: OsonaiUserIdStore): Promise<string | undefined> {
  try {
    const id = await Promise.race([store.load(), new Promise<undefined>((r) => setTimeout(() => r(undefined), 2000))]);
    return typeof id === "string" && id ? id : undefined;
  } catch {
    return undefined;
  }
}

// The brand color and the color on it: the rule of the chat page (packages/embed/src/ui.ts, applyTheme).
const hexOf = (s: string | undefined) => {
  const h = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s?.trim() ?? "")?.[1] ?? "0f766e";
  return `#${(h.length === 3 ? [...h].map((c) => c + c).join("") : h).toLowerCase()}`;
};
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const onBrand = (hex: string) => ((1 + 0.05) / (lum(hex) + 0.05) >= 4.5 ? "#ffffff" : "#16181b");

const ICON_CHAT = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>';
const ICON_CLOSE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

// Inside a closed shadow root, so the website's CSS cannot change it. The panel's background is the chat page's
// own page color, shown while the chat page loads.
const LAUNCHER_CSS = `
.panel{position:fixed;right:20px;bottom:88px;width:400px;height:min(640px,calc(100vh - 108px));border-radius:16px;overflow:hidden;
  background:var(--bg);box-shadow:0 0 0 1px var(--edge),0 12px 40px rgba(0,0,0,.22),0 2px 8px rgba(0,0,0,.12);
  visibility:hidden;opacity:0;transform:translateY(8px);transition:opacity .2s,transform .2s,visibility 0s .2s}
.panel.open{visibility:visible;opacity:1;transform:none;transition:opacity .2s,transform .2s}
.light{--bg:#ffffff;--edge:rgba(0,0,0,.08)}.dark{--bg:#121315;--edge:rgba(255,255,255,.16)}
.system{--bg:#ffffff;--edge:rgba(0,0,0,.08)}@media (prefers-color-scheme:dark){.system{--bg:#121315;--edge:rgba(255,255,255,.16)}}
.launcher{all:initial;position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%;cursor:pointer;
  display:grid;place-items:center;background:var(--brand);color:var(--on-brand);
  box-shadow:0 4px 14px rgba(0,0,0,.18),0 1px 3px rgba(0,0,0,.12);transition:transform .1s}
.launcher:active{transform:scale(.96)}
.launcher:focus-visible{outline:3px solid var(--brand);outline-offset:3px}
@media (max-width:639.98px){.panel{inset:0;width:auto;height:auto;border-radius:0}.panel.open~.launcher{display:none}}
@media (prefers-reduced-motion:reduce){.panel,.panel.open,.launcher{transition:none}}`;

/**
 * The floating chat button and its panel. The frame loads on the first open and stays loaded after a close,
 * so the conversation stays.
 */
function launcher(options: OsonaiWebOptions, frame: HTMLIFrameElement, load: () => void) {
  const host = document.createElement("div");
  host.setAttribute("data-osonai", "");
  host.style.cssText = "all:initial !important;position:fixed !important;z-index:2147483000 !important";
  const root = host.attachShadow({ mode: "closed" });
  const brand = hexOf(options.theme?.primary);
  const mode = options.theme?.mode === "light" || options.theme?.mode === "dark" ? options.theme.mode : "system";
  const style = document.createElement("style");
  style.textContent = `:host{--brand:${brand};--on-brand:${onBrand(brand)}}${LAUNCHER_CSS}`;
  const panel = document.createElement("div");
  panel.className = `panel ${mode}`;
  panel.id = "osonai-panel";
  panel.append(frame);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "launcher";
  button.setAttribute("aria-label", options.strings?.openChat ?? "Open chat");
  button.setAttribute("aria-controls", panel.id);
  button.setAttribute("aria-expanded", "false");
  button.innerHTML = ICON_CHAT;
  root.append(style, panel, button); // the button after the panel: on a narrow screen ".panel.open~.launcher" hides it
  let isOpen = false;
  const open = () => {
    if (isOpen) return;
    isOpen = true;
    load();
    panel.classList.add("open");
    button.setAttribute("aria-expanded", "true");
    button.innerHTML = ICON_CLOSE;
    frame.focus();
  };
  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    panel.classList.remove("open");
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = ICON_CHAT;
    button.focus();
  };
  button.addEventListener("click", () => (isOpen ? close() : open()));
  document.body.append(host);
  return { open, close, remove: () => host.remove() };
}

/** Shows the chat on this page. See OsonaiWebOptions; the handle sends, resets and removes it. */
export function mount(options: OsonaiWebOptions): OsonaiWebChat {
  for (const name of ["runtimeUrl", "appKey", "manifest", "tools"] as const) {
    if (!options?.[name]) throw new Error(`Osonai.mount: the option "${name}" is missing.`);
  }
  const base = options.runtimeUrl.replace(/\/+$/, "");
  const runtimeOrigin = new URL(base).origin;
  const store = options.userIdStore ?? pageStore;
  const key = newBridgeKey();
  let context = options.context ?? {};
  let ready = false; // true from init on: messages go to the page; before it, send and reset wait in the queue
  let generation = 0; // counts starts, so an init that waited for the user id store does not follow a newer ready
  const queue: object[] = [];

  const floating = !options.container;
  const frame = document.createElement("iframe");
  const load = () => {
    if (!frame.getAttribute("src")) frame.src = `${base}/chat.html`;
  };
  frame.title = options.title ?? "Osonai chat";
  frame.allow = "clipboard-write";
  frame.style.cssText = "display:block;width:100%;height:100%;border:0";

  const post = (msg: object) => {
    if (ready) frame.contentWindow?.postMessage(JSON.stringify({ v: 1, ...msg }), runtimeOrigin);
  };
  const postOrQueue = (msg: object) => (ready ? post(msg) : void queue.push(msg));
  const dropped = (why: string) => options.debug && console.log(`[osonai warn] dropped a message: ${why}`);

  const runTool = async (id: string, name: string, args: Record<string, any>) => {
    try {
      if (!Object.prototype.hasOwnProperty.call(options.tools, name)) throw new Error(`The website has no function for tool ${name}.`);
      post({ type: "tool_result", id, ok: true, output: (await options.tools[name]!(args ?? {})) ?? null });
    } catch (e) {
      post({ type: "tool_result", id, ok: false, error: errorText(e) });
    }
  };

  // Also after a reload of the frame: it starts again from init, with the same key.
  const start = async () => {
    const mine = ++generation;
    ready = false;
    const userId = await loadUserId(store);
    if (mine !== generation) return;
    ready = true;
    const o = options;
    post({
      type: "init",
      config: {
        runtimeUrl: base,
        appKey: o.appKey,
        manifest: o.manifest,
        tools: Object.keys(o.tools),
        context,
        title: o.title,
        greeting: o.greeting,
        suggestions: o.suggestions,
        placeholder: o.placeholder,
        strings: o.strings,
        theme: o.theme,
        showClose: o.showClose ?? floating, // floating: the chat page's Close button closes the panel
        debug: o.debug,
        userId,
        views: o.views,
        design: o.design,
        imageOrigins: o.imageOrigins,
        bridgeKey: key,
      },
    });
    for (const q of queue.splice(0)) post(q);
  };

  // Only the chat page may talk to the website: its window, its origin, and (after ready) the key. A view's
  // script inside the chat page can post to this window too (its sandbox allows top.postMessage).
  const onMessage = (e: MessageEvent) => {
    if (e.source !== frame.contentWindow || e.origin !== runtimeOrigin) return dropped(`from ${e.origin}, not the chat frame`);
    let m: any;
    try {
      m = typeof e.data === "string" ? JSON.parse(e.data) : undefined;
    } catch {
      m = undefined;
    }
    if (!m || (m.type !== "ready" && m.key !== key)) return dropped(`a ${m?.type} message without the bridge key`);
    switch (m.type) {
      case "ready":
        void start();
        break;
      case "user_id":
        // Promise.resolve: a store whose save throws or returns no promise must not break the chat.
        if (typeof m.user_id === "string" && m.user_id) Promise.resolve().then(() => store.save(m.user_id)).catch(() => {});
        break;
      case "tool_call":
        void runTool(String(m.id), String(m.name), m.args);
        break;
      case "turn_end":
        options.onTurnEnd?.({ text: m.text ?? "", tools: m.tools ?? [] });
        break;
      case "close":
        panel?.close();
        options.onClose?.();
        break;
      case "error":
        options.onError?.(String(m.message));
        break;
      case "open":
        options.onOpen?.(String(m.kind), String(m.id));
        break;
      case "log":
        console.log(`[osonai ${m.level}] ${m.message}`);
        break;
    }
  };
  // The listener is in place before the frame loads, so its ready is never missed.
  window.addEventListener("message", onMessage);
  // A box: the frame loads now. Floating: the frame loads on the first open of the panel.
  const panel = floating ? launcher(options, frame, load) : undefined;
  if (!floating) {
    load();
    options.container!.appendChild(frame);
  }

  return {
    send: (text) => postOrQueue({ type: "send", text }),
    reset: () => postOrQueue({ type: "reset" }),
    // Before init only the latest context counts: init carries it.
    setContext: (c) => {
      context = c ?? {};
      post({ type: "context", context });
    },
    open: () => panel?.open(),
    close: () => panel?.close(),
    destroy: () => {
      generation++;
      ready = false;
      window.removeEventListener("message", onMessage);
      if (panel) panel.remove();
      else frame.remove();
    },
  };
}
