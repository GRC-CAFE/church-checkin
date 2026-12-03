export function lastFour(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

export function factorsFor(member) {
  const phoneLast4 = lastFour(member.phone);
  return {
    phoneLast4,
    birthday: member.birthday_mmdd || null,
    fallback: member.fallback_code || null,
  };
}

export function describeRequirements(member) {
  const f = factorsFor(member);
  if (f.phoneLast4 && f.birthday) return { primary: '手機尾 4 位', secondary: '生日 MMDD' };
  if (f.fallback) return { primary: '驗證碼', secondary: null };
  if (f.phoneLast4) return { primary: '手機尾 4 位', secondary: null };
  if (f.birthday) return { primary: '生日 MMDD', secondary: null };
  return null;
}

export function checkFactors(member, { primary = '', secondary = '' } = {}) {
  const f = factorsFor(member);
  const p = String(primary).trim();
  const s = String(secondary).trim();

  if (f.phoneLast4 && f.birthday) {
    return { ok: p === f.phoneLast4 && s === f.birthday };
  }
  if (f.fallback) {
    return { ok: p === f.fallback };
  }
  if (f.phoneLast4) {
    return { ok: p === f.phoneLast4 };
  }
  if (f.birthday) {
    return { ok: s === f.birthday || p === f.birthday };
  }
  return { ok: false, noFactors: true };
}
