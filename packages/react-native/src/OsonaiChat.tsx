import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, useColorScheme } from "react-native";
import { WebView } from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";
import { keptPage, openPage, type Opening } from "./page";
import { SDK } from "./sdk";

/** One app function per tool. It gets the arguments the Harness bound (app names, for example productId). */
export type OsonaiTool = (args: Record<string, any>) => unknown;

export interface OsonaiTheme {
  primary?: string;
  mode?: "light" | "dark" | "system";
}

/**
 * Keeps the user id the Osonai server issued to this install (docs/mobile.md, "User identity"), for example
 * with AsyncStorage or expo-secure-store. The id works like a password: keep it out of logs.
 */
export interface OsonaiUserIdStore {
  load(): Promise<string | null | undefined>;
  save(id: string): Promise<void>;
}

export interface OsonaiChatProps {
  runtimeUrl: string;
  appKey: string;
  /** The app's harness/manifest.json. */
  manifest: object;
  tools: Record<string, OsonaiTool>;
  /** What is on screen now. A change is sent to the chat. */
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
  /** Where the user id is kept. Without it, the chat page keeps its own copy in the WebView's localStorage. */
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
  /** A tap on a chat card: open the host app's screen of that kind for that item, for example ("product", "p_101"). The manifest view names the kind. */
  onOpen?: (kind: string, id: string) => void;
}

export interface OsonaiChatHandle {
  /** Sends a user message, as if typed. */
  send(text: string): void;
  /** Starts a new conversation. */
  reset(): void;
}

const LOOKS = {
  light: { background: "#ffffff", indicator: "#646a73" },
  dark: { background: "#121315", indicator: "#8f959d" },
};

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * A random key for one WebView. The WebView's bridge (ReactNativeWebView) is in every frame of the page, also
 * a view's sandboxed iframe, whose script the model wrote. The page gets the key in init and sends it with
 * every message; a view can't read it. Math.random is the fallback where the engine has no crypto: the
 * view's script runs in the WebView, not in this engine, so it can't see or predict it.
 */
