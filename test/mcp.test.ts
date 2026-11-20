import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, test } from "vitest";
import { addMessage, createReview, createThread, Store } from "../src/core";
import { createServer } from "../src/mcp/server";
import { numbered, TestRepo } from "./helpers";

function setup() {
  const repo = TestRepo.create();
  repo.commit({ "src/a.py": numbered(30, "orig") });
  repo.git("checkout", "-q", "-b", "feat");
  repo.commit({ "src/a.py": numbered(30) });
  return repo;
}

async function connect(repo: TestRepo) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(repo.dir).connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { error: r.isError ? r.content[0].text : null, data: r.isError ? null : JSON.parse(r.content[0].text) };
  };
  const ok = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await call(name, args);
    expect(r.error).toBeNull();
    return r.data;
  };
  return { client, call, ok };
}

describe("MCP server", () => {
  test("lists the tools", async () => {
    const { client } = await connect(setup());
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(
      [
        "address_thread",
        "apply_suggestion",
        "close_review",
        "create_review",
        "create_thread",
        "delete_message",
        "delete_review",
        "delete_thread",
        "edit_message",
        "list_reviews",
        "reopen_review",
        "reply",
        "set_severity",
        "show_review",
      ].sort(),
    );
  });

  test("reviews: create, list, show with implicit review, close, reopen, delete", async () => {
    const repo = setup();
    const { ok, call } = await connect(repo);
    const review = await ok("create_review", { from: "main", to: "feat", title: "Feat" });
    expect((await ok("list_reviews")).reviews.map((r: { id: string }) => r.id)).toEqual([review.id]);
    const shown = await ok("show_review");
    expect(shown.review.id).toBe(review.id);
    expect(shown.threadCounts).toEqual({ open: 0, addressed: 0, resolved: 0 });
    expect((await ok("close_review", { review: review.id.slice(0, 6) })).state).toBe("closed");
    expect((await ok("list_reviews")).reviews).toEqual([]);
    expect((await ok("list_reviews", { all: true })).reviews).toHaveLength(1);
    expect((await ok("reopen_review", { review: review.id })).state).toBe("open");
    expect(await ok("delete_review", { review: review.id })).toEqual({ deleted: review.id });
    expect((await call("show_review")).error).toMatch(/no open review/);
  });

  test("writes a review: working-tree, version and general threads", async () => {
    const repo = setup();
    const { ok, call } = await connect(repo);
    await ok("create_review", { from: "main", to: "feat" });
    repo.write("src/a.py", "inserted\n" + numbered(30));
    const wt = await ok("create_thread", { severity: "suggestion", body: "rename", path: "src/a.py", startLine: 1, endLine: 2 });
    expect(wt.thread.anchor).toMatchObject({ path: "src/a.py", side: "new", lines: ["inserted", "line 1"], origin: { kind: "worktree" } });
    expect(wt.thread.messages[0].author).toBe("claude");
    const old = await ok("create_thread", { severity: "question", body: "why?", path: "src/a.py", startLine: 3, side: "old", version: 1 });
    expect(old.thread.anchor).toMatchObject({ side: "old", startLine: 3, endLine: 3, lines: ["orig 3"] });
    const general = await ok("create_thread", { severity: "blocking", body: "missing tests" });
    expect(general.thread.anchor).toBeNull();
    expect((await call("create_thread", { severity: "blocking", body: "x", startLine: 2 })).error).toMatch(/path is required/);
    expect((await call("create_thread", { severity: "blocking", body: "x", path: "src/a.py", startLine: 2, side: "old" })).error).toMatch(/version/);
    expect((await call("create_thread", { severity: "blocking", body: "x", path: "src/a.py", startLine: 99 })).error).toMatch(/invalid line range/);
    expect((await call("create_thread", { severity: "urgent", body: "x" })).error).toBeTruthy();
    const shown = await ok("show_review");
    expect(shown.threads).toHaveLength(3);
    expect(shown.threads.find((t: { id: string }) => t.id === wt.thread.id).location).toMatchObject({ path: "src/a.py", startLine: 1, endLine: 2 });
  });

  test("edits and deletes only its own content", async () => {
    const repo = setup();
    const { ok, call } = await connect(repo);
    await ok("create_review", { from: "main", to: "feat" });
    const { thread } = await ok("create_thread", { severity: "suggestion", body: "nit" });
    const edited = await ok("edit_message", { thread: thread.id, message: thread.messages[0].id, body: "nit, edited" });
    expect(edited.messages[0]).toMatchObject({ body: "nit, edited", editedAt: expect.any(String) });
    expect((await ok("set_severity", { thread: thread.id, severity: "blocking" })).severity).toBe("blocking");

    const store = await Store.open(repo.dir);
    const review = (await store.listReviews())[0];
    const userThread = await createThread(store, review, { severity: "blocking", body: "fix", author: "user" });
    expect((await call("edit_message", { thread: userThread.id, message: userThread.messages[0].id, body: "x" })).error).toMatch(/only the author/);
    expect((await call("delete_message", { thread: userThread.id, message: userThread.messages[0].id })).error).toMatch(/only the author/);
    expect((await call("set_severity", { thread: userThread.id, severity: "question" })).error).toMatch(/threads it started/);
    expect((await call("delete_thread", { thread: userThread.id })).error).toMatch(/all its own/);

    const reply = await ok("reply", { thread: thread.id, body: "second" });
    expect(await ok("delete_message", { thread: thread.id, message: reply.messages[1].id })).toMatchObject({ id: thread.id });
    expect(await ok("delete_thread", { thread: thread.id })).toEqual({ deletedThread: thread.id });
    expect((await store.listThreads(review.id)).map((t) => t.id)).toEqual([userThread.id]);
  });

  test("processes a review: reply, address, apply suggestion, never resolve", async () => {
    const repo = setup();
    const { ok, call } = await connect(repo);
    const store = await Store.open(repo.dir);
    const review = await createReview(store, { from: "main", to: "feat" });
    const anchor = { path: "src/a.py", side: "new" as const, startLine: 2, endLine: 2, origin: { kind: "version" as const, n: 1 } };
    const q = await createThread(store, review, { severity: "question", body: "why?", author: "user" });
    const s = await createThread(store, review, { severity: "suggestion", body: "```suggestion\nLINE 2\n```", author: "user", anchor });

    expect((await ok("reply", { thread: q.id, body: "because" })).status).toBe("open");
    const applied = await ok("apply_suggestion", { thread: s.id.slice(0, 8) });
    expect(applied).toMatchObject({ path: "src/a.py", startLine: 2, endLine: 2 });
    expect(repo.read("src/a.py").split("\n")[1]).toBe("LINE 2");
    expect(repo.status()).toBe("M src/a.py");
    expect((await ok("address_thread", { thread: q.id, body: "done" })).status).toBe("addressed");
    expect((await store.readThread(review.id, s.id)).status).toBe("addressed");

    expect((await call("address_thread", { thread: "nope" })).error).toMatch(/no thread matches/);
    expect((await ok("list_reviews")).reviews[0].threadCounts).toEqual({ open: 0, addressed: 2, resolved: 0 });
  });

  test("refuses files outside the repository", async () => {
    const repo = setup();
    const { ok, call } = await connect(repo);
    const review = await ok("create_review", { from: "main", to: "feat" });
    writeFileSync(path.join(repo.dir, "..", "outside.txt"), "one\ntwo\n");
    symlinkSync(path.join(repo.dir, "..", "outside.txt"), path.join(repo.dir, "link.txt"));
    for (const p of ["../outside.txt", path.join(repo.dir, "..", "outside.txt"), "/etc/hostname", "link.txt", "src/../../outside.txt"]) {
      expect((await call("create_thread", { severity: "suggestion", body: "x", path: p, startLine: 1 })).error).toMatch(/outside the repository/);
    }

    // A thread forged on disk with an escaping path cannot write outside either.
    const store = await Store.open(repo.dir);
    const forged = await createThread(store, await store.readReview(review.id), { severity: "suggestion", body: "```suggestion\nPWNED\n```", author: "user" });
    await store.updateThread(review.id, forged.id, (t) => ({
      ...t,
      anchor: { path: "../outside.txt", side: "new", startLine: 1, endLine: 1, lines: ["one"], origin: { kind: "version", n: 1 } },
    }));
    expect((await call("apply_suggestion", { thread: forged.id })).error).toBeTruthy();
    expect(readFileSync(path.join(repo.dir, "..", "outside.txt"), "utf8")).toBe("one\ntwo\n");
  });

  test("normalizes paths to repository-relative ones", async () => {
    const repo = setup();
    const { ok } = await connect(repo);
    await ok("create_review", { from: "main", to: "feat" });
    for (const p of ["./src/a.py", "src//a.py", path.join(repo.dir, "src", "a.py"), "src/../src/a.py"]) {
      expect((await ok("create_thread", { severity: "question", body: p, path: p, startLine: 1 })).thread.anchor.path).toBe("src/a.py");
    }
    expect((await ok("create_thread", { severity: "question", body: "v1", path: "./src/a.py", startLine: 1, version: 1 })).thread.anchor.path).toBe(
      "src/a.py",
    );
  });

  test("deletes a review only when it holds no user message", async () => {
    const repo = setup();
    const { ok, call } = await connect(repo);
    const review = await ok("create_review", { from: "main", to: "feat" });
    const { thread } = await ok("create_thread", { severity: "question", body: "why?" });
    const store = await Store.open(repo.dir);
    await addMessage(store, review.id, thread.id, "user", "because");
    expect((await call("delete_review", { review: review.id })).error).toMatch(/close it instead/);
    expect(await store.readReview(review.id)).toBeTruthy();
    const mine = await ok("create_review", { from: "main", to: "feat", title: "mine" });
    await ok("create_thread", { review: mine.id, severity: "question", body: "only me" });
    expect(await ok("delete_review", { review: mine.id })).toEqual({ deleted: mine.id });
  });

  test("repo argument targets another repository", async () => {
    const repo = setup();
    const other = setup();
    const { ok } = await connect(repo);
    await ok("create_review", { repo: other.dir, from: "main", to: "feat" });
    expect((await ok("list_reviews")).reviews).toEqual([]);
    expect((await ok("list_reviews", { repo: other.dir })).reviews).toHaveLength(1);
  });
});
