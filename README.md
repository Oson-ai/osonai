# Osonai

An AI assistant inside your mobile app that does what your users ask: search, add to cart, check an order,
open a screen. It acts through your app's own functions, as the signed-in user, so it gets your auth,
validation and screen updates for free.

## Set it up

In your app's repository, with [Claude Code](https://claude.com/claude-code):

```
/plugin marketplace add Oson-ai/osonai
/plugin install osonai@osonai
/osonai:setup osk_pub_...
```

`/osonai:setup` reads your app on your machine, turns each user action into a tool (`harness/`), asks you to
approve the ones that change data, and adds the chat screen. Your code never leaves your machine except to your
own model provider.

Get your app key (`osk_pub_…`) by signing up at [console.oson.ai](https://console.oson.ai).

## Keep it in sync

Copy two files to `.github/workflows/`, and add the secret of each one in the settings of your GitHub repository:

| File | What it does | Secret |
|---|---|---|
| [`osonai-harness.yml`](plugin/templates/osonai-harness.yml) | On every pull request: updates `harness/` for the code that changed and posts one review comment | `ANTHROPIC_API_KEY` (or `CLAUDE_CODE_OAUTH_TOKEN`) |
| [`osonai-upload.yml`](plugin/templates/osonai-upload.yml) | After each merge: sends `harness/manifest.json` to Osonai. In Tools of the [console](https://console.oson.ai) you approve the new tools and switch a tool off | `OSONAI_SECRET_KEY`: a second secret key of your app (`osk_sec_…`), only for this workflow. Write to info@oson.ai |

## Packages

| Platform | Install | Docs |
|---|---|---|
| React Native | `npm install @osonai/react-native react-native-webview` | [packages/react-native](packages/react-native) |
| Android | JitPack: `com.github.Oson-ai:osonai:0.4.0` | [packages/android](packages/android) |
| iOS | Swift package `https://github.com/Oson-ai/osonai` | [packages/ios](packages/ios) |

The bridge between the app and the chat page: [docs/mobile.md](docs/mobile.md). The mapping skill:
[plugin/skills/harness-mapper](plugin/skills/harness-mapper).

## Privacy

What the plugin and the assistant handle: [PRIVACY.md](PRIVACY.md).

## License

MIT