function newBridgeKey(): string {
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?(a: Uint8Array): Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The saved user id, or undefined. A failing or slow store must not stop the chat: the server then issues a new id. */
async function loadUserId(store: OsonaiUserIdStore | undefined): Promise<string | undefined> {
  if (!store) return undefined;
  try {
    const id = await Promise.race([store.load(), new Promise<undefined>((r) => setTimeout(() => r(undefined), 2000))]);
    return typeof id === "string" && id ? id : undefined;
  } catch {
    return undefined;
  }
}

export const OsonaiChat = forwardRef<OsonaiChatHandle, OsonaiChatProps>(function OsonaiChat(props, ref) {
  const web = useRef<WebView<object>>(null);
  const ready = useRef(false);
  const queue = useRef<object[]>([]);
  const latest = useRef(props);
  latest.current = props;
  const [load, setLoad] = useState(0);
  const [html, setHtml] = useState(() => keptPage(props.runtimeUrl));
  const opening = useRef<Opening | undefined>(undefined);
  const generation = useRef(0);
  const bridgeKey = useRef("");
  if (!bridgeKey.current) bridgeKey.current = newBridgeKey();

  const post = (msg: object) => {
    if (!ready.current) return;
    const str = JSON.stringify({ v: 1, ...msg });
    web.current?.injectJavaScript(`window.__osonai.receive(${JSON.stringify(str)});true;`);
  };
  const postOrQueue = (msg: object) => (ready.current ? post(msg) : void queue.current.push(msg));
  const restart = () => {
    ready.current = false;
    generation.current++;
    bridgeKey.current = newBridgeKey();
    setLoad((n) => n + 1);
  };

  useEffect(() => {
    if (ready.current) return;
    const page = openPage(props.runtimeUrl, html, (next) => {
      setHtml(next);
      restart();
    });
    opening.current = page;
    return page.close;
  }, []);

  useImperativeHandle(ref, () => ({ send: (text) => postOrQueue({ type: "send", text }), reset: () => postOrQueue({ type: "reset" }) }), []);

  const contextKey = JSON.stringify(props.context ?? {});
  useEffect(() => post({ type: "context", context: JSON.parse(contextKey) }), [contextKey]);

  const runTool = async (id: string, name: string, args: Record<string, any>) => {
    const fn = latest.current.tools[name];
    try {
      if (!fn) throw new Error(`The app has no function for tool ${name}.`);
      post({ type: "tool_result", id, ok: true, output: (await fn(args ?? {})) ?? null });
    } catch (e) {
      post({ type: "tool_result", id, ok: false, error: errorText(e) });
    }
  };

  // Why: ready stays false until init is out, so send and reset wait in the queue and nothing reaches the page first.
  const start = async () => {
    const mine = generation.current;
    const userId = await loadUserId(latest.current.userIdStore);
    if (mine !== generation.current) return;
    const p = latest.current;
    ready.current = true;
    post({
      type: "init",
      config: {
        runtimeUrl: p.runtimeUrl,
        appKey: p.appKey,
        manifest: p.manifest,
        tools: Object.keys(p.tools),
        context: p.context ?? {},
        title: p.title,
        greeting: p.greeting,
        suggestions: p.suggestions,
        placeholder: p.placeholder,
        strings: p.strings,
        theme: p.theme,
        showClose: p.showClose,
        debug: p.debug,
        userId,
        ...(p.userIdStore ? {} : { keepUserId: true }),
        views: p.views,
        design: p.design,
        imageOrigins: p.imageOrigins,
        bridgeKey: bridgeKey.current,
        sdk: SDK,
      },
    });
    for (const q of queue.current.splice(0)) post(q);
  };

  const onMessage = (e: WebViewMessageEvent) => {
    if (load !== generation.current) return;
    let m: any;
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (!m || (m.type !== "ready" && m.key !== bridgeKey.current)) {
      if (latest.current.debug) console.log(`[osonai warn] a ${m?.type} message without the bridge key is dropped`);
      return;
    }
    const p = latest.current;
    switch (m.type) {
      case "ready":
        opening.current?.ready();
        void start();
        break;
      case "user_id":
        if (typeof m.user_id === "string" && m.user_id && p.userIdStore) {
          const store = p.userIdStore;
          Promise.resolve().then(() => store.save(m.user_id)).catch(() => {});
        }
        break;
      case "tool_call":
        void runTool(m.id, m.name, m.args);
        break;
      case "turn_end":
        p.onTurnEnd?.({ text: m.text ?? "", tools: m.tools ?? [] });
        break;
      case "close":
        p.onClose?.();
        break;
      case "error":
        p.onError?.(m.message);
        break;
      case "open":
        p.onOpen?.(String(m.kind), String(m.id));
        break;
      case "log":
        console.log(`[osonai ${m.level}] ${m.message}`);
        break;
    }
  };

  const mode = props.theme?.mode;
  const system = useColorScheme();
  const look = LOOKS[mode === "dark" || (mode !== "light" && system === "dark") ? "dark" : "light"];

  // Why: the chat page keeps the user id in the localStorage of this origin. Another origin loses each person's chats.
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" enabled={Platform.OS === "android"}>
      {html === undefined ? (
        <ActivityIndicator style={{ flex: 1, backgroundColor: look.background }} color={look.indicator} />
      ) : (
        <WebView<object>
          key={load}
          ref={web}
          style={{ backgroundColor: look.background }}
          source={{ html, baseUrl: "http://localhost" }}
          originWhitelist={["*"]}
          onMessage={onMessage}
          onContentProcessDidTerminate={restart}
          onRenderProcessGone={restart}
          webviewDebuggingEnabled={props.debug}
        />
      )}
    </KeyboardAvoidingView>
  );
});
