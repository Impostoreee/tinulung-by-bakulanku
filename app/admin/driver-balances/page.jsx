"use client";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "../../components/AdminShell";
import { useLanguage } from "../../components/LanguageProvider";
import { apiFetch, formatDateTime, maskPhone } from "../../lib/tinulung-api";
import { tAdmin } from "../../lib/i18n/admin";

// Admin — saldo driver (Andrea 11 Des 2026).
// Daftar saldo hak tiap driver dari ledger DRIVER_PAYABLE (bagi hasil
// 95% per trip yang dibayar Saldo + tip Saldo 100% + top-up manual
// admin), plus top-up manual oleh admin (Rp1.000–Rp10.000.000, hanya
// untuk driver APPROVED, dicatat ref_type TOPUP — tidak menggelembungkan
// "penghasilan trip" driver). Saldo ini BELUM bisa ditarik: fitur
// penarikan driver belum ada, jadi angka di sini hanya catatan hak.
// API:
//   GET  /admin/driver-balances — daftar driver + saldo + ringkasan.
//   POST /admin/driver-balances { driver_id, amount, note? } — top-up.
const QUICK_AMOUNTS = [10000, 25000, 50000, 100000];

export default function AdminDriverBalances() {
  return (
    <AdminShell>
      {(pin) => <BalancesBody pin={pin} />}
    </AdminShell>
  );
}

function rupiah(n) {
  return `Rp${(Number(n) || 0).toLocaleString("id-ID")}`;
}

