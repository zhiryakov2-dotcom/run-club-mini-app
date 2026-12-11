/**
 * RUN CLUB — бэкенд для Telegram Mini App на Google Apps Script.
 * ================================================================
 * КАК ПОДКЛЮЧИТЬ (подробно — в README.md):
 *  1. Откройте таблицу «Беговой_клуб_Mini_App_база».
 *  2. Расширения → Apps Script → вставьте этот файл целиком.
 *  3. Пароли администраторов хранятся в Script Properties (ADMIN_PASSWORDS).
 *     Каждый пароль привязан к имени: по паролю бэкенд определяет,
 *     кто совершил действие, и пишет это в лист «Журнал».
 *  4. Запустите функцию setup() один раз — она создаст недостающие
 *     листы с правильными заголовками.
 *  5. Развернуть → Новое развёртывание → Веб-приложение:
 *     «Выполнять как: Я», «У кого есть доступ: Все».
 *  6. Скопируйте URL вида https://script.google.com/macros/s/.../exec
 *     и вставьте его в script.js в API_URL.
 *
 * ВАЖНО: скрипт должен быть ПРИВЯЗАН к таблице (создан через
 * «Расширения → Apps Script» именно из этой таблицы), тогда
 * SpreadsheetApp.getActiveSpreadsheet() вернёт её саму и ID
 * таблицы нигде прописывать не нужно.
 *
 * Заголовки листов ниже — как в реальной таблице на 06.11.2026.
 * Не меняйте порядок колонок в таблице, иначе запись пойдёт
 * не в те колонки: скрипт пишет строки позиционно.
 */

// Пароли администраторов: пароль → имя админа. По введённому паролю
// бэкенд определяет, кто совершил действие, и пишет это в «Журнал».
// пароли (Админ 1..6): когда станет известно, кто какой получил,
// замените «Админ N» на имя человека. Это простая защита от
// случайных добавлений, а не банковская безопасность: не используйте
// пароль от почты.
const ADMIN_PASSWORDS = JSON.parse(PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORDS') || '{}');

const SHEETS = {
  events: 'События',
  ads: 'Объявления',
  members: 'Участники',
  relays: 'Эстафеты',
  signups: 'Записи',
  log: 'Журнал'
};

const HEADERS = {
  events: ['ID', 'Название', 'Тип', 'Дата', 'День недели', 'Время', 'Место', 'Описание'],
  ads: ['ID', 'Категория', 'Заголовок', 'Автор', 'Текст', 'Дата', 'Статус'],
  members: ['ID', 'Имя', 'Фото', 'Год вступления', 'Стаж бега', 'Дистанции', 'Цель', 'Темп'],
  relays: ['ID', 'Название', 'Год', 'Команда', 'Участники', 'Дата', 'Результат', 'Фото'],
  signups: ['ID', 'Участник', 'Событие', 'Дата записи', 'Статус'],
  log: ['Дата', 'Время', 'Админ', 'Действие', 'Детали']
};

/** Создаёт недостающие листы с заголовками. Запустить один раз вручную. */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (key) {
    ensureSheet_(SHEETS[key], HEADERS[key]);
  });
  return 'Готово: листы ' + Object.values(SHEETS).join(', ') + ' проверены.';
}
function ensureSheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** Следующий ID вида 002, 003 — по числу непустых строк листа. */
function nextId_(name) {
  const rows = readSheet_(name);
  let max = 0;
  rows.forEach(function (r) {
    const n = parseInt(String(r['ID'] || '0').replace(/\D/g, ''), 10);
    if (!isNaN(n) && n > max) max = n;
  });
  return ('00' + (max + 1)).slice(-3);
}

/** Время и длительности («10:00», «1:00:00») пишем как текст: иначе
 * таблица парсит их как дату, и при чтении они превращаются в «30.12.1899».
 * Апостроф в начале заставляет Sheets хранить значение текстом,
 * сам апостроф в значении не сохраняется и не показывается. */
function text_(v) {
  const s = String(v || '');
  return /^\d{1,2}:\d{2}(:\d{2})?$/.test(s) ? "'" + s : s;
}

/** Имя админа по паролю или null, если пароль неверный. */
function adminName_(secret) {
  return ADMIN_PASSWORDS[String(secret || '')] || null;
}
/** Пишет действие админа в «Журнал»: дата, время, кто, что сделал.
 * Неверный пароль тоже записывается (без самого пароля) — видно,
 * если кто-то подбирает пароль. */
function logAdmin_(admin, action, details) {
  const sheet = ensureSheet_(SHEETS.log, HEADERS.log);
  const now = new Date();
  const tz = Session.getScriptTimeZone();
  sheet.appendRow([
    Utilities.formatDate(now, tz, 'dd.MM.yyyy'),
    Utilities.formatDate(now, tz, 'HH:mm:ss'),
    admin, action, details || ''
  ]);
}

