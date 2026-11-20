import { resolveCommit } from "./git";
import { Location, Locator } from "./anchor";
import { refreshReview } from "./reviews";
import { Store } from "./store";
import { applicableSuggestion } from "./suggestions";
import { Review, ReviewError, Thread, ThreadStatus } from "./types";

/** The review given by id or prefix, or else the only open review whose `to` resolves to HEAD. */
export async function pickReview(store: Store, ref: string | undefined): Promise<Review> {
  if (ref) return store.readReview(await store.resolveReviewId(ref));
  const head = await resolveCommit(store.repo, "HEAD");
  const candidates: Review[] = [];
  const open = (await store.listReviews()).filter((r) => r.state === "open");
  for (const r of open) {
    if (head && (await resolveCommit(store.repo, r.to)) === head) candidates.push(r);
  }
  if (candidates.length === 1) return candidates[0];
  const list = (candidates.length ? candidates : open).map((r) => `  ${r.id}  ${r.title}  (${r.from}..${r.to})`).join("\n");
  if (candidates.length > 1) throw new ReviewError(`several open reviews target HEAD, pass one:\n${list}`);
  throw new ReviewError(open.length ? `no open review targets HEAD, pass one:\n${list}` : "no open review");
}

export function threadCounts(threads: Thread[]): Record<ThreadStatus, number> {
  const c = { open: 0, addressed: 0, resolved: 0 };
  for (const t of threads) c[t.status]++;
  return c;
}

export type LocatedThread = Thread & { location: Location | null; suggestion: string | null };

/** A review refreshed when open, with its threads of the given statuses located in the working tree. */
export async function showReview(
  store: Store,
  ref: string | undefined,
  statuses: readonly ThreadStatus[],
): Promise<{ review: Review; threadCounts: Record<ThreadStatus, number>; threads: LocatedThread[] }> {
  const picked = await pickReview(store, ref);
  const review = picked.state === "open" ? (await refreshReview(store, picked.id)).review : picked;
  const all = await store.listThreads(review.id);
  const locator = new Locator(store, review);
  const threads: LocatedThread[] = [];
  for (const t of all.filter((t) => statuses.includes(t.status))) {
    const location = t.anchor && t.anchor.side === "new" ? await locator.locate(t.anchor, null) : null;
    threads.push({ ...t, location, suggestion: applicableSuggestion(t) });
  }
  return { review, threadCounts: threadCounts(all), threads };
}
