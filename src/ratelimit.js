const attempts = new Map();

export function isLocked(key, now = Date.now()) {
  const entry = attempts.get(key);
  if (!entry) return false;
  if (entry.until && entry.until > now) return true;
  if (entry.until && entry.until <= now) attempts.delete(key);
  return false;
}

export function recordFailure(key, { max = 5, windowMs = 15 * 60 * 1000 } = {}, now = Date.now()) {
  const entry = attempts.get(key) ?? { count: 0, until: 0 };
  entry.count += 1;
  if (entry.count >= max) {
    entry.until = now + windowMs;
    entry.count = 0;
  }
  attempts.set(key, entry);
  return { locked: entry.until > now, until: entry.until };
}

export function hit(key, { max = 20, windowMs = 10 * 60 * 1000 } = {}, now = Date.now()) {
  const entry = attempts.get(key) ?? { count: 0, until: 0 };

  if (entry.until && entry.until <= now) {
    entry.count = 0;
    entry.until = 0;
  }
  if (entry.until > now) return { allowed: false };

  entry.count += 1;
  if (entry.count > max) {
    entry.until = now + windowMs;
    attempts.set(key, entry);
    return { allowed: false };
  }

  attempts.set(key, entry);
  return { allowed: true, remaining: max - entry.count };
}

export function clearFailures(key) {
  attempts.delete(key);
}

export function resetAll() {
  attempts.clear();
}
