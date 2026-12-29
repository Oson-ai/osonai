/// <reference lib="dom" />
// The Osonai web script (@osonai/web): shows the Osonai chat page (<runtimeUrl>/chat.html) in a frame on a
// website, and runs the website's own tool functions for it, over the bridge of docs/mobile.md (one JSON
// string per message, "v": 1). The options are the options of <OsonaiChat> (packages/react-native).

/** One website function per tool. It gets the arguments the Harness bound (app names, for example productId). */
export type OsonaiTool = (args: Record<string, any>) => unknown;

type Mode = "light" | "dark" | "system";

export interface OsonaiTheme {
  primary?: string;
  mode?: Mode;
}

/** Keeps the user id the Osonai server issued (docs/mobile.md, "User identity"). The id works like a password. */
export interface OsonaiUserIdStore {
  load(): Promise<string | null | undefined>;
  save(id: string): Promise<void>;
}

export interface OsonaiOpenOptions {
  context?: Record<string, unknown>;
  newChat?: boolean;
}

export type OsonaiAskOptions = OsonaiOpenOptions;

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
  design?: object;
  /** Origins those views may load pictures from, for example ["https://cdn.example.com"]. Nothing else loads. */
  imageOrigins?: string[];
  onTurnEnd?: (turn: { text: string; tools: string[] }) => void;
  onClose?: () => void;
  onError?: (message: string) => void;
  /** A tap on a chat card: open the website's page of that kind for that item, for example ("product", "p_101"). */
  onOpen?: (kind: string, id: string) => void;
  onOpenChat?: () => void;
  go?: (path: string) => unknown;
}

export interface OsonaiWebChat {
  ask(prompt: string, options?: OsonaiAskOptions): void;
  /** Why: the user signed out. The next person gets a new, empty chat, a new user id and none of the earlier chats. */
  reset(): void;
  /** What is on screen now. */
  setContext(context: Record<string, unknown>): void;
  open(options?: OsonaiOpenOptions): void;
  /** Floating chat button: closes the chat. In a box: does nothing. */
  close(): void;
  go(path: string): Promise<void>;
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
      if (id) localStorage.setItem(USER_ID_KEY, id);
      else localStorage.removeItem(USER_ID_KEY);
    } catch {}
  },
};

async function loadUserId(store: OsonaiUserIdStore, saved: Promise<void>): Promise<string | undefined> {
  try {
    const id = await Promise.race([saved.then(() => store.load()), new Promise<undefined>((r) => setTimeout(() => r(undefined), 2000))]);
    return typeof id === "string" && id ? id : undefined;
  } catch {
    return undefined;
  }
}

function hexOf(color: unknown): string | undefined {
  const css = typeof color === "string" ? color.trim() : "";
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css)?.[1];
  if (digits) return `#${(digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits).toLowerCase()}`;
  if (!css) return undefined;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const dot = canvas.getContext("2d")!;
  dot.fillStyle = "rgba(0,0,0,0)";
  dot.fillStyle = css;
  dot.fillRect(0, 0, 1, 1);
  const [r, g, b, alpha] = dot.getImageData(0, 0, 1, 1).data;
  return alpha === 255 ? `#${[r!, g!, b!].map((n) => n.toString(16).padStart(2, "0")).join("")}` : undefined;
}
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const textOn = (hex: string) => (contrast("#ffffff", hex) >= 4.5 ? "#ffffff" : "#16181b");

type Colors = { primary?: string; background?: string; text?: string };

function looksOf(options: OsonaiWebOptions) {
  const design = options.design as { colors?: Colors; dark?: Colors } | undefined;
  const brand = hexOf(design?.colors?.primary) ?? hexOf(options.theme?.primary) ?? "#0f766e";
  const css = (own: Colors | undefined, plain: string, edge: string) => {
    const primary = hexOf(own?.primary) ?? brand;
    const background = hexOf(own?.background) ?? plain;
    const text = hexOf(own?.text);
    const plainText = textOn(background);
    return `--brand:${primary};--on-brand:${textOn(primary)};--bg:${background};--edge:${edge};color:${text && contrast(text, background) >= Math.min(4.5, contrast(plainText, background)) ? text : plainText}`;
  };
  return {
    brand,
    light: css(design?.colors, "#ffffff", "rgba(0,0,0,.08)"),
    dark: css(design?.dark, "#121315", "rgba(255,255,255,.16)"),
  };
}

