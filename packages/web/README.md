# @osonai/web

`mount()` puts the Osonai chat on a website.

The chat page comes from the Osonai server and shows in a frame on your page. The chat page runs the
agent loop and talks to the Osonai server. Your website gives only the tool functions. Each tool
function calls your own API with the signed-in user's own session. That session never goes into the
chat page. Only the tool results go there.

The chat screen also lists the user's earlier chats: they can open one and go on, rename it or delete it (`docs/mobile.md`, Chat screen).

A link in an answer opens in a new tab.

## Install

With a script tag:

```html
<script src="https://sdk.oson.ai/web.js"></script>
<script>
  const chat = Osonai.mount({ runtimeUrl: "https://sdk.oson.ai", appKey: "osk_pub_…", manifest, tools });
</script>
```

With npm:

```sh
npm install @osonai/web
```

```js
import { mount } from "@osonai/web";
```

## Two modes

**Floating chat button.** Give no `container`. A round chat button shows in the bottom right corner.
A tap opens the chat panel. On a screen less than 640 pixels wide, the panel fills the screen. The
chat page loads when the website is idle and starts on the first tap. The website's CSS cannot change the button.

```js
const chat = mount({ runtimeUrl, appKey, manifest, tools });
```

**In a box.** Give a `container`. The chat fills that element. Give the element a size.

```js
const chat = mount({ runtimeUrl, appKey, manifest, tools, container: document.getElementById("chat") });
```

## Tool functions

One function for each tool name of the manifest, for example:

```js
const tools = {
  search_products: (filters) => api.get("/products", filters),
  add_to_cart: ({ productId, quantity }) => api.post("/cart/items", { productId, quantity }),
};
```

