// Pure Earth study helpers (countdown & Leitner spaced-repetition scheduler) for browser & Node unit tests.

/** Compute integer days remaining until an ISO YYYY-MM-DD exam date. */
export function computeDaysUntilExam(examDateStr, nowDate = new Date()) {
  if (!examDateStr) return null;
  const target = new Date(`${examDateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  return Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
}

/** Compute next Leitner spaced-repetition box and ISO review timestamp. */
export function scheduleNextFlashcardReview(cardData = {}, rating = 'good', nowDate = new Date()) {
  const curBox = Math.max(1, Math.min(5, Number(cardData.box || 1)));
  let nextBox = curBox;
  let days = 1;
  if (rating === 'again') {
    nextBox = 1;
    days = 0;
  } else if (rating === 'good') {
    nextBox = Math.min(5, curBox + 1);
    days = [1, 2, 4, 7, 14][nextBox - 1];
  } else if (rating === 'easy') {
    nextBox = Math.min(5, curBox + 2);
    days = [2, 4, 7, 14, 30][nextBox - 1];
  }
  const next = new Date(nowDate.getTime() + days * 24 * 60 * 60 * 1000);
  return { ...cardData, box: nextBox, lastRating: rating, nextReviewAt: next.toISOString() };
}
