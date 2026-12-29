---
description: Add the Osonai assistant to this app — map its actions into tools, then add the chat screen
argument-hint: "[app key osk_pub_...]"
---

Use the harness-mapper skill on the app in the current directory, in interactive mode.

- The app key is: $ARGUMENTS
  If that is empty, ask for it once, when you reach the install step. The developer may say "later"; then
  write `osk_pub_REPLACE_ME` and remind them at the end.
- Talk to the developer only at these points: the review list (step 6), and the end. Keep everything else
  quiet: no running commentary, no dumps of JSON or code.
- At the end, say in three lines: what was added, what they must still do (for example `pod install`, the app
  key, the upload of `harness/manifest.json` in Tools of the Osonai console), and how to open the chat.
- Then offer once to keep the tools in sync. If they say yes, copy both files of
  `${CLAUDE_PLUGIN_ROOT}/templates/` to `.github/workflows/`: `osonai-harness.yml` updates the tools on every pull
  request, `osonai-upload.yml` sends them to the Osonai console after each merge. Tell them to add two repository
  secrets in the repository's GitHub settings: `ANTHROPIC_API_KEY` (their model key) and `OSONAI_SECRET_KEY` (a second
  secret key of the app, only for this workflow; Osonai adds it: info@oson.ai). Never read, ask for or handle a key
  yourself.

The code never leaves this machine except to your own model provider. Call no network service except the
Osonai manifest check (step 5, which gets only `harness/manifest.json`) and the package registry during the
install.
