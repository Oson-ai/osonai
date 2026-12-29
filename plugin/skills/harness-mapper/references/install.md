# Install the chat (step 7)

Follow this exactly; don't improvise. The diff stays small: the dependency, the config, one root host or setup call, one
way to open it. Don't restructure the app.

## What every app needs

| | |
|---|---|
| Server | `https://sdk.oson.ai` |
| App key | `osk_pub_…` from the developer (osonai dashboard). If they haven't given it, write `osk_pub_REPLACE_ME` and say so. It is not a secret: it ships in the app. |
| Manifest, design | `harness/manifest.json`, `harness/design.json`, shipped inside the app |
| Tools | the bindings from step 4 |
| Context | the `context` names of the manifest, kept current by the app |

Put the server and key next to the app's other config (constants file, `.env` the app already reads,
`BuildConfig`, `Info.plist`). Never in the chat component itself. A website: at the top of `harness/osonai.ts`,
as the Website section shows.

## React Native

1. **Dependencies:** `npm install @osonai/react-native react-native-webview` (or the app's package manager).
   Then, if the app has an `ios/` folder: `cd ios && pod install` (macOS only; otherwise tell
   the developer to run it).
2. **Config:** add `OSONAI_URL` and `OSONAI_APP_KEY` to the app's config module (create `src/osonai.config.ts`
   if there is none):
   ```ts
   export const OSONAI_URL = 'https://sdk.oson.ai';
   export const OSONAI_APP_KEY = 'osk_pub_…';
   ```
3. **Chat host:** write this file as `Osonai.tsx` in the app's `src/` (or components) folder. Replace `__HARNESS__`
   with the relative path to `harness/`, `__CONFIG__` with the config module, and `__TITLE__` with
   "<App name> assistant". Change nothing else. If the app's `tsconfig` lacks `"resolveJsonModule": true`,
   add it.

   ```tsx
   import {
     OsonaiHost,
     ask as askOsonai,
     close as closeOsonai,
     open as openOsonai,
     reset as resetOsonai,
     setContext as setOsonaiContext,
   } from '@osonai/react-native';
   import manifest from '__HARNESS__/manifest.json';
   import design from '__HARNESS__/design.json';
   import { tools } from '__HARNESS__/bindings';
   import { OSONAI_APP_KEY, OSONAI_URL } from '__CONFIG__';

   export { askOsonai, closeOsonai, openOsonai, resetOsonai, setOsonaiContext };

   type Props = {
     context?: Record<string, unknown>;
     onOpen?: (kind: string, id: string) => void;
   };

   export function Osonai({ context, onOpen }: Props) {
     return (
       <OsonaiHost
         runtimeUrl={OSONAI_URL}
         appKey={OSONAI_APP_KEY}
         manifest={manifest}
         tools={tools}
         design={design}
         views
         context={context}
         title="__TITLE__"
         onOpen={onOpen}
       />
     );
   }
   ```
4. **Mount and open it:** render `<Osonai context={...} onOpen={...} />` once near the root of `App.tsx`
   (it renders nothing until opened, and presents a full-screen modal automatically when `openOsonai()` or
   `askOsonai(prompt, options)` is called), and add one way to reach it where the app keeps its main actions:
   a header button or a button labelled "Ask" calling `openOsonai()`. Pass:
   - `context`: the manifest's `context` values from the current screen (route name, the open item's id
     and name);
   - `onOpen`: for each `view.open` kind in the manifest, navigate to that item's screen (the built-in modal
     dismisses itself first).
   When the user signs out, call `resetOsonai()`. Any screen can also open the chat with a prompt by calling
   `askOsonai(prompt, { context })`.
5. **Typecheck:** `npx tsc --noEmit`.

## Android

1. **Dependency:** add `maven("https://jitpack.io")` to the repositories in `settings.gradle.kts` (if it isn't
   there), and `implementation("com.github.Oson-ai:osonai:0.4.0")` to the app module.
