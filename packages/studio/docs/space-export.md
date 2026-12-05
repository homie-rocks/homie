# The `./space` export

A studio may name its own 3D space in `package.json`:

```json
{ "exports": { "./space": "./space/dist/space.js" } }
```

## Served, not built

The published package's `exports` map does **not** name `./space`, and that is fine — nothing in the toolkit needs
to. The chat home's room reads the studio's own `package.json` through the studio's workspace route, takes the
string at `exports["./space"]`, fetches **that file as text**, and `import()`s it from a Blob URL
(`studio-code.ts:172-177`: `URL.createObjectURL(new Blob([code], …))`, then `await import(url)`). Nothing is
bundled and nothing is transpiled, so **`src` and `dist` must stay byte-identical**: whatever the file says is
what the browser runs. `homie-studio build` never writes a `space/` folder into `site/dist` — `lib/build.mjs`
writes `site/dist/games/…`, `_site/…`, `_studio/…`, `music/…`, `videos/…` and the files of `site/public`, and
nothing else.

A studio can therefore wire a space with no edits to homie: write the file, name it in its own `package.json`,
and the room picks it up.

## How the export is found and checked

`runStudioCode` — box `sites/homie.rocks/src/chat/room3d/studio-code.ts:247` — does this, in order:

| step | line at `703472cd` | what it does |
|---|---|---|
| base URL | `:250` | `/your-studios/<id>/chat/workspace/` on the page's own origin (the owner-only workspace route) |
| `package.json` | `:253` | read; a failure is reported by name, never swallowed |
| the export | `:257` | `pkg?.exports?.['./space']`; a non-string means "this studio has no space", and the room stays the default office |
| normalise | `:264` | strip one leading `./` |
| refuse | `:266` | empty, absolute, `..`, or any dot-prefixed segment |
| the file | `:268` | fetched from the same route, each segment encoded |
| run | `:274` → `:172` | Blob URL, `import()`, `mod.default.setup(ctx)` |

The default export must be `{ setup(ctx) }`. `ctx` is `THREE`, `scene`, `camera`, `renderer`, `state` /
`onStateUpdate`, `engine`, `onFrame`, `bodies`, `bot`, `player`, `net` (`:184-203`). `setup` may return a function
that undoes what it did. With no `./space` export the room stays the default office — the same for every studio.

## What is wired today — and what is not

`./space` is the **only** studio extension point the room calls. `team-room.tsx:93` imports `runStudioCode`;
`:1016` and `:1132` call it. That is what draws on `hq.homierocks.dev`.

**Parts are not wired.** At `703472cd` each of these is a definition with no caller anywhere under
`sites/homie.rocks/src`:

- `readScene` — `studio-parts.ts:145`; one hit in the tree, its own definition.
- `readStudioParts` — `:54`; `readOwnPart` — `:88`; `createStudioSpace` — `:163`; `loadStudioWorld` — `:138`.
- `setStudioSpace` — `scene.ts:3317` (declared `:210`); no caller outside `scene.ts`.

So a `parts/<id>/part.json` with a model, and a `chat-room` scene row placing it, draw nothing today: the row is
not even read, and the code that would place it is never called. Do not treat parts as a route to a room prop
until that page wiring exists. (Kept as failure family 17: an exported symbol is not a feature — for any "a
studio can do X" claim, name the call site, not the definition.)

## Managed-only, and stated as such

The authoring tool (`studio_space`) and the renderer are **Managed's**, and so are the room and the workspace
route it reads through — they live on homie.rocks. A self-hosted studio built on `@homie-rocks/studio` is not
owed a writer: declaring the export is the whole of the studio's side of the contract. On a self-hosted site
`./space` is inert — nothing breaks, nothing draws, because there is no room there. Nothing in this package
reads or writes a space: zero occurrences of `"./space"` in its code (outside this document and the changelog),
47 tools in `lib/mcp-tools.mjs` and none of them about the space, and no `space/` in what `build` writes.

If you run your own studio on your own Cloudflare account and want a 3D space, write the file and the export by
hand. The Managed authoring tool is the convenient path, not a requirement.

## A space that exists is the owner's

Whoever wrote a `space/` owns it. A folder holding some of the starter files and not the rest is an unfinished
space, not an empty one: the Managed authoring tool refuses to top it up and names what is present and what is
missing, and nothing in this package writes into a space at all. Finish it by hand, or delete it and start
again — those are the two honest options, and neither is silent.

## Words

In this package **"room"** means a multiplayer game room — see `docs/rooms-milestone-2-notes.md`,
`room.view.radiusM`, seats and gates. The chat home's space is **"the 3D space"** or **"the `./space` export"**,
never "the room".

## Provenance

Every line above was read at the commit named, not inferred from the working tree.

- **box `703472cd2d0886d33ca1cb8b53bdeeb0687bf665`** (2026-12-05) — `sites/homie.rocks/src/chat/room3d/studio-code.ts`
  (`runStudioCode` `:247`, route `:250`, `package.json` `:253`, export `:257`, normalisation `:264-266`, file `:268`,
  `applyCode` `:172` and its Blob import `:174-177`, `ctx` `:184-203`), `team-room.tsx` (`:93`, `:1016`, `:1132`),
  `studio-parts.ts` (`:54`, `:88`, `:138`, `:145`, `:163`), `scene.ts` (`:210`, `:3317`).
- **managed `c12f957ceb697dcf9c631b976dbefee02319e3bf`** (2026-12-05) — `src/identity/control.mjs`: the non-owner
  gate `:381-400` (a member who may see the room may fetch exactly two files, `package.json` and the one its
  `exports["./space"]` names, because the room loads those two before it draws anything of the studio's own),
  `spaceAllowed` `:1468`, `spaceSource` `:1475`, `spaceEntryOf` `:1482`, `spaceTarget` `:1490` with the same
  normalisation at `:1492-1494` the site applies at `studio-code.ts:264-266`, so the two cannot disagree about
  which file that is.
- **`@homie-rocks/studio@0.58.33`** (the published tarball, 670 files) — `exports["./space"]` absent; zero
  `"./space"` in its code outside this document and `CHANGELOG.md`; `lib/build.mjs` writes no `space/`; 47 tool
  entries in `lib/mcp-tools.mjs`, none about the space.

One note for whoever edits managed next: managed's own comments cite `box room3d/studio-code.ts:81-84` and
`:75-86`, which are stale at `703472cd` — the normalisation is `:264-266` and the loader `:247-274`. Left as a
note because managed is not this package.
