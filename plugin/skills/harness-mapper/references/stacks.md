# Stacks

Read only the section for the app's stack.

| Evidence | Stack |
|---|---|
| `package.json` with `react-native` or `expo` | React Native |
| `build.gradle(.kts)` with `com.android.application`, Kotlin sources | Android |
| `*.xcodeproj` or `Package.swift`, Swift sources | iOS |
| Pages a browser opens: `package.json` with a web framework or bundler (`next`, `nuxt`, `@sveltejs/kit`, `vite`, `react-dom`, `vue`, `svelte`, `@angular/core`, `solid-js`, `astro`, `@remix-run/*`, `webpack`), or HTML templates that a server renders (Django, Rails, Laravel, Flask, Express, PHP) | Website |

Anything else (Flutter, a backend with no pages of its own): the SDK doesn't support it yet. Say so and
stop. These lists are examples: decide from the code you read, not from the folder names.

If the backend is in the same repo, you may read it for parameter types and permission checks, but bind
every tool to the **app's** code.

## React Native / Expo

**Screens:** React Navigation (`createNativeStackNavigator`, `Tab.Screen name=…`) or Expo Router (files in
`app/`). That list is your screen order for step 2.

**Where the work happens:**
- API client: `src/api`, `src/services`, `lib/api` (`axios.create`, `fetch` wrappers, generated clients).
- TanStack Query: `useMutation({ mutationFn })` → bind to the `mutationFn` target, and call the same
  `queryClient.invalidateQueries` the `onSuccess` does. `useQuery({ queryFn })` → a read tool.
- Redux Toolkit: `store.dispatch(thunk(args)).unwrap()`, or RTK Query `api.endpoints.x.initiate(args)`.
- Zustand: `useStore.getState().action(...)` works outside components.
- Context providers: their logic lives in a component; bind to the service the provider calls.

**Navigation from a binding:** needs a navigation ref (`createNavigationContainerRef`) or Expo Router's
`router`. If the app has neither, put `navigate` tools in `gaps` and say a ref is needed.

**Labels:** `i18next` / `react-intl` keys → resolve to the text in the main language.

**Session:** check that the API client adds the token itself (interceptor, wrapper). Then bindings need
nothing for auth.

**Local actions:** `expo-speech`, `Clipboard`, `Share`.

**Bindings file:** `harness/bindings.ts`, exporting `tools`. Typecheck: `npx tsc --noEmit`.

## Android (Kotlin)

**Screens:** the Navigation graph (`nav_graph.xml`, Compose `NavHost` routes), activities in
`AndroidManifest.xml`.

**Where the work happens:** a `ViewModel` method calls a repository or a Retrofit / Ktor service. Bind to the
**repository or service** (injected with Hilt or Koin, or a singleton), not to a screen's ViewModel. If the
ViewModel refreshes a `StateFlow` after the call, note it in `notes`.

**Navigation from a binding:** only if the app has a navigator it can reach outside a screen. Otherwise
`navigate` tools go in `gaps`.

**Labels:** `res/values/strings.xml`.

**Local actions:** `TextToSpeech`, `ClipboardManager`, share intents.

**Bindings file:** `OsonaiTools.kt` in the app module's sources, in a package `<app package>.osonai`
(`app/src/main/java/com/example/shop/osonai/OsonaiTools.kt`). Its constructor takes what the functions need
(repositories). Compile: `./gradlew compileDebugKotlin`.

## iOS (Swift)

**Screens:** `NavigationStack` paths, tab views, coordinators.

**Where the work happens:** service or repository classes (`URLSession` wrappers, Alamofire, generated
OpenAPI clients) that view models call. Bind to the **service**, not the view model. TCA: send actions to the
root store if the app can reach it.

**Existing App Intents** (`AppIntent` structs) are ready-made actions with parameters and titles: good
sources.

**Navigation from a binding:** only if the app has a router or coordinator it can reach outside a view.
Otherwise `navigate` tools go in `gaps`.

