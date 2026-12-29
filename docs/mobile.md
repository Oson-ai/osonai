# Osonai on mobile: one chat bundle, three thin hosts

How the chat gets into a React Native, iOS or Android app, and the bridge between the native app and the chat
page. This is the contract every mobile part is built against. Install steps for app developers are in
[getting-started.md](getting-started.md) and each package's README. How we test all of this on simulators is in
[examples/shop/TESTING.md](../examples/shop/TESTING.md).

## The decision

The Harness (`@osonai/client`) already runs anywhere JavaScript runs and has no Node API. So the agent loop,
the chat screen and the transport ship **once**, as one self-contained HTML file. Each platform hosts that
file in a WebView inside the host app (a customer company's app that has the Osonai SDK inside) and contributes
only what must be native: **the host app's own tool functions**, called with the host app's own signed-in user
token.

```
 ┌───────────── host app (React Native / iOS / Android) ─────────────┐
 │  app code + API client + user token        Osonai host package     │
 │        ▲                                   (tool registry, bridge) │
 │        │ tool fn(args) → result                     ▲   │          │
 │        │                                   tool_call│   │tool_result
 │  ┌─────┴────────────── WebView: osonai-chat.html ───┴───▼───────┐  │
 │  │ chat screen · Harness (validate → resolve → bind → confirm   │  │
 │  │ → execute via bridge → allowlist) · HttpTransport            │  │
 │  └──────────────────────────────┬───────────────────────────────┘  │
 └─────────────────────────────────┼──────────────────────────────────┘
                                   │ HTTP, sessions + OpenAI chat completions, Authorization: Bearer <publishable key>
                       Osonai server (@osonai/runtime, serveRuntime)
                                   │
                              model provider
```

- The user token never enters the WebView. Only tool *results* do, and the Harness allowlists them.
- The host app's own backend server never sees Osonai; the host app calls it the way its buttons do.
- The Osonai server never calls the phone. Plain HTTP is enough.

## Packages

| Path | Name | What it is |
|---|---|---|
| `packages/embed` | `@osonai/embed` | the chat bundle source; `npm run build -w @osonai/embed` writes `dist/osonai-chat.html` (one file, all JavaScript and CSS inline) and copies it to the three host packages below |
| `packages/react-native` | `@osonai/react-native` | `<OsonaiChat>` on `react-native-webview`; compiled to `dist/` (JavaScript + `.d.ts`); `npm pack` gives the installable tarball |
| `packages/ios` | Swift package `OsonaiSDK` | `Osonai` (tool registry, config) + `OsonaiChatView` (SwiftUI) / `OsonaiChatViewController` (UIKit) on `WKWebView`; iOS 15+ |
| `packages/android` | `ai.osonai:osonai-android` | `Osonai` + `OsonaiChatView` on `android.webkit.WebView`; Kotlin; minSdk 24; an Android library archive (AAR), also published to Maven Local |

The generated copies of `osonai-chat.html` inside the host packages are committed, so a consumer needs no Node.

### Where the page comes from

A website loads the page from the Osonai server (`<runtimeUrl>/chat.html`). Each phone package opens the copy inside it,
and the copy opens the newest page of the Osonai server (`packages/embed/src/newest.ts`). So a fix of the chat reaches
people without a new version of the host app.

| The page of the Osonai server | What the phone opens |
|---|---|
| comes within 4 seconds and has our signature | this page; the phone keeps it |
| does not come: no network, an error | the page that the phone kept, else the copy, at once |
| comes too slowly | the same, after 4 seconds; the newest page opens the next time |
| has no signature, or a wrong one | the page that the phone kept, else the copy, at once |
| has our signature, but fails at its start | the copy, at once; the host gets a `log` |

- The messages of the host wait and then run in order. After 0.3 seconds of waiting, the logo shows under the header of the
  chat, with the title and the Close button (`showClose`).
- The newest page takes the place of the copy in the same document. So the address, the `localStorage` with the user id
  and the bridge stay, and the host gets no second `ready`. The policy of the copy stays too: a newer page can only make it
  stricter.
- The phone keeps the last good page in its `localStorage` (`osonai.page`) and checks the signature again before each use.
  For 10 minutes this page opens without a request. Another address of the Osonai server (`runtimeUrl`) or another copy
  in the package does not use it.
- The build signs `dist/osonai-chat.html` with the private key `OSONAI_PAGE_KEY` (ECDSA P-256 with SHA-256). The signature
  is the last line of the page and covers every byte in front of it. The public key is `PAGE_KEY` in `newest.ts`, so each
  copy has it. The Osonai server never has the private key ([operations.md](operations.md#the-key-of-the-chat-page)).
- An Osonai server that you run yourself has a page without a signature. Phones open the copy inside the package then.
- Each page has a mark, the first 8 characters of its hash: `data-osonai-chat` in the page, `client.page` when it opens a
  session ([protocol.md](protocol.md)). `git log -S '<mark>' -- packages/ios/Sources/OsonaiSDK/Resources` finds its commit.
- The policy of the page stands before everything else in it. It allows only script that is written in the page, so a
  script file that a proxy adds does not run. The views are frames that inherit this policy.

## Host ↔ chat bundle bridge (protocol version 1)

Every message is one JSON **string**. Every message has `"v": 1` and `"type"`.

Page → host, through the first channel that exists:

| Platform | Channel |
|---|---|
| React Native | `window.ReactNativeWebView.postMessage(str)` |
| iOS | `window.webkit.messageHandlers.osonai.postMessage(str)` |
| Android | `window.OsonaiAndroid.postMessage(str)` (`@JavascriptInterface`) |
| browser test | `window.parent.postMessage(str, "*")` when `window.parent !== window`, else `window.__osonaiTestHost(str)` |

Host → page: the host evaluates `window.__osonai.receive(<str>)`, where `<str>` is the message as a JavaScript
string literal (`JSON.stringify(JSON.stringify(msg))`). The page queues nothing before `ready`: the host waits
for `ready`, then sends `init`. Every host keeps `ask` and `reset` calls made before `ready` in a queue and sends
them, in order, right after `init` (`context` does not wait: `init` carries the latest one, including any inline
`context` merged by `ask` or `open`). On `ask` or `reset`, the page stops any running turn and cancels any waiting
confirmation card before running the new request. The web script reloads the chat page on `reset`, so a running turn
stops at once and nothing of the old conversation stays.

**The bridge key.** Each host makes one random key per web view (16 random bytes as hex) and sends it in `init`
as `config.bridgeKey`. From then on, every page → host message carries it as `key`, and the host drops any message
other than `ready` without the right key. Why: the bridge object is in every frame of the page (Android's
`addJavascriptInterface` and React Native's bridge inject it into all frames; iOS's message handler is reachable
from frames too), and with `views` the page runs scripts the model wrote, in sandboxed iframes. Such a script could
post a `tool_call` straight to the host and skip validation and the confirmation card. It can't read the page's
memory, so it can't know the key. A second `ready` (a view can post one) gets the same `init` again, which the page
ignores; the key never changes for the life of the web view. iOS also drops every message whose
`frameInfo.isMainFrame` is false.

| Direction | type | Fields | Meaning |
|---|---|---|---|
| page → host | `ready` | | the bundle is loaded; send `init` |
| host → page | `init` | `config` (below) | start; the page connects to the Osonai server |
| page → host | `tool_call` | `id`, `name`, `args` | run the host app's function for tool `name`; `args` are already validated, resolved and bound by the Harness (host app function argument names, for example `productId`) |
| page → host | `native` | `id`, `name`, `data` | use an ability of the phone. The page sends only a name that the host lists in `abilities`. `open_link` with `data.url`, an `http` or `https` address, opens the browser of the phone |
| host → page | `tool_result` | `id`, `ok`, `output` or `error` | the answer to a `tool_call` or a `native`. `error` is a plain message; the model reads it after a `tool_call`. A `native` that the host does not know gets `not supported` |
| host → page | `context` | `context` | what is on screen now (replaces the old context); only the names that the manifest declares under `context` go to the Osonai server and the model |
| host → page | `theme` | `mode` | the website switched between light and dark (only the web script sends it) |
| host → page | `ask` | `text?`, `context?`, `newChat?` | shallow-merge `context` if given, stop any running turn and cancel any waiting confirmation card, start a fresh session when `newChat` is `true`, and send `text` as a user message when non-empty |
| host → page | `reset` | | stop any running turn and start a new conversation |
| page → host | `session` | `session_id` | the active session id changed (or `""` when cleared); phone hosts keep it in memory for the current app run and pass it back as `config.sessionId` on the next `init` so closing and reopening resumes the conversation |
| page → host | `turn_end` | `text`, `tools` (names of tools run in the turn) | a turn finished; the host can refresh its screens. With `views`, `text` is the reply without its views, and a button in a view that ran a tool also sends one, with `text` `""`. So does a tool that ended only after Stop, a question that failed after a change, and an Undo (`tools` then holds the undo tool) |
| page → host | `confirm` | | the chat asks the user to confirm a tool; the web script opens a closed chat panel |
| page → host | `close` | | the user tapped the close button |
| page → host | `open` | `kind`, `id` | the user tapped a chat card whose manifest view has `open`, for example `kind` `product`, `id` `p_101`; the host app may open its own screen for it. Each host calls `onOpen(kind, id)` |
| page → host | `user_id` | `user_id` | the server issued this user id (a first launch, or it replaced an unknown id): save it and pass it as `config.userId` from now on. Sent only when it changed |
| page → host | `log` | `level`, `message` | for the host's debug log |
| page → host | `error` | `message` | the chat could not start or connect, or a question failed; `message` ends with the reason, for example `llm_error` |

`config`:

```json
{
  "runtimeUrl": "https://sdk.oson.ai",
  "appKey": "<publishable key, osk_pub_…>",
  "manifest": { "...": "the app's harness/manifest.json" },
  "tools": ["search_products", "add_to_cart"],
  "context": { "current_screen": "home" },
  "title": "Bozor assistant",
  "greeting": "Hi! I can search products, manage your cart and check orders.",
  "suggestions": ["Find red sneakers", "What is in my cart?"],
  "placeholder": "Type a message",
  "theme": { "primary": "#0F766E", "mode": "system" },
  "showClose": true,
  "views": true,
  "design": { "colors": { "primary": "#007AFF", "background": "#FFFFFF", "text": "#11181C" }, "dark": { "primary": "#0A84FF" }, "style": "clean iOS look, rounded cards" },
  "imageOrigins": ["https://cdn.bozor.uz"],
  "bridgeKey": "<16 random bytes as hex, made by the host>",
  "sdk": "react-native/0.4.0/android",
  "abilities": ["open_link"]
}
```

`views` (optional, default false): the model may answer with views, HTML it writes, that the chat shows and the
user can tap ([Views](#views-the-model-writes)). Every host passes it through (`views` in React Native,
`OsonaiConfig.views` in iOS and Android). `design` (optional): the app's `harness/design.json`, the colors, font and
style of the chat and of those views ([harness.md](harness.md#design)). React Native: the `design` prop; iOS:
`OsonaiConfig.design`, JSON bytes; Android: `OsonaiConfig.designJson`, its text. Its colors win over `theme.primary`.
Without it, the chat and the views take `theme.primary`. `imageOrigins` (optional): the
origins views may load pictures from, usually the app's image server or CDN, as exact `https://host[:port]`
origins (paths are cut off; anything that is not an http or https origin is dropped). A picture's address can carry
data, so list only servers the app owns, never a host that serves addresses users can choose. Without it, views
show no pictures from addresses. Every host passes it through (`imageOrigins` in React Native, iOS and Android).
Use https in production: iOS (ATS) and Android (cleartext rules) block plain http unless the app allows it. `bridgeKey`: see
[the bridge key](#host--chat-bundle-bridge-protocol-version-1); the three host packages make it themselves.

`userId` (optional): the id from the last `user_id` message; leave it out on an install's first launch. Never make
one up: the server issues ids and replaces any it did not issue. The hosts keep it themselves (iOS: Keychain,
Android: SharedPreferences, React Native: the `userIdStore` prop, else the page's own `localStorage` copy).
See [User identity](#user-identity).

`keepUserId` (optional): `true` only from a host that keeps no user id (React Native without `userIdStore`). Then
the page keeps its own copy and uses it when `userId` is missing. From any other host a missing `userId` means a new
user: the page does not use an old copy, so the chat list never shows the previous person's chats.

`sessionId` (optional): the last `session_id` from a `session` message during the current app run on a phone host.
When present (alongside `userId`), the page reopens and replays that conversation instead of starting an empty chat,
falling back silently to a new conversation if the session no longer exists on the server. Calling `reset()` or
passing `newChat: true` to `ask` or `open` clears the host's remembered `sessionId`. `skipSuggestions` (optional):
`true` when the host already has a non-empty `ask` prompt queued right behind `init`, so the page skips the opening
suggestions request.

**Built-in mobile presentation.** Each phone package opens a full-screen chat screen by default when `open` or `ask`
is called (`<OsonaiHost>` on React Native, the foreground window scene's top view controller on iOS, and an internal
`OsonaiChatActivity` on Android), enables `showClose` automatically, and dismisses that screen on `Close` (`close()`)
and before calling `onOpen(kind, id)`. A host app that mounts `<OsonaiChat>`, `OsonaiChatView`, or
`OsonaiChatViewController` inside its own navigation stack can pass `onOpenChat` to take over presentation.

`sdk` (optional): the package and the version that the person has, for example `android/0.4.0`. The page sends it when it
opens a session, and the Osonai server saves it with the user, the chat and its traces ([protocol.md](protocol.md)). Each
package sends its own: `react-native/…` (with the platform at its end) and `web/…` from `package.json`, `android/…` from
`sdkVersion` in `osonai/build.gradle.kts`, `ios/…` from `Osonai.swift`. Without it the page sends `unnamed`.

`abilities` (optional): the names that the host takes in a `native` message. The three phone packages send `["open_link"]`.
The web script sends none: on a website the browser opens a link itself.

`debug` (optional, default false): when true, the page sends its trace lines to the host as `log` messages.
`tools` lists the tools the host registered. The page binds each one in the Harness to a function that sends
`tool_call` and waits for the `tool_result` with the same `id`. A host that has no function for a name answers
`ok: false`. `theme.mode` is `light`, `dark` or `system`. When a website gives no mode, the web script sends the look
of the page.

The host app does not need to send the date. The page sends the name of the phone's time zone with each request, and the
Osonai server tells the model when the person asked each question ([protocol.md](protocol.md#rules-the-server-follows)). So
the model knows what "tomorrow" is, also in a question from last week.

`strings` (optional): replaces the texts of the chat, see [Texts of the chat](#texts-of-the-chat). `title` and
`placeholder` in `config` win over `strings.title` and `strings.placeholder`.

### Texts of the chat

The host app can replace each text that a person sees or a screen reader reads, for example with Uzbek words. A key that
it leaves out keeps the English text. Only "Powered by oson.ai" is fixed.

```json
{
  "strings": {
    "placeholder": "Xabar yozing",
    "thinking": "O'ylayapman…",
    "notNow": "Hozir emas",
    "safety": "{label} tugmasini bosmaguningizcha hech narsa o'zgarmaydi.",
    "label.add_to_cart": "Savatga qo'shish",
    "label.product_name": "Mahsulot"
  }
}
```

`strings` is a prop in React Native, an option of the web script, and `OsonaiConfig.strings` in iOS and Android.

`label.<name>` is the name of a tool, or of a value on the confirmation card. Without it the page makes the name from the
manifest plain: `add_to_cart` shows as "Add to cart".

A word in braces is a place: the page puts the value there. `{label}` is the name of the tool, `{n}` a number of seconds.

| Key | English text | Where |
|---|---|---|
| `title` | Assistant | header |
| `placeholder` | Type a message | empty input |
| `close` | Close | Close button, for screen readers |
| `newChat` | New chat | New chat button, for screen readers |
| `send` | Send | send button, for screen readers |
| `stop` | Stop | the same button while an answer runs |
| `thinking` | Thinking… | until the first word of an answer |
| `conversation` | Conversation | name of the conversation, for screen readers |
| `disclaimer` | Answers are written by AI and can be wrong. Check important details. | start screen |
| `latest` | Latest | button at the bottom edge when the answer goes past it |
| `copy` | Copy | button under the last answer, for screen readers |
| `copied` | Copied | after a tap on it |
| `stopped` | Stopped | under an answer that the person stopped |
| `continue` | Continue | button next to it, under an answer that stopped too early, and on the error of a question that already changed something; the chat sends this text |
| `notNow` | Not now | confirmation card, and the question before a chat is deleted |
| `safety` | Nothing changes until you tap {label}. | confirmation card |
| `confirmed` | Confirmed | card after the tap |
| `cancelled` | Cancelled | card after the tap |
| `done` | Done | card when the tool ended |
| `failed` | Failed | card or step line when the tool failed |
| `noAnswer` | No answer | card or step line when no answer came in the time limit, or before Stop |
| `undo` | Undo | button on the line of a change, and on this line while the undo runs, when it failed, and when no answer came |
| `undone` | Undone | on this line when the change is taken back |
| `seconds` | {n} s | time on a step line |
| `underSecond` | < 1 s | time on a step line |
| `approvalNeeded` | Approval needed: {label} | a card shows, for screen readers |
| `replyReady` | Reply ready | an answer is ready, for screen readers |
| `yes` | yes | a value on a card or on the line of a change |
| `no` | no | a value on a card or on the line of a change |
| `total` | Total | last line of a card with rows |
| `date` | {day} {month} {year} | a date on a card |
| `months` | Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec | the 12 months for `date`, with a space between them |
| `view` | View | name of a view that the model wrote, for screen readers |
| `viewCut` | This answer was too long to show. Try asking for something smaller. | a view that did not become complete |
| `viewFailed` | Couldn't load this. | a tap in a view got no answer |
| `couldNotConnect` | Could not connect | the chat could not connect and a second try cannot help, or a request of the list of chats failed (load the list; open, rename or delete a chat) |
| `turnFailed` | Something went wrong | a question failed |
| `invalidKey` | This app's chat key is not valid. | reason after the two texts above |
| `limitReached` | Chat limit reached for today. | reason: the daily limit, at the start of an answer |
| `chatExpired` | This conversation expired. Start a new one. | reason |
| `noConnection` | Can't reach the assistant. | reason |
| `notAvailable` | Sorry, the assistant isn't available right now. | the model failed (`llm_error`, `llm_refused`), or the answer is empty |
| `appLimit` | Sorry, this app has reached its daily usage limit. | the Osonai server ended the answer (`daily_limit`) |
| `userLimit` | Sorry, you've reached your daily usage limit. | the same (`user_daily_limit`) |
| `retry` | Try again | button on the error of a question, on an undo that failed, and on the error in the list of chats, where it loads the list again |
| `chats` | Chats | button and list, for screen readers |
| `more` | More | button on a chat in the list, for screen readers |
| `rename` | Rename | list of chats |
| `delete` | Delete | list of chats |
| `noChats` | No chats yet | empty list of chats |
| `untitled` | Untitled chat | a chat without a name |

The web script has one more key: `openChat` ("Open chat"), the name of the floating chat button for screen readers.

A host that replaces a text that the smoke flows find (below) must change its flows too. The texts are in
`packages/embed/src/strings.ts`; a new text goes there and into this table.

### Chat screen (what a user and a UI smoke test see)

The same skeleton in every host app. Content comes from the model's text and the tool calls only: the screen
has no texts, cards or numbers that are made for one host app.

- A header with `title`, a Chats button (HTML id `osonai-chats`), a New chat button (it starts a new conversation,
  like `reset`; a running turn stops first; a second tap within 10 seconds, without a message, keeps the session) and,
  when `showClose`, a close button. The close button is an icon; its text `Close` is in the button (visually hidden), so
  a test finds it by the text `Close`.
- Chats opens the user's chats over the conversation (HTML id `osonai-chat-list`): the 50 most recent, newest first,
  each with its title and the time of its last message (the phone's own format; the date too when not today). The
  open chat is marked. A tap opens the chat: its messages and views come back without tool cards, and the next
  message continues it (a running turn stops first). `More` on a row gives `Rename` and `Delete`; Delete asks once
  (`Not now`, `Delete`). Deleting the open chat starts a new one. A chat is named after the user's
  first message (about 60 characters). The list holds only what the server keeps: 90 days after the last message
  ([protocol.md](protocol.md#user-sessions)). When a chat does not open, the list shows the error, also when the user
  closed the list in the meantime.
- Before the first message: the greeting, a line that answers can be wrong, and up to 3 chips. The chips go away at the
  first message.
- The chips come from what the user sees: when a chat opens, the page runs the `preload` tools and asks the Osonai server
  for requests that fit ([protocol.md](protocol.md#suggestions)). Empty shapes hold the place for at most 5 seconds. The host
  app's `suggestions` show when nothing comes, or when there is no `context` and no `preload` result to look at. A tap on
  a chip of the server asks before each change; a tap on a chip of the host app is like a typed message.
- **An app that needs the user's consent asks for it before it opens the chat.** The page calls the server at the opening,
  before the user types. Names, other texts and amounts stay on the phone.
- On send, the user's message moves to just under the header and the reply grows below it. The view does not
  follow the reply; a `Latest` button shows when the reply goes past the bottom edge.
- While the turn waits for the model: a dot and the visible text `Thinking…`, until the first text or step line.
  `Thinking…` is not shown while a confirmation card waits.
- The model's text streams in with Markdown (bold, italic, lists, inline code, code blocks, tables). The text
  is built as DOM text, never as HTML.
- A link to an `http` or `https` address opens in the browser of the phone, or in a new tab of a website. The web view
  itself opens no other address, because a page in it gets the host bridge. When the label does not name the real host, the
  host stands behind it: "the guide (example.com)". Copy gives the whole address. A `mailto` address shows as text. Any
  other address (`tel:`, `intent:`, `javascript:`), one with a user name in it and one of more than 2,048 characters open
  nothing: only the label shows. When an answer ends early (Stop, the length limit, a lost connection), an address at its
  very end stays text, because its rest can be missing.
- A step line for each tool call the model makes, also for calls that run at the same time, after 100 ms: the plain tool
  name (`search_products` shows as "Search products"), then "✓ Search products · 1 s", "Search products · Failed" or,
  after the time limit or a Stop, "Search products · No answer".
- Cards for a tool result, under its step line or its confirmation card, when the manifest entry of the tool has a
  `view` (`packages/core/src/types.ts`, `ViewSpec`; drawn by `packages/embed/src/views.ts`). Two kinds, the same for
  every host app: a `list` (`layout` `cards`: cards with big pictures that scroll sideways; `rows`: stacked rows with
  a small picture, an optional total line) and a `detail` (picture, title, value, badge, facts, and an optional list
  under it). The page reads the whole result of the host app function (`raw`, not the `output_fields` copy that the
  model gets), so pictures and other fields that the model does not need still show. Every value is a text node; a
  picture address must be `http` or `https`. A card with `open` is a button; a tap posts `open`. The Osonai server
  tells the model that these tools show cards, so it writes one short sentence instead of the list
  (`packages/runtime/src/prompt.ts`).
- A confirmation card for a tool with `confirmation: "confirm"` or `kind: "destructive"`, and for each `write` tool
  in a request that comes from a view, drawn by the page, never by the model: the plain tool name as the title, its
  arguments in plain words, the line "Nothing changes until you tap <name>.", and two buttons. The tool's description
  is for the model and is not on the card. A name shows as the item that was found has it, not as the user said it.
  An empty value shows as "–". A value that comes from the screen (`bound` from `context`) is on the card too; for an
  id, the card shows the name next to it in the context (`current_product_name` for `current_product_id`), never the id.
  The action button's text is the plain tool name (`add_to_cart`: `Add to cart`, `remove_from_cart`: `Remove from cart`);
  the other button's text is `Not now`.
  For `kind: "destructive"` the action text is red. After a tap, the two buttons become one line with the word
  `Confirmed` or `Cancelled` ("Add to cart · Confirmed"); when the tool ends, " · Done", " · Failed" or, after the time
  limit or a Stop, " · No answer" is added.
  iOS gives the bare word as its own text node; Android gives the whole line as one node (the line takes the
  focus, `tabindex="-1"`), so a flow waits for `.*Confirmed.*`. No live buttons stay in the history.
- An **Undo** button on the line of a change, when the tool has `undo_with` in the manifest
  ([harness.md](harness.md#undo)). It is the step line, the line in the question card, or, for a change from a button in a
  view, a line under this view. In place of the time, the line has the values of the change, so the person sees what the
  button takes back: "Update cart quantity · Red Running Sneakers · 3". They are the values that a confirmation card shows,
  each one cut to 60 characters; the line in the question card does not repeat them. No timer takes the button away: it stays
  until the next question, a new chat or another chat. After a tap the line ends with "· Undo" and has the working sign, then
  it ends with "· Undone", and the cards of the undo tool take the place of the cards of the change. Each view of the model
  below this line, in the same answer, can show the old values. So from the tap on **Undo** it is pale and takes no tap,
  also a view about something else. A view whose own button made the change stays usable, because its other items are
  still right; the changed item in it keeps the old value. When the undo fails, the line ends with "· Undo · Failed" and
  has a `Try again` button, and the views below it are usable again, unless another undone change stands above them. When
  no answer comes in the time limit, it ends with "· Undo · No answer", without a button. Stop does not end an undo. The
  model reads what happened in front of the next question.
- The input: a text area with the `placeholder`, HTML id `osonai-input`. Return makes a new line on a phone
  (`enterkeyhint="enter"`); Enter sends on a hardware keyboard. While a turn runs, the message waits above the input
  and goes out when the turn ends; New chat, or a chat from the list that opens, drops it. With a mouse, the input has
  the focus when the chat opens.
- Escape does the same as the Close button, when there is one (`showClose`).
- An error shows its reason only when the user can do something with it (no network, the daily limit, an expired
  conversation, a wrong key). 45 seconds without one byte from the Osonai server count as no network, for each request.
  An error of the Osonai server shows as "Something went wrong"; the host gets the whole
  text in `error`. When the Osonai server ends an answer early (`stopped_by` in [protocol.md](protocol.md)), the page shows
  its own text for the reason (`notAvailable`, `appLimit`, `userLimit`), not the sentence of the Osonai server. An answer
  that shows nothing new (no text, no result card, no receipt) is an error too (`notAvailable`).
- Without a network the chat opens as always, and the first question connects again. The start shows only an error that a
  second try cannot repair.
- The error of a question has at most one button, the one that helps. `Try again` asks the same question again and takes the
  place of the first try, on the screen and in the saved chat (`question_id` in [protocol.md](protocol.md)). After a tool
  that changes something ran, or may have run, for this question, the button is `Continue`: it sends "Continue" as a new
  question, so nothing runs twice. No button shows when a second try cannot help: a wrong key, a daily limit, a message
  that is too long or not valid (`413`, `400`), a model company that refuses the call (`llm_refused`). The button goes away
  with the next question or a new chat. A question that came from a view (`osonai.say`) asks before each change again.
- An answer that stops too early, at the output limit or at the step limit (`max_steps`), has the `Continue` button under it.
- One button, HTML id `osonai-send`, in the same place: its text is `Send` when no turn runs (always enabled,
  also with an empty input) and `Stop` while a turn runs. Stop ends the turn at once, also while the page still connects,
  while a chat from the list opens and while an app function does not answer: the reply keeps its text and is marked
  `Stopped` with a `Continue` chip (it sends "Continue"); a card that waits answers `Cancelled`. An app function that
  already runs finishes. The next message brings its result to the assistant, also after a request that broke off. When
  a change ends only after the next message went out, the message after that one brings its result.
- Under the last reply: Copy (it copies the plain text).
- Light and dark themes (CSS custom properties, `prefers-color-scheme`, overridden by `theme.mode`);
  `design` gives the chat the app's own colors and font (`packages/embed/src/theme.ts`). Without a `design`,
  `theme.primary` is the brand color of the Send button, the action button and the user bubble's tint.
- The page `<title>` is `Osonai chat`.

### Views the model writes

With `views: true`, the page adds the view rules to the manifest's `agent_instructions`, so the server puts them in
the system prompt (`packages/embed/src/rules.ts`), with the design's `style` line. The model then answers with text
and views: a view is a fenced block, a line `` ```ui ``, an HTML fragment (markup, `<style>`, `<script>`), and a
line `` ``` ``.

- The reply streams as before; a view shows as a placeholder until its closing line arrives, then as an iframe that
  grows to its content (`packages/embed/src/split.ts`, `htmlview.ts`). A view the reply never closes is dropped.
- Each view is an iframe with `sandbox="allow-scripts"` (an opaque origin: no access to the chat page, its storage
  or the bridge key) and a CSP that blocks every network request except pictures (`img-src`) from `imageOrigins`.
  The rules tell the model which picture addresses work; a picture that can't load is hidden, not shown as a broken
  icon. Its colors are CSS variables from `design`
  (`--primary`, `--bg`, `--text`, `--surface`, `--muted`, `--border`, `--primary-soft`, `--radius`, `--font`) plus
  `--success`, `--warning`, `--danger` and their `-soft` backgrounds, light and dark; a forced `theme.mode` picks one.
  Text in `--primary` gets `--primary-text`. Each text color is made darker or lighter until it is readable.
- A link in a view opens no web page, because a view can show any words on it: a tap on it is a tap on an element without
  code. The rules tell the model to give the person a web address in the text.
- Script blocks and `onclick`, `onchange`, `oninput`, `onkeydown` and `onkeyup` run when they are in the HTML that the
  model wrote, in the view or in a part from `osonai.render`. Other code in attributes, for example `onerror`, does not
  run. In HTML that a script of the view builds, a button gets its code with `addEventListener`; with `onclick` a tap
  asks the model instead.
- A view's script has `window.osonai`:
  - `osonai.run(tool, args)`: one tool call through the Harness, like a call the model makes (validation, resolvers,
    the confirmation card, the host's `tool_call`). It resolves to `{ok, output, error}`; `output` is the
    `output_fields` copy the model gets, with its row counts ([harness.md](harness.md)). `error` is always the string
    `turnFailed`; the reason goes to the model with the next message. A card for it shows at the end of the chat. The host gets a `turn_end` with
    the tool. The model hears of these runs with the next message ("Meanwhile I did this myself in the app: …").
  - `osonai.say(text)`: sends `text` as a user message. The text can come from somebody else, so in this turn every
    `write` tool shows the confirmation card. A message that the person types does not.
  - `osonai.render(target, request)`: one model turn, not shown in the chat, whose reply is one view; the page puts it
    into `target` (an element or a selector) and runs its scripts. The request can hold a text that somebody else wrote,
    so in this turn every `write` tool shows the confirmation card.
- The tapped element pulses and ignores more taps until its action ends. A failure shows under it, when the view does
  not show it. So does a result that the view does not use: the model draws the data of a `read` tool there, and a
  finished change shows ✓. When the element looks tappable and has no code, or its code breaks, the model draws what it
  opens under it; a second tap closes it.
- When a view's script stops while the view opens, the page asks the model once for the whole view again and replaces
  it. The view shows the loading bars until then. A part that `osonai.render` put into a view gets one more try too.
- The rules tell the model never to calculate in its head: the view's script adds, subtracts and counts.
- A button that only calls the app (`osonai.run` of a tool without a confirmation) runs at once, also while a reply
  runs; calls that change something run one at a time, in order. A message, a render and a tool that asks for
  confirmation wait until the reply ends.
- A `write` tool that a script starts before the person uses the view, or its newest part, shows the confirmation card.
  The script of a view runs again each time its chat is opened.
- The model's views replace the manifest's template cards: with `views`, the page sends the manifest without `view`
  entries, so it draws no cards and the server does not tell the model to keep its answer to one sentence.
- Views are 1,300–2,400 output tokens. The Osonai server's default output limit, `OSONAI_MAX_OUTPUT_TOKENS=1024`,
  cuts them off: a server for apps with views needs about 8192 (sdk.oson.ai is set to 8192).
- A view the reply never finished (cut off by the output limit) is never drawn half-written: the chat shows a short notice
  in its place instead (`viewCut`). After a Stop, only the "Stopped" row shows; after a failure, only the error.

## Osonai server

`runtimeUrl` is `https://sdk.oson.ai` in production. For a local server: `HOST=0.0.0.0 PORT=8089 npm run serve -- --cors '*'`
([operations.md](operations.md#settings) lists the settings).

- The page opens a session (`POST /v1/osonai/sessions`) with the manifest and its bound tools, then sends only new
  messages. The server keeps the conversation ([protocol.md](protocol.md)).
- `appKey` is the app's **publishable** key, sent as `Authorization: Bearer <key>`. On the hosted server we make it
  with the admin route ([getting-started.md](getting-started.md)); on a local server with
  `npm run osonai -- apps create <name> --organization <id> --cap <tokens>` (it prints both keys). A missing or
  unknown key gets 401, a key over its daily cap 429.
- A WebView page loaded from a file has the origin `null`, so the server needs `--cors '*'`
  (or `OSONAI_CORS_ORIGIN=*`). Auth is a bearer key, never a cookie, so `*` is safe.
- The user id is issued by the server; see [User identity](#user-identity).

## User identity

The app developer provides nothing. The first time an install opens a chat, the server issues it a random id
(`usr_` + 22 characters), the page posts it to the host as `user_id`, and the host saves it and passes it as
`config.userId` in every later `init`. The server accepts only ids it issued for this app; any other value gets a
new id, never an error. A verified per-user token is planned ([roadmap.md](roadmap.md)).

| Host | Where the id is kept | Replace it with |
|---|---|---|
| iOS | Keychain, service `ai.osonai.sdk`, account `user_id`, `AfterFirstUnlock` | `OsonaiConfig.userIdStore` (`OsonaiUserIdStore`) |
| Android | SharedPreferences `ai.osonai.sdk`, key `user_id` | `OsonaiConfig.userIdStore` (`UserIdStore`) |
| React Native | the page's `localStorage` (WebView origin `http://localhost`) | the `userIdStore` prop (for example AsyncStorage or expo-secure-store) |
| Website | the website's own `localStorage`, key `osonai.user_id` | the `userIdStore` option |

On a website, a sign-out calls `reset()` of the web script: it empties the chat and removes the id, so the next person on
this browser gets a new id and none of the earlier chats. The New chat button and `reset()` of the phone SDKs keep the id.

The id works like a password (whoever sends it is that user), so keep it out of logs; the server puts only a hash
of it in traces. A new id comes with: clearing app data, a new phone without a backup, no message in the first
24 hours, a switch between iOS and Android, and on Android a reinstall without a backup (the iOS Keychain usually
survives a reinstall, but Apple does not promise it).

When a person deletes the account in the host app, the host app sends the id, which it gets through its own
`userIdStore`, to its backend server, and that server deletes the chat data with
[`DELETE /v1/osonai/users`](protocol.md#delete-a-user); backups keep the data until they are deleted.

