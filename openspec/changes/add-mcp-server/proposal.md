## Why

Claude can only reach local reviews through the `lreview` CLI, which covers processing a review (show, reply, address, apply a suggestion) but not writing one: Claude cannot comment lines, edit or delete what it wrote, or change a severity. Shelling out also loses structure: Claude parses text output and builds quoting-sensitive command lines. Native MCP tools give Claude typed, discoverable operations on reviews, from Claude Code or any MCP client.

## What Changes

- New `lreview mcp` subcommand: a stdio MCP server exposing review operations as tools, always acting as author `claude`.
- Tools cover the existing CLI operations (list, show, create, close, reopen, delete reviews; reply, address, apply a suggestion) plus new ones: create a thread (anchored or general), edit and delete one's own messages, change a thread's severity, delete a thread.
- Authorship rules in the core model: `claude` changes severity only on threads it started, and deletes a thread only when every message is its own. It still never resolves or reopens a thread.
- Extension command *Register the MCP Server in Claude Code*: runs `claude mcp add --scope user` on the installed `lreview` wrapper, or shows the command to run.
- The Claude skill prefers the MCP tools when available and keeps the CLI as fallback; it gains a section on reviewing code (creating threads).

## Capabilities

### New Capabilities
- `review-mcp`: the MCP server, its tools and their registration in Claude Code.

### Modified Capabilities
- `review-model`: authorship rules for severity changes and thread deletion.

## Impact

- New runtime dependencies `@modelcontextprotocol/sdk` and `zod`, bundled into `dist/cli.js` (loaded only by `lreview mcp`).
- No storage format change: existing reviews and threads are read and written as before.