const ICON_CHAT = "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z";
const ICON_CLOSE = "M6 6l12 12M18 6 6 18";
const ICON_AGAIN = "M20 12a8 8 0 1 1-2.6-5.9L20 8.5M20 3.5v5h-5";

function icon(path: string): Element {
  const make = (tag: string, attributes: Record<string, string>) => {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v);
    return e;
  };
  const svg = make("svg", { viewBox: "0 0 24 24", width: "24", height: "24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  svg.append(make("path", { d: path }));
  return svg;
}

const NARROW = "(max-width:639.98px)";
const STILL = "(prefers-reduced-motion:reduce)";

const LAUNCHER_CSS = `
.panel{position:fixed;right:20px;bottom:88px;width:400px;height:min(640px,calc(100vh - 108px));border-radius:16px;overflow:hidden;
  background:var(--bg);box-shadow:0 0 0 1px var(--edge),0 12px 40px rgba(0,0,0,.22),0 2px 8px rgba(0,0,0,.12);
  visibility:hidden;opacity:0;transform:translateY(8px);transition:opacity .2s,transform .2s,visibility 0s .2s}
.panel.open{visibility:visible;opacity:1;transform:none;transition:opacity .2s,transform .2s}
.launcher{all:initial;position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%;cursor:pointer;
  display:grid;place-items:center;background:var(--brand);color:var(--on-brand);
  box-shadow:0 4px 14px rgba(0,0,0,.18),0 1px 3px rgba(0,0,0,.12);transition:transform .1s}
.launcher:active{transform:scale(.96)}
.launcher:focus-visible{outline:3px solid var(--brand);outline-offset:3px}
@media ${NARROW}{.panel{inset:0;width:auto;height:auto;border-radius:0}.panel.open.ready~.launcher{display:none}}
@media ${STILL}{.panel,.panel.open,.launcher{transition:none}}`;

function launcher(options: OsonaiWebOptions, panel: HTMLElement, frame: HTMLIFrameElement, onOpen: () => void) {
  const host = document.createElement("div");
  host.setAttribute("data-osonai", "");
  host.style.cssText = "all:initial !important;position:fixed !important;z-index:2147483000 !important";
  const root = host.attachShadow({ mode: "closed" });
  const { light, dark } = looksOf(options);
  const style = document.createElement("style");
  style.textContent = `.light,.system{${light}}.dark{${dark}}@media (prefers-color-scheme:dark){.system{${dark}}}${LAUNCHER_CSS}`;
  panel.className = "panel";
  panel.id = "osonai-panel";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "launcher";
  button.setAttribute("aria-label", options.strings?.openChat ?? "Open chat");
  button.setAttribute("aria-controls", panel.id);
  button.setAttribute("aria-expanded", "false");
  button.replaceChildren(icon(ICON_CHAT));
  root.append(style, panel, button);
  let isOpen = false;
  const open = () => {
    if (isOpen) return;
    isOpen = true;
    onOpen();
    panel.classList.add("open");
    button.setAttribute("aria-expanded", "true");
    button.replaceChildren(icon(ICON_CLOSE));
    frame.focus();
  };
  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    panel.classList.remove("open");
    button.setAttribute("aria-expanded", "false");
    button.replaceChildren(icon(ICON_CHAT));
    button.focus();
  };
  button.addEventListener("click", () => (isOpen ? close() : open()));
  document.body.append(host);
  const hide = (on: boolean) => host.style.setProperty("display", on ? "none" : "block", "important");
  const setMode = (mode: Mode) => {
    for (const part of [panel, button]) {
      part.classList.remove("light", "dark", "system");
      part.classList.add(mode);
    }
  };
  return { open, close, isOpen: () => isOpen, hide, setMode, remove: () => host.remove() };
}

const LOOK_AT = [[0.5, 0.5], [0.5, 0.15], [0.5, 0.85], [0.25, 0.5], [0.05, 0.5]] as const;

