---
description: "A role system for dsh — stay in control of every session: visually define role cards (AGENTS.md, model, tools, skills, MCP); new sessions and team Lead-created members both come from predefined role cards, with a minimal group chat that keeps every message clear."
kind: "package-reference"
---

<!-- 中文版：[README.md](README.md) -->

# dsh-agent-team-roles

Define a set of **role cards** for dsh agent teams: each card is a separate, selectable agent
preset, plus two session tabs — "Roles" for settings and "Chat" for the team message flow. New
sessions and team Lead-created members both start from a role card and are assembled as it end to
end. It only extends public interfaces; not a byte of dsh itself is patched.

![New session: pick a member (role) and the session is assembled as that role](https://raw.githubusercontent.com/StarSpacePX/dsh-agent-team-roles/main/docs/screenshots/new-session.png)

![Chat tab: member states, the role dependency graph, the team message flow](https://raw.githubusercontent.com/StarSpacePX/dsh-agent-team-roles/main/docs/screenshots/chat.png)

![Role settings: capability switches and a per-role model](https://raw.githubusercontent.com/StarSpacePX/dsh-agent-team-roles/main/docs/screenshots/roles.png)

## What it does

| Capability | In one line |
| --- | --- |
| A role is a preset | Each role registers as its own preset, listed next to the built-in `standard` / `cordis` / `ptc` / `minimal` |
| Switch-based settings | Filter, "only rows this role changed", whole-category tri-state switches, collapsible groups; one gesture becomes one batched request |
| Reference, never invent | A role's capability rows come from the presets the deployment has **right now**; a role only flips switches on existing rows |
| Per-role AGENTS.md | The role's own copy replaces the global prompt while the project chain still loads; a dedicated plugin-page switch picks the bundled loader or the official row |
| Skills per role | Skill rows and their order are stored per role and assembled on the host side once |
| Model per role | Each role can set its own provider / model / reasoning effort; leave empty to follow the template |
| MCP switches | Off means that role's agent cannot see that MCP server's tools (a visibility filter, not another connection) |
| Team switch and member binding | `set-team` starts the team runtime; `bindMembers` binds a new member to the role of the same name |
| "Chat" tab | One message flow across the whole team without switching sessions; read-only projection, no external database |
| `@member` dispatch | The Lead sees every member; `@name` delivers straight to that member; task-board changes wake the Lead |
| Member picker for new sessions | New Session first opens the role's member candidates (+ "Default"); picking one assembles the new session as that role — preset, model, skills, MCP/tool switches and the role's `AGENTS.md`; a third sub-plugin with its own switch |

## Install

```powershell
dsh plugin --profile web add github:StarSpacePX/dsh-agent-team-roles
```

Then **restart dsh**. New host-side code only exists in a new process; hot reload covers the client
side only.

This command installs the plugin into the profile and **adds it to `dsh.profile.bundles`** for you
(no need to edit the profile's `package.json` by hand). When installing from a git URL, pnpm blocks
install-time build scripts by default; the error prints the `allowBuilds` entry to put into
`<DSH_HOME>/profiles/web/pnpm-workspace.yaml`. Copy it, then run the command again.

For local development you can install the directory directly:

```powershell
dsh plugin --profile web add link:D:/path/to/dsh-agent-team-roles
```

To check the install: does `GET /state` contain a `team` section? If yes, the host side runs the new
code.

## Quick start

1. Open the "**Roles**" tab in the session tab bar.
2. Turn on "**Enable agent team**". This selects the team bundle and turns on member binding at once.
   Both steps report either "applied" or "saved, takes effect after restarting dsh".
3. Click "**New role**". It starts from the deployment's current preset; use the capability table to
   switch tools / skills / MCP. Role ids get the `team-` prefix by default.
4. Assign that preset to a member. The "Chat" tab then shows the team message flow.
5. Click "New session": pick a member to assemble the session as that role, or "Use default" to keep
   the official behavior; cancelling creates nothing.

## Configuration

All of it lives in the profile's `cordis.patch.yml`, under `config:`:

| Key | Default | Meaning |
| --- | --- | --- |
| `dir` | `null` | Role data directory; empty means `<DSH_HOME>/agent-team-roles` |
| `prefix` | `"team-"` | Preset id prefix for new roles, so they cannot collide with built-in presets |
| `bindMembers` | `false` | Force member binding on; **restart dsh after changing it** |
| `home` | `null` | dsh data root; usually leave empty — `DSH_HOME` or `~/.dsh` is used |

```yaml
# <DSH_HOME>/profiles/web/cordis.patch.yml
config:
  prefix: team-
  bindMembers: false
```

Details: [docs/配置项.md](docs/配置项.md) (Chinese).

## Data and uninstall

- Everything lives in `<DSH_HOME>/agent-team-roles/`: `roles.json` as the index, plus one
  `<id>/role.json` and `<id>/AGENTS.md` per role.
- The plugin does **not** touch the dsh package, shipped presets, or `~/.dsh/settings.yaml`.
- **Uninstalling keeps the data.** To wipe it: remove the plugin, restart dsh, then delete the
  `agent-team-roles/` directory.
- Backup is a copy of that directory; restore puts it back and restarts dsh.

## Docs

All reference pages live in [`docs/`](docs/README.md) (Chinese); its index lists them. The three you
will actually need: [配置项](docs/配置项.md) (configuration), [启用与成员绑定](docs/启用与成员绑定.md)
(team switch and member binding), [日志](docs/日志.md) (logging).


## Development

```powershell
npm test              # full test suite
npm run test:drift    # build-artifact consistency only
npm run build:client  # rebuild lib/client.js after editing src/client/**
npm run accept:live   # live acceptance probe
```

## License

[MIT](LICENSE).
