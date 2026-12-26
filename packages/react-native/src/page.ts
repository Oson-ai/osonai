import chatHtml from "./chat-html";
import { SDK } from "./sdk";

const LIMIT_MS = 4000;
const FAIR_MS = 2000;
const PAGE_START = '<!doctype html><html lang="en" data-osonai-chat><head><meta http-equiv="Content-Security-Policy"';

export interface Opening {
  ready(): void;
  close(): void;
}

const pages = new Map<string, string>();

const addressOf = (runtimeUrl: string) => `${runtimeUrl.replace(/\/+$/, "")}/chat.html?sdk=${SDK}`;

export const keptPage = (runtimeUrl: string): string | undefined => pages.get(addressOf(runtimeUrl));

async function download(address: string, signal: AbortSignal): Promise<string | undefined> {
  try {
    const response = await fetch(address, { signal });
    const html = response.ok ? await response.text() : "";
    return html.startsWith(PAGE_START) ? html : undefined;
  } catch {
    return undefined;
  }
}

// Why: on a slow network a good page can come just before the limit and have no time to start. It then stays for
// the next opening, so people with a slow network get the newest chat too.
export function openPage(runtimeUrl: string, opened: string | undefined, show: (html: string) => void): Opening {
  const address = addressOf(runtimeUrl);
  const request = new AbortController();
  let openedAt = opened === undefined ? undefined : Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const openCopy = () => {
    settle();
    show(chatHtml);
  };
  if (opened !== chatHtml)
    timer = setTimeout(() => {
      if (openedAt !== undefined && Date.now() - openedAt >= FAIR_MS) pages.set(address, chatHtml);
      openCopy();
    }, LIMIT_MS);
  if (opened === undefined)
    void download(address, request.signal).then((html) => {
      if (html) pages.set(address, html);
      if (!timer) return;
      if (!html || html === chatHtml) return openCopy();
      openedAt = Date.now();
      show(html);
    });
  return {
    ready: settle,
    close: () => {
      settle();
      request.abort();
    },
  };
}
