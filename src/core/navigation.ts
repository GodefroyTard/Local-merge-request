import { git, GitError } from "./git";

/** One occurrence of a symbol in a file at a commit. Lines and columns are 0-based, in UTF-16 code units. */
export interface Occurrence {
  path: string;
  line: number;
  column: number;
  text: string;
  definition: boolean;
}

const MAX_OCCURRENCES = 2000;
const IDENTIFIER = /^[\p{L}\p{N}_$]+$/u;

export function isIdentifier(word: string): boolean {
  return IDENTIFIER.test(word);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Matches `word` as a whole identifier; `$` counts as an identifier character (JS, PHP, shell). */
function wordPattern(word: string, group = ""): string {
  const name = group ? `?<${group}>` : "";
  return `(?<![\\p{L}\\p{N}_$])(${name}${escape(word)})(?![\\p{L}\\p{N}_$])`;
}

const MODIFIERS = "(?:(?:export|default|declare|public|private|protected|internal|static|abstract|final|async|override|readonly|pub(?:\\([^)]*\\))?|unsafe|extern|inline|open|data|sealed)\\s+)*";
const KEYWORDS =
  "(?:def|class|function\\*?|fn|func|interface|type|enum|struct|trait|impl|module|namespace|object|record|const|let|var|val|macro_rules!|sub|proc)";

/** Heuristic, language-agnostic patterns of a line declaring `word`; the `sym` group is the declared occurrence. */
function definitionPatterns(word: string): RegExp[] {
  const w = wordPattern(word, "sym");
  return [
    // def foo, class Foo, export async function foo, pub fn foo, const foo, interface Foo…
    new RegExp(`^\\s*(?:@\\S+\\s+)*${MODIFIERS}${KEYWORDS}\\s+${w}`, "du"),
    // Go methods: func (r *T) Foo(
    new RegExp(`^\\s*func\\s+\\([^)]*\\)\\s*${w}`, "du"),
    // Assignments at the start of a line: FOO = 1, foo: int = 1, self.foo = x; not ==, nor `foo=1,` call arguments
    new RegExp(`^\\s*(?:self\\.|this\\.)?${w}\\s*(?::[^=]+)?=(?!=)(?!.*,\\s*$)`, "du"),
    // Destructuring: const { foo, bar } = …, a, foo = …
    new RegExp(`^\\s*(?:(?:const|let|var)\\s+)?[[{(]?[^=()]*,\\s*${w}\\s*[\\]})]?\\s*=(?!=)`, "du"),
    new RegExp(`^\\s*(?:const|let|var)\\s+[[{][^=]*${w}[^=]*[\\]}]\\s*=(?!=)`, "du"),
  ];
}

/** Occurrences of `word` as a whole identifier in every text file of `sha`, definitions flagged. */
export async function findOccurrences(repo: string, sha: string, word: string): Promise<Occurrence[]> {
  if (!sha || !isIdentifier(word)) return [];
  let out: string;
  try {
    out = await git(repo, ["grep", "-n", "-z", "-I", "-F", "-w", "--no-color", "-e", word, sha, "--"]);
  } catch (err) {
    if (err instanceof GitError && err.code === 1) return [];
    throw err;
  }
  const occurrence = new RegExp(wordPattern(word), "gu");
  const definitions = definitionPatterns(word);
  const prefix = `${sha}:`;
  const result: Occurrence[] = [];
  for (const record of out.split("\n")) {
    const [file, lineNo, ...rest] = record.split("\0");
    if (lineNo === undefined) continue;
    const text = rest.join("\0");
    const path = file.startsWith(prefix) ? file.slice(prefix.length) : file;
    const declared = definitions.map((re) => re.exec(text)?.indices?.groups?.sym?.[0]).find((i) => i !== undefined);
    for (const m of text.matchAll(occurrence)) {
      result.push({ path, line: Number(lineNo) - 1, column: m.index, text, definition: m.index === declared });
      if (result.length >= MAX_OCCURRENCES) return result;
    }
  }
  return result;
}

/** Declarations of the symbol, those of `currentPath` first; all occurrences when none is recognized. */
export function pickDefinitions(occurrences: Occurrence[], currentPath: string): Occurrence[] {
  const definitions = occurrences.filter((o) => o.definition);
  if (!definitions.length) return occurrences;
  return [...definitions.filter((o) => o.path === currentPath), ...definitions.filter((o) => o.path !== currentPath)];
}
