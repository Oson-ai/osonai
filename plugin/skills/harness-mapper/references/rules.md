# How to decide the tools

1. One tool per intent
2. Merge or split
3. Who fills each argument
4. IDs and resolvers
5. Kind, confirmation, status
6. Output allowlist
7. Names and descriptions
8. What to bind to
9. Views
10. Screen context
11. What doesn't become a tool
12. Checklist

## 1. One tool per intent

A tool is something a user would ask for in one sentence: "add these sneakers to my cart", "what's the
status of my last order", "make a folder called TOPIK".

- Several buttons that do the same thing (an "Add" on the product screen, a "+" on the list) are **one** tool.
- One function that does several things (`updateItem(id, { op: "add" | "move" | "remove" })`) is
  **several** tools.
- Never a catch-all tool (`do_action(name, payload)`). The agent may only call what the developer can review.

## 2. Merge or split

**Merge** when actions differ only by a value and mean the same thing:
`setStudyMode("flashcards")`, `setStudyMode("quiz")` → `set_study_mode(mode: "flashcards" | "quiz")`.

**Split** when they differ in meaning or risk, even on the same function:
`updateWord(id, { archived: true })` and `deleteWord(id)` → `archive_word` (write) and `delete_word`
(destructive).

Test: would the user be upset if the agent mixed the two up? Then split.

## 3. Who fills each argument

Every argument of the app function comes from exactly one place:

| From | Manifest field | Example |
|---|---|---|
| what the user says | `params` | product name, quantity, folder name |
| what is on screen now | `bound` (`from: "context.<name>"`) | the open product, the open folder |
| a constant at the call site | `fixed` | `source: "chat"` |

- **Identity is never a param.** The model must not fill `userId`, `accountId`, `token` or anything that
  says who the user is. Usually the app's API client adds the token itself, so the function needs nothing.
  If the function does take a user id, the binding reads it from the app's own auth store.
- A value the screen holds is a default the user may override ("add *this*" vs "add the red ones"):
  `{ "from": "context.current_product_id", "overridable_by": "product_name" }` when the model names it and a
  resolver turns the name into the ID, or `"overridable": true` when the model fills the same argument.
  A param with a bound default is not `required`.
- Keep `params` small. Each one is another chance for a wrong argument.

## 4. IDs and resolvers

The model doesn't know that "TOPIK" is `fld_8f2c`. It never fills an ID.

1. Have a `read` tool that lists the things with an id and a name (`list_folders` → `[{ id, name }]`). The
   app almost always loads this list somewhere; bind to that.
2. Declare a resolver: `"folder": { "tool": "list_folders", "id_field": "id", "name_field": "name" }`.
3. The tool takes the name (`folder_name`) and `resolve` turns it into the ID the function needs
   (`"folder_name": { "resolver": "folder", "to_param": "folderId" }`).

The SDK calls the resolver's read tool **with no arguments**, so its binding must work with none: default to
what the app shows now (the selected group or account), or list everything the user can see.

The SDK does the matching on the device: the same name or id, else an item whose name holds every word the user
said. One match runs. Several go to the model with their ids and the simple `output_fields` values of the list tool, so
list there what tells two items with the same name apart (size, price, date). Set
`"preload": true` on a resolver's read tool when the list is small and belongs to the user (folders, lists). A
preloaded tool runs with every message, on the sign-in page too. When the app answers a signed-out call by loading
the sign-in page again, the user's message is lost: the tool checks the app's own sign-in state first and throws.

## 5. Kind, confirmation, status

| Kind | Means | Confirmation | Status |
|---|---|---|---|
| `read` | gets data, changes nothing | `none` | `approved` |
| `navigate` | opens a screen | `none` | `approved` |
| `local` | only on the device (speak, copy, share sheet) | `none` | `approved` |
| `write` | creates or changes the user's data | `none` | `needs_review` |
| `destructive` | deletes, or changes in a way that's hard to undo | `confirm` | `needs_review` |

Unsure between `write` and `destructive`? Choose `destructive`. Anything that acts on many items at once
("clear the cart", "reset progress") is `destructive`. A `local` tool that changes saved data (a setting) is
`write`.

**Undo.** Add `undo_with` (format.md, "Undo") to a tool when the app has a function that puts back exactly what was there:

- two functions that are each other's reverse: `archive_order` and `unarchive_order`, with the same id from `args`;
- a function that sets a value: `set_cart_quantity`, `set_language`. It undoes itself with the old value from its result.
  When the app's function does not return the old value, the binding reads it first, with the app's own code, and adds it
  to the result.

Leave it out when:

- the reverse deletes something, or needs `confirm`;
- the change left the app: a message, an order, an invitation, a payment;
- the old value is not known, or the reverse takes away more than the change added (`add_to_cart` adds one,
  `remove_from_cart` removes all);
- the tool changes many items at once.

`undo_with` never takes the place of `confirm`.

## 6. Output allowlist

The function usually returns more than the agent needs, often with personal data. `output_fields` lists
only what the agent needs to answer or to take the next step: usually id, name, a count, a status, a price.
Never tokens, emails, phone numbers or internal flags unless the user's request is about them. Required on
every tool, of any kind: without the list, nothing of the result goes out, the assistant hears only that the tool
ran, and a `preload` does not run. (A `view` still gets the whole result; see 9.)

Each entry is a path that follows the shape the function returns:

```
{ id, name, price }                          →  "id", "name", "price"
{ data: { name, plan, card_number } }        →  "data.name", "data.plan"
{ items: [{ name, quantity, sku }], total }  →  "items[].name", "items[].quantity", "total"
```

