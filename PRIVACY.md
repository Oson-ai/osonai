# Osonai privacy policy

_Last updated: 2 January 2027_

Osonai makes an in-app AI assistant for mobile apps: a Claude Code plugin that sets it up, phone SDKs, and a
server at `https://sdk.oson.ai` that runs the assistant. This page says what data each part handles.

## The Claude Code plugin

The plugin runs in the developer's own Claude Code and reads their code on their machine. Their code goes only
to the model provider they already use with Claude Code, under that provider's terms. It never reaches Osonai.

To check its work, the plugin sends the tool list it wrote (`harness/manifest.json`: tool names, descriptions,
and the names and files of the app functions they call, but no source code) to the Osonai manifest check. The
check answers and keeps nothing. The app sends the same file to Osonai whenever its chat opens. A developer can also
upload it, to manage the tools in the Osonai console.

## The assistant in an app (the SDK and the Osonai server)

When someone uses the assistant inside an app, the Osonai server receives:

- when the chat opens, before the user types: the name of the open screen, which data fields the app has, how many rows a
  list has, whether a number is zero, yes/no values, and the language of the phone or a fixed text of the chat. Names,
  other texts and amounts stay on the phone. The assistant uses this to suggest up to three questions;
- the messages they type;
- what is on their screen, limited to the fields the app's developer lists (for example the open product);
- the name of the time zone of their phone, for example `Asia/Tashkent`;
- the results of the actions the assistant runs for them, limited to the fields the developer allows;
- an anonymous ID the server gives each app install (`usr_…`), which is not linked to a name, email or phone
  number;
- the name and version of the Osonai package in the app, for example `android/0.4.0`, and the version of its chat page;
- the app's key, and technical data every web request carries, such as the IP address. The server uses the IP address to
  count new chats for one day, in its memory only.

The actions themselves run on the phone, with the user's own login in the app. The Osonai server never receives
the app's passwords, login tokens or backend credentials.

### How we use it

- To write the assistant's replies.
- To enforce each app's usage limits and count usage per app.
- To find and fix problems.

We don't sell this data, use it for ads, or use it to train models.

### Who else receives it

- **The language model provider** that writes the replies: DeepSeek, or the company of the model key that the app's
  developer saved. It receives the messages, with the time and the time zone of each question, and the screen fields
  and action results of a conversation, and processes them under its own API terms ([Model companies](#model-companies)).
- **The developer of the app**, who can read the app's conversations in the Osonai console as long as we keep them, but not
  the messages from a time when the developer had the texts switched off. Tokens, card numbers and codes that the server
  can recognise are removed there.
- **Our hosting providers**, which run the server and carry its traffic (a cloud server behind Cloudflare).

We change providers only to keep the service working, and we update this page when we do.

### Model companies

What each company says about the texts that it gets through its API, read on 27 December 2026. With a developer's own key
the settings of the developer's account count.

| Company | Keeps the texts | Trains models with them |
|---|---|---|
| DeepSeek (model `deepseek-flash` at `api.deepseek.com`, [servers in China](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html)): our key uses it | not stated in its [API terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html) | not stated in its API terms |
| Anthropic (`api.anthropic.com`) | [up to 30 days](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data), longer when a text breaks its rules | [no](https://www.anthropic.com/legal/commercial-terms) |
| Google Gemini (`generativelanguage.googleapis.com`) | [55 days](https://aistudio.google.com/docs/usage-policies), to find abuse | [with a paid key no](https://aistudio.google.com/docs/terms); with a free key yes, and people may read them, but not in the European Economic Area, Switzerland and the United Kingdom |
| Groq (`api.groq.com`) | [no](https://console.groq.com/docs/your-data), or up to 30 days to find faults and abuse | [no](https://console.groq.com/docs/legal/services-agreement), unless the account agrees |
| OpenAI (`api.openai.com`) | [up to 30 days](https://developers.openai.com/api/docs/guides/your-data), to find abuse | no, unless the account agrees |
| OpenRouter (`openrouter.ai`) | [no](https://openrouter.ai/docs/guides/privacy/data-collection), unless the account agrees or to find abuse. A host of the model gets them too, with its own rules; with our key only [hosts](https://openrouter.ai/docs/guides/features/zdr) that promise to keep nothing, or to keep texts only to find abuse | no, unless the account agrees. The host has its own rules; with our key only hosts that do not |
| xAI (`api.x.ai`) | [30 days](https://docs.grok.com/developers/faq/security), to find abuse | no, unless the account agrees |

### How long we keep it

| Data | Kept for |
|---|---|
| A conversation (messages with their time and time zone, screen fields, action results) | 90 days after its last message, or until the user deletes it in the chat |
| The tool list of an app (`harness/manifest.json`) | the newest 100 uploads, each with the list before it, while the app uses Osonai; one that a chat sent, as long as this chat |
| Who uploaded a tool list, and who switched or approved a tool in the Osonai console, with the time | while the app uses Osonai |
| Traces of each turn (message text and action results; tokens, card numbers and codes that the server can recognise are removed, and the app's developer can switch the texts off) | 7 days |
| The numbers of each turn (times, tokens, number of tool calls, the model), without texts | as long as the conversation |
| Anonymous install IDs, each with the version of the Osonai package, and daily usage counts per app | while the app uses Osonai; the ID of an install that never sent a message goes after 24 hours |
| A copy of all of the above, made every 6 hours and kept in a private storage at Google Cloud | 30 days after it was made |

## App developers

An app that adds the assistant decides what its users can do with it. The developer should tell their users in
their own privacy policy that the assistant sends their messages to Osonai and its model provider.

## Children

Osonai is a tool for app developers and is not directed at children.

## Your choices

The developer of the app can delete one install ID with its conversations, traces and usage counts. To ask what we hold
about an app or an install ID, or to have it deleted, contact us (below). We answer within 30 days.

## Changes

We update this page when how we handle data changes, and change the date at the top.

## Contact

Email info@oson.ai.