function BalancesBody({ pin }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [drivers, setDrivers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [msg, setMsg] = useState("");
  const [topupFor, setTopupFor] = useState(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");

  // Cari driver berdasarkan nama, ID, HP, atau kendaraan/plat.
  const visibleDrivers = drivers.filter((d) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const hay = [d.name, d.id, d.phone, d.vehicle_brand, d.vehicle_plate, d.vehicle_type]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });

  const statusLabel = (code) => {
    const label = t(`adm.drv.filter.${String(code || "").toLowerCase()}`);
    return label.startsWith("adm.") ? code : label;
  };
  const statusClass = (code) =>
    code === "APPROVED"
      ? "doc-approved"
      : code === "REJECTED"
        ? "doc-rejected"
        : code === "SUSPENDED"
          ? "doc-expired"
          : "doc-pending";

  const load = useCallback(async () => {
    setLoading(true);
    const r = await apiFetch("/admin/driver-balances", { pin });
    setLoading(false);
    if (r.ok) {
      setDrivers(Array.isArray(r.data?.drivers) ? r.data.drivers : []);
      setSummary(r.data?.summary || null);
      setApiDown(false);
    } else setApiDown(true);
  }, [pin]);

  useEffect(() => {
    load();
  }, [load]);

  function openTopup(d) {
    setTopupFor(d);
    setAmount("");
    setNote("");
    setMsg("");
  }

  async function submitTopup() {
    if (!topupFor) return;
    const value = Number(String(amount).replace(/[^0-9]/g, ""));
    if (!Number.isInteger(value) || value < 1000 || value > 10000000) {
      setMsg(t("adm.bal.amountInvalid"));
      return;
    }
    if (
      !confirm(
        t("adm.bal.confirm")
          .replace("{amount}", value.toLocaleString("id-ID"))
          .replace("{name}", topupFor.name || topupFor.id),
      )
    )
      return;
    setBusy(true);
    setMsg("");
    const r = await apiFetch("/admin/driver-balances", {
      method: "POST",
      pin,
      body: { driver_id: topupFor.id, amount: value, note: note.trim() || undefined },
    });
    setBusy(false);
    if (r.ok) {
      setMsg(
        t("adm.bal.success")
          .replace("{amount}", value.toLocaleString("id-ID"))
          .replace("{name}", r.data?.driver_name || topupFor.name || topupFor.id)
          .replace("{balance}", (Number(r.data?.balance) || 0).toLocaleString("id-ID")),
      );
      setTopupFor(null);
      setAmount("");
      setNote("");
      await load();
    } else {
      setMsg(
        `${t("adm.common.failed")}: ${r.error === "unavailable" ? t("adm.common.unavailable") : r.error}`,
      );
    }
  }

  return (
    <div>
      <div className="adm-page-head">
        <h1>{t("adm.bal.title")}</h1>
      </div>
      <p className="lead">{t("adm.bal.lead")}</p>
      {apiDown && <p className="sheet-hint">{t("adm.bal.apiDown")}</p>}
      {msg && <p className="sheet-hint">{msg}</p>}
      {loading ? (
        <p className="lead">{t("adm.ov.loading")}</p>
      ) : (
        <>
          {summary && (
            <div className="adm-kpis">
              <div className="adm-kpi">
                <small>{t("adm.bal.totalPayable")}</small>
                <strong>{rupiah(summary.total_payable)}</strong>
                <p>
                  {summary.drivers_with_balance} {t("adm.bal.withBalance")}
                </p>
              </div>
              <div className="adm-kpi">
                <small>{t("adm.bal.totalEarned")}</small>
                <strong>{rupiah(summary.total_earned)}</strong>
                <p>{t("adm.bal.earnedNote")}</p>
              </div>
              <div className="adm-kpi">
                <small>{t("adm.bal.drivers")}</small>
                <strong>{summary.drivers_total}</strong>
                <p>{t("adm.bal.driversNote")}</p>
              </div>
            </div>
          )}
          {drivers.length === 0 ? (
            <p className="lead">{t("adm.bal.empty")}</p>
          ) : (
            <>
              <div className="field" style={{ maxWidth: 360 }}>
                <label>{t("adm.bal.searchLabel")}</label>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("adm.bal.searchPh")}
                />
              </div>
              {visibleDrivers.length === 0 ? (
                <p className="lead">{t("adm.bal.noMatch")}</p>
              ) : (
                visibleDrivers.map((d) => {
              const vehicle = [d.vehicle_brand, d.vehicle_plate]
                .filter(Boolean)
                .join(" · ");
              const isOpen = topupFor?.id === d.id;
              return (
                <div className="card" key={d.id} style={{ marginBottom: "1rem" }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <strong>{d.name || d.id}</strong>{" "}
                      <span className={`doc-badge ${statusClass(d.status)}`}>
                        {statusLabel(d.status)}
                      </span>
                      <div className="sheet-hint">
                        {maskPhone(d.phone)}
                        {vehicle ? ` · ${vehicle}` : ""}
                      </div>
                      <div
                        className="sheet-hint"
                        style={{ wordBreak: "break-all" }}
                      >
                        {t("adm.bal.idLabel")}: {d.id}
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <small>{t("adm.bal.balance")}</small>
                      <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
                        {rupiah(d.balance_payable)}
                      </div>
                    </div>
                  </div>
                  <div className="sheet-hint">
                    {t("adm.bal.earned")}: {rupiah(d.total_earned)} ·{" "}
                    {t("adm.bal.trips")}: {d.trips_paid} ·{" "}
                    {t("adm.bal.lastEarning")}:{" "}
                    {d.last_earning_at
                      ? formatDateTime(d.last_earning_at)
                      : t("adm.bal.never")}
                  </div>
                  {d.status === "APPROVED" ? (
                    isOpen ? (
                      <div style={{ marginTop: "0.75rem" }}>
                        <div className="field">
                          <label>{t("adm.bal.amount")}</label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1000}
                            max={10000000}
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            placeholder="10000"
                          />
                        </div>
                        <div
                          style={{
                            display: "flex",
                            gap: "0.5rem",
                            flexWrap: "wrap",
                            marginBottom: "0.75rem",
                          }}
                        >
                          {QUICK_AMOUNTS.map((q) => (
                            <button
                              key={q}
                              type="button"
                              className="btn btn-ghost"
                              onClick={() => setAmount(String(q))}
                            >
                              Rp{q.toLocaleString("id-ID")}
                            </button>
                          ))}
                        </div>
                        <div className="field">
                          <label>{t("adm.bal.note")}</label>
                          <input
                            type="text"
                            maxLength={200}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder={t("adm.bal.notePh")}
                          />
                        </div>
                        <div style={{ display: "flex", gap: "0.5rem" }}>
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={submitTopup}
                          >
                            {busy ? t("adm.common.saving") : t("adm.bal.submit")}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            disabled={busy}
                            onClick={() => setTopupFor(null)}
                          >
                            {t("adm.bal.cancel")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ marginTop: "0.75rem" }}>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => openTopup(d)}
                        >
                          {t("adm.bal.topup")}
                        </button>
                      </div>
                    )
                  ) : (
                    <p className="sheet-hint">{t("adm.bal.topupOnlyApproved")}</p>
                  )}
                </div>
              );
            })
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
