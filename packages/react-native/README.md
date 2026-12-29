# @osonai/react-native

`<OsonaiHost>` and `<OsonaiChat>` put the Osonai chat in a React Native host app (a customer company's app that has the
Osonai SDK inside).

The chat screen, the agent loop and the connection to the Osonai server run in one HTML page
inside `react-native-webview`. Your app gives only the tool functions. Each tool function calls
your own API client with your own signed-in user token. The token never goes into the chat page.
Only the tool results go there.

The package has a copy of the page. The copy opens the newest page of the Osonai server, so your users get a fix of
the chat without a new version of your app. The newest page opens only when it comes within 4 seconds and has our
signature (`docs/mobile.md`, Where the page comes from).

The bridge between the host app and the page is in `docs/mobile.md` of the Osonai SDK repository.

The chat screen also lists the user's earlier chats: they can open one and go on, rename it or delete it (`docs/mobile.md`, Chat screen).

A link in an answer opens in the browser of the phone.

## Install in your app

1. Install the package and `react-native-webview`:

   ```sh
   npm install @osonai/react-native react-native-webview
   ```

2. iOS: install the pods. Node must be on `PATH`, because the Podfile runs `node`.

   ```sh
   cd ios && pod install
   ```

   If Xcode cannot find Node in the "Bundle React Native code and images" build phase, write
   `export NODE_BINARY=/absolute/path/to/node` in `ios/.xcode.env.local`.

3. Network. `runtimeUrl` must be `https`. With plain `http`, anybody in the same network can read and change
   what the chat and the Osonai server send to each other.
   An `https` Osonai server needs no change in your app. A plain `http` Osonai server (only for a test) needs:
   - iOS, `Info.plist`: `NSAppTransportSecurity` with `NSAllowsArbitraryLoads` and
     `NSAllowsArbitraryLoadsInWebContent` set to true.
   - Android, the main `AndroidManifest.xml`: `android:usesCleartextTraffic="true"` on `<application>`.

4. Build your app as usual. The package has no native code of its own. `react-native-webview` is
   autolinked.

These are the steps that Bozor, our test app (`examples/shop/rn`), uses (React Native 0.88.0, new
architecture, `react-native-webview` 14.0.1).

## Usage

Mount `<OsonaiHost>` once near the root of `App.tsx`. It renders nothing until `open()` or `ask()` is called from any
screen, presents a full-screen modal with a `Close` button automatically, dismisses itself before `onOpen(kind, id)`
navigates to a native screen, and resumes the current app run's active conversation when reopened:

```tsx
import { OsonaiHost, ask, open } from '@osonai/react-native';
import manifest from './harness/manifest.json';
import { api } from './api'; // your own API client, with your user's token

export function AppChat({ refreshCart, openProduct }: { refreshCart(): void; openProduct(id: string): void }) {
  return (
    <OsonaiHost
      runtimeUrl="https://osonai.example.com"
      appKey="osk_pub_…"
      manifest={manifest}
      tools={{
        search_products: async (filters) => api.searchProducts(filters),
        add_to_cart: async ({ productId, quantity }) => api.addToCart(productId, quantity),
        view_cart: async () => api.getCart(),
      }}
      context={{ current_screen: 'home' }}
      title="Bozor assistant"
      greeting="Hi! I can search products, manage your cart and check orders."
      suggestions={['Find red sneakers', 'What is in my cart?']}
      onTurnEnd={() => refreshCart()}
      onOpen={(kind, id) => {
        if (kind === 'product') openProduct(id);
      }}
      onError={(message) => console.warn(message)}
    />
  );
}

// Anywhere in the app:
// open();
// ask('Compare Ceramic Teapot to similar products', {
//   context: { current_screen: 'product', current_product_id: 'p_106', current_product_name: 'Ceramic Teapot' },
// });
```

If you prefer to render `<OsonaiChat>` inside your own navigator route instead of the built-in modal, mount
`<OsonaiChat>` on that screen and pass `onOpenChat={() => navigation.navigate('Assistant')}`: `open()` and `ask()`
will navigate to your screen and run the prompt when `<OsonaiChat>` mounts. `<OsonaiChat>` fills its parent (`flex: 1`)
and keeps the chat input above the keyboard.

### Tool functions

- One function for each tool name of the manifest. The function gets the arguments after the chat
  page has validated, resolved and bound them. The argument names are the names of your app
  function, for example `productId`, not the model names.
- The function returns any JSON value, or a promise of one. The chat page keeps only the
  `output_fields` of the manifest.
- When the function throws, the model gets the first line of the error message (`ok: false`). Write the message for
  the model, for example "No product is open on screen. Ask the user which product."
- A tool of the manifest with no function gets `ok: false`.
- Each call gets exactly one answer. The chat page stops waiting after 30 seconds: the model
  hears that no answer came and that a change may have happened.

