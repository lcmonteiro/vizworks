const KEY = "vizworks.commitSecs";
const FALLBACK = 40;

/** How long recent commits took (seconds, newest last): the progress bar's yardstick. */
function read(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((n) => typeof n === "number" && n > 0) : [];
  } catch {
    return [];
  }
}

export function recordCommitTime(secs: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...read(), secs].slice(-7)));
  } catch {
    /* storage unavailable */
  }
}

/** The typical commit time: the median of the recent ones, or a guess before there are any. */
export function expectedCommitSecs(): number {
  const t = read().sort((a, b) => a - b);
  return t.length ? t[Math.floor(t.length / 2)] : FALLBACK;
}