/** Читает лист в массив объектов {Заголовок: значение}. Пустые строки пропускает. */
function readSheet_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const rows = [];
  values.forEach(function (row) {
    if (row.every(function (c) { return c === '' || c === null; })) return;
    const obj = {};
    headers.forEach(function (h, i) {
      let v = row[i];
      if (v instanceof Date) {
        v = (v.getFullYear() === 1899)
          ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'HH:mm:ss')
          : Utilities.formatDate(v, Session.getScriptTimeZone(), 'dd.MM.yyyy');
      }
      obj[String(h)] = v === null || v === undefined ? '' : String(v);
    });
    rows.push(obj);
  });
  return rows;
}
function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/** GET: Mini App запрашивает все данные одним запросом. */
function doGet(e) {
  try {
    const events = readSheet_(SHEETS.events);
    const ads = readSheet_(SHEETS.ads);
    const members = readSheet_(SHEETS.members);
    const relays = readSheet_(SHEETS.relays);
    const signups = readSheet_(SHEETS.signups);

    const participants = {};
    signups.forEach(function (s) {
      const ev = s['Событие'];
      if (!ev) return;
      if (!participants[ev]) participants[ev] = { count: 0, names: [] };
      participants[ev].count++;
      if (s['Участник']) participants[ev].names.push(s['Участник']);
    });

    return json_({ ok: true, events: events, ads: ads, members: members, relays: relays, participants: participants });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

/** POST: добавление/изменение/удаление (с паролем админа) и запись на тренировку. */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const data = JSON.parse(e.postData.contents || '{}');

    if (data.action === 'addEvent') return json_(addEvent_(data));
    if (data.action === 'editEvent') return json_(editEvent_(data));
    if (data.action === 'deleteEvent') return json_(deleteEvent_(data));
    if (data.action === 'join') return json_(join_(data));
    if (data.action === 'addAd') return json_(addAd_(data));
    if (data.action === 'deleteAd') return json_(deleteAd_(data));
    if (data.action === 'addMember') return json_(addMember_(data));
    if (data.action === 'addRelay') return json_(addRelay_(data));
    return json_({ ok: false, error: 'Неизвестное действие: ' + data.action });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function addEvent_(d) {
  const admin = adminName_(d.secret);
  if (!admin) {
    logAdmin_('-', 'Неверный пароль', 'addEvent');
    return { ok: false, error: 'Неверный пароль администратора' };
  }
  if (!d.title || !d.date) {
    return { ok: false, error: 'Нужны название и дата' };
  }
  const sheet = ensureSheet_(SHEETS.events, HEADERS.events);
  sheet.appendRow([nextId_(SHEETS.events), d.title, d.type || 'Тренировка',
    d.date, d.dayOfWeek || '', text_(d.time), d.place || '', d.description || '']);
  logAdmin_(admin, 'Добавил тренировку', d.title + ', ' + d.date + (d.time ? ' ' + d.time : ''));
  return { ok: true, admin: admin };
}
/** Изменяет событие по ID (с паролем админа): название, тип, дату,
 * день недели, время, место, описание. Пустое поле — очищает
 * значение; поле, которое фронт не прислал, остаётся как было.
 * Номер строки ищется по колонке ID, как в deleteAd_. */
function editEvent_(d) {
  const admin = adminName_(d.secret);
  if (!admin) {
    logAdmin_('-', 'Неверный пароль', 'editEvent');
    return { ok: false, error: 'Неверный пароль администратора' };
  }
  if (!d.id) return { ok: false, error: 'Не указано событие' };
  if (!d.title) return { ok: false, error: 'Нужно название' };
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.events);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'Событие не найдено' };
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(d.id)) {
      const row = i + 2;
      const old = sheet.getRange(row, 2, 1, 7).getValues()[0];
      const next = [
        d.title,
        d.type !== undefined ? d.type : old[1],
        d.date !== undefined ? d.date : old[2],
        d.dayOfWeek !== undefined ? d.dayOfWeek : old[3],
        text_(d.time) !== undefined ? d.time : old[4],
        d.place !== undefined ? d.place : old[5],
        d.description !== undefined ? d.description : old[6]
      ];
      sheet.getRange(row, 2, 1, 7).setValues([next]);
      logAdmin_(admin, 'Изменил событие', '«' + next[0] + '» (ID ' + d.id + ')' + (d.date ? ', дата: ' + d.date : ''));
      return { ok: true, admin: admin };
    }
  }
  return { ok: false, error: 'Событие не найдено' };
}

