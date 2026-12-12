"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "../lib/tinulung-api";
import { rupiah } from "../lib/services-public";
import { useLanguage } from "./LanguageProvider";

// Kotak harga barang sebenarnya untuk driver (T-Mart/T-Shop, ITEM 6,
// 11 Des 2026): setelah belanja, driver mengisi harga sebenarnya
// sesuai struk (POST /api/tinulung/orders/[id]/goods-price). Harga
// disimpan di fare_snapshot.goods_actual dan dipakai settle saat
// COMPLETED — selisih dari perkiraan kembali ke Saldo pelanggan, harga
// sebenarnya diteruskan penuh ke driver (tanpa komisi).
// Hanya tampil untuk order Saldo + perkiraan > 0 (ada dana yang
// ditahan); Tunai/QRIS tetap bayar tunai ke driver seperti sebelumnya,
// jadi kotak ini tidak tampil. Harga boleh melebihi perkiraan —
// selisihnya TIDAK ditagih otomatis (menunggu keputusan Andrea);
// peringatan tampil di sini supaya driver tahu sebelum menyelesaikan
// order.
// Dipasang di dashboard driver tepat di bawah OrderPhotoBox (lihat
// laporan ITEM 6 untuk baris mount-nya) — file dashboard TIDAK diedit
// di sini. onSaved: muat ulang order aktif (pola OrderPhotoBox).
const EDITABLE_STATUSES = ["ASSIGNED", "ARRIVED", "IN_TRIP"];

export default function DriverGoodsPriceBox({ order, onSaved }) {
  const { t } = useLanguage();
  const estimate = Number(order?.goods_estimate) || 0;
  const [savedActual, setSavedActual] = useState(order?.goods_actual ?? null);
  const [value, setValue] = useState(order?.goods_actual != null ? String(order.goods_actual) : "");
  const [editing, setEditing] = useState(order?.goods_actual == null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  // Order aktif berganti (atau dimuat ulang) -> selaraskan isian lokal
  // dengan harga yang sudah tersimpan di order baru itu.
  useEffect(() => {
    const a = order?.goods_actual ?? null;
    setSavedActual(a);
    setValue(a != null ? String(a) : "");
    setEditing(a == null);
    setMsg("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id]);

  const isShopping = order?.service_type === "T-Mart" || order?.service_type === "T-Shop";
  const status = String(order?.status || "").toUpperCase();
  if (!isShopping || order?.payment_method !== "Saldo" || estimate <= 0 || !EDITABLE_STATUSES.includes(status)) {
    return null;
  }

  const typed = value === "" ? null : Math.round(Number(value));
  const showExcess = typed != null && Number.isFinite(typed) && typed > estimate;

  async function save() {
    if (typed == null || !Number.isFinite(typed) || typed < 0) {
      setMsg(t("dash.goods.driverFailed"));
      return;
    }
    setSaving(true);
    setMsg("");
    const r = await apiFetch(`/orders/${order.id}/goods-price`, {
      method: "POST",
      body: { goods_actual: typed },
    });
    setSaving(false);
    if (r.ok) {
      setSavedActual(typed);
      setEditing(false);
      setMsg(t("dash.goods.driverSaved"));
      if (onSaved) onSaved();
    } else {
      setMsg(r.error && r.error !== "unavailable" ? r.error : t("dash.goods.driverFailed"));
    }
  }

  return (
    <div style={{ borderTop: "1px solid var(--line)", paddingTop: "0.75rem", marginTop: "0.75rem" }}>
      <p style={{ margin: "0 0 0.25rem", fontWeight: 700 }}>{t("dash.goods.driverTitle")}</p>
      <p style={{ margin: "0 0 0.5rem", fontSize: "0.9rem", color: "#5b6b8c" }}>
        {t("dash.goods.estimate")}: {rupiah(estimate)}
      </p>
      <p style={{ margin: "0 0 0.5rem", fontSize: "0.9rem", color: "#5b6b8c" }}>{t("dash.goods.driverHint")}</p>
      {savedActual != null && !editing && (
        <p style={{ margin: "0 0 0.5rem" }}>
          {t("dash.goods.driverSet").replace("{amount}", rupiah(savedActual))}
          {savedActual > estimate && (
            <span style={{ display: "block", color: "#92400e", fontSize: "0.9rem" }}>
              {t("dash.goods.driverExceeds")
                .replace("{estimate}", estimate.toLocaleString("id-ID"))
                .replace("{excess}", (savedActual - estimate).toLocaleString("id-ID"))}
            </span>
          )}
        </p>
      )}
      {(editing || savedActual == null) && (
        <>
          <div className="field">
            <label htmlFor="drv-goods">{t("dash.goods.driverLabel")}</label>
            <input
              id="drv-goods"
              type="number"
              min="0"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t("dash.goods.driverPlaceholder")}
              inputMode="numeric"
            />
          </div>
          {showExcess && (
            <p style={{ margin: "0 0 0.5rem", color: "#92400e", fontSize: "0.9rem" }}>
              {t("dash.goods.driverExceeds")
                .replace("{estimate}", estimate.toLocaleString("id-ID"))
                .replace("{excess}", (typed - estimate).toLocaleString("id-ID"))}
            </p>
          )}
          <button type="button" className="btn" disabled={saving} onClick={save}>
            {saving ? t("dash.goods.driverSaving") : t("dash.goods.driverSave")}
          </button>
        </>
      )}
      {savedActual != null && !editing && (
        <button
          type="button"
          className="btn btn-ghost"
          style={{ marginTop: "0.5rem" }}
          onClick={() => {
            setValue(String(savedActual));
            setEditing(true);
            setMsg("");
          }}
        >
          {t("dash.goods.driverChange")}
        </button>
      )}
      {msg && <p style={{ margin: "0.5rem 0 0" }}>{msg}</p>}
    </div>
  );
}
