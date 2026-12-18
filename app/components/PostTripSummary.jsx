"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch, customerHeaders } from "../lib/tinulung-api";
import { rupiah, APP_FEE } from "../lib/services-public";
import ServiceIcon from "./ServiceIcon";
import { useLanguage } from "./LanguageProvider";

// Layar selesai-trip (Andrea 11 Des 2026, pola screenshot Gojek —
// identitas tetap biru Tinulung, bukan hijau): bintang + ulasan driver,
// kartu tip, kartu Poin, rincian perjalanan, rincian biaya, tombol
// Bantuan + Download bukti (unduh struk sebagai file teks .txt).
// Dipakai di detail Aktivitas untuk order COMPLETED. Satu rating per
// order; tip dicatat di tinulung_ratings (tip_method BALANCE/QRIS;
// Tunai DIHAPUS 11 Des 2026). Tip QRIS: invoice Duitku, 100% ke driver
// setelah callback lunas (tip_paid=false sampai lunas). Tip QRIS yang
// belum lunas punya tiga jalan keluar di banner (ITEM 16): Bayar lagi,
// Bayar pakai Saldo, Batalkan tip — POST /gateway-tips/resolve.
// Poin: 1 Poin per Rp1.000 tarif (POINTS_EARN_PER_RUPIAH) — sama seperti
// yang diberikan sistem saat order selesai. Order T-Food: dasar poin
// TIDAK termasuk total harga makanan (ITEM 13, 11 Des 2026), sama
// seperti awardOrderPoints di server.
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