The rules are the same as in React Native: see
[Tool functions](../react-native/README.md#tool-functions) in the React Native README.

## Options

The options have the same names and the same meaning as the props of `<OsonaiChat>`. See
[Props](../react-native/README.md#props) in the React Native README for each one.

| Option | Required | Web difference |
|---|---|---|
| `runtimeUrl` | yes | The chat page loads from `<runtimeUrl>/chat.html`. |
| `appKey` | yes | |
| `manifest` | yes | |
| `tools` | yes | |
| `container` | no | Web only. The element that the chat fills. Without it, the floating chat button shows. |
| `context` | no | Only the names that the manifest declares under `context` go to the Osonai server and the model. Send a change with `setContext()`. |
| `title`, `greeting`, `suggestions`, `placeholder`, `strings`, `theme` | no | `suggestions` show when none come from the user's state ([docs/mobile.md](../../docs/mobile.md#chat-screen-what-a-user-and-a-ui-smoke-test-see)). `strings` replaces the texts of the chat and the names of tools and values; all keys: [docs/mobile.md](../../docs/mobile.md#texts-of-the-chat). `strings.couldNotConnect` also shows when the chat page does not load; a click tries again. Without `theme.mode`, the chat is light or dark as the page is, and changes with it; `"system"` follows the computer. |
| `showClose` | no | Default: `true` with the floating chat button (the Close button closes the panel), `false` in a box. |
| `debug` | no | Also logs each message that the web script drops. |
| `userIdStore` | no | Default: the website's own `localStorage`, key `osonai.user_id`. `reset()` calls `save("")`: your store must then forget the id. |
| `views`, `design`, `imageOrigins` | no | |
| `go(path)` | no | Web only. Changes the page with the website's router. Return the router's promise when it gives one. Without `go`, the browser loads the page. |
| `onOpenChat` | no | Web `container` mode. Called when `open()` or `ask()` runs so the page can reveal a hidden drawer or tab holding `container`. |
| `onTurnEnd`, `onClose`, `onError`, `onOpen` | no | |

## The handle and module functions

`@osonai/web` (and `window.Osonai` in `web.js`) also exports `ask`, `open`, `close`, `setContext`, and `reset` at the
module level, so buttons anywhere on the site can call `ask("Compare Ceramic Teapot to similar products", { context })`
without threading the `chat` handle through components. Calls made before `mount()` wait in order and run as soon as
`mount()` finishes.

| Method | What it does |
|---|---|
| `ask(prompt, options?)` | Opens the floating chat panel (or calls `onOpenChat` in a box), shallow-merges `options.context` into the current context, stops any running turn or waiting confirmation card, starts a fresh conversation when `options.newChat` is `true` (otherwise continuing the active one), and sends `prompt` immediately. An empty `prompt` behaves like `open(options)`. |
| `reset()` | For the next person. A running answer stops, nothing of the old conversation stays on the page, and the saved user id goes, so the next chat gets a new one. The screen data goes too: call `setContext` after `reset()`, not before. Call it at each sign-out, after the website itself has signed the person out, also at one with a full page load, or the next person on this browser sees the conversation and the earlier chats. The New chat button in the chat starts a new conversation for the same person. |
| `setContext(context)` | Tells the chat what is on screen now (replaces the whole context). |
| `open(options?)`, `close()` | Opens or closes the floating chat panel (or calls `onOpenChat` in a box). `open(options?)` accepts `{ context?, newChat? }`. |
| `go(path)` | Opens a page of the website. It refuses an address of another website. A line at the top of the website moves until the page is open; then the promise ends, and on a screen less than 640 pixels wide the chat panel closes. Use it in each tool that opens a page. |
| `destroy()` | Removes the chat, the button and the message listener. With the floating chat button, a `mount()` for the same `appKey` within 2 seconds takes the chat back with its conversation, so a page change that creates your component again does not lose it. |

## Use in a framework

Call `mount()` when the component shows. Call `destroy()` when the component goes away. These
examples show the floating chat button. For a box, also give `container`. `manifest` and `tools`
are the same as in the sections above. These examples are not tested.

`mount()` uses the browser only when you call it, not when you import it. All of these examples
call it in the browser only, so they also work with server-side rendering.

React (with Next.js, put `"use client"` at the top of the file):

```jsx
import { useEffect } from "react";
import { mount } from "@osonai/web";

export function OsonaiChat() {
  useEffect(() => {
    const chat = mount({ runtimeUrl, appKey, manifest, tools });
    return () => chat.destroy();
  }, []);
  return null;
}
```

Vue:

```vue
<script setup>
import { onMounted, onBeforeUnmount } from "vue";
import { mount } from "@osonai/web";

let chat;
onMounted(() => (chat = mount({ runtimeUrl, appKey, manifest, tools })));
onBeforeUnmount(() => chat?.destroy());
</script>
```

Svelte:

```svelte
<script>
  import { onMount } from "svelte";
  import { mount } from "@osonai/web";

  onMount(() => {
    const chat = mount({ runtimeUrl, appKey, manifest, tools });
    return () => chat.destroy();
  });
</script>
```

Angular (`afterNextRender` runs in the browser only):

```ts
import { Component, OnDestroy, afterNextRender } from "@angular/core";
import { mount, type OsonaiWebChat } from "@osonai/web";

@Component({ selector: "osonai-chat", template: "" })
export class OsonaiChatComponent implements OnDestroy {
  private chat?: OsonaiWebChat;
  constructor() {
    afterNextRender(() => (this.chat = mount({ runtimeUrl, appKey, manifest, tools })));
  }
  ngOnDestroy() {
    this.chat?.destroy();
  }
}
```

Solid:

```jsx
import { onMount, onCleanup } from "solid-js";
import { mount } from "@osonai/web";

export function OsonaiChat() {
  let chat;
  onMount(() => (chat = mount({ runtimeUrl, appKey, manifest, tools })));
  onCleanup(() => chat?.destroy());
  return null;
}
```

## Security

- Only the chat frame can ask the website to run a tool. The web script accepts a message only from
  the chat frame's window, from the origin of `runtimeUrl`, and with the frame's secret key.
- A view (HTML that the model writes) and another frame on your page cannot run a tool or send a
  message into the chat.
- The app key is in your web page, so it is not a secret.

## Known limits

- Tested with Chromium only (the web smoke test of the Osonai SDK repository). Not tested: Safari,
  Firefox, phone browsers.
- The chat page reads the options once, when it loads. A later change of the options has no effect,
  except `setContext()` and the tool function bodies.
