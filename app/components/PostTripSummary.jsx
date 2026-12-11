"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { rupiah, APP_FEE } from "../lib/fares";
import { useLanguage } from "./LanguageProvider";

// Layar selesai-trip (Andrea 11 Des 2026, pola screenshot Gojek —
// identitas tetap biru Tinulung, bukan hijau): bintang + ulasan driver,
// kartu tip, kartu Poin, rincian perjalanan, rincian biaya, tombol
// Bantuan + Download bukti (unduh struk sebagai file teks .txt).
// Dipakai di detail Aktivitas untuk order COMPLETED. Satu rating per
// order; tip dicatat di tinulung_ratings (tip_method BALANCE/QRIS;
// Tunai DIHAPUS 11 Des 2026). Tip QRIS: invoice Duitku, 100% ke driver
// setelah callback lunas (tip_paid=false sampai lunas).
// Tombol "Bayar dari Saldo" (11 Des 2026) memanggil wallet/pay untuk
// order Saldo — sebelum ini tidak ada klien yang memanggil endpoint
// itu, jadi bagi hasil driver tidak pernah tercatat.
// Poin: 1 Poin per Rp1.000 tarif (POINTS_EARN_PER_RUPIAH) — sama seperti
// yang diberikan sistem saat order selesai.
const RATING_TAGS = [
  { id: "RAMAH", label: "dash.rating.tag.friendly" },
  { id: "TEPAT_WAKTU", label: "dash.rating.tag.ontime" },
  { id: "AMAN", label: "dash.rating.tag.safe" },
  { id: "NYAMAN", label: "dash.rating.tag.comfortable" },
];

const TIP_PRESETS = [5000, 10000, 15000, 20000];

function payMethodLabel(pay, t) {
  if (pay === "Tunai") return t("order.payCash");
  if (pay === "QRIS") return t("order.payQris");
  if (pay === "Saldo") return t("order.payBalanceShort");
  return pay || "—";
}