2. **Config:** `OSONAI_URL` and `OSONAI_APP_KEY` as `buildConfigField`s (or the app's own config object).
3. **Manifest and design:** copy `harness/manifest.json` and `harness/design.json` into
   `app/src/main/assets/osonai/`. Say that the copies must be refreshed when the harness changes (or add a
   Gradle `copy` task if the app already uses such tasks).
4. **Chat setup:** create one `Osonai(OsonaiConfig(runtimeUrl, appKey, manifestJson, designJson = …, views = true))`
   after sign-in, and register `OsonaiTools(...).all.forEach { (name, fn) -> osonai.tool(name, fn) }`. Call
   `osonai.release()` when the signed-in session or root scope ends. Full API: the SDK's `packages/android/README.md`.
5. **Open it:** add one entry point (menu item, button) calling `osonai.open()`. The SDK presents its built-in
   full-screen chat activity automatically, and dismisses it on Close or before `onOpen(kind, id)`. Keep
   `osonai.context` current from the open screen; any screen button can also run a prompt directly with
   `osonai.ask(prompt, context)`.
6. **Compile:** `./gradlew assembleDebug`.

## iOS

1. **Dependency:** the Swift package `https://github.com/Oson-ai/osonai` (from `0.4.0`), product `OsonaiSDK`.
   Editing `project.pbxproj` by hand breaks projects: tell the developer to add it (Xcode → File → Add Package
   Dependencies), unless the app uses `Package.swift` or XcodeGen / Tuist, where you add it in that file.
2. **Config:** `OSONAI_URL` and `OSONAI_APP_KEY` in the app's config (constants file or `Info.plist`).
3. **Manifest and design:** add `harness/manifest.json` and `harness/design.json` to the app bundle (an Xcode
   16 synchronized folder picks them up; otherwise tell the developer to add them to the target).
4. **Chat setup:** create one `Osonai(config: OsonaiConfig(...))` after sign-in, and register
   `OsonaiTools.all(...)` with `osonai.tool(name, fn)`. Full API: the SDK's `packages/ios/README.md`.
5. **Open it:** add one entry point calling `osonai.open()`. The SDK presents `OsonaiChatViewController`
   full screen automatically, and dismisses it on Close or before `onOpen(kind, id)`. Keep `osonai.context`
   current; any screen button can also run a prompt directly with `osonai.ask(prompt, context: ...)`.
6. **Compile:** `xcodebuild build` (macOS only; otherwise say it was not compiled).

## Website

No package to install: the chat comes from the Osonai server as one script, `https://sdk.oson.ai/web.js`, and
shows as a floating chat button in the bottom right corner of every page.

1. **The chat file:** write this file as `harness/osonai.ts` (`harness/osonai.js` without TypeScript: the
   same code without the types). Replace `__KEY__` with the app key, `__TITLE__` with "<Site name>
   assistant", and fill the two marked places from the manifest. Change nothing else. If the site's
   `tsconfig` lacks `"resolveJsonModule": true`, add it.

   ```ts
   import manifest from './manifest.json';
   import design from './design.json';
   import { tools, site } from './bindings';

   const OSONAI_URL = 'https://sdk.oson.ai';
   const OSONAI_APP_KEY = '__KEY__';

   function contextNow(): Record<string, unknown> {
     // FILL: one value for each "context" name of the manifest, from location.pathname and location.search.
     return { current_page: location.pathname };
   }

   const PAGES: Record<string, (id: string) => string> = {
     // FILL: one line for each view "open" kind of the manifest, for example:
     // product: (id) => `/products/${encodeURIComponent(id)}`,
   };

   type OpenOptions = { context?: Record<string, unknown>; newChat?: boolean };
   type Chat = {
     ask(prompt: string, options?: OpenOptions): void;
     open(options?: OpenOptions): void;
     close(): void;
     setContext(context: Record<string, unknown>): void;
     go(path: string): Promise<void>;
     reset(): void;
     destroy(): void;
   };
   declare global {
     interface Window {
       Osonai?: {
         mount(options: Record<string, unknown>): Chat;
         ask(prompt: string, options?: OpenOptions): void;
         open(options?: OpenOptions): void;
         close(): void;
         setContext(context: Record<string, unknown>): void;
         reset(): void;
       };
     }
   }

   let script: Promise<void> | undefined;
   function loadScript(): Promise<void> {
     return (script ??= new Promise<void>((resolve, reject) => {
       if (window.Osonai) return resolve();
       const s = document.createElement('script');
       s.src = `${OSONAI_URL}/web.js`;
       s.async = true;
       s.onload = () => resolve();
       s.onerror = () => {
         script = undefined;
         reject(new Error(`Osonai: could not load ${s.src}`));
       };
       document.head.append(s);
     }));
   }

   export function askOsonai(prompt: string, options?: OpenOptions): void {
     void loadScript().then(() => window.Osonai?.ask(prompt, options));
   }

   export function openOsonai(options?: OpenOptions): void {
     void loadScript().then(() => window.Osonai?.open(options));
   }

   export function startOsonai(go: (path: string) => unknown = (path) => location.assign(path)) {
     let chat: Chat | undefined;
     let stopped = false;
     const started = loadScript().then(
       () => {
         if (stopped || !window.Osonai) return;
         chat = window.Osonai.mount({
           runtimeUrl: OSONAI_URL,
           appKey: OSONAI_APP_KEY,
           manifest,
           design,
           theme: { primary: (design as { colors?: { primary?: string } }).colors?.primary },
           tools,
           views: true,
           title: '__TITLE__',
           context: contextNow(),
           go,
           onOpen: (kind: string, id: string) => {
             const page = PAGES[kind];
             if (page) site.go(page(id));
           },
         });
         site.go = chat.go;
       },
       (e: Error) => console.warn(e.message),
     );
     return {
       ask: (prompt: string, options?: OpenOptions) => void started.then(() => chat?.ask(prompt, options)),
       open: (options?: OpenOptions) => void started.then(() => chat?.open(options)),
       pageChanged: () => chat?.setContext(contextNow()),
       signedOut: () => void started.then(() => chat?.reset()),
       stop: () => {
         stopped = true;
         chat?.destroy();
       },
     };
   }
   ```

   **A site with no bundler** (pages that the server renders, `harness/` in the static folder): write
   `osonai.js` as a browser module. Import `./bindings.js`, and in place of the two JSON imports load the
   files next to it:

   ```js
   const [manifest, design] = await Promise.all(
     ['manifest.json', 'design.json'].map((f) => fetch(new URL(f, import.meta.url)).then((r) => r.json())),
   );
   ```

2. **Start it on every page.** Add it in one place that every page uses, and that runs in the browser
   after the page shows. Call `startOsonai(go)` once with the site's router, call `pageChanged()` after each
   page change without a full page load, and call `stop()` when that place goes away. Any page button can
   import `askOsonai` or `openOsonai` from `harness/osonai` to open the chat with or without a prompt.
   - **Next.js (App Router):** write this file as `OsonaiChat.tsx` next to the site's other components,
     and render `<OsonaiChat />` once inside `<body>` of the root `app/layout.tsx`. Replace `__HARNESS__`
     with the import path of `harness/`. Pages Router: the same file, from `next/router`
     (`router.asPath` in place of `usePathname()`), rendered in `pages/_app.tsx`.

     ```tsx
     'use client';
     import { useEffect, useRef } from 'react';
     import { usePathname, useRouter } from 'next/navigation';
     import { startOsonai } from '__HARNESS__/osonai';

     export function OsonaiChat() {
       const router = useRouter();
       const pathname = usePathname();
       const chat = useRef<ReturnType<typeof startOsonai> | null>(null);
       useEffect(() => {
         chat.current = startOsonai((path) => router.push(path));
         return () => chat.current?.stop();
       }, [router]);
       useEffect(() => chat.current?.pageChanged(), [pathname]);
       return null;
     }
     ```
   - **React without Next.js** (Vite, Create React App, Remix): the same component without `'use client'`,
     with the site's router (`useNavigate()` and `useLocation().pathname` for React Router), rendered once
     in the root component or the root route. No router: `startOsonai()`, and leave the second `useEffect` out.
   - **Vue, Nuxt:** in `App.vue` (Nuxt: `app.vue`): `onMounted` → `startOsonai((p) => router.push(p))`;
     `watch(() => route.fullPath, () => chat.pageChanged())`; `onBeforeUnmount` → `stop()`.
   - **SvelteKit:** in `src/routes/+layout.svelte`: `onMount` → `startOsonai((p) => goto(p))`, and return `stop`;
     `afterNavigate(() => chat?.pageChanged())`.
   - **Angular:** in the root component: `afterNextRender` → `startOsonai((p) => router.navigateByUrl(p))`;
     `router.events` with `NavigationEnd` → `pageChanged()`; `ngOnDestroy` → `stop()`.
   - **Solid, Astro, others:** the same calls in the root layout's start and end hooks.
   - **Pages that the server renders:** one module script in the base template that every page uses
     (Django `base.html`, Rails `application.html.erb`, Laravel layout), with the static path of the server:

     ```html
     <script type="module">
       import { startOsonai } from "/static/osonai/osonai.js";
       startOsonai();
     </script>
     ```
3. **Empty the chat at a sign-out.** The chat keeps its conversation from page to page, and the browser keeps the
   person's id, which opens the earlier chats. When the site ends a session, also with a full page load, call
   `signedOut()`, or the next person on this browser sees these chats. Cover each way out: the sign-out button, and
   a session that ends by itself. The shortest way is one effect in the file of step 2 that watches the site's
   signed-in user, and runs only after the site knows it:

   ```tsx
   const { user, loading } = useAuth();
   useEffect(() => {
     if (!loading && !user) chat.current?.signedOut();
   }, [loading, user]);
   ```

   No value to watch: call it when the sign-in page shows. No sign-in on the site: skip this step.
4. **Typecheck or build:** the site's own command (`references/stacks.md`, Website).

## Never

- Run the app against the live server with the developer's real account.
- Claim it builds when you couldn't run the build.
