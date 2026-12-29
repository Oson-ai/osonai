import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { KeyboardAvoidingView, Linking, Platform, useColorScheme } from "react-native";
import { WebView } from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";
import chatHtml from "./chat-html";
import {
  attachSink,
  getControllerContext,
  getSessionId,
  mergeControllerContext,
  peekHasAskPrompt,
  replaceBaseContext,
  requestOpen,
  seedBaseContext,
  setSessionId,
  takePendingCommands,
  type OsonaiAskOptions,
  type PendingCommand,
} from "./controller";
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
  design?: object;
  /** Origins those views may load pictures from, for example ["https://cdn.example.com"]. Nothing else loads. */
  imageOrigins?: string[];
  onTurnEnd?: (turn: { text: string; tools: string[] }) => void;
  onClose?: () => void;
  onError?: (message: string) => void;
  /** A tap on a chat card: open the host app's screen of that kind for that item, for example ("product", "p_101"). The manifest view names the kind. */
  onOpen?: (kind: string, id: string) => void;
  onOpenChat?: () => void;
}

export interface OsonaiChatHandle {
  ask(prompt: string, options?: OsonaiAskOptions): void;
  /** Starts a new conversation. */
  reset(): void;
}

export const CHAT_BACKGROUND = { light: "#ffffff", dark: "#121315" };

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

function native(name: string, data?: { url?: unknown }): Promise<void> {
  const url = String(data?.url);
  if (name !== "open_link" || !/^https?:\/\//.test(url)) throw new Error("not supported");
  return Linking.openURL(url);
}

export const OsonaiChat = forwardRef<OsonaiChatHandle, OsonaiChatProps>(function OsonaiChat(props, ref) {
  const web = useRef<WebView<object>>(null);
  const ready = useRef(false);
  const queue = useRef<PendingCommand[]>([]);
  const latest = useRef(props);
  latest.current = props;
  const [load, setLoad] = useState(0);
  const generation = useRef(0);
  const bridgeKey = useRef("");
  if (!bridgeKey.current) bridgeKey.current = newBridgeKey();

  const post = (msg: object) => {
    if (!ready.current) return;
    const str = JSON.stringify({ v: 1, ...msg });
    web.current?.injectJavaScript(`window.__osonai.receive(${JSON.stringify(str)});true;`);
  };
  const enqueue = (cmd: PendingCommand) => {
    if (cmd.type === "reset" || cmd.newChat || cmd.text) queue.current.length = 0;
    if (cmd.newChat && !cmd.text && !ready.current) return;
    queue.current.push(cmd);
  };
  const deliver = (cmd: PendingCommand) => (ready.current ? post(cmd) : enqueue(cmd));
  const restart = () => {
    ready.current = false;
    generation.current++;
    bridgeKey.current = newBridgeKey();
    setLoad((n) => n + 1);
  };

  useEffect(() => {
    for (const cmd of takePendingCommands()) enqueue(cmd);
    return attachSink({
      deliver,
      setContext: (next) => post({ type: "context", context: next }),
    });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      ask: (prompt, options) => {
        const added = mergeControllerContext(options?.context);
        const text = typeof prompt === "string" ? prompt.trim() : "";
        const fresh = options?.newChat === true;
        if (fresh) setSessionId("");
        if (latest.current.onOpenChat) latest.current.onOpenChat();
        else requestOpen();
        if (text || fresh) {
          deliver({
            type: "ask",
            ...(text ? { text } : {}),
            ...(added && ready.current ? { context: added } : {}),
            ...(fresh ? { newChat: true } : {}),
          });
        } else if (added) {
          post({ type: "context", context: getControllerContext(latest.current.context) });
        }
      },
      reset: () => {
        setSessionId("");
        deliver({ type: "reset" });
      },
    }),
    [],
  );

  const contextKey = JSON.stringify(props.context ?? {});
  const prevContextKey = useRef<string | null>(null);
  useEffect(() => {
    const parsed = JSON.parse(contextKey) as Record<string, unknown>;
    if (prevContextKey.current === null) {
      prevContextKey.current = contextKey;
      seedBaseContext(parsed);
      return;
    }
    if (prevContextKey.current !== contextKey) {
      prevContextKey.current = contextKey;
      post({ type: "context", context: replaceBaseContext(parsed) });
    }
  }, [contextKey]);

  const answer = async (id: string, work: () => unknown) => {
    try {
      post({ type: "tool_result", id, ok: true, output: (await work()) ?? null });
    } catch (e) {
      post({ type: "tool_result", id, ok: false, error: errorText(e) });
    }
  };

  // Why: ready stays false until init is out, so queued commands wait and nothing reaches the page first.
  const start = async () => {
    const mine = generation.current;
    const userId = await loadUserId(latest.current.userIdStore);
    if (mine !== generation.current) return;
    for (const cmd of takePendingCommands()) enqueue(cmd);
    const p = latest.current;
    const activeSession = getSessionId();
    const hasPrompt = queue.current.some((q) => q.type === "ask" && !!q.text) || peekHasAskPrompt();
    ready.current = true;
    post({
      type: "init",
      config: {
        runtimeUrl: p.runtimeUrl,
        appKey: p.appKey,
        manifest: p.manifest,
        tools: Object.keys(p.tools),
        context: getControllerContext(p.context),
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
        ...(activeSession ? { sessionId: activeSession } : {}),
        ...(hasPrompt ? { skipSuggestions: true } : {}),
        views: p.views,
        design: p.design,
        imageOrigins: p.imageOrigins,
        bridgeKey: bridgeKey.current,
        sdk: SDK,
        abilities: ["open_link"],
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
        void start();
        break;
      case "user_id":
        if (typeof m.user_id === "string" && m.user_id && p.userIdStore) {
          const store = p.userIdStore;
          Promise.resolve().then(() => store.save(m.user_id)).catch(() => {});
        }
        break;
      case "session":
        if (typeof m.session_id === "string") setSessionId(m.session_id);
        break;
      case "tool_call":
        void answer(m.id, () => {
          const fn = latest.current.tools[m.name];
          if (!fn) throw new Error(`The app has no function for tool ${m.name}.`);
          return fn(m.args ?? {});
        });
        break;
      case "native":
        void answer(m.id, () => native(m.name, m.data));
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
  const backgroundColor = CHAT_BACKGROUND[mode === "dark" || (mode !== "light" && system === "dark") ? "dark" : "light"];

  // Why: the chat page keeps the user id in the localStorage of this origin. Another origin loses each person's chats.
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" enabled={Platform.OS === "android"}>
      <WebView<object>
        key={load}
        ref={web}
        style={{ backgroundColor }}
        contentInsetAdjustmentBehavior="never"
        source={{ html: chatHtml, baseUrl: "http://localhost" }}
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={({ url }) => /^(http:\/\/localhost\/?$|about:)/.test(url)}
        onMessage={onMessage}
        onContentProcessDidTerminate={restart}
        onRenderProcessGone={restart}
        webviewDebuggingEnabled={props.debug}
      />
    </KeyboardAvoidingView>
  );
});
