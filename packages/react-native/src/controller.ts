export interface OsonaiOpenOptions {
  context?: Record<string, unknown>;
  newChat?: boolean;
}

export type OsonaiAskOptions = OsonaiOpenOptions;

export interface PendingCommand {
  type: "ask" | "reset";
  text?: string;
  context?: Record<string, unknown>;
  newChat?: boolean;
}

export interface ChatSink {
  deliver(cmd: PendingCommand): void;
  setContext(next: Record<string, unknown>): void;
}

export interface HostBinding {
  open(): void;
  close(): void;
}

let sessionId = "";
let context: Record<string, unknown> = {};
let hasContext = false;
let sink: ChatSink | undefined;
let host: HostBinding | undefined;
let pendingOpen = false;
let pendingClose = false;
const pendingCommands: PendingCommand[] = [];

export const getSessionId = (): string => sessionId;

export const setSessionId = (id: string): void => {
  sessionId = id;
};

export const getControllerContext = (fallback?: Record<string, unknown>): Record<string, unknown> =>
  hasContext ? { ...(fallback ?? {}), ...context } : { ...(fallback ?? {}) };

export function seedBaseContext(base?: Record<string, unknown>): void {
  if (!base) return;
  context = hasContext ? { ...base, ...context } : { ...base };
  hasContext = true;
}

export function replaceBaseContext(next?: Record<string, unknown>): Record<string, unknown> {
  context = { ...(next ?? {}) };
  hasContext = true;
  return context;
}

export function mergeControllerContext(extra?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return undefined;
  context = { ...context, ...extra };
  hasContext = true;
  return extra;
}

export function attachHost(binding: HostBinding): () => void {
  host = binding;
  if (pendingClose) {
    pendingClose = false;
    pendingOpen = false;
    binding.close();
  } else if (pendingOpen) {
    pendingOpen = false;
    binding.open();
  }
  return () => {
    if (host === binding) host = undefined;
  };
}

export function attachSink(next: ChatSink): () => void {
  sink = next;
  return () => {
    if (sink === next) sink = undefined;
  };
}

export function takePendingCommands(): PendingCommand[] {
  return pendingCommands.splice(0);
}

export function peekHasAskPrompt(): boolean {
  return pendingCommands.some((c) => c.type === "ask" && !!c.text);
}

function pushCommand(cmd: PendingCommand): void {
  if (cmd.type === "reset" || cmd.newChat || cmd.text) pendingCommands.length = 0;
  pendingCommands.push(cmd);
}

export function requestOpen(): void {
  pendingClose = false;
  if (host) host.open();
  else pendingOpen = true;
}

export function open(options?: OsonaiOpenOptions): void {
  runAsk("", options);
}

export function ask(prompt: string, options?: OsonaiAskOptions): void {
  runAsk(prompt, options);
}

function runAsk(prompt: string, options?: OsonaiOpenOptions): void {
  const added = mergeControllerContext(options?.context);
  const text = typeof prompt === "string" ? prompt.trim() : "";
  const fresh = options?.newChat === true;
  if (fresh) sessionId = "";
  requestOpen();
  if (sink) {
    if (text || fresh) {
      sink.deliver({
        type: "ask",
        ...(text ? { text } : {}),
        ...(added ? { context: added } : {}),
        ...(fresh ? { newChat: true } : {}),
      });
    } else if (added) {
      sink.setContext(context);
    }
  } else if (fresh && !text) {
    pendingCommands.length = 0;
  } else if (text || fresh) {
    pushCommand({
      type: "ask",
      ...(text ? { text } : {}),
      ...(fresh ? { newChat: true } : {}),
    });
  }
}

export function close(): void {
  pendingOpen = false;
  if (host) host.close();
  else pendingClose = true;
}

export function setContext(next: Record<string, unknown>): void {
  const updated = replaceBaseContext(next);
  sink?.setContext(updated);
}

export function reset(): void {
  sessionId = "";
  pendingCommands.length = 0;
  if (sink) sink.deliver({ type: "reset" });
}
