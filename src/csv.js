export const CSV_FIELDS = [
  'name',
  'english_name',
  'gender',
  'phone',
  'birthday_mmdd',
  'group',
  'status',
  'note',
];

const HEADER_ALIASES = {
  name: 'name',
  姓名: 'name',
  english_name: 'english_name',
  英文名: 'english_name',
  gender: 'gender',
  性別: 'gender',
  性别: 'gender',
  phone: 'phone',
  手機: 'phone',
  電話: 'phone',
  电话: 'phone',
  birthday_mmdd: 'birthday_mmdd',
  birthday: 'birthday_mmdd',
  生日: 'birthday_mmdd',
  group: 'group',
  組別: 'group',
  團契: 'group',
  团契: 'group',
  status: 'status',
  狀態: 'status',
  状态: 'status',
  note: 'note',
  備註: 'note',
  备注: 'note',
};

export function parseCsv(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];

    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

export function toCsv(records, fields = CSV_FIELDS) {
  const header = fields.join(',');
  const lines = [header];
  for (const record of records) {
    lines.push(fields.map((field) => csvCell(record[field])).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function planImport(db, text) {
  const rows = parseCsv(text);
  const empty = { error: null, errors: [], inserts: [], updates: [], total: 0 };

  if (rows.length === 0) return { ...empty, error: '檔案是空的' };

  const header = rows[0].map((cell) => {
    const key = cell.trim();
    return HEADER_ALIASES[key.toLowerCase()] ?? HEADER_ALIASES[key] ?? null;
  });

  if (!header.includes('name')) {
    return { ...empty, error: '找不到「姓名 / name」欄位' };
  }

  const plan = { ...empty, total: rows.length - 1 };

  for (let i = 1; i < rows.length; i += 1) {
    const line = i + 1;
    const get = (field) => {
      const index = header.indexOf(field);
      return index === -1 ? '' : String(rows[i][index] ?? '').trim();
    };

    const data = {
      name: get('name'),
      english_name: get('english_name') || null,
      gender: normaliseGender(get('gender')),
      phone: normalisePhone(get('phone')),
      birthday_mmdd: normaliseBirthday(get('birthday_mmdd')),
      group: get('group') || null,
      status: normaliseStatus(get('status')),
      note: get('note') || null,
    };

    const problems = validate(data);
    if (problems.length > 0) {
      plan.errors.push({ line, message: problems.join('；') });
      continue;
    }

    const existing = findExisting(db, data);
    if (existing) {
      plan.updates.push({ line, id: existing.id, data });
    } else {
      plan.inserts.push({ line, data });
    }
  }

  return plan;
}

export function applyImport(db, plan) {
  db.exec('BEGIN');
  try {
    for (const { data } of plan.inserts) {
      const groupId = resolveGroup(db, data.group);
      db.prepare(
        `INSERT INTO members (name, english_name, gender, phone, birthday_mmdd, group_id, status, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        data.name,
        data.english_name,
        data.gender,
        data.phone,
        data.birthday_mmdd,
        groupId,
        data.status,
        data.note,
      );
    }

    for (const { id, data } of plan.updates) {
      const groupId = resolveGroup(db, data.group);
      db.prepare(
        `UPDATE members SET name = ?, english_name = ?, gender = ?, phone = ?, birthday_mmdd = ?,
         group_id = ?, status = ?, note = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(
        data.name,
        data.english_name,
        data.gender,
        data.phone,
        data.birthday_mmdd,
        groupId,
        data.status,
        data.note,
        id,
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { inserted: plan.inserts.length, updated: plan.updates.length };
}

function normaliseGender(value) {
  const text = value.toLowerCase();
  if (['m', 'male', '男'].includes(text)) return 'M';
  if (['f', 'female', '女'].includes(text)) return 'F';
  return null;
}

function normalisePhone(value) {
  if (!value) return null;
  const digits = value.replace(/\D/g, '');
  return digits || null;
}

function normaliseBirthday(value) {
  if (!value) return null;
  let digits = value.replace(/\D/g, '');
  if (digits.length === 8) digits = digits.slice(4);
  if (digits.length === 3) digits = `0${digits}`;
  return digits || null;
}

function normaliseStatus(value) {
  const text = value.toLowerCase();
  if (['inactive', '停用', '離職', '离职'].includes(text)) return 'inactive';
  return 'active';
}

function validate(data) {
  const problems = [];
  if (!data.name) problems.push('姓名必填');

  if (data.birthday_mmdd) {
    const mm = Number(data.birthday_mmdd.slice(0, 2));
    const dd = Number(data.birthday_mmdd.slice(2, 4));
    if (!/^\d{4}$/.test(data.birthday_mmdd) || mm < 1 || mm > 12 || dd < 1 || dd > 31) {
      problems.push(`生日格式不正確：「${data.birthday_mmdd}」`);
    }
  }

  return problems;
}

function findExisting(db, data) {
  if (data.phone) {
    return db.prepare('SELECT id FROM members WHERE name = ? AND phone = ?').get(data.name, data.phone);
  }
  const rows = db
    .prepare("SELECT id FROM members WHERE name = ? AND COALESCE(phone, '') = ''")
    .all(data.name);
  return rows.length === 1 ? rows[0] : null;
}

function resolveGroup(db, name) {
  if (!name) return null;
  const existing = db.prepare('SELECT id FROM groups WHERE name = ?').get(name);
  if (existing) return existing.id;
  return Number(db.prepare('INSERT INTO groups (name) VALUES (?)').run(name).lastInsertRowid);
}