/** Удаляет событие по ID (с паролем админа) — например, если
 * тренировка или забег отменились. Номер строки ищется по
 * колонке ID, как в deleteAd_. Записи участников на это событие
 * в листе «Записи» не трогаются — их видно в таблице. */
function deleteEvent_(d) {
  const admin = adminName_(d.secret);
  if (!admin) {
    logAdmin_('-', 'Неверный пароль', 'deleteEvent');
    return { ok: false, error: 'Неверный пароль администратора' };
  }
  if (!d.id) return { ok: false, error: 'Не указано событие' };
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.events);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'Событие не найдено' };
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(d.id)) {
      const title = sheet.getRange(i + 2, 2).getValue();
      const date = sheet.getRange(i + 2, 4).getValue();
      sheet.deleteRow(i + 2);
      logAdmin_(admin, 'Удалил событие', (title ? '«' + title + '» ' : '') + '(ID ' + d.id + ')' + (date ? ', дата: ' + date : ''));
      return { ok: true, admin: admin };
    }
  }
  return { ok: false, error: 'Событие не найдено' };
}
function join_(d) {
  if (!d.event) return { ok: false, error: 'Не указано событие' };
  const sheet = ensureSheet_(SHEETS.signups, HEADERS.signups);
  const name = d.user || 'Участник';

  const rows = readSheet_(SHEETS.signups);
  const exists = rows.some(function (r) {
    return r['Событие'] === d.event && r['Участник'] === name;
  });
  if (exists) return { ok: true, already: true };

  sheet.appendRow([nextId_(SHEETS.signups), name, d.event,
    Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy'), 'Иду']);
  return { ok: true };
}

function addAd_(d) {
  const admin = adminName_(d.secret);
  if (!admin) {
    logAdmin_('-', 'Неверный пароль', 'addAd');
    return { ok: false, error: 'Неверный пароль администратора' };
  }
  if (!d.title || !d.text) return { ok: false, error: 'Нужны заголовок и текст' };
  const sheet = ensureSheet_(SHEETS.ads, HEADERS.ads);
  sheet.appendRow([nextId_(SHEETS.ads), d.category || 'Общее', d.title, d.author || '',
    d.text, Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd.MM.yyyy'), 'Активно']);
  logAdmin_(admin, 'Добавил объявление', '«' + d.title + '»' + (d.author ? ' (' + d.author + ')' : ''));
  return { ok: true, admin: admin };
}
/** Удаляет объявление по ID (с паролем админа). Номер строки ищется
 * по колонке ID: в листе могут быть пустые строки, поэтому номер
 * строки в таблице и порядковый номер в readSheet_() не совпадают. */
function deleteAd_(d) {
  const admin = adminName_(d.secret);
  if (!admin) {
    logAdmin_('-', 'Неверный пароль', 'deleteAd');
    return { ok: false, error: 'Неверный пароль администратора' };
  }
  if (!d.id) return { ok: false, error: 'Не указан ID объявления' };
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.ads);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'Объявление не найдено' };
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(d.id)) {
      const title = sheet.getRange(i + 2, 3).getValue();
      sheet.deleteRow(i + 2);
      logAdmin_(admin, 'Удалил объявление', (title ? '«' + title + '» ' : '') + '(ID ' + d.id + ')');
      return { ok: true, admin: admin };
    }
  }
  return { ok: false, error: 'Объявление не найдено' };
}

function addMember_(d) {
  if (!d.name) return { ok: false, error: 'Нужно имя' };
  const sheet = ensureSheet_(SHEETS.members, HEADERS.members);
  const name = String(d.name).trim();

  const rows = readSheet_(SHEETS.members);
  const exists = rows.some(function (r) {
    return String(r['Имя'] || '').trim().toLowerCase() === name.toLowerCase();
  });
  if (exists) return { ok: true, already: true };

  const year = new Date().getFullYear();
  sheet.appendRow([nextId_(SHEETS.members), name, '', year,
    '']);
}
function addRelay_(d) {
  const admin = adminName_(d.secret);
  if (!admin) {
    logAdmin_('-', 'Неверный пароль', 'addRelay');
    return { ok: false, error: 'Неверный пароль администратора' };
  }
  if (!d.title) return { ok: false, error: 'Нужно название' };
  const sheet = ensureSheet_(SHEETS.relays, HEADERS.relays);
  sheet.appendRow([nextId_(SHEETS.relays), d.title, d.year || '',
    d.team || '', d.members || '', d.date || '', text_(d.result), d.photo || '']);
  logAdmin_(admin, 'Добавил эстафету', '«' + d.title + '»' + (d.result ? ', результат: ' + d.result : ''));
  return { ok: true, admin: admin };
}