## Props

| Prop | Type | Default | What it does |
|---|---|---|---|
| `runtimeUrl` | string | required | Address of the Osonai server. It must be `https`. |
| `appKey` | string | required | The app's publishable key, sent as `Authorization: Bearer`. |
| `manifest` | object | required | The host app's `harness/manifest.json`. |
| `tools` | `Record<string, (args) => unknown>` | required | The host app functions, by tool name. |
| `context` | object | `{}` | What is on screen now, for example `{ current_screen: 'product', current_product_id: 'p_106' }`. Only the names that the manifest declares under `context` go to the Osonai server and the model; a tool can still use the others through `bound`. A change (by value) goes to the chat at once. |
| `title` | string | `"Assistant"` | Header text. |
| `greeting` | string | none | First assistant message. |
| `suggestions` | string[] | none | Chips under the greeting when none come from the user's state (`docs/mobile.md`, Chat screen). |
| `placeholder` | string | `"Type a message"` | Text of the empty input. |
| `strings` | `Record<string, string>` | none | Replaces the texts of the chat and the names of tools and values, for example `{ notNow: 'Hozir emas', 'label.add_to_cart': "Savatga qo'shish" }`. All keys: [docs/mobile.md](../../docs/mobile.md#texts-of-the-chat). |
| `theme` | `{ primary?: string; mode?: 'light' \| 'dark' \| 'system' }` | `system` | Accent color and color mode. |
| `showClose` | boolean | false | Shows a `Close` button in the header. |
| `debug` | boolean | false | The chat page sends its trace lines to `console.log`, and the WebView can be inspected (Safari, Chrome). |
| `userIdStore` | `{ load(): Promise<string \| null \| undefined>; save(id): Promise<void> }` | none (the WebView's `localStorage`) | Keeps the user id the Osonai server issued to this install ([docs/mobile.md](../../docs/mobile.md#user-identity)). For example with AsyncStorage: `{ load: () => AsyncStorage.getItem('osonai.user_id'), save: (id) => AsyncStorage.setItem('osonai.user_id', id) }`. |
| `onTurnEnd` | `({ text, tools }) => void` | none | A turn ended. `tools` are the names of the tools that ran without error. Refresh your screens here. |
| `onClose` | `() => void` | none | The user tapped `Close`. |
| `onOpen` | `(kind: string, id: string) => void` | none | The user tapped a chat card whose manifest view has `open`, for example `('product', 'p_101')`. `<OsonaiHost>` dismisses its built-in modal before calling `onOpen`. |
| `onOpenChat` | `() => void` | none | Overrides `<OsonaiHost>`'s built-in modal: called when `open()` or `ask()` runs so your app can open its own chat route. |
| `onError` | `(message) => void` | none | The chat could not connect, or a question failed. `message` ends with the reason. |

Module-level functions exported by `@osonai/react-native` (and `OsonaiChatHandle` on `ref`, which provides `ask` and `reset`):

| Function | What it does |
|---|---|
| `ask(prompt, options?)` | Opens the chat, shallow-merges `options.context` into the current context, stops any running turn or waiting confirmation card, starts a fresh session when `options.newChat` is `true` (otherwise continuing or resuming the current app run's active session), and sends `prompt` immediately. |
| `open(options?)` | Opens the chat with optional `{ context?, newChat? }` without sending a message. |
| `close()` | Dismisses `<OsonaiHost>`'s built-in modal. |
| `setContext(context)` | Replaces the current screen context. |
| `reset()` | Clears the remembered session id and starts a new conversation. |

Calls to `ask`, `open`, `close`, `setContext`, and `reset` made before `<OsonaiHost>` or `<OsonaiChat>` mounts wait in
order and run once the chat page starts.

## Known limits

- The chat page reads the config once, when it loads. A later change of `runtimeUrl`, `appKey`,
  `manifest`, the tool names or the texts has no effect. Give `<OsonaiChat>` a new `key` to load it
  again. A change of `context` or of a tool function body has an effect at once.
- A newer page on the Osonai server shows the next time the chat opens, at most 10 minutes later.
- Closing the chat keeps the active `sessionId` in memory for the current app run, so reopening with `open()` or
  `ask()` replays and continues the conversation until `reset()` or `newChat: true` (or a cold app restart).
- When the system stops the process of the chat page (iOS: the web content process, Android: the
  WebView render process), the host app does not crash. The chat loads again in a new WebView and starts
  a new conversation. A tool result that was on its way to the old page is lost.
- The app key is in the host app binary, so it is not a secret. A short-lived user session token for
  the Osonai server is design only.
- Tested: iOS simulator (iOS 26.5) and Android emulator (Android 15, API 35), Release builds, React
  Native 0.88.0, new architecture. Not tested: real devices, the old architecture, Expo, React
  Native versions before 0.88.
