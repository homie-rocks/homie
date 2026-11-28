# A studio's own commands

A command is a Markdown file in the studio's own repository, `.opencode/commands/<name>.md`:

```md
---
description: What is open, and what to do next
---
Read notes/state.md and ISSUES.md at the studio's root. Answer in two lines: the one open thing that matters most, and what you will do about it next.
```

A person runs one by typing its slash and its name (`/state`). The file belongs to the studio, not to the toolkit and not to Homie: it lives in the studio's repository, it is edited there, and it moves with the repository. It is a plain Markdown file with a `description` in its frontmatter and an instruction in its body; nothing has to be registered for it to exist.

## Where a command can run, as of 0.58.30

**Running one from a chat is Managed-only.** The file is the studio's own and can sit in any studio's repository, but the thing that *runs* it is an agent harness, and this package does not ship one. In 0.58.30 this package has no `.opencode` directory, nothing in it reads `commands/`, and the tool that runs a command (`studio_command`) lives in the Managed agent, which is not part of this package.

So on a self-hosted studio a command file is **inert**: nothing reads it. Nothing refuses it, nothing warns, and nothing happens when someone types its slash. Keep them in the repository if they are useful to you as notes, or because the runner may be shared later — but do not expect one to do anything here today.

This is a classification, not a status. It says which side the runner is on in the version named above; it says nothing about whether any particular deployment is serving anything.

## For maintainers: a tool surface is what is registered, not what is catalogued

Tools are offered to a model by what the plugin registers when it loads. A generated catalogue sitting beside that registration lists the tools some other code builds — so a tool registered *beside* the catalogue is invisible to any count taken from the catalogue, and the count is then wrong by exactly the number of such tools, with no error to show for it.

Count the registration, never the catalogue. The same goes for a doc, a review, or a verification that states how many tools there are.

`studio_command` is one such tool: it is registered beside the catalogue, so the catalogue is not the place to look for it, and a number taken from the catalogue is one short of the surface while it exists.
