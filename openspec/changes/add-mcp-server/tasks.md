## 1. Core

- [x] 1.1 Ownership rules: `setSeverity` and `deleteThread` take an author
- [x] 1.2 Move review resolution, counts and located threads to `src/core/queries.ts`; CLI uses it

## 2. MCP server

- [x] 2.1 Add `@modelcontextprotocol/sdk` and `zod`
- [x] 2.2 `src/mcp/server.ts` with review, processing and writing tools
- [x] 2.3 `lreview mcp` subcommand (dynamic import)
- [x] 2.4 Tests through an in-memory MCP client

## 3. Extension, skill, docs

- [x] 3.1 Command *Register the MCP Server in Claude Code* (en/fr)
- [x] 3.2 Skill: prefer MCP tools, add a section on writing a review
- [x] 3.3 README, CHANGELOG, `install.sh`
