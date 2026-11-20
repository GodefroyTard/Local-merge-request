import * as path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { version } from "../../package.json";
import {
  addMessage,
  addressThread,
  applySuggestion,
  createReview,
  createThread,
  deleteMessage,
  deleteReview,
  deleteThread,
  editMessage,
  NewAnchor,
  pickReview,
  refreshAll,
  refreshReview,
  ReviewError,
  setReviewState,
  setSeverity,
  SEVERITIES,
  showReview,
  STATUSES,
  Store,
  threadCounts,
} from "../core";

const AUTHOR = "claude";

const repo = z.string().optional().describe("Path inside the git repository. Defaults to the server's working directory.");
const reviewRef = z
  .string()
  .optional()
  .describe("Review id or unique prefix. When omitted, the only open review whose `to` ref resolves to HEAD.");
const threadRef = z.string().describe("Thread id or unique prefix.");
const body = z.string().describe("Markdown message. A ```suggestion block proposes replacement code for the anchored lines.");
const severity = z.enum(SEVERITIES as [string, ...string[]]);

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });

export function createServer(defaultRepo: string): McpServer {
  const server = new McpServer(
    { name: "local-merge-request", version },
    {
      instructions:
        "Local GitLab-style merge request reviews stored in the repository's .git directory and shown in VS Code by the " +
        "Local Merge Request extension. You act as author `claude`: you can write threads and messages, mark open threads " +
        "addressed, but never resolve or reopen a thread, and you only edit or delete your own content. Never commit while processing a review.",
    },
  );
  const open = (p?: string) => Store.open(path.resolve(defaultRepo, p ?? "."));
  const thread = async (p: string | undefined, ref: string) => {
    const store = await open(p);
    return { store, ...(await store.findThread(ref)) };
  };

  server.registerTool(
    "list_reviews",
    {
      description: "List local reviews (open ones unless `all`) with refs, versions and thread counts per status.",
      inputSchema: { repo, all: z.boolean().optional().describe("Include closed reviews.") },
      annotations: { readOnlyHint: true },
    },
    async (a) => {
      const store = await open(a.repo);
      const reviews = await refreshAll(store, a.all ?? false);
      const rows = [];
      for (const r of reviews) rows.push({ ...r, threadCounts: threadCounts(await store.listThreads(r.id)) });
      return json({ repository: store.repo, reviews: rows });
    },
  );

  server.registerTool(
    "show_review",
    {
      description:
        "Show a review and its threads (open and addressed by default) with message ids, the originally commented lines, " +
        "the thread's current location in the working tree (null location or `outdated` when the lines changed), and its applicable suggestion. " +
        "Edit code at the working-tree location, not at the anchor's original lines.",
      inputSchema: { repo, review: reviewRef, statuses: z.array(z.enum(STATUSES as [string, ...string[]])).optional() },
      annotations: { readOnlyHint: true },
    },
    async (a) => {
      const store = await open(a.repo);
      const statuses = (a.statuses ?? ["open", "addressed"]) as (typeof STATUSES)[number][];
      return json({ repository: store.repo, ...(await showReview(store, a.review, statuses)) });
    },
  );

  server.registerTool(
    "create_review",
    {
      description: "Create a review of `from`..`to` (any git refs; the diff starts at their merge-base, like a merge request).",
      inputSchema: {
        repo,
        from: z.string().describe("Base ref, e.g. main or origin/main."),
        to: z.string().describe("Reviewed ref, usually the current branch."),
        title: z.string().optional(),
      },
    },
    async (a) => json(await createReview(await open(a.repo), { from: a.from, to: a.to, title: a.title })),
  );

  for (const [name, state, description] of [
    ["close_review", "closed", "Close a review."],
    ["reopen_review", "open", "Reopen a closed review."],
  ] as const) {
    server.registerTool(name, { description, inputSchema: { repo, review: reviewRef }, annotations: { idempotentHint: true } }, async (a) => {
      const store = await open(a.repo);
      return json(await setReviewState(store, (await pickReview(store, a.review)).id, state));
    });
  }

  server.registerTool(
    "delete_review",
    {
      description:
        "Permanently delete a review and its threads, only when the user asked for it. Refused when the review holds messages " +
        "from the user: close it instead.",
      inputSchema: { repo, review: z.string().describe("Review id or unique prefix (required).") },
      annotations: { destructiveHint: true },
    },
    async (a) => {
      const store = await open(a.repo);
      const id = await store.resolveReviewId(a.review);
      await deleteReview(store, id, AUTHOR);
      return json({ deleted: id });
    },
  );

  server.registerTool(
    "create_thread",
    {
      description:
        "Comment a review. With `path`, the thread is anchored on lines `startLine`..`endLine` (1-based, inclusive) of the file " +
        "as it is in the working tree, or in recorded `version` when given (required for `side: old`). Without `path`, the comment is general.",
      inputSchema: {
        repo,
        review: reviewRef,
        severity: severity.describe("blocking: must be fixed; suggestion: improvement; question: needs an answer."),
        body,
        path: z.string().optional().describe("File path relative to the repository root."),
        startLine: z.number().int().positive().optional(),
        endLine: z.number().int().positive().optional().describe("Defaults to startLine."),
        side: z.enum(["new", "old"]).optional().describe("new (default): reviewed content; old: base content."),
        version: z.number().int().positive().optional().describe("Recorded version number; omit to comment the working tree."),
      },
    },
    async (a) => {
      const store = await open(a.repo);
      let review = await pickReview(store, a.review);
      if (review.state === "open") review = (await refreshReview(store, review.id)).review;
      let anchor: NewAnchor | undefined;
      if (a.path !== undefined) {
        if (a.startLine === undefined) throw new ReviewError("startLine is required with path");
        const side = a.side ?? "new";
        if (side === "old" && a.version === undefined) throw new ReviewError("version is required on the old side");
        anchor = {
          path: a.path,
          side,
          startLine: a.startLine,
          endLine: a.endLine ?? a.startLine,
          origin: a.version === undefined ? { kind: "worktree" } : { kind: "version", n: a.version },
        };
      } else if (a.startLine !== undefined || a.endLine !== undefined || a.side !== undefined || a.version !== undefined) {
        throw new ReviewError("path is required to anchor a thread on lines");
      }
      const t = await createThread(store, review, { severity: a.severity as (typeof SEVERITIES)[number], body: a.body, author: AUTHOR, anchor });
      return json({ review: review.id, thread: t });
    },
  );

  server.registerTool(
    "reply",
    { description: "Add a message to a thread. Does not change its status.", inputSchema: { repo, thread: threadRef, body } },
    async (a) => {
      const { store, reviewId, thread: t } = await thread(a.repo, a.thread);
      return json(await addMessage(store, reviewId, t.id, AUTHOR, a.body));
    },
  );

  server.registerTool(
    "address_thread",
    {
      description: "Mark an open thread addressed after fixing it, optionally with a message saying what changed. Only the user resolves threads.",
      inputSchema: { repo, thread: threadRef, body: body.optional() },
    },
    async (a) => {
      const { store, reviewId, thread: t } = await thread(a.repo, a.thread);
      return json(await addressThread(store, reviewId, t.id, AUTHOR, a.body ?? null));
    },
  );

  server.registerTool(
    "apply_suggestion",
    {
      description: "Apply the thread's applicable suggestion to the working tree (nothing is staged) and mark the thread addressed.",
      inputSchema: { repo, thread: threadRef },
    },
    async (a) => {
      const { store, reviewId, thread: t } = await thread(a.repo, a.thread);
      const plan = await applySuggestion(store, await store.readReview(reviewId), t, AUTHOR);
      return json({ thread: t.id, path: plan.path, startLine: plan.startLine, endLine: plan.endLine, replacement: plan.replacement });
    },
  );

  server.registerTool(
    "edit_message",
    { description: "Edit one of your own messages.", inputSchema: { repo, thread: threadRef, message: z.string().describe("Message id."), body } },
    async (a) => {
      const { store, reviewId, thread: t } = await thread(a.repo, a.thread);
      return json(await editMessage(store, reviewId, t.id, a.message, AUTHOR, a.body));
    },
  );

  server.registerTool(
    "delete_message",
    {
      description: "Delete one of your own messages. Deleting the last message of a thread deletes the thread.",
      inputSchema: { repo, thread: threadRef, message: z.string().describe("Message id.") },
      annotations: { destructiveHint: true },
    },
    async (a) => {
      const { store, reviewId, thread: t } = await thread(a.repo, a.thread);
      const updated = await deleteMessage(store, reviewId, t.id, a.message, AUTHOR);
      return json(updated ?? { deletedThread: t.id });
    },
  );

  server.registerTool(
    "set_severity",
    { description: "Change the severity of a thread you started.", inputSchema: { repo, thread: threadRef, severity } },
    async (a) => {
      const { store, reviewId, thread: t } = await thread(a.repo, a.thread);
      return json(await setSeverity(store, reviewId, t.id, a.severity as (typeof SEVERITIES)[number], AUTHOR));
    },
  );

  server.registerTool(
    "delete_thread",
    {
      description: "Delete a thread whose messages are all your own.",
      inputSchema: { repo, thread: threadRef },
      annotations: { destructiveHint: true },
    },
    async (a) => {
      const { store, reviewId, thread: t } = await thread(a.repo, a.thread);
      await deleteThread(store, reviewId, t.id, AUTHOR);
      return json({ deletedThread: t.id });
    },
  );

  return server;
}

/** Serves the tools over stdio until the client disconnects. */
export async function serveStdio(defaultRepo: string): Promise<void> {
  const server = createServer(defaultRepo);
  const closed = new Promise<void>((resolve) => {
    server.server.onclose = resolve;
  });
  await server.connect(new StdioServerTransport());
  await closed;
}
