import { describe, expect, test } from "vitest";
import { findOccurrences, Occurrence, pickDefinitions } from "../src/core/navigation";
import { lines, TestRepo } from "./helpers";

const where = (os: Occurrence[]) => os.map((o) => `${o.path}:${o.line}:${o.column}${o.definition ? " def" : ""}`);

const definitionsIn = async (content: string, word: string) => {
  const repo = TestRepo.create();
  const sha = repo.commit({ "f.txt": content });
  return (await findOccurrences(repo.dir, sha, word)).filter((o) => o.definition).map((o) => o.text.trim());
};

describe("findOccurrences", () => {
  test("searches the commit, not the working tree or the current branch", async () => {
    const repo = TestRepo.create();
    repo.commit({ "lib.py": lines("def score(x):", "    return x") });
    repo.git("checkout", "-q", "-b", "feat");
    const head = repo.commit({ "app.py": lines("from lib import score", "", "total = score(1) + score(2)") });
    repo.git("checkout", "-q", "main");
    repo.write("other.py", "score\n");

    expect(where(await findOccurrences(repo.dir, head, "score"))).toEqual([
      "app.py:0:16",
      "app.py:2:8",
      "app.py:2:19",
      "lib.py:0:4 def",
    ]);
  });

  test("matches whole identifiers only", async () => {
    const repo = TestRepo.create();
    const sha = repo.commit({ "a.ts": lines("const id = 1;", "const ids = id + $id + id_x + idé;", "obj.id;") });
    expect(where(await findOccurrences(repo.dir, sha, "id"))).toEqual(["a.ts:0:6 def", "a.ts:1:12", "a.ts:2:4"]);
  });

  test("reports columns in UTF-16 code units", async () => {
    const repo = TestRepo.create();
    const sha = repo.commit({ "a.py": "s = 'éèà' + value\n" });
    expect(where(await findOccurrences(repo.dir, sha, "value"))).toEqual(["a.py:0:12"]);
  });

  test("handles paths with colons and spaces, and skips binary files", async () => {
    const repo = TestRepo.create();
    const sha = repo.commit({ "dir: x/a b.py": "token\n", "bin.dat": "token\0\n" });
    expect(where(await findOccurrences(repo.dir, sha, "token"))).toEqual(["dir: x/a b.py:0:0"]);
  });

  test("returns nothing for no match, an empty sha or a non-identifier", async () => {
    const repo = TestRepo.create();
    const sha = repo.commit({ "a.txt": "a + b\n" });
    expect(await findOccurrences(repo.dir, sha, "missing")).toEqual([]);
    expect(await findOccurrences(repo.dir, "", "a")).toEqual([]);
    expect(await findOccurrences(repo.dir, sha, "+")).toEqual([]);
  });
});

describe("definition heuristics", () => {
  test.each([
    ["def foo(x):", "foo"],
    ["    async def foo(self):", "foo"],
    ["class Foo(Base):", "Foo"],
    ["@cached def foo():", "foo"],
    ["export async function foo() {", "foo"],
    ["export default class Foo {", "Foo"],
    ["export interface Foo {", "Foo"],
    ["type Foo = string;", "Foo"],
    ["const foo = () => 1;", "foo"],
    ["pub(crate) fn foo() {}", "foo"],
    ["func (r *Repo) Foo() error {", "Foo"],
    ["FOO = 1", "FOO"],
    ["    foo: int = 1", "foo"],
    ["        self.foo = foo", "foo"],
    ["const { bar, foo } = obj;", "foo"],
    ["a, foo = pair", "foo"],
  ])("%s declares %s", async (line, word) => {
    expect(await definitionsIn(line + "\n", word)).toEqual([line.trim()]);
  });

  test.each([
    ["foo(1)", "foo"],
    ["if foo == 1:", "foo"],
    ["    foo=1,", "foo"],
    ["    foo: int = 1,", "foo"],
    ["return foo", "foo"],
    ["x = foo", "foo"],
    ["def bar(foo):", "foo"],
  ])("%s does not declare %s", async (line, word) => {
    expect(await definitionsIn(line + "\n", word)).toEqual([]);
  });

  test("flags only the declared occurrence of a line", async () => {
    const repo = TestRepo.create();
    const sha = repo.commit({ "a.py": "count = count + 1\n" });
    expect(where(await findOccurrences(repo.dir, sha, "count"))).toEqual(["a.py:0:0 def", "a.py:0:8"]);
  });
});

describe("pickDefinitions", () => {
  const o = (path: string, line: number, definition: boolean): Occurrence => ({ path, line, column: 0, text: "", definition });

  test("puts the current file's declarations first", () => {
    const os = [o("a.py", 1, true), o("a.py", 2, false), o("b.py", 3, true)];
    expect(pickDefinitions(os, "b.py")).toEqual([o("b.py", 3, true), o("a.py", 1, true)]);
  });

  test("falls back to every occurrence when nothing looks like a declaration", () => {
    const os = [o("a.py", 1, false), o("b.py", 2, false)];
    expect(pickDefinitions(os, "a.py")).toEqual(os);
  });
});
