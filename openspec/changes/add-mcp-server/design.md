## Context

`src/core` already implements every operation (threads, messages, severity, suggestions, reviews) with authorship checks for messages and statuses. The CLI (`src/cli`) wraps a subset. The extension watches `.git/local-reviews` and refreshes on disk changes, so writes from another process appear live.

## Goals / Non-Goals

**Goals:** typed MCP tools for Claude, sharing the core and the CLI's review resolution; Claude can write a review, not only process one; one-click registration in Claude Code.

**Non-Goals:** driving the VS Code UI (opening editors) from Claude; new CLI commands for the new operations; acting as `user` through MCP.

## Decisions

- **Stdio server inside the CLI bundle** (`lreview mcp`) rather than a server hosted by the extension: works without VS Code running, reuses the CLI wrapper that the extension already installs and keeps up to date, no port or auth to manage. The SDK is loaded through a dynamic import so other commands do not pay its startup cost.
- **Official SDK** (`@modelcontextprotocol/sdk` + `zod`) rather than hand-written JSON-RPC: protocol versions and schema generation stay correct for free.
- **Author fixed to `claude`**: the MCP server has no equivalent of `--as user`, so a model can never resolve or reopen threads.
- **Repository per call**: every tool takes an optional `repo` path, defaulting to the server's working directory (the Claude Code project). Reviews and threads accept an id or unique prefix; the review is optional where the CLI allows it, with the same implicit resolution (only open review targeting `HEAD`).
- **Anchoring new threads**: by default on the working tree's new side, since that is the content Claude reads; `version` targets a recorded version, required for `side: "old"`. Without `path`, the thread is general.
- **Ownership rules in the core**, not in the MCP layer, so the CLI and extension get the same guarantees: severity change requires the thread's first message to be from the author; thread deletion requires every message to be from the author; review deletion requires no message from anyone else. `user` keeps all rights.
- **Containment**: working-tree reads and suggestion writes go through `Store.workingFile`, which normalizes paths to repository-relative POSIX form (absolute paths inside the repository included) and refuses paths escaping the repository (symbolic links included). The extension never produced such paths, but MCP tools take free-form paths from a model.
- **Locked deletions**: thread deletion re-checks its guard (ownership, emptiness) under the thread's lock, so a concurrent reply from VS Code is never deleted with the thread.
- **Shared review queries**: review resolution, thread counts and located threads move from `src/cli/run.ts` to `src/core/queries.ts`, used by both front ends.
- **Registration**: the extension runs `claude mcp add --scope user local-merge-request -- <lreview wrapper> mcp`. If the wrapper is not installed, it proposes to install it first; if `claude` is missing or fails, it shows the command and copies it.

## Risks / Trade-offs

- Bundle size of `dist/cli.js` grows (SDK + zod) → acceptable, the file is local; startup unaffected for non-MCP commands thanks to the dynamic import.
- A Claude-created thread with a user reply can no longer be deleted by Claude → intended: user content is never deleted by Claude.
