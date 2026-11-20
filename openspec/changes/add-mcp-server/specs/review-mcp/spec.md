## Purpose

Exposes local reviews to Claude (and any MCP client) as typed tools, through a stdio MCP server started by `lreview mcp`.

## ADDED Requirements

### Requirement: MCP server
`lreview mcp` SHALL start an MCP server over stdio. Every tool SHALL act as author `claude`, accept an optional `repo` path (default: the server's working directory), accept review and thread identifiers or unique prefixes, return a JSON document on success, and report errors as tool errors without stopping the server.

#### Scenario: Error does not stop the server
- **WHEN** a tool is called with an unknown thread identifier
- **THEN** the call returns a tool error naming the identifier and the next call succeeds

### Requirement: Review tools
The server SHALL provide `list_reviews`, `show_review`, `create_review`, `close_review`, `reopen_review` and `delete_review`, with the same behaviour as the corresponding CLI commands, including implicit review resolution when the review is omitted. `show_review` SHALL return each thread with its messages (with identifiers), its current working-tree location or outdated marker, and its applicable suggestion.

#### Scenario: Show with implicit review
- **WHEN** `show_review` is called without a review and exactly one open review targets `HEAD`
- **THEN** it returns that review, its thread counts and its non-resolved threads

### Requirement: Processing tools
The server SHALL provide `reply`, `address_thread` and `apply_suggestion`, with the same behaviour and restrictions as `lreview reply`, `lreview address` and `lreview apply-suggestion`. No tool SHALL resolve or reopen a thread.

#### Scenario: Address
- **WHEN** `address_thread` is called on an open thread with a message
- **THEN** the thread gets a `claude` message and status `addressed`

### Requirement: Writing a review
The server SHALL provide `create_thread` (severity, Markdown body, optional `path`, `startLine`, `endLine`, `side` and `version`), `edit_message`, `delete_message`, `set_severity` and `delete_thread`. Without `path`, the thread SHALL be general. With `path` and no `version`, the thread SHALL be anchored on the new side of the working tree; with `version`, on that recorded version. Ownership rules of the review model SHALL apply.

#### Scenario: Comment the working tree
- **WHEN** Claude calls `create_thread` with `path: "src/a.py"`, lines 3–5 and severity `suggestion`
- **THEN** an open thread anchored on those working-tree lines is created with a `claude` message, and appears in the extension

#### Scenario: User content protected
- **WHEN** Claude calls `delete_thread` on a thread it started but the user replied to
- **THEN** the call fails and the thread is unchanged

### Requirement: Registration in Claude Code
The extension SHALL offer a command registering the server in Claude Code at user scope, using the installed `lreview` wrapper. When the wrapper is not installed it SHALL offer to install it first; when the `claude` command is unavailable or fails, it SHALL display the registration command and copy it to the clipboard.

#### Scenario: Claude Code missing
- **WHEN** the user runs the command and `claude` is not on the PATH
- **THEN** the extension shows the `claude mcp add` command and copies it