- A path that ends at an object or a list sends all of it. Do that only when the agent needs every field inside.
- Never list only a wrapper (`data`, `result`, `items`, `response`): it sends everything. List the fields inside.
  The same holds next to other fields: `["data", "status"]` still sends everything in `data`, and the check
  does not warn about it.
- A tool whose result the agent doesn't need (most `navigate` tools): `"output_fields": []`. It sends nothing.
- For a card, an account or a document, list the label or the masked form the screen shows (`card_label`:
  "KB Bank •• 9012"), never the full number.
- Leave out IDs the agent doesn't pass on. A resolver finds an ID from a name on the device.
- A result that is plain text has no fields to pick, so it stays on the phone, also when it is an item of a list. When
  the agent needs the text, the binding returns an object with it (`{ status_text }`). Text that holds a JSON object
  or list is read and filtered like an object.

## 7. Names and descriptions

**Name:** `verb_object`, snake_case, in the user's words: `add_to_cart`, not `postCartItem` or `handleAdd`.

**Description:** what the model reads to choose the tool. 1–3 sentences: what it does in user terms, when to
use it rather than its nearest neighbour, and what it does *not* do if that's easy to confuse.

```
Good: "Add a product to the user's cart. Use when the user wants to buy or keep a product.
       Does not check out — the user does that in the app."
Bad:  "Calls the cart mutation."
```

**Param description:** the format and an example, from the app's own words: `"Product name as the user says
it, e.g. 'red sneakers'."`

## 8. What to bind to

Best first:

1. **The function the button's handler calls**: a store action, a mutation function, a service method.
   Auth, validation and screen refresh happen exactly as on a tap.
2. **The app's API client method.** If the screen refreshes a cache after calling it, the binding does the
   same refresh.
3. **A navigation call** for `navigate` tools (a navigation ref, the router).
4. **Raw HTTP**: only if nothing else exists. Say so in the review list.

A React hook can't be called outside a component. Bind to what it wraps (the mutation function, the store,
the service). If the logic only exists inside the component, don't copy it: put the action in `gaps`.

## 9. Views

Add a `view` to a tool whose result the user wants to *see*: products, a cart, orders, bookings. The chat
draws it as cards from the whole result, and the model doesn't repeat the items as text. Use the real field
names of the result. Set `open` when the app has a screen for that item, so a tap opens it. Format:
`format.md`.

## 10. Screen context

`context` in the manifest lists what the app tells the chat about the screen: `current_screen`, and the open
item's id and name (`current_product_id`, `current_product_name`): the confirmation card shows the name next to an id,
never the id. Only declared names go to the server and the model, so declare what the agent needs. The install step
makes the app send them.

## 11. What doesn't become a tool

- `gaps`: an action you found in the UI but couldn't trace to a function, or that only works as a
  multi-screen flow holding its state in the UI. Say why and where.
- `excluded`: payments, purchases, money; account deletion; password, login and auth changes; admin-only.
- An action that needs a permission prompt the first time (camera, microphone) is a tool; mention the
  permission in its description.

## 12. Checklist

The Osonai check (SKILL.md step 5) tests all of this. Go through it yourself only when the check can't be
reached.

**Errors** (the app's chat would refuse to open):

- `manifest_version` is 1; `app.name` is set; `tools` is a list; the manifest holds at most 256 KB.
- Every tool: a unique snake_case `name` of at most 64 characters, not starting with `osonai_`; a `description`;
  `kind` is `read`, `write`, `destructive`, `navigate` or `local`; `confirmation` is `none` or `confirm`;
  `status` is `approved`, `needs_review` or `rejected`; `params` is a JSON Schema object whose `required` names
  are all in `properties`.
- `destructive` tools have `confirmation: "confirm"`.
- `undo_with` only on `write` and `destructive` tools. It is `{ tool, bound }`; each `bound` entry is
  `{ "from": "args.<name>" }` or `{ "from": "result.<path>" }`. Its tool is a `write` tool with `confirmation: "none"`.
- `preload` only on `read` tools.
- No param says who the user is or carries a credential: `user_id`, `userId`, `token`, `access_token`,
  `session_id`, `password`, `api_key`, … (the whole name; `author` or `session_name` are fine).
- `bound`: each entry is `{ "from": "context.<name>" }`; `overridable` needs a param of the same name,
  `overridable_by` a param with that name; identity is never overridable; a bound param is not `required`.
- `resolve`: each entry names a param that exists, and is `{ resolver, to_param }` with a known resolver.
- `resolvers`: each has `tool`, `id_field` and `name_field`, and its tool is a `read` tool.
- A `view`'s `type` is `list` or `detail`, it has a `title`, and `layout` is `cards` or `rows`.

**Warnings** (fix them too):

- Names are `verb_object`: `add_to_cart`.
- Every tool has a non-empty `output_fields`, each entry is a path (`data.name`, `items[].name`), and the list is
  not only a wrapper (`data`, `result`, `items`, `response`).
- No param is an ID (`id`, `…_id`, `…Id`) unless `resolve` or `bound` fills it.
- `undo_with.bound` has every argument that the undo tool needs and no other, and each `args.<name>` is an argument of
  the change. A tool with `undo_with` is `approved` only when its undo tool is `approved`; else set it to
  `needs_review`. Never approve the undo tool yourself.
- `binding` has `target` and a known `call_type`; `sources` has at least one line.
- Every param has a `type` (or `enum`) and a `description`.
- No `approved` `read`, `navigate` or `local` tool is bound to a function that starts with a verb that
  changes data (`add…`, `set…`, `delete…`, `send…`, …): make it `write`, or leave it `needs_review`.
- Each `excluded` and `gaps` entry has `action` and `reason`.
