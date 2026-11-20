---
name: local-merge-request
description: Work with local reviews (GitLab-style merge request threads stored in .git/local-reviews by the Local Merge Request VS Code extension) - process them (fix blocking/suggestion threads, answer questions, mark threads addressed) or write one (comment lines of a branch). Use when the user says "traite la review", "traite les commentaires", "process the review", "réponds à ma review", "fais une review", "commente la branche", or mentions lreview / local review / local merge request.
---

# Local reviews

Review threads live in the repository's `.git/local-reviews/` and are shown live in VS Code by the Local Merge Request
extension. Never read or write those files directly.

**Tools.** Prefer the MCP tools of the `local-merge-request` server (`list_reviews`, `show_review`, `create_review`,
`create_thread`, `reply`, `address_thread`, `apply_suggestion`, `edit_message`, `delete_message`, `set_severity`,
`delete_thread`, `close_review`, `reopen_review`, `delete_review`). When they are not available, use the `lreview` CLI:
`list`, `show`, `create`, `reply`, `address`, `apply-suggestion`, `close`, `reopen`, `delete` (writing threads is MCP only).
The commands below show both forms.

You act as author `claude`: you can never resolve or reopen a thread (only the user does), and you only edit, delete or
change the severity of threads and messages you wrote. You can delete a review only if it holds no message from the
user (close it otherwise), and only when asked. Do not use `lreview --as user`.

## Find the review

`show_review` / `lreview show [review]` without a review picks the only open review whose `to` ref is the current HEAD.
If it reports an ambiguity, pick the review matching the user's request or ask. `list_reviews` / `lreview list` lists
them with thread counts. Pass `repo` / `--repo <path>` when working outside the current repository.

Each thread comes with its id, severity, status, messages (with ids), the originally commented lines, and its
**current location in the working tree** (or outdated), plus the applicable suggestion if any. Edit code at the
current location, not at the original line numbers.

## Process a review

Handle every `open` thread, in one pass:

| Severity | What to do |
|---|---|
| `blocking`, `suggestion` | Fix the code. If the thread has an applicable suggestion and it is right, apply it (`apply_suggestion` / `lreview apply-suggestion <thread>`) instead of editing by hand. Then `address_thread` with what you changed (`lreview address <thread> "<what>"`). |
| `question` | Answer only (`reply` / `lreview reply <thread> "<answer>"`). Leave the thread open; change code only if the question explicitly asks for it. |

- If you disagree, or need a decision from the user, reply with your argument and leave the thread `open`.
- For an outdated thread, read the original lines and messages, find where that code now lives, and handle it the same way; say so in your reply.
- Skip threads already `addressed` or `resolved` unless the user reopened them (they then show as `open`).
- Replies are Markdown; keep them short and concrete (what changed, where). With the CLI, pass long messages on stdin:
  `lreview reply <thread> - <<'EOF' ... EOF`.

End with one line per thread in the chat: id, severity, what you did (fixed / applied suggestion / answered /
disagreed - waiting for you), files touched.

## Write a review

When asked to review a branch or your own work:

1. Reuse the open review targeting the branch, or create one (`create_review` with `from` = the base branch, usually
   the target of `origin/HEAD`, and `to` = the branch).
2. Read the diff (`git diff <from>...<to>`, plus uncommitted changes if relevant).
3. Comment with `create_thread`: `path` + `startLine`/`endLine` as they are **in the working tree** (default), or add
   `version` to target a recorded version (required for `side: "old"`, the base content). Without `path`, the comment
   is general. One thread per issue; severity `blocking` (must change), `suggestion` (improvement) or `question`.
   Propose replacement code for the anchored lines with a ```` ```suggestion ```` block when it is short and certain.
4. Fix your own threads with `edit_message`, `set_severity`, `delete_message` or `delete_thread` if you got them wrong.
5. Summarize in the chat: number of threads per severity and the main points. Do not fix the code yourself unless asked:
   the user reads the threads in VS Code first.

## Constraints

- Do NOT commit, stage, stash, push or switch branches while processing a review. Fixes stay uncommitted; the user
  reviews them in the extension's in-progress view and commits.
- Do NOT run token-consuming test suites (e.g. `poe evals`) without asking. Fast local unit tests are fine when relevant.
- Respect the repository's own instructions (CLAUDE.md / AGENTS.md).
