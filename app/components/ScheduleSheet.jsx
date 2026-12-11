"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import ServiceIcon from "./ServiceIcon";

// Bottom sheet pilih jadwal ala Gojek (Andrea 11 Des 03:18 WIB):
// dibuka dari ikon kalender di footer langkah 4, meluncur naik dari
// bawah di atas peta yang meredup. Identitas tetap BIRU Tinulung
// (bukan hijau Gojek): bar atas + tombol "Set jadwal" gradasi biru.
// Isi: chip Hari ini / Besok / Pilih tanggal, kotak estimasi waktu
// jemput, roda pemilih jam (rentang 5 menitan) + AM/PM, dan bila
// "Pilih tanggal" aktif, roda tanggal ikut muncul di kolom kiri.
// Slot disimpan sebagai jam mulai "HH:MM" seperti halaman jadwal.

const ROW_H = 44; // tinggi satu baris roda pemilih (px)
const SLOT_STEP = 5; // menit per slot (04:20-04:25, dst.)
const BUFFER_MIN = 40; // menit dari sekarang ke slot pertama hari ini

function toISODate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function parseMin(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}
function toHHMM(min) {
  return `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}
// Normalisasi menit yang bisa negatif / melewati tengah malam
// (jemput = tiba dini hari - durasi, inspeksi #28) ke 0..1439.
function normMin(min) {
  return ((min % 1440) + 1440) % 1440;
}
// "04:20" (format 12 jam, 2 digit) untuk label roda.
function fmt12(min) {
  const m = normMin(min);
  const h24 = Math.floor(m / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
function periodOf(min) {
  return Math.floor(normMin(min) / 60) < 12 ? "AM" : "PM";
}
// Slot untuk satu tanggal: hari ini mulai ~40 menit dari sekarang
// (mode "tiba": durasi rute + 20 menit supaya jam jemputnya masih
// di masa depan); tanggal lain mulai 00:00.
export function slotsForDate(dateStr, todayStr, mode, routeMinutes) {
  let startMin = 0;
  if (dateStr === todayStr) {
    const buffer = mode === "dropoff" && routeMinutes ? routeMinutes + 20 : BUFFER_MIN;
    const base = new Date(Date.now() + buffer * 60000);
    // Buffer melewati tengah malam = slot hari ini habis.
    startMin = toISODate(base) === dateStr
      ? Math.ceil((base.getHours() * 60 + base.getMinutes()) / SLOT_STEP) * SLOT_STEP
      : 24 * 60;
  }
  const now = Date.now();
  const slots = [];
  for (let m = startMin; m <= 23 * 60 + 55; m += SLOT_STEP) {
    // Slot hanya ditawarkan bila JAM JEMPUTNYA masih di masa
    // depan (inspeksi #28): tiba besok 00:05 durasi 60 menit =
    // jemput hari ini 23:05 — ditolak bila 23:05 sudah lewat,
    // bukan ditampilkan sebagai jemput negatif.
    const slotDt = new Date(`${dateStr}T${toHHMM(m)}:00`);
    const pickupDt = mode === "dropoff" && routeMinutes
      ? new Date(slotDt.getTime() - routeMinutes * 60000)
      : slotDt;
    if (pickupDt.getTime() <= now) continue;
    slots.push(m);
  }
  return slots;
}

// Satu kolom roda pemilih: gulir + snap ke baris tengah; baris yang
// terpilih tebal-gelap, tetangganya abu-abu. Ketuk baris = pilih.
function Wheel({ items, value, onChange, label, flex }) {
  const ref = useRef(null);
  const timerRef = useRef(null);
  const scrollingRef = useRef(false);
  const smoothRef = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;

  // Selaraskan posisi gulir dengan nilai (awal, ganti tanggal,
  // lompat AM/PM). Dilewati saat roda sedang digulir jari supaya
  // tidak memotong momentum gulir.
  useEffect(() => {
    if (scrollingRef.current) return;
    const el = ref.current;
    if (!el) return;
    const i = items.findIndex((it) => it.key === value);
    if (i < 0) return;
    if (Math.abs(el.scrollTop - i * ROW_H) > 2) {
      el.scrollTo({ top: i * ROW_H, behavior: smoothRef.current ? "smooth" : "auto" });
    }
    smoothRef.current = false;
  }, [items, value]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    scrollingRef.current = true;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      scrollingRef.current = false;
      const i = Math.min(items.length - 1, Math.max(0, Math.round(el.scrollTop / ROW_H)));
      const key = items[i]?.key;
      if (key != null && key !== valueRef.current) onChange(key);
    }, 70);
  };

  return (
    <div ref={ref} className="sch-wheel" style={{ flex }} role="listbox" aria-label={label} onScroll={onScroll}>
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          role="option"
          aria-selected={it.key === value}
          className={`sch-wheel-row${it.key === value ? " on" : ""}`}
          onClick={() => { smoothRef.current = true; onChange(it.key); }}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export default function ScheduleSheet({
  initialWhen,
  initialDate,
  initialTime,
  schedMode,
  routeMinutes,
  todayStr,
  maxDateStr,
  weekdays,
  t,
  onConfirm,
  onClear,
  onClose,
}) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(r);
  }, []);
  const closeTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(closeTimerRef.current), []);
  function requestClose() {
    setShown(false);
    closeTimerRef.current = setTimeout(onClose, 320);
  }

  const tomorrowStr = useMemo(() => {
    const d = new Date(`${todayStr}T00:00:00`);
    d.setDate(d.getDate() + 1);
    return toISODate(d);
  }, [todayStr]);
  const afterTomorrowStr = useMemo(() => {
    const d = new Date(`${tomorrowStr}T00:00:00`);
    d.setDate(d.getDate() + 1);
    return toISODate(d);
  }, [tomorrowStr]);

  const [dayTab, setDayTab] = useState(() => {
    if (initialWhen !== "scheduled" || !initialDate) return "today";
    if (initialDate === todayStr) return "today";
    if (initialDate === tomorrowStr) return "tomorrow";
    return "pick";
  });
  const [pickDate, setPickDate] = useState(() =>
    initialDate && initialDate !== todayStr && initialDate !== tomorrowStr ? initialDate : afterTomorrowStr
  );
  const activeDate = dayTab === "today" ? todayStr : dayTab === "tomorrow" ? tomorrowStr : pickDate;

  const slots = useMemo(
    () => slotsForDate(activeDate, todayStr, schedMode, routeMinutes),
    [activeDate, todayStr, schedMode, routeMinutes]
  );
  const todaySlots = useMemo(
    () => slotsForDate(todayStr, todayStr, schedMode, routeMinutes),
    [todayStr, schedMode, routeMinutes]
  );

  const [slotMin, setSlotMin] = useState(() => {
    const date0 = initialDate || todayStr;
    const s = slotsForDate(date0, todayStr, schedMode, routeMinutes);
    if (initialTime) {
      const m = parseMin(initialTime);
      if (s.includes(m)) return m;
    }
    return s[0] ?? null;
  });
  // Tanggal diganti / slot lama tidak berlaku lagi -> pakai slot
  // pertama tanggal itu; hari ini kehabisan slot -> pindah Besok.
  useEffect(() => {
    if (slots.length === 0) {
      if (dayTab === "today") setDayTab("tomorrow");
      return;
    }
    if (slotMin == null || !slots.includes(slotMin)) setSlotMin(slots[0]);
  }, [slots, slotMin, dayTab]);

  function dayLabel(ds) {
    if (ds === todayStr) return t("order.schedToday");
    if (ds === tomorrowStr) return t("order.schedTomorrow");
    const d = new Date(`${ds}T00:00:00`);
    return `${d.getDate()} ${weekdays[d.getDay()]}`;
  }

  // Mode "tiba": roda memilih jam TIBA, kotak estimasi menampilkan
  // jam JEMPUT (= jam tiba - durasi rute). Mode jemput: keduanya sama.
  // Jemput bisa jatuh di hari SEBELUM tanggal tiba (lintas tengah
  // malam): label hari + jamnya dihitung dari tanggal jemput
  // sebenarnya, bukan menit negatif (inspeksi #28).
  const pickupMin = slotMin == null ? null
    : schedMode === "dropoff" && routeMinutes ? slotMin - routeMinutes : slotMin;
  const pickupDateStr = pickupMin == null ? activeDate : (() => {
    const d = new Date(`${activeDate}T00:00:00`);
    d.setDate(d.getDate() + Math.floor(pickupMin / 1440));
    return toISODate(d);
  })();
  const pickupInPast = slotMin != null && (() => {
    const slotDt = new Date(`${activeDate}T${toHHMM(slotMin)}:00`);
    const pickupDt = schedMode === "dropoff" && routeMinutes
      ? new Date(slotDt.getTime() - routeMinutes * 60000)
      : slotDt;
    return pickupDt.getTime() <= Date.now();
  })();

  const periods = useMemo(() => [...new Set(slots.map(periodOf))], [slots]);
  const period = slotMin == null ? "AM" : periodOf(slotMin);
  // Lompat AM/PM: cari jam yang sama di periode lain; bila tidak ada
  // (sudah lewat hari ini), pakai slot pertama periode itu.
  function changePeriod(next) {
    if (slotMin == null) return;
    const same = slots.find((m) => m % 720 === slotMin % 720 && periodOf(m) === next);
    setSlotMin(same ?? slots.find((m) => periodOf(m) === next) ?? slots[0]);
  }

  const dateItems = useMemo(() => {
    const items = [];
    const d = new Date(`${todayStr}T00:00:00`);
    const max = new Date(`${maxDateStr}T00:00:00`);
    while (d <= max) {
      const ds = toISODate(d);
      items.push({ key: ds, label: dayLabel(ds) });
      d.setDate(d.getDate() + 1);
    }
    return items;
  }, [todayStr, tomorrowStr, maxDateStr, weekdays, t]);

  const timeItems = useMemo(
    () => slots.map((m) => ({ key: m, label: `${fmt12(m)}-${fmt12(m + SLOT_STEP)}` })),
    [slots]
  );
  const periodItems = periods.map((p) => ({ key: p, label: p }));

  function confirm() {
    if (slotMin == null || pickupInPast) return;
    onConfirm({ date: activeDate, time: toHHMM(slotMin) });
  }

  return (
    <div
      className={`sch-overlay${shown ? " sch-overlay--in" : ""}`}
      role="presentation"
      onClick={requestClose}
    >
      <div
        className={`sch-sheet ui-sheet wz-sch-sheet${shown ? " sch-sheet--in" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={t("order.schedSheetTitle")}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ui-handle" aria-hidden="true" />
        <div className="sch-head">{t("order.schedSheetSlogan")}</div>
        <div className="sch-body">
          <h2 className="sch-title ui-screen-title">{t("order.schedSheetTitle")}</h2>
          <div className="sch-chips" role="group" aria-label={t("order.schedSheetTitle")}>
            <button
              type="button"
              className={`sch-chip ui-chip${dayTab === "today" ? " on ui-chip--on" : ""}`}
              aria-pressed={dayTab === "today"}
              disabled={todaySlots.length === 0}
              onClick={() => setDayTab("today")}
            >
              {t("order.schedToday")}
            </button>
            <button
              type="button"
              className={`sch-chip ui-chip${dayTab === "tomorrow" ? " on ui-chip--on" : ""}`}
              aria-pressed={dayTab === "tomorrow"}
              onClick={() => setDayTab("tomorrow")}
            >
              {t("order.schedTomorrow")}
            </button>
            <button
              type="button"
              className={`sch-chip ui-chip${dayTab === "pick" ? " on ui-chip--on" : ""}`}
              aria-pressed={dayTab === "pick"}
              onClick={() => setDayTab("pick")}
            >
              <ServiceIcon name="calendar" size={18} /> {t("order.schedPickDate")}
            </button>
          </div>

          <div className="sch-est">
            <span className="sch-est-label">{t("order.schedPickupEstimate")}</span>
            {pickupMin == null ? (
              <strong className="sch-est-value">{t("order.noTimeToday")}</strong>
            ) : (
              <strong className="sch-est-value">
                {dayLabel(pickupDateStr)}&nbsp;|&nbsp;{fmt12(pickupMin)}-{fmt12(pickupMin + SLOT_STEP)}&nbsp;|&nbsp;{periodOf(pickupMin)}
              </strong>
            )}
          </div>

          <div className="sch-wheels">
            <div className="sch-wheel-hl" aria-hidden="true" />
            {dayTab === "pick" && (
              <Wheel
                items={dateItems}
                value={pickDate}
                onChange={setPickDate}
                label={t("order.schedPickDate")}
                flex="1.1"
              />
            )}
            <Wheel
              items={timeItems}
              value={slotMin}
              onChange={setSlotMin}
              label={t("order.timeField")}
              flex="1.5"
            />
            <Wheel
              items={periodItems}
              value={period}
              onChange={changePeriod}
              label="AM/PM"
              flex="0.7"
            />
          </div>

          <div className="sch-actions">
            <button type="button" className="sch-btn-cancel" onClick={requestClose}>
              {t("order.schedCancel")}
            </button>
            <button type="button" className="sch-btn-set ui-cta" onClick={confirm} disabled={slotMin == null || pickupInPast}>
              <span className="ui-cta-main"><span className="ui-cta-label">{t("order.schedSet")}</span></span>
              <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={18} /></span>
            </button>
          </div>
          {initialWhen === "scheduled" && (
            <button type="button" className="sch-clear" onClick={onClear}>
              {t("order.schedClear")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
