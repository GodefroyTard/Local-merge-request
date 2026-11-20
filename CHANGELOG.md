# Changelog

## 0.3.0

- MCP server (`lreview mcp`) giving Claude typed tools on reviews: list, show, create, close, reopen and delete reviews;
  reply, address and apply suggestions; and now write a review: create line or general threads, edit or delete its own
  messages and threads, change the severity of its own threads.
- Command *Register the MCP Server in Claude Code* (user scope).
- Claude can change the severity only of threads it started, delete a thread only when every message is its own, and
  delete a review only when it holds no user message.
- Working-tree reads and suggestion writes refuse paths outside the repository; thread paths are stored relative to
  the repository root, even when given as `./file` or as an absolute path.
- `lreview delete` follows the same rule as the MCP tool; `--as user` deletes any review.
- The Claude Code skill prefers the MCP tools and covers writing a review.

## 0.2.0

- Changed files shown as a folder tree (toggle back to a flat list from the view title bar).
- File context menu: open diff, open the working file, copy path, copy relative path.
- Changed files show their added/removed line counts and a colored status letter, like the Source Control view.
- Go to Definition, Peek and Find All References in review diffs, which language servers do not analyze: search-based
  (whole-word matches in the reviewed commit), so they work on commits that are not checked out.

## 0.1.0

First release.

- Local merge requests over any commit range (`from`..`to`, diffed from their merge-base), with frozen versions.
- Views: full diff of any version, interdiff between versions, in-progress (latest version + uncommitted changes).
- Comment threads in native diff editors: multi-line ranges, severities (blocking / suggestion / question),
  statuses (open / addressed / resolved), general comments, outdated detection across versions.
- ```` ```suggestion ```` blocks applied to the working tree when the commented code is unchanged.
- Viewed-file checkboxes, "open all files" in the multi-diff editor, live refresh.
- `lreview` CLI and a Claude Code skill so Claude can read, answer and address threads.
- English and French UI.
