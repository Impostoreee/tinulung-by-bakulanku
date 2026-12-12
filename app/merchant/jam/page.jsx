"use client";
import { useEffect, useState } from "react";
import {
  useTm, useMerchant, patchMerchant, MerchantNav, MerchantTopBar, MerchantGate, OutletPicker, Msg, isSuspended, roleAtLeast, useSyncGuard, MerchantConfirm,
} from "../merchant-shared";

// Jam operasional warung (Batch B T Merchant, 11 Des 2026): per hari
// Senin(1)–Minggu(7), toggle libur, jam buka/tutup (input time).
// Kontrak jam_operasional: {"1":{"buka":"08:00","tutup":"21:00"},…,
// "7":null} — null = libur, tutup <= buka = lewat tengah malam
// (ditandai di UI). Simpan: PATCH /merchants/me {jam_operasional}.
// SUSPENDED hanya lihat. Batch F: MANAGER+; STAFF ditolak API dan
// halaman ini menampilkan catatan peran.
// Bug sisa B: jam yang belum pernah diatur tampil sebagai "Belum
// diatur" (bukan 08.00–21.00 seolah sudah terisi); semua hari libur
// dan salin Senin wajib konfirmasi dulu.
const DAYS = ["1", "2", "3", "4", "5", "6", "7"];
const DEFAULT_DAY = { buka: "08:00", tutup: "21:00" };

