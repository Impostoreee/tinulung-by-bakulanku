// Agregasi grafik pendapatan driver (Paket D, 11 Des 2026) — murni,
// bisa diuji node tanpa DB. Route earnings mengambil total kredit
// PAYMENT per hari WIB dari ledger, modul ini menyusunnya jadi batang
// grafik:
//   series.day   : 7 hari terakhir (termasuk hari ini), label hari
//                  singkat Indonesia (Sen/Sel/Rab/Kam/Jum/Sab/Min)
//   series.week  : 4 minggu kalender terakhir (Senin–Minggu WIB,
//                  termasuk minggu berjalan), label tanggal Seninnya
//                  (mis. "8 Des")
//   series.month : 6 bulan kalender terakhir (termasuk bulan berjalan),
//                  label bulan singkat + tahun 2 digit (mis. "Des 26")
// Batang tanpa pendapatan = total 0 (jujur, tidak dikarang). Tiap
// batang { label, total, period_start } — period_start = tanggal WIB
// awal periode (YYYY-MM-DD) untuk kunci stabil di UI.
//
// Zona waktu: WIB = UTC+7 tetap (tanpa DST), jadi hitungan kalender
// cukup menggeser epoch +7 jam lalu membaca komponen UTC-nya.

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const WEEKDAY_SHORT_ID = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const MONTH_SHORT_ID = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];

function pad2(n) {
  return String(n).padStart(2, "0");
}

// Komponen kalender WIB dari satu momen.
export function wibParts(value = new Date()) {
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
  const shifted = new Date(t + WIB_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1, // 1-12
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(), // 0=Minggu
  };
}

// Kunci tanggal WIB 'YYYY-MM-DD' dari komponen / momen.
function dateKey(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

// Epoch (ms) tengah malam WIB pada tanggal kalender tertentu —
// dipakai menggeser hari/minggu dengan aritmetika UTC yang aman.
function wibMidnightMs(year, month, day) {
  return Date.UTC(year, month - 1, day) - WIB_OFFSET_MS;
}

function partsOfWibMidnight(ms) {
  return wibParts(new Date(ms));
}

// Normalisasi satu baris harian dari route: day 'YYYY-MM-DD' (WIB,
// di-cast ::text di SQL) + total kredit hari itu.
function normalizeDailyRows(dailyRows) {
  const byDay = new Map();
  for (const row of dailyRows ?? []) {
    let key = null;
    if (typeof row?.day === "string") {
      key = row.day.slice(0, 10);
    } else if (row?.day instanceof Date && !Number.isNaN(row.day.getTime())) {
      const p = wibParts(row.day);
      key = dateKey(p.year, p.month, p.day);
    }
    if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    const total = Number(row.total) || 0;
    byDay.set(key, (byDay.get(key) ?? 0) + total);
  }
  return byDay;
}

export function buildEarningsSeries(dailyRows, now = new Date()) {
  const byDay = normalizeDailyRows(dailyRows);
  const today = wibParts(now);
  const todayMs = wibMidnightMs(today.year, today.month, today.day);

  const totalOfDayMs = (ms) => {
    const p = partsOfWibMidnight(ms);
    return byDay.get(dateKey(p.year, p.month, p.day)) ?? 0;
  };

  // 7 hari terakhir, tertua -> hari ini.
  const day = [];
  for (let i = 6; i >= 0; i -= 1) {
    const ms = todayMs - i * DAY_MS;
    const p = partsOfWibMidnight(ms);
    day.push({
      label: WEEKDAY_SHORT_ID[p.weekday],
      total: totalOfDayMs(ms),
      period_start: dateKey(p.year, p.month, p.day),
    });
  }

  // 4 minggu kalender terakhir (Senin–Minggu), tertua -> minggu ini.
  const daysSinceMonday = (today.weekday + 6) % 7;
  const thisMondayMs = todayMs - daysSinceMonday * DAY_MS;
  const week = [];
  for (let w = 3; w >= 0; w -= 1) {
    const mondayMs = thisMondayMs - w * 7 * DAY_MS;
    const p = partsOfWibMidnight(mondayMs);
    let total = 0;
    for (let d = 0; d < 7; d += 1) total += totalOfDayMs(mondayMs + d * DAY_MS);
    week.push({
      label: `${p.day} ${MONTH_SHORT_ID[p.month - 1]}`,
      total,
      period_start: dateKey(p.year, p.month, p.day),
    });
  }

  // 6 bulan kalender terakhir, tertua -> bulan ini. Total bulan dari
  // penjumlahan hari-hari WIB bulan itu yang ada di data harian.
  const month = [];
  for (let i = 5; i >= 0; i -= 1) {
    const monthIndex = today.year * 12 + (today.month - 1) - i;
    const year = Math.floor(monthIndex / 12);
    const monthNum = (monthIndex % 12) + 1;
    const prefix = `${year}-${pad2(monthNum)}-`;
    let total = 0;
    for (const [key, value] of byDay) {
      if (key.startsWith(prefix)) total += value;
    }
    month.push({
      label: `${MONTH_SHORT_ID[monthNum - 1]} ${String(year).slice(2)}`,
      total,
      period_start: `${prefix}01`,
    });
  }

  return { day, week, month };
}

// Statistik penyelesaian driver: persen selesai/batal dari order yang
// sudah berakhir (COMPLETED + CANCELLED). Belum ada order berakhir ->
// persen null (jangan karang 0/100).
export function completionStats(completedCount, cancelledCount) {
  const completed = Math.max(0, Number(completedCount) || 0);
  const cancelled = Math.max(0, Number(cancelledCount) || 0);
  const ended = completed + cancelled;
  const pct = (n) => (ended === 0 ? null : Math.round((n / ended) * 1000) / 10);
  return {
    completed_count: completed,
    cancelled_count: cancelled,
    completion_pct: pct(completed),
    cancellation_pct: pct(cancelled),
  };
}
