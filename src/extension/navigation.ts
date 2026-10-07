import * as vscode from "vscode";
import { findOccurrences, isIdentifier, Occurrence, pickDefinitions } from "../core";
import { FileDoc, fromUri, SCHEME, toUri } from "./uris";

/**
 * Search-based code navigation in review documents, which language servers do not analyze:
 * definitions and references are whole-word matches of the symbol in the commit shown.
 */
export class SearchNavigation implements vscode.DefinitionProvider, vscode.ReferenceProvider {
  static register(): vscode.Disposable {
    const nav = new SearchNavigation();
    const selector: vscode.DocumentSelector = { scheme: SCHEME };
    return vscode.Disposable.from(
      vscode.languages.registerDefinitionProvider(selector, nav),
      vscode.languages.registerReferenceProvider(selector, nav),
    );
  }

  async provideDefinition(doc: vscode.TextDocument, position: vscode.Position): Promise<vscode.Location[]> {
    const found = await this.search(doc, position);
    return found ? pickDefinitions(found.occurrences, found.ref.path).map((o) => this.location(doc, found, o)) : [];
  }

  async provideReferences(
    doc: vscode.TextDocument,
    position: vscode.Position,
    context: vscode.ReferenceContext,
  ): Promise<vscode.Location[]> {
    const found = await this.search(doc, position);
    if (!found) return [];
    const kept = context.includeDeclaration ? found.occurrences : found.occurrences.filter((o) => !o.definition);
    return kept.map((o) => this.location(doc, found, o));
  }

  private async search(doc: vscode.TextDocument, position: vscode.Position) {
    const ref = fromUri(doc.uri);
    if (ref?.kind !== "file" || !ref.sha) return undefined;
    const range = doc.getWordRangeAtPosition(position);
    const word = range && doc.getText(range);
    if (!word || !isIdentifier(word)) return undefined;
    return { ref, word, occurrences: await findOccurrences(ref.repo, ref.sha, word) };
  }

  /** Same file keeps the document's URI (and its comments); other files open read-only at the same commit. */
  private location(doc: vscode.TextDocument, { ref, word }: { ref: FileDoc; word: string }, o: Occurrence): vscode.Location {
    const uri =
      o.path === ref.path ? doc.uri : toUri({ kind: "file", repo: ref.repo, review: ref.review, sha: ref.sha, path: o.path, role: ref.role });
    return new vscode.Location(uri, new vscode.Range(o.line, o.column, o.line, o.column + word.length));
  }
}