export default function MerchantJam() {
  const { tm } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const suspended = isSuspended(m);
  const canManage = m ? roleAtLeast(m, "MANAGER") : false;
  // Bug sisa C: STAFF (!canManage) hanya lihat — input jam disabled,
  // sama seperti SUSPENDED.
  const readOnly = suspended || !canManage;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  // { "1": {buka,tutup} | null (libur) | undefined (belum diatur), … }
  const [days, setDays] = useState(null);
  const [notSet, setNotSet] = useState(false); // jam_operasional masih null di server
  const [confirmCopy, setConfirmCopy] = useState(false);
  const [confirmAllClosed, setConfirmAllClosed] = useState(false);
  // Outlet pemilik isi form (bug A1): ganti outlet = isi ulang jam
  // dari outlet baru, jangan simpan jam outlet lama ke outlet baru.
  const [daysForId, setDaysForId] = useState(null);
  const guard = useSyncGuard();

  useEffect(() => {
    if (m && String(daysForId) !== String(m.id)) {
      const src = m.jam_operasional && typeof m.jam_operasional === "object" ? m.jam_operasional : null;
      const init = {};
      for (const d of DAYS) {
        const v = src ? src[d] : undefined;
        // Hari tanpa data = undefined "Belum diatur" — JANGAN diisi
        // 08.00–21.00 seolah sudah diatur merchant (bug sisa B).
        init[d] = v && v.buka && v.tutup ? { buka: v.buka, tutup: v.tutup } : v === null ? null : undefined;
      }
      setNotSet(!src);
      setConfirmCopy(false); setConfirmAllClosed(false);
      setDays(init);
      setMsg(""); setError("");
      setDaysForId(m.id);
    }
  }, [m, daysForId]);
  const daysReady = !!m && !!days && String(daysForId) === String(m.id);

  const setDay = (d, v) => setDays((s) => ({ ...s, [d]: v }));

  async function doSave() {
    if (!m || !days || busy || !daysReady) return;
    if (!guard.tryLock()) return;
    setBusy(true); setMsg(""); setError("");
    try {
      const r = await patchMerchant(m.id, { jam_operasional: days });
      if (r.ok) {
        setMsg(tm("mrc.common.saved"));
        setNotSet(false);
        setConfirmAllClosed(false);
        await state.reload();
      } else {
        setConfirmAllClosed(false);
        setError(tm("mrc.common.saveFailed", { error: r.error || `HTTP ${r.status}` }));
      }
    } finally {
      setBusy(false);
      guard.unlock();
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (!m || !days || busy || !daysReady || readOnly) return;
    if (DAYS.some((d) => days[d] === undefined)) {
      setError(tm("mrc.bugB.hoursErrUnset"));
      return;
    }
    for (const d of DAYS) {
      const v = days[d];
      if (v && (!v.buka || !v.tutup)) {
        setError(tm("mrc.hours.errTime"));
        return;
      }
    }
    // Semua hari libur: peringatan + konfirmasi sebelum simpan —
    // warung tidak menerima pesanan hari apa pun (bug sisa B).
    if (DAYS.every((d) => days[d] === null)) {
      setConfirmAllClosed(true);
      return;
    }
    await doSave();
  }

  return (
    <>
      <MerchantTopBar tm={tm} title={tm("mrc.hours.title")} />
      <p className="lead">{tm("mrc.hours.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && daysReady && (
          <div style={{ maxWidth: 560 }}>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="jam" />
            {suspended && <p className="mrc-msg mrc-msg-err">{tm("mrc.common.suspendedNote")}</p>}
            {!canManage && (
              <p className="mrc-msg mrc-msg-err">{tm("mrc.role.forbidden")}</p>
            )}
            <Msg msg={msg} error={error} />
            {notSet && (
              <div className="mrc-bugb-warn" role="alert">
                <b>{tm("mrc.bugB.hoursNotSetTitle")}</b>
                {tm("mrc.bugB.hoursNotSetText")}
              </div>
            )}
            <form onSubmit={submit} className="card">
              {DAYS.map((d) => {
                const v = days[d];
                const libur = v === null;
                const unset = v === undefined;
                const overnight = !libur && !unset && v.tutup < v.buka;
                const fullDay = !libur && !unset && v.tutup === v.buka;
                return (
                  <div key={d} style={{ padding: "0.65rem 0", borderBottom: "1px solid #eef2f9" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem" }}>
                      <span style={{ fontWeight: 800 }}>{tm(`mrc.hours.day.${d}`)}</span>
                      <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontWeight: 600 }}>
                        <input
                          type="checkbox" checked={libur} disabled={readOnly}
                          onChange={(e) => setDay(d, e.target.checked ? null : { ...DEFAULT_DAY })}
                          style={{ width: 20, height: 20, accentColor: "#274BA7" }}
                        />
                        {tm("mrc.hours.closedDay")}
                      </label>
                    </div>
                    {unset && (
                      <div className="mrc-bugb-unset">
                        <span>{tm("mrc.bugB.hoursDayNotSet")}</span>
                        <button
                          type="button" className="btn btn-ghost" disabled={suspended}
                          onClick={() => setDay(d, { ...DEFAULT_DAY })}
                        >
                          {tm("mrc.bugB.hoursSetDay")}
                        </button>
                      </div>
                    )}
                    {!libur && !unset && (
                      <>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginTop: "0.5rem" }}>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label htmlFor={`mrc-jam-${d}-buka`}>{tm("mrc.hours.open")}</label>
                            <input id={`mrc-jam-${d}-buka`} type="time" value={v.buka} disabled={readOnly}
                              onChange={(e) => setDay(d, { ...v, buka: e.target.value })} />
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label htmlFor={`mrc-jam-${d}-tutup`}>{tm("mrc.hours.close")}</label>
                            <input id={`mrc-jam-${d}-tutup`} type="time" value={v.tutup} disabled={readOnly}
                              onChange={(e) => setDay(d, { ...v, tutup: e.target.value })} />
                          </div>
                        </div>
                        {overnight && (
                          <small style={{ color: "#274BA7", fontWeight: 600 }}>{tm("mrc.hours.overnight")}</small>
                        )}
                        {fullDay && (
                          <small style={{ color: "#274BA7", fontWeight: 600 }}>{tm("mrc.hours.fullDay")}</small>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
              {notSet && DAYS.every((d) => days[d] === undefined) && (
                <p style={{ margin: "0.9rem 0 0" }}>
                  <button
                    type="button" className="btn btn-ghost" disabled={suspended}
                    onClick={() => setDays(Object.fromEntries(DAYS.map((d) => [d, { ...DEFAULT_DAY }])))}
                  >
                    {tm("mrc.bugB.hoursFillDefault")}
                  </button>
                </p>
              )}
              <p style={{ margin: "0.9rem 0" }}>
                <button
                  type="button" className="btn btn-ghost" disabled={readOnly}
                  onClick={() => {
                    // Salin Senin menimpa jam hari lain: konfirmasi
                    // dulu (bug sisa B); Senin belum diatur = tolak.
                    if (days["1"] === undefined) {
                      setError(tm("mrc.bugB.hoursCopyMondayUnset"));
                      return;
                    }
                    setError("");
                    setConfirmCopy(true);
                  }}
                >
                  {tm("mrc.hours.copyMonday")}
                </button>
              </p>
              <button type="submit" className="btn" disabled={readOnly || busy} style={{ width: "100%" }}>
                {busy ? tm("mrc.common.saving") : tm("mrc.common.save")}
              </button>
            </form>
            {confirmCopy && days && (
              <MerchantConfirm
                tm={tm}
                title={tm("mrc.bugB.hoursCopyMondayTitle")}
                text={tm("mrc.bugB.hoursCopyMondayText", {
                  monday: days["1"]
                    ? `${days["1"].buka.replace(":", ".")}–${days["1"].tutup.replace(":", ".")}`
                    : tm("mrc.hours.closedDay"),
                })}
                confirmLabel={tm("mrc.hours.copyMonday")}
                busy={busy}
                onCancel={() => setConfirmCopy(false)}
                onConfirm={() => {
                  setDays(Object.fromEntries(
                    DAYS.map((d) => [d, days["1"] ? { ...days["1"] } : null]),
                  ));
                  setConfirmCopy(false);
                }}
              />
            )}
            {confirmAllClosed && (
              <MerchantConfirm
                tm={tm}
                title={tm("mrc.bugB.hoursAllClosedTitle")}
                text={tm("mrc.bugB.hoursAllClosedText")}
                confirmLabel={tm("mrc.bugB.hoursAllClosedConfirm")}
                busy={busy}
                onCancel={() => setConfirmAllClosed(false)}
                onConfirm={doSave}
              />
            )}
          </div>
        )}
      </MerchantGate>
    </>
  );
}