function pageMode(): "light" | "dark" {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const dot = canvas.getContext("2d", { willReadFrequently: true })!;
  const isDark = ([x, y]: readonly [number, number]) => {
    for (const el of document.elementsFromPoint(innerWidth * x, innerHeight * y)) {
      if (el.hasAttribute("data-osonai")) continue;
      dot.clearRect(0, 0, 1, 1);
      dot.fillStyle = getComputedStyle(el).backgroundColor;
      dot.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = dot.getImageData(0, 0, 1, 1).data;
      if (a! > 250) return 0.299 * r! + 0.587 * g! + 0.114 * b! < 110;
    }
    return false;
  };
  return LOOK_AT.filter(isDark).length > LOOK_AT.length / 2 ? "dark" : "light";
}

function waitSign(text: string, onAgain: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;display:grid;place-content:center;justify-items:center;gap:12px;margin:0;padding:24px;border:0;background:none;color:inherit;font:15px/1.45 system-ui,sans-serif;cursor:pointer";
  button.onclick = onAgain;
  const show = (failed: boolean) => {
    button.inert = !failed;
    const arrow = icon(ICON_AGAIN);
    button.replaceChildren(arrow);
    if (failed) button.append(text);
    else if (!matchMedia(STILL).matches) arrow.animate({ rotate: ["0deg", "360deg"] }, { duration: 1000, iterations: Infinity });
  };
  return { button, show };
}

function movingLine(color: string): HTMLElement {
  const line = document.createElement("div");
  line.setAttribute("aria-hidden", "true");
  line.style.cssText = `all:initial;position:fixed;top:0;left:0;width:100%;height:3px;z-index:2147483001;pointer-events:none;background:linear-gradient(90deg,transparent,${color},transparent) 0 0/100% 100% no-repeat`;
  document.body.append(line);
  if (!matchMedia(STILL).matches) {
    line.style.backgroundSize = "40% 100%";
    line.animate([{ backgroundPosition: "-67% 0" }, { backgroundPosition: "167% 0" }], { duration: 1100, iterations: Infinity });
  }
  return line;
}