export default function PostTripSummary({ order: o, rating, onRated, merchantReview, onMerchantReviewed }) {
  const { t } = useLanguage();
  const [stars, setStars] = useState(5);
  const [tags, setTags] = useState([]);
  const [comment, setComment] = useState("");
  const [tipPreset, setTipPreset] = useState(null); // angka | "custom" | null
  const [tipCustom, setTipCustom] = useState("");
  const [tipMethod, setTipMethod] = useState("BALANCE"); // BALANCE = Saldo, QRIS = QRIS (Tunai dihapus 11 Des 2026)
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // Jalan keluar tip QRIS belum lunas (ITEM 16): aksi yang sedang jalan
  // ("RETRY_QRIS" | "PAY_BALANCE" | "CANCEL" | null), konfirmasi batal
  // dua langkah, dan pesan galat khusus banner tip.
  const [tipAction, setTipAction] = useState(null);
  const [tipCancelConfirm, setTipCancelConfirm] = useState(false);
  const [tipError, setTipError] = useState("");
  // Ulasan warung T-Food (Batch F Fase 3): terpisah dari rating
  // driver, satu per order, tidak bisa diubah sesudah terkirim.
  const [merchantStars, setMerchantStars] = useState(5);
  const [merchantComment, setMerchantComment] = useState("");
  const [merchantSending, setMerchantSending] = useState(false);
  const [merchantError, setMerchantError] = useState("");
  const merchantName = o.merchantName || o.foodOrder?.merchant_nama || null;
  const isFoodOrder = Boolean(o.merchantId || merchantName);

  async function submitMerchantReview(e) {
    e.preventDefault();
    if (merchantSending) return;
    setMerchantSending(true);
    setMerchantError("");
    const r = await apiFetch("/food/reviews", {
      method: "POST",
      headers: customerHeaders(),
      body: {
        order_id: o.id,
        stars: merchantStars,
        comment: merchantComment.trim() || null,
      },
    });
    setMerchantSending(false);
    if (r.ok) {
      if (onMerchantReviewed) onMerchantReviewed(r.data?.review || null);
    } else {
      setMerchantError(
        r.error === "unavailable"
          ? t("dash.rating.unavailable")
          : r.error || t("dash.merchantReview.failed"),
      );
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
  // Total harga makanan T-Food (ITEM 13, 11 Des 2026): dari API
  // (food_total) bila diteruskan pemanggil; bila tidak, diturunkan dari
  // total − rideFare − biaya jasa (ride_fare dari API sudah tidak
  // memuat harga makanan). Order non-food / data lokal lama -> 0.
  const foodTotal =
    o.foodTotal != null || o.food_total != null
      ? Math.max(0, Number(o.foodTotal ?? o.food_total) || 0)
      : Math.max(0, fare - rideFare - appFee);
  // Dasar poin sama dengan server (awardOrderPoints): total_fare tanpa
  // harga makanan, biaya jasa tetap termasuk.
  // Diskon promo warung (Batch F Fase 2): foodTotal adalah sesudah
  // diskon; baris makanan menampilkan total SEBELUM diskon dan
  // baris "Diskon warung" potongannya, jadi rincian tetap menjumlah
  // ke Total. Tanpa promo: sama seperti sebelumnya.
  const merchantDiscount = Math.max(
    0,
    Number(o.merchantDiscount ?? o.merchant_discount_amount) || 0,
  );
  const foodTotalBeforeDiscount =
    o.foodTotalBeforeDiscount != null || o.food_total_before_discount != null
      ? Math.max(0, Number(o.foodTotalBeforeDiscount ?? o.food_total_before_discount) || 0)
      : foodTotal + merchantDiscount;
  const displayFoodTotal = merchantDiscount > 0 ? foodTotalBeforeDiscount : foodTotal;
  const points = Math.floor(Math.max(0, fare - foodTotal) / 1000);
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

  // Tiga jalan keluar tip QRIS yang belum lunas (ITEM 16, 11 Des 2026):
  // Bayar lagi (invoice QRIS baru nominal sama), Bayar pakai Saldo
  // (100% ke driver), Batalkan tip. Server yang menjaga aturan uang
  // (driver dikredit tepat satu kali; invoice lama yang terlanjur
  // dibayar dikembalikan ke Saldo) — lihat
  // app/api/tinulung/gateway-tips/resolve/route.js.
  async function resolveTip(action) {
    if (tipAction) return;
    setTipAction(action);
    setTipError("");
    const r = await apiFetch("/gateway-tips/resolve", {
      method: "POST",
      headers: customerHeaders(),
      body: { order_id: o.id, action },
    });
    setTipAction(null);
    if (r.ok) {
      if (r.data?.payment_url) {
        window.location.href = r.data.payment_url;
        return;
      }
      setTipCancelConfirm(false);
      if (onRated) onRated(r.data?.rating || null);
    } else if (r.data?.code === "INSUFFICIENT_BALANCE") {
      setTipError(t("dash.rating.tipInsufficient"));
    } else {
      setTipError(t("dash.posttrip.tipActionFailed"));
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
    <div className="ui-card trip-card trip-driver-card">
      {o.driverPhotoUrl ? (
        <img src={o.driverPhotoUrl} alt="" width={56} height={56} className="trip-driver-photo" />
      ) : (
        <span aria-hidden="true" className="trip-driver-avatar">
          {(o.driverName || "?").charAt(0).toUpperCase()}
        </span>
      )}
      <div className="trip-driver-main">
        <p className="trip-driver-name">{o.driverName || "—"}</p>
        <p className="trip-driver-meta">
          {o.driverRatingAvg != null ? (
            <>
              <span aria-hidden="true">
                {[1, 2, 3, 4, 5].map((n) => (
                  <span key={n} style={{ color: n <= Math.round(Number(o.driverRatingAvg)) ? "var(--ink)" : "var(--faint)" }}>★</span>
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
          <p className="trip-driver-plate">
            <span>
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
      if (foodTotal > 0) lines.push(`${t("order.foodSubtotal")}: ${rupiah(foodTotal)}`);
      if (appFee > 0) lines.push(`${t("dash.posttrip.appFeeRow")}: ${rupiah(appFee)}`);
      if (shownTip > 0) lines.push(`${t("dash.posttrip.tipRow")}: ${rupiah(shownTip)}`);
      lines.push(`${t("dash.posttrip.totalRow")}: ${total > 0 ? rupiah(total) : "—"}`);
      // Baris metode bayar di struk: hanya label + metode (total sudah
      // ada di baris Total di atas) — supaya tidak dobel titik dua.
      lines.push(t("dash.posttrip.paid").replace("{method}", payMethodLabel(o.pay, t)));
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
    <div className="posttrip">
      {!rating ? (
        <form onSubmit={submit} className="ui-card rating-box">
          <h3 className="ui-screen-title trip-rate-title">{t("dash.posttrip.rateTitle")}</h3>
          <p className="ui-meta trip-rate-sub">
            {t("dash.posttrip.rateSub")}
          </p>
          <div className="stars" role="radiogroup" aria-label={t("dash.rating.starsLabel")}>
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
          <div className="chips trip-tags">
            {RATING_TAGS.map((tag) => (
              <button key={tag.id} type="button" className={"chip ui-chip" + (tags.includes(tag.id) ? " active ui-chip--on" : "")} onClick={() => toggleTag(tag.id)}>
                {t(tag.label)}
              </button>
            ))}
          </div>
          <div className="field">
            <label>{t("dash.rating.commentLabel")}</label>
            <textarea className="ui-field ui-field--area" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} placeholder={t("dash.rating.commentPlaceholder")} />
          </div>
          <div className="field">
            <span className="trip-tip-label">{t("dash.posttrip.tipTitle")}</span>
            <div className="chips trip-tip-chips">
              {TIP_PRESETS.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  className={"chip ui-chip" + (tipPreset === amount ? " active ui-chip--on" : "")}
                  onClick={() => pickTip(amount)}
                  aria-pressed={tipPreset === amount}
                >
                  {rupiah(amount)}
                </button>
              ))}
              <button
                type="button"
                className={"chip ui-chip" + (tipPreset === "custom" ? " active ui-chip--on" : "")}
                onClick={() => pickTip("custom")}
                aria-pressed={tipPreset === "custom"}
              >
                {t("dash.posttrip.tipOther")}
              </button>
              <button
                type="button"
                className={"chip ui-chip" + (tipPreset === null ? " active ui-chip--on" : "")}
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
                className="ui-field trip-tip-custom"
              />
            )}
            {pickedTip > 0 && (
              <div className="chips trip-tip-chips" role="group" aria-label={t("dash.posttrip.tipMethodLabel")}>
                <button
                  type="button"
                  className={"chip ui-chip" + (tipMethod === "BALANCE" ? " active ui-chip--on" : "")}
                  onClick={() => setTipMethod("BALANCE")}
                  aria-pressed={tipMethod === "BALANCE"}
                >
                  {t("order.payBalanceShort")}
                </button>
                <button
                  type="button"
                  className={"chip ui-chip" + (tipMethod === "QRIS" ? " active ui-chip--on" : "")}
                  onClick={() => setTipMethod("QRIS")}
                  aria-pressed={tipMethod === "QRIS"}
                >
                  {t("order.payQris")}
                </button>
              </div>
            )}
            <p className="trip-tip-note">
              {pickedTip > 0 && tipMethod === "QRIS"
                ? t("dash.posttrip.tipQrisNote")
                : pickedTip > 0
                  ? t("dash.posttrip.tipBalanceNote")
                  : t("dash.posttrip.tipNote")}
            </p>
          </div>
          <button className="ui-cta" type="submit" disabled={sending}>
            <span className="ui-cta-main">
              <span className="ui-cta-label">{sending ? t("dash.rating.sending") : t("dash.rating.submit")}</span>
            </span>
            <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={20} /></span>
          </button>
          {error && <p className="trip-form-error">{error}</p>}
        </form>
      ) : (
        <>
          <div className="ui-card rating-box trip-done">
            <p className="trip-done-text">
              <strong>{t("dash.rating.done")}</strong> {t("dash.rating.doneSub")}
            </p>
            <div className="stars" aria-label={t("dash.rating.starsLabel")}>
              {[1, 2, 3, 4, 5].map((n) => (
                <span key={n} className={"star" + (n <= Number(rating.stars) ? " on" : "")} style={{ cursor: "default" }}>
                  ★
                </span>
              ))}
            </div>
            {rating.comment && <p className="trip-done-comment">“{rating.comment}”</p>}
          </div>
          {tipPending && (
            <div className="trip-tip-pending">
              <p>
                {t("dash.posttrip.tipPending").replace("{tip}", rupiah(Number(rating.tip) || 0))}
              </p>
              {/* Tiga jalan keluar (ITEM 16) — banner tidak lagi buntu. */}
              {!tipCancelConfirm ? (
                <div className="trip-tip-pending-actions">
                  <button type="button" className="btn" disabled={Boolean(tipAction)} onClick={() => resolveTip("RETRY_QRIS")}>
                    {tipAction === "RETRY_QRIS" ? t("dash.rating.sending") : t("dash.posttrip.tipPayAgain")}
                  </button>
                  <button type="button" className="btn btn-ghost" disabled={Boolean(tipAction)} onClick={() => resolveTip("PAY_BALANCE")}>
                    {tipAction === "PAY_BALANCE" ? t("dash.rating.sending") : t("dash.posttrip.tipPayBalance")}
                  </button>
                  <button type="button" className="btn btn-ghost trip-tip-cancel" disabled={Boolean(tipAction)} onClick={() => setTipCancelConfirm(true)}>
                    {t("dash.posttrip.tipCancel")}
                  </button>
                </div>
              ) : (
                <div className="trip-tip-confirm">
                  <p className="trip-tip-confirm-text">{t("dash.posttrip.tipCancelConfirm")}</p>
                  <div className="trip-tip-confirm-row">
                    <button type="button" className="btn btn-ghost" disabled={Boolean(tipAction)} onClick={() => setTipCancelConfirm(false)}>
                      {t("dash.posttrip.tipCancelNo")}
                    </button>
                    <button type="button" className="btn trip-tip-yes" disabled={Boolean(tipAction)} onClick={() => resolveTip("CANCEL")}>
                      {tipAction === "CANCEL" ? t("dash.rating.sending") : t("dash.posttrip.tipCancelYes")}
                    </button>
                  </div>
                </div>
              )}
              {tipError && <p className="trip-tip-error">{tipError}</p>}
            </div>
          )}
          {driverCard}
        </>
      )}

      {/* Ulasan warung T-Food (Batch F Fase 3) — hanya order makanan,
          terpisah dari rating driver di atas. */}
      {isFoodOrder && (!merchantReview ? (
        <form onSubmit={submitMerchantReview} className="ui-card rating-box">
          <h3 className="ui-screen-title trip-rate-title">{t("dash.merchantReview.title")}</h3>
          <p className="ui-meta trip-rate-sub">
            {t("dash.merchantReview.sub").replace("{merchant}", merchantName || "T-Food")}
          </p>
          <div className="stars" role="radiogroup" aria-label={t("dash.rating.starsLabel")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={"star" + (n <= merchantStars ? " on" : "")}
                onClick={() => setMerchantStars(n)}
                aria-label={t("dash.rating.starAria").replace("{n}", String(n))}
                aria-checked={n === merchantStars}
                role="radio"
              >
                ★
              </button>
            ))}
          </div>
          <div className="field">
            <label>{t("dash.merchantReview.commentLabel")}</label>
            <textarea className="ui-field ui-field--area" rows={2} value={merchantComment} onChange={(e) => setMerchantComment(e.target.value)} maxLength={1000} placeholder={t("dash.merchantReview.commentPlaceholder")} />
          </div>
          <button className="ui-cta" type="submit" disabled={merchantSending}>
            <span className="ui-cta-main">
              <span className="ui-cta-label">{merchantSending ? t("dash.rating.sending") : t("dash.merchantReview.submit")}</span>
            </span>
            <span className="ui-cta-arrow" aria-hidden="true"><ServiceIcon name="chevron" size={20} /></span>
          </button>
          {merchantError && <p className="trip-form-error">{merchantError}</p>}
        </form>
      ) : (
        <div className="ui-card rating-box trip-done">
          <p className="trip-done-text">
            <strong>{t("dash.merchantReview.done")}</strong> {t("dash.merchantReview.doneSub")}
          </p>
          {merchantReview.stars != null && (
            <div className="stars" aria-label={t("dash.rating.starsLabel")}>
              {[1, 2, 3, 4, 5].map((n) => (
                <span key={n} className={"star" + (n <= Number(merchantReview.stars) ? " on" : "")} style={{ cursor: "default" }}>
                  ★
                </span>
              ))}
            </div>
          )}
          {merchantReview.comment && <p className="trip-done-comment">“{merchantReview.comment}”</p>}
          {merchantReview.reply && (
            <div className="mrc-review-reply">
              <p style={{ margin: 0, fontWeight: 800, color: "var(--ink)" }}>
                {t("dash.merchantReview.reply")}
              </p>
              <p style={{ margin: "0.25rem 0 0" }}>{merchantReview.reply}</p>
            </div>
          )}
        </div>
      ))}

      {/* Kartu Poin */}
      <div className="ui-card trip-card trip-points-card">
        <div className="trip-points-main">
          <p className="trip-points-label">{t("dash.posttrip.pointsTitle")}</p>
          <p className="trip-points-big">
            {fare > 0 ? `${points} ${t("dash.posttrip.pointsUnit")}` : "—"}
          </p>
          <p className="trip-points-note">{t("dash.posttrip.pointsNote")}</p>
        </div>
        <img src="/tinulung-poin.png" alt="Poin Tinulung" width={40} height={40} className="trip-points-img" loading="lazy" decoding="async" />
      </div>

      {/* Detail perjalanan */}
      <div className="ui-card trip-card">
        <p className="ui-section-title">{t("dash.posttrip.tripTitle")}</p>
        <div className="trip-route-row">
          <span aria-hidden="true" className="trip-route-ico trip-route-ico--from">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></svg>
          </span>
          <div className="trip-route-main">
            <p className="trip-route-label">{t("dash.posttrip.pickup")}</p>
            <p className="trip-route-addr">{o.jemput || "—"}</p>
          </div>
        </div>
        <div className="trip-route-row">
          <span aria-hidden="true" className="trip-route-ico trip-route-ico--to">
            <span />
          </span>
          <div className="trip-route-main">
            <p className="trip-route-label">
              {t("dash.posttrip.dest")}
              {o.km != null ? ` · ${String(o.km).replace(".", ",")} km` : ""}
            </p>
            <p className="trip-route-addr">{o.tujuan || "—"}</p>
          </div>
        </div>
      </div>

      {/* Detail pembayaran pola referensi (Kelompok F, 11 Des 2026):
          baris daftar .ui-list — judul kiri, nominal kanan, garis
          pemisah menjorok. Isi sama: Biaya Perjalanan + Diskon
          voucher (bila ada) + Biaya jasa aplikasi (Rp2.000 flat,
          keputusan Andrea 11 Des 2026) + Tip + Total. Baris Metode
          Pembayaran TIDAK lagi mengulang nominal Total (catatan
          inspeksi lama) — hanya label + metodenya. */}
      <div className="ui-card ui-card--flush trip-card">
        <p className="ui-section-title trip-pay-head">{t("dash.posttrip.payTitle")}</p>
        <div className="ui-list">
          <div className="ui-row ui-row--no-tile">
            <span className="ui-row-main"><span className="ui-row-title">{t("dash.posttrip.fareRow")}</span></span>
            <span className="ui-row-right"><span className="ui-row-value">{displayRideFare > 0 ? rupiah(displayRideFare) : "—"}</span></span>
          </div>
          {discount > 0 && (
            <div className="ui-row ui-row--no-tile">
              <span className="ui-row-main"><span className="ui-row-title">{t("dash.posttrip.discountRow")}</span></span>
              <span className="ui-row-right"><span className="ui-row-value">−{rupiah(discount)}</span></span>
            </div>
          )}
          {foodTotal > 0 && (
            <div className="ui-row ui-row--no-tile">
              <span className="ui-row-main"><span className="ui-row-title">{t("order.foodSubtotal")}</span></span>
              <span className="ui-row-right"><span className="ui-row-value">{rupiah(displayFoodTotal)}</span></span>
            </div>
          )}
          {merchantDiscount > 0 && (
            <div className="ui-row ui-row--no-tile">
              <span className="ui-row-main"><span className="ui-row-title">{t("dash.posttrip.merchantDiscountRow")}</span></span>
              <span className="ui-row-right"><span className="ui-row-value">−{rupiah(merchantDiscount)}</span></span>
            </div>
          )}
          {appFee > 0 && (
            <div className="ui-row ui-row--no-tile">
              <span className="ui-row-main"><span className="ui-row-title">{t("dash.posttrip.appFeeRow")}</span></span>
              <span className="ui-row-right"><span className="ui-row-value">{rupiah(appFee)}</span></span>
            </div>
          )}
          {shownTip > 0 && (
            <div className="ui-row ui-row--no-tile">
              <span className="ui-row-main"><span className="ui-row-title">{t("dash.posttrip.tipRow")}</span></span>
              <span className="ui-row-right"><span className="ui-row-value">{rupiah(shownTip)}</span></span>
            </div>
          )}
          <div className="ui-row ui-row--no-tile trip-pay-total">
            <span className="ui-row-main"><span className="ui-row-title">{t("dash.posttrip.totalRow")}</span></span>
            <span className="ui-row-right"><span className="ui-row-value">{total > 0 ? rupiah(total) : "—"}</span></span>
          </div>
          <div className="ui-row ui-row--no-tile trip-pay-method">
            <span className="ui-row-main">
              <span className="ui-row-title">{t("dash.posttrip.paid").replace("{method}", payMethodLabel(o.pay, t))}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Bantuan + Download bukti */}
      <div className="trip-actions">
        <Link href="/tanya-jawab" className="btn btn-ghost trip-action-help">
          {t("dash.posttrip.helpBtn")}
        </Link>
        <button type="button" className="btn trip-action-receipt" onClick={downloadReceipt}>
          {t("dash.posttrip.receiptBtn")}
        </button>
      </div>
    </div>
  );
}