**Labels:** `Localizable.strings` / `.xcstrings`.

**Local actions:** `AVSpeechSynthesizer`, `UIPasteboard`, `ShareLink`.

**Bindings file:** `OsonaiTools.swift` in the app target's folder (`<App>/Osonai/OsonaiTools.swift`). Xcode 16
folders pick it up; in an older project it must be added to the target: don't edit `project.pbxproj`, tell
the developer. Compile: `xcodebuild build` (macOS only; on another OS say it was not compiled).

## Website

The chat is a floating chat button on every page. The tools run in the browser, as the signed-in user. A
"screen" is a page.

**Pages:** the router or the URL table: Next.js `app/**/page.tsx` or `pages/`, Nuxt `pages/`, SvelteKit
`src/routes/`, Remix and Astro route files, React Router, Vue Router and Angular route tables; on a site that
the server renders, its URL table and templates (Django `urls.py`, Rails `config/routes.rb`, Laravel
`routes/web.php`).

**Where the work happens.** Bind only to code that runs in the browser:
- The browser's API layer: `fetch` or `axios` wrappers, generated clients, services (`src/api`, `lib/api`,
  `services/`). With TanStack Query, SWR, Redux, Zustand, Pinia, Svelte stores or Angular services, bind as in
  React Native: the function the mutation calls, and refresh the same cache.
- Next.js server actions (`"use server"` functions that a client component imports) and the site's own API
  routes (`app/api/**/route.ts`, `pages/api/`, `server/api/`): the browser can call them, a server action by
  importing it and an API route with `fetch`.
- Never import code that runs only on the server: database clients, secrets, Node modules, `server-only`,
  `*.server.*`, `+page.server.*`, `getServerSideProps`, loaders. If an action exists only there, call the
  HTTP endpoint that the page itself calls. If the page calls none, the action goes in `gaps`.
- Pages that send HTML forms (Django, Rails, Laravel, PHP, HTMX): the tool sends the same request that the
  form sends (method, URL, field names) with `fetch` and `credentials: "same-origin"`, plus the same security
  token that the form sends (a `csrftoken` cookie, `<meta name="csrf-token">`, or a hidden input). Read data
  from a JSON endpoint if the site has one. If the site has only HTML pages, fetch the page and read only the
  `output_fields` with `DOMParser`.

**Session:** the browser sends the site's cookies with each request to the same site. If the site keeps a
token itself (`localStorage`, a store), its API client adds it: bind to the client.

**Navigation from a binding:** `await site.go(path)` of `harness/bindings`: it ends when the page is open. The
chat file of the install step gives it the site's router when the site has one, so the page changes without a
full load; without a router the browser loads the page. Each full page load starts a new chat, so on a site that
the server renders, say this in the review list next to each `navigate` tool.

**Labels:** `next-intl`, `vue-i18n`, `react-intl`, `i18next`, `@angular/localize`, Django `gettext`, Rails
`config/locales` → the text in the main language.

**Local actions:** `navigator.clipboard`, `navigator.share`, `speechSynthesis`, `window.print`.

**Bindings file:** `harness/bindings.ts`, or `harness/bindings.js` when the site has no TypeScript. Put
`harness/` at the root of the website's package, where the site's browser code can import it. A site with no
bundler (pages that the server renders): put `harness/` in the folder that the server serves as static files
(Django `static/osonai/`, Rails `public/osonai/`, Laravel `public/osonai/`), and write `bindings.js` as a
browser module (imports end in `.js`).

**Typecheck:** the site's own command: its `typecheck`, `check` or `lint` script in `package.json`, or
`npx tsc --noEmit`, `npx vue-tsc --noEmit`, `npx svelte-check`, `npx ng build`. Without TypeScript:
`node --check` on each new `.js` file.
A Python site: use its own environment (`.venv/bin/python`, `venv/bin/python`, `poetry run`, `uv run`), for
example `.venv/bin/python manage.py check`. "No module named django" means you did not find that environment.