async function addressChanged(from: string, longest: number): Promise<boolean> {
  const end = Date.now() + longest;
  while (location.href === from && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  return location.href !== from;
}

declare const SDK: string;
const KEPT_MS = 2000;
const kept = new Map<string, (options: OsonaiWebOptions) => OsonaiWebChat>();
let active: OsonaiWebChat | undefined;
const pending: Array<(chat: OsonaiWebChat) => void> = [];

function activate(chat: OsonaiWebChat): OsonaiWebChat {
  active = chat;
  for (const run of pending.splice(0)) run(chat);
  return chat;
}

export function ask(prompt: string, options?: OsonaiAskOptions): void {
  if (active) active.ask(prompt, options);
  else pending.push((c) => c.ask(prompt, options));
}

export function open(options?: OsonaiOpenOptions): void {
  if (active) active.open(options);
  else pending.push((c) => c.open(options));
}

export function close(): void {
  if (active) active.close();
  else pending.push((c) => c.close());
}

export function setContext(context: Record<string, unknown>): void {
  if (active) active.setContext(context);
  else pending.push((c) => c.setContext(context));
}

export function reset(): void {
  pending.length = 0;
  if (active) active.reset();
  else void pageStore.save("");
}

export function mount(options: OsonaiWebOptions): OsonaiWebChat {
  for (const name of ["runtimeUrl", "appKey", "manifest", "tools"] as const) {
    if (!options?.[name]) throw new Error(`Osonai.mount: the option "${name}" is missing.`);
  }
  const base = options.runtimeUrl.replace(/\/+$/, "");
  const app = `${base} ${options.appKey}`;
  const floating = !options.container;
  if (floating && kept.has(app)) return activate(kept.get(app)!(options));
  const runtimeOrigin = new URL(base).origin;
  const store = () => options.userIdStore ?? pageStore;
  let saved = Promise.resolve();
  const saveUserId = (id: string) => {
    saved = saved.then(() => store().save(id)).catch(() => {});
  };
  let key = newBridgeKey();
  let context = options.context ?? {};
  let ready = false;
  let generation = 0;
  const queue: Array<{ type: string; text?: string }> = [];

  const box = document.createElement("div");
  const frame = document.createElement("iframe");
  box.append(frame);
  let failed = false;
  let slow: ReturnType<typeof setTimeout> | undefined;
  const load = () => {
    failed = false;
    const page = `${base}/chat.html`;
    // Why: a second frame.src adds a step to the browser history, so one Back of the user would do nothing.
    if (frame.src && frame.contentWindow) frame.contentWindow.location.replace(page);
    else frame.src = page;
    frame.style.opacity = "0";
    box.classList.remove("ready");
    sign.show(false);
    box.append(sign.button);
    clearTimeout(slow);
    slow = setTimeout(() => {
      failed = true;
      sign.show(true);
    }, 3000);
  };
  const loadOnce = () => {
    if (!frame.src || failed) load();
  };
  const sign = waitSign(options.strings?.couldNotConnect ?? "Could not connect", () => {
    load();
    frame.focus();
  });
  let show = () => {};
  const untilShown = () => new Promise<void>((r) => (show = r));
  let shown = untilShown();
  frame.title = options.title ?? options.strings?.title ?? "Osonai chat";
  frame.allow = "clipboard-write";
  frame.style.cssText = "display:block;width:100%;height:100%;border:0";

  const post = (msg: object) => {
    if (ready) frame.contentWindow?.postMessage(JSON.stringify({ v: 1, ...msg }), runtimeOrigin);
  };
  const dropped = (why: string) => options.debug && console.log(`[osonai warn] dropped a message: ${why}`);

  let going: Promise<void> | undefined;
  const changePage = async (path: string) => {
    const from = location.href;
    const target = new URL(path, from);
    if (target.protocol !== location.protocol || target.host !== location.host) throw new Error("go() opens only pages of this website.");
    const samePage = location.pathname.endsWith(target.pathname);
    if (target.href !== from) {
      const line = movingLine(looksOf(options).brand);
      const listening = new AbortController();
      const personCameBack = new Promise<true>((r) => addEventListener("pageshow", (e) => e.persisted && r(true), { signal: listening.signal }));
      try {
        const change = (options.go ? options.go(path) : location.assign(path)) as PromiseLike<unknown> | undefined;
        if (typeof change?.then === "function") await Promise.race([change, personCameBack]);
        else if (!(await Promise.race([addressChanged(from, samePage ? 1000 : 25000), personCameBack])) && !samePage) throw new Error("The page did not open.");
      } finally {
        listening.abort();
        line.remove();
      }
    }
    if (matchMedia(NARROW).matches) panel?.close();
  };
  const go = (path: string) => {
    const job = changePage(path);
    job.catch(() => {});
    going = job;
    return job;
  };

  const runTool = async (id: string, name: string, args: Record<string, any>) => {
    try {
      if (!Object.prototype.hasOwnProperty.call(options.tools, name)) throw new Error(`The website has no function for tool ${name}.`);
      const before = going;
      const output = (await options.tools[name]!(args ?? {})) ?? null;
      if (going !== before) await going;
      post({ type: "tool_result", id, ok: true, output });
    } catch (e) {
      post({ type: "tool_result", id, ok: false, error: errorText(e) });
    }
  };

  let mode: Mode | undefined;
  const followPage = () => {
    const now = options.theme?.mode ?? pageMode();
    if (now === mode) return;
    mode = now;
    panel?.setMode(mode);
    post({ type: "theme", mode });
  };
  let soon: ReturnType<typeof setTimeout> | undefined;
  const followSoon = () => {
    clearTimeout(soon);
    soon = setTimeout(followPage, 400);
  };
  const pageStyle = new MutationObserver(followSoon);
  for (const el of [document.documentElement, document.body]) pageStyle.observe(el, { attributes: true });
  const darkComputer = matchMedia("(prefers-color-scheme:dark)");
  darkComputer.addEventListener("change", followSoon);

  const start = async () => {
    const mine = ++generation;
    ready = false;
    let userId: string | undefined;
    let read: Promise<void>;
    do {
      read = saved;
      userId = await loadUserId(store(), read);
      await shown;
    } while (read !== saved);
    if (mine !== generation) return;
    followPage();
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
        theme: { ...o.theme, mode },
        showClose: o.showClose ?? floating,
        debug: o.debug,
        userId,
        views: o.views,
        design: o.design,
        imageOrigins: o.imageOrigins,
        bridgeKey: key,
        sdk: SDK,
        ...(queue.some((q) => q.type === "ask" && !!q.text) ? { skipSuggestions: true } : {}),
      },
    });
    for (const q of queue.splice(0)) post(q);
    frame.style.opacity = "";
    box.classList.add("ready");
  };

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
        clearTimeout(slow);
        failed = false;
        sign.button.remove();
        void start();
        break;
      case "user_id":
        if (typeof m.user_id === "string" && m.user_id) saveUserId(m.user_id);
        break;
      case "tool_call":
        void runTool(String(m.id), String(m.name), m.args);
        break;
      case "turn_end":
        options.onTurnEnd?.({ text: m.text ?? "", tools: m.tools ?? [] });
        break;
      case "confirm":
        panel?.open();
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
  window.addEventListener("message", onMessage);
  const panel = floating ? launcher(options, box, frame, () => (followPage(), loadOnce(), show())) : undefined;
  if (floating) {
    followPage();
    const preload = () => void (window.requestIdleCallback ?? setTimeout)(loadOnce);
    if (document.readyState === "complete") preload();
    else window.addEventListener("load", preload, { once: true });
  } else {
    show();
    load();
    box.style.cssText = "position:relative;width:100%;height:100%";
    options.container!.appendChild(box);
  }

  let removal: ReturnType<typeof setTimeout> | undefined;
  const remove = () => {
    kept.delete(app);
    if (active === chat) active = undefined;
    generation++;
    ready = false;
    window.removeEventListener("message", onMessage);
    pageStyle.disconnect();
    darkComputer.removeEventListener("change", followSoon);
    clearTimeout(soon);
    clearTimeout(slow);
    if (panel) panel.remove();
    else box.remove();
  };
  const showChat = () => {
    if (panel) {
      panel.open();
      frame.focus();
    } else {
      options.onOpenChat?.();
      frame.focus();
    }
  };
  const mergeContext = (extra?: Record<string, unknown>) => {
    if (!extra || typeof extra !== "object" || Array.isArray(extra)) return undefined;
    context = { ...context, ...extra };
    return extra;
  };
  const runOpen = (prompt: string, opts?: OsonaiOpenOptions) => {
    const added = mergeContext(opts?.context);
    const text = typeof prompt === "string" ? prompt.trim() : "";
    const fresh = opts?.newChat === true;
    showChat();
    if (ready) {
      if (text || fresh) {
        post({
          type: "ask",
          ...(text ? { text } : {}),
          ...(added ? { context: added } : {}),
          ...(fresh ? { newChat: true } : {}),
        });
      } else if (added) {
        post({ type: "context", context });
      }
    } else {
      if (text || fresh) queue.length = 0;
      if (text) queue.push({ type: "ask", text });
    }
  };
  const chat: OsonaiWebChat = {
    ask: (prompt, opts) => runOpen(prompt, opts),
    reset: () => {
      queue.length = 0;
      context = {};
      key = newBridgeKey();
      saveUserId("");
      if (!ready) return;
      ready = false;
      if (panel && !panel.isOpen()) shown = untilShown();
      load();
    },
    setContext: (c) => {
      context = c ?? {};
      post({ type: "context", context });
    },
    open: (opts) => runOpen("", opts),
    close: () => panel?.close(),
    go,
    destroy: () => {
      if (active === chat) active = undefined;
      if (!panel || !box.isConnected) return remove();
      panel.hide(true);
      clearTimeout(removal);
      removal = setTimeout(remove, KEPT_MS);
      kept.set(app, (next) => {
        clearTimeout(removal);
        kept.delete(app);
        options = next;
        panel.hide(false);
        chat.setContext(next.context ?? {});
        return chat;
      });
    },
  };
  return activate(chat);
}