export default function PostTripSummary({ order: o, rating, onRated }) {
  const { t } = useLanguage();
  const [stars, setStars] = useState(5);
  const [tags, setTags] = useState([]);
  const [comment, setComment] = useState("");
  const [tipPreset, setTipPreset] = useState(null); // angka | "custom" | null
  const [tipCustom, setTipCustom] = useState("");
  const [tipMethod, setTipMethod] = useState("BALANCE"); // BALANCE = Saldo, QRIS = QRIS (Tunai dihapus 11 Des 2026)
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  // Bayar tarif dari Saldo (Andrea 11 Des 2026): endpoint wallet/pay
  // sudah ada sejak awal tapi tidak pernah dipanggil klien mana pun —
  // tombol ini yang memanggilnya, khusus order Saldo yang COMPLETED.
  // paid: null = belum dicek, true = sudah dibayar, false = belum.
  const isSaldo = o.pay === "Saldo";
  const [paid, setPaid] = useState(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");
  const [payInsufficient, setPayInsufficient] = useState(false);

  // Pra-cek lunas: cari entri PAYMENT order ini di riwayat dompet
  // (best-effort, limit 100 — bila terlewat, respons duplicate dari
  // wallet/pay yang menjadi penentu dan tetap menampilkan lunas).
  useEffect(() => {
    if (!isSaldo) return;
    let alive = true;
    apiFetch("/wallet/transactions?ref_type=PAYMENT&limit=100", {
      headers: customerHeaders(),
    })
      .then((r) => {
        if (!alive) return;
        const list = r.ok && Array.isArray(r.data?.transactions) ? r.data.transactions : [];
        setPaid(list.some((tx) => tx.ref_id === o.id));
      })
      .catch(() => {
        if (alive) setPaid(false);
      });
    return () => {
      alive = false;
    };
  }, [isSaldo, o.id]);

  async function payFromBalance() {
    if (paying || paid) return;
    setPaying(true);
    setPayError("");
    setPayInsufficient(false);
    const r = await apiFetch("/wallet/pay", {
      method: "POST",
      headers: customerHeaders(),
      body: { order_id: o.id },
    });
    setPaying(false);
    if (r.ok) {
      // Sukses maupun duplicate (sudah pernah dibayar) -> lunas.
      setPaid(true);
    } else if (r.data?.code === "INSUFFICIENT_BALANCE") {
      setPayError(t("dash.posttrip.payInsufficient"));
      setPayInsufficient(true);
    } else {
      setPayError(t("dash.posttrip.payFailed"));
    }
  }

  const fare = Number(o.total) || 0; // total_fare — SUDAH termasuk biaya jasa
  // Rincian biaya (keputusan Andrea 11 Des 2026): Biaya Perjalanan =
  // tarif perjalanan, Biaya jasa aplikasi = Rp2.000 flat (100% Tinulung).
  // rideFare/appFee dari API; fallback untuk order lama tanpa field itu.
  const appFee = o.appFee != null ? Number(o.appFee) : fare > 0 ? APP_FEE : 0;
  const rideFare = o.rideFare != null ? Number(o.rideFare) : Math.max(0, fare - appFee);
  // Diskon voucher: rideFare di atas adalah tarif SETELAH diskon; bila
  // ada diskon, Biaya Perjalanan menampilkan tarif SEBELUM diskon dan
  // baris "Diskon voucher" menampilkan potongannya — angka tetap
  // konsisten: sebelum diskon − diskon + biaya jasa + tip = Total.
  const discount = Math.max(0, Number(o.discount) || 0);
  const fareBeforeDiscount = o.fareBeforeDiscount != null ? Number(o.fareBeforeDiscount) : null;
  const displayRideFare = discount > 0 && fareBeforeDiscount != null ? fareBeforeDiscount : rideFare;
  const points = Math.floor(fare / 1000);
  const pickedTip =
    tipPreset === "custom"
      ? Math.max(0, Math.round(Number(tipCustom) || 0))
      : typeof tipPreset === "number"
        ? tipPreset
        : 0;
  // Tip yang tampil di rincian biaya: yang sudah dikirim dan LUNAS
  // (tip QRIS yang belum dibayar tidak dihitung — tip_paid=false), atau
  // yang sedang dipilih di kartu tip (pratinjau live).
  const tipPending = Boolean(rating && rating.tip_method === "QRIS" && rating.tip_paid === false);
  const shownTip = rating ? (tipPending ? 0 : Number(rating.tip) || 0) : pickedTip;
  const total = fare + shownTip;

  function toggleTag(id) {
    setTags((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function pickTip(value) {
    setTipPreset((prev) => (prev === value ? null : value));
  }

  async function submit(e) {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setError("");
    const tip = pickedTip > 0 ? pickedTip : null;
    const r = await apiFetch("/ratings", {
      method: "POST",
      headers: customerHeaders(),
      body: {
        order_id: o.id,
        stars,
        tags,
        comment: comment.trim() || null,
        tip,
        tip_method: tip ? tipMethod : "BALANCE",
      },
    });
    setSending(false);
    if (r.ok) {
      // Tip QRIS: server membuat invoice Duitku — arahkan pelanggan ke
      // halaman bayar. Rating sudah tercatat (tip_paid=false); setelah
      // bayar lunas, callback menandai tip lunas dan Aktivitas memuat
      // ulang rating saat pelanggan kembali (returnUrl).
      if (r.data?.payment_url) {
        window.location.href = r.data.payment_url;
        return;
      }
      if (onRated) onRated(r.data?.rating || null);
    } else if (r.data?.code === "INSUFFICIENT_BALANCE") {
      setError(t("dash.rating.tipInsufficient"));
    } else {
      setError(r.error === "unavailable" ? t("dash.rating.unavailable") : t("dash.rating.failed"));
    }
  }

  const driverRating =
    o.driverRatingAvg != null
      ? `${Number(o.driverRatingAvg).toFixed(1)}${o.driverRatingCount != null ? ` (${o.driverRatingCount})` : ""}`
      : t("dash.act.detail.noRating");
  const vehicleType =
    o.driverVehicleType === "MOBIL"
      ? t("dash.act.detail.vehicleCar")
      : o.driverVehicleType
        ? t("dash.act.detail.vehicleMotor")
        : "";

  // Kartu driver — tampil TEPAT DI BAWAH bintang rating (pola contoh
  // Gojek), sebelum kartu Poin dan sebelum tag/komentar/tip. Dipakai di
  // dalam form (belum dirating) dan setelah kartu ucapan terima kasih
  // (sudah dirating); bukan lagi di bagian "always" supaya tidak ganda.
  const driverCard = o.driverAssigned ? (
    <div className="card" style={{ marginTop: "0.75rem", display: "flex", alignItems: "center", gap: "0.75rem" }}>
      {o.driverPhotoUrl ? (
        <img src={o.driverPhotoUrl} alt="" width={56} height={56} style={{ borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
      ) : (
        <span aria-hidden="true" style={{ width: 56, height: 56, borderRadius: "50%", background: "linear-gradient(135deg, #274ba7, #1b9bff)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.4rem", fontWeight: 800, flexShrink: 0 }}>
          {(o.driverName || "?").charAt(0).toUpperCase()}
        </span>
      )}
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontWeight: 700 }}>{o.driverName || "—"}</p>
        <p style={{ margin: "0.15rem 0 0", color: "var(--muted)", fontSize: "0.9rem" }}>
          {o.driverRatingAvg != null ? (
            <>
              <span aria-hidden="true">
                {[1, 2, 3, 4, 5].map((n) => (
                  <span key={n} style={{ color: n <= Math.round(Number(o.driverRatingAvg)) ? "#f59e0b" : "#cbd5e1" }}>★</span>
                ))}
              </span>{" "}
              {driverRating}
            </>
          ) : (
            driverRating
          )}
          {vehicleType ? ` · ${vehicleType}` : ""}
          {o.driverVehicleBrand ? ` ${o.driverVehicleBrand}` : ""}
        </p>
        {o.driverVehiclePlate && (
          <p style={{ margin: "0.35rem 0 0" }}>
            <span style={{ fontWeight: 800, letterSpacing: "0.04em", background: "var(--surface-muted)", border: "1px solid var(--line)", borderRadius: "8px", padding: "0.15rem 0.5rem", fontSize: "0.9rem" }}>
              {o.driverVehiclePlate}
            </span>
          </p>
        )}
      </div>
    </div>
  ) : null;

  // Unduh bukti perjalanan sebagai file teks (.txt) — rincian yang sama
  // dengan yang tampil di layar (tanggal, rute, Biaya Perjalanan,
  // diskon bila ada, biaya jasa, tip, total, metode bayar, poin).
  function downloadReceipt() {
    try {
      const lines = [
        "Tinulung",
        t("dash.posttrip.receiptTitle"),
        "",
        `${t("dash.posttrip.receiptOrder")} ${o.id}`,
        o.at ? new Date(o.at).toLocaleString("id-ID") : "",
        o.driverName
          ? [o.driverName, o.driverVehiclePlate, o.driverVehicleBrand].filter(Boolean).join(" · ")
          : "",
        "",
        `${t("dash.posttrip.pickup")}: ${o.jemput || "—"}`,
        `${t("dash.posttrip.dest")}: ${o.tujuan || "—"}${o.km != null ? ` (${String(o.km).replace(".", ",")} km)` : ""}`,
        "",
        `${t("dash.posttrip.fareRow")}: ${displayRideFare > 0 ? rupiah(displayRideFare) : "—"}`,
      ];
      if (discount > 0) lines.push(`${t("dash.posttrip.discountRow")}: -${rupiah(discount)}`);
      if (appFee > 0) lines.push(`${t("dash.posttrip.appFeeRow")}: ${rupiah(appFee)}`);
      if (shownTip > 0) lines.push(`${t("dash.posttrip.tipRow")}: ${rupiah(shownTip)}`);
      lines.push(`${t("dash.posttrip.totalRow")}: ${total > 0 ? rupiah(total) : "—"}`);
      // Bila Saldo dan belum dibayar, struk jujur menulis belum dibayar.
      const receiptPaidLabel =
        isSaldo && paid === false
          ? t("dash.posttrip.unpaid")
          : t("dash.posttrip.paid").replace("{method}", payMethodLabel(o.pay, t));
      lines.push(`${receiptPaidLabel}: ${total > 0 ? rupiah(total) : "—"}`);
      if (fare > 0) lines.push(`${t("dash.posttrip.pointsTitle")}: ${points} ${t("dash.posttrip.pointsUnit")}`);
      const blob = new Blob([lines.filter((l) => l !== "").join("\n") + "\n"], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tinulung-bukti-${o.id}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Unduhan tidak tersedia — tombol diam saja.
    }
  }

  return (
    <div className="posttrip" style={{ marginTop: "0.75rem" }}>
      {!rating ? (
        <form onSubmit={submit} className="card rating-box" style={{ marginTop: 0 }}>
          <h3 style={{ marginTop: 0, textAlign: "center" }}>{t("dash.posttrip.rateTitle")}</h3>
          <p style={{ textAlign: "center", color: "var(--muted)", marginTop: "-0.5rem" }}>
            {t("dash.posttrip.rateSub")}
          </p>
          <div className="stars" role="radiogroup" aria-label={t("dash.rating.starsLabel")} style={{ justifyContent: "center" }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={"star" + (n <= stars ? " on" : "")}
                onClick={() => setStars(n)}
                aria-label={t("dash.rating.starAria").replace("{n}", String(n))}
                aria-checked={n === stars}
                role="radio"
              >
                ★
              </button>
            ))}
          </div>
          {driverCard}
          <div className="chips" style={{ margin: "0.75rem 0", justifyContent: "center" }}>
            {RATING_TAGS.map((tag) => (
              <button key={tag.id} type="button" className={"chip" + (tags.includes(tag.id) ? " active" : "")} onClick={() => toggleTag(tag.id)}>
                {t(tag.label)}
              </button>
            ))}
          </div>
          <div className="field">
            <label>{t("dash.rating.commentLabel")}</label>
            <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} placeholder={t("dash.rating.commentPlaceholder")} />
          </div>
          <div className="field">
            <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>{t("dash.posttrip.tipTitle")}</span>
            <div className="chips" style={{ marginTop: "0.4rem" }}>
              {TIP_PRESETS.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  className={"chip" + (tipPreset === amount ? " active" : "")}
                  onClick={() => pickTip(amount)}
                  aria-pressed={tipPreset === amount}
                >
                  {rupiah(amount)}
                </button>
              ))}
              <button
                type="button"
                className={"chip" + (tipPreset === "custom" ? " active" : "")}
                onClick={() => pickTip("custom")}
                aria-pressed={tipPreset === "custom"}
              >
                {t("dash.posttrip.tipOther")}
              </button>
              <button
                type="button"
                className={"chip" + (tipPreset === null ? " active" : "")}
                onClick={() => setTipPreset(null)}
                aria-pressed={tipPreset === null}
              >
                {t("dash.posttrip.tipNone")}
              </button>
            </div>
            {tipPreset === "custom" && (
              <input
                type="number"
                min={0}
                step={1000}
                value={tipCustom}
                onChange={(e) => setTipCustom(e.target.value)}
                placeholder={t("dash.rating.tipPlaceholder")}
                style={{ marginTop: "0.5rem" }}
              />
            )}
            {pickedTip > 0 && (
              <div className="chips" style={{ marginTop: "0.5rem" }} role="group" aria-label={t("dash.posttrip.tipMethodLabel")}>
                <button
                  type="button"
                  className={"chip" + (tipMethod === "BALANCE" ? " active" : "")}
                  onClick={() => setTipMethod("BALANCE")}
                  aria-pressed={tipMethod === "BALANCE"}
                >
                  {t("order.payBalanceShort")}
                </button>
                <button
                  type="button"
                  className={"chip" + (tipMethod === "QRIS" ? " active" : "")}
                  onClick={() => setTipMethod("QRIS")}
                  aria-pressed={tipMethod === "QRIS"}
                >
                  {t("order.payQris")}
                </button>
              </div>
            )}
            <p style={{ color: "var(--muted)", fontSize: "0.85rem", margin: "0.4rem 0 0" }}>
              {pickedTip > 0 && tipMethod === "QRIS"
                ? t("dash.posttrip.tipQrisNote")
                : pickedTip > 0
                  ? t("dash.posttrip.tipBalanceNote")
                  : t("dash.posttrip.tipNote")}
            </p>
          </div>
          <button className="btn" type="submit" disabled={sending} style={{ width: "100%" }}>
            {sending ? t("dash.rating.sending") : t("dash.rating.submit")}
          </button>
          {error && <p style={{ color: "#dc2626" }}>{error}</p>}
        </form>
      ) : (
        <>
          <div className="card rating-box" style={{ marginTop: 0, textAlign: "center" }}>
            <p style={{ margin: 0 }}>
              <strong>{t("dash.rating.done")}</strong> {t("dash.rating.doneSub")}
            </p>
            <div className="stars" aria-label={t("dash.rating.starsLabel")} style={{ justifyContent: "center", marginTop: "0.5rem" }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <span key={n} className={"star" + (n <= Number(rating.stars) ? " on" : "")} style={{ cursor: "default" }}>
                  ★
                </span>
              ))}
            </div>
            {rating.comment && <p style={{ color: "var(--muted)", marginBottom: 0 }}>“{rating.comment}”</p>}
          </div>
          {tipPending && (
            <p style={{ margin: "0.5rem 0 0", color: "#92400e", background: "#fef3c7", borderRadius: "0.6rem", padding: "0.6rem 0.75rem", fontSize: "0.9rem" }}>
              {t("dash.posttrip.tipPending").replace("{tip}", rupiah(Number(rating.tip) || 0))}
            </p>
          )}
          {driverCard}
        </>
      )}

      {/* Kartu Poin */}
      <div className="card" style={{ marginTop: "0.75rem", display: "flex", alignItems: "center", gap: "0.75rem" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.9rem" }}>{t("dash.posttrip.pointsTitle")}</p>
          <p style={{ margin: "0.15rem 0 0", fontSize: "1.5rem", fontWeight: 800 }}>
            {fare > 0 ? `${points} ${t("dash.posttrip.pointsUnit")}` : "—"}
          </p>
          <p style={{ margin: "0.15rem 0 0", color: "var(--muted)", fontSize: "0.85rem" }}>{t("dash.posttrip.pointsNote")}</p>
        </div>
        <img src="/tinulung-poin.png" alt="Poin Tinulung" width={40} height={40} style={{ objectFit: "contain", flexShrink: 0 }} />
      </div>

      {/* Detail perjalanan */}
      <div className="card" style={{ marginTop: "0.75rem" }}>
        <p style={{ margin: "0 0 0.6rem", color: "var(--muted)", fontSize: "0.9rem" }}>{t("dash.posttrip.tripTitle")}</p>
        <div style={{ display: "flex", gap: "0.6rem", alignItems: "flex-start" }}>
          <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: "50%", background: "#16a34a", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: "0.1rem" }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></svg>
          </span>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.85rem" }}>{t("dash.posttrip.pickup")}</p>
            <p style={{ margin: 0, fontWeight: 600 }}>{o.jemput || "—"}</p>
          </div>
        </div>
        <div style={{ display: "flex", gap: "0.6rem", alignItems: "flex-start", marginTop: "0.6rem" }}>
          <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: "50%", background: "#ea7c28", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: "0.1rem" }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#fff" }} />
          </span>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.85rem" }}>
              {t("dash.posttrip.dest")}
              {o.km != null ? ` · ${String(o.km).replace(".", ",")} km` : ""}
            </p>
            <p style={{ margin: 0, fontWeight: 600 }}>{o.tujuan || "—"}</p>
          </div>
        </div>
      </div>

      {/* Detail pembayaran: Biaya Perjalanan + Diskon voucher (bila ada)
          + Biaya jasa aplikasi (Rp2.000 flat, keputusan Andrea 11 Des
          2026) + Tip + Total. */}
      <div className="card" style={{ marginTop: "0.75rem" }}>
        <p style={{ margin: "0 0 0.6rem", color: "var(--muted)", fontSize: "0.9rem" }}>{t("dash.posttrip.payTitle")}</p>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem" }}>
          <span>{t("dash.posttrip.fareRow")}</span>
          <span style={{ fontWeight: 600 }}>{displayRideFare > 0 ? rupiah(displayRideFare) : "—"}</span>
        </div>
        {discount > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", marginTop: "0.4rem" }}>
            <span>{t("dash.posttrip.discountRow")}</span>
            <span style={{ fontWeight: 600 }}>−{rupiah(discount)}</span>
          </div>
        )}
        {appFee > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", marginTop: "0.4rem" }}>
            <span>{t("dash.posttrip.appFeeRow")}</span>
            <span style={{ fontWeight: 600 }}>{rupiah(appFee)}</span>
          </div>
        )}
        {shownTip > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", marginTop: "0.4rem" }}>
            <span>{t("dash.posttrip.tipRow")}</span>
            <span style={{ fontWeight: 600 }}>{rupiah(shownTip)}</span>
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", marginTop: "0.4rem", paddingTop: "0.5rem", borderTop: "1px solid var(--line)", fontWeight: 800 }}>
          <span>{t("dash.posttrip.totalRow")}</span>
          <span>{total > 0 ? rupiah(total) : "—"}</span>
        </div>
        {isSaldo && paid === false ? (
          <div style={{ marginTop: "0.6rem" }}>
            <button type="button" className="btn" onClick={payFromBalance} disabled={paying} style={{ width: "100%" }}>
              {paying ? t("dash.posttrip.paying") : t("dash.posttrip.payBalanceBtn").replace("{amount}", rupiah(fare))}
            </button>
            {payError && (
              <p style={{ color: "#dc2626", margin: "0.5rem 0 0", fontSize: "0.9rem" }}>
                {payError}{" "}
                {payInsufficient && <Link href="/dashboard/dompet">{t("dash.posttrip.payTopup")}</Link>}
              </p>
            )}
          </div>
        ) : (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", marginTop: "0.6rem" }}>
              <span>{t("dash.posttrip.paid").replace("{method}", payMethodLabel(o.pay, t))}</span>
              <span style={{ fontWeight: 600 }}>{total > 0 ? rupiah(total) : "—"}</span>
            </div>
            {isSaldo && paid === true && (
              <p style={{ margin: "0.5rem 0 0", color: "#15803d", fontSize: "0.9rem", fontWeight: 600 }}>
                ✓ {t("dash.posttrip.paidBalance")}
              </p>
            )}
          </>
        )}
      </div>

      {/* Bantuan + Download bukti */}
      <div style={{ display: "flex", gap: "0.75rem", marginTop: "0.75rem" }}>
        <Link href="/tanya-jawab" className="btn btn-ghost" style={{ flex: 1, textAlign: "center", textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {t("dash.posttrip.helpBtn")}
        </Link>
        <button type="button" className="btn" onClick={downloadReceipt} style={{ flex: 2 }}>
          {t("dash.posttrip.receiptBtn")}
        </button>
      </div>
    </div>
  );
}
