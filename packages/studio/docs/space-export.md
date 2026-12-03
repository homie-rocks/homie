# The `./space` export

A studio may name its own 3D space in `package.json`:

```json
{ "exports": { "./space": "./space/src/space.js" } }
```

The file is resolved from that string and from nothing else — not from a header, not from a filename
convention. The loader reads `package.json` through the studio's own workspace, strips a leading `./`, and
refuses an absolute path, an empty segment, or any `..` or dot-prefixed segment; the entry must equal the
requested path exactly (`managed/src/identity/control.mjs:1295-1307`, read at `911fa035`). A non-owner member of
a studio may read exactly two files — `package.json` and the one the export names (`:300`) — because the chat
home loads those two before it draws anything of the studio's own.

## Managed-only, and stated as such

The authoring tool (`studio_space`) and the renderer are **Managed's**. A self-hosted studio built on
`@homie-rocks/studio` is not owed a writer: declaring the export is the whole of the studio's side of the
contract. Nothing in this package reads `./space` or ships a tool that writes one — zero occurrences of
`"./space"` anywhere under `packages/studio`, and 47 tools in `lib/mcp-tools.mjs`, none of them about the space.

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

The loader above was read at source, at managed `911fa035`: `spaceSource` is
`managed/src/identity/control.mjs:1295-1307`, and the two-file gate is `:300`.

The site's side was read at box `5674c589`. `box sites/homie.rocks/src/chat/room3d/studio-code.ts:75-86` is the
**loader**, not the drawing: it reads `package.json`, takes `exports["./space"]`, normalises it at `:81-84` — strip a
leading `./`, then refuse an absolute path or any empty, `..` or dot-prefixed segment — and fetches that entry. What
*draws* the space is `scene.ts` and `team-room.tsx` beside it; this document does not speak for them.
