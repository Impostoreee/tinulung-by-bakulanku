"use client";

// Ringkasan pengiriman T-Delivere (Paket C) — RAMPING persis
// koreksi Andrea atas pratinjau rebuild monokrom: header polos
// tipis 68px, judul rata kiri, tanpa menu bawah, konten gulir
// terpisah, tombol "Pesan T-Delivere · RpTotal" menempel paling
// bawah (safe-area) dan tidak menutup konten. Monokrom
// hitam/abu/putih, font SF Pro sistem (warisan globals), ikon SVG
// ServiceIcon (tanpa emoji), tema terang+malam lewat variabel
// tema, target sentuh >= 44px, mobile maks 560px.
// Komponen murni tampilan: semua angka (jarak/ongkir/jasa/diskon/
// total) dari props pemanggil — tidak ada tarif contoh/karangan.
// Submit sungguhan: submitDelivereOrder di app/lib/tdelivere-client.js.
import ServiceIcon from "./ServiceIcon";
import { rupiah, APP_FEE } from "../lib/services-public";
import { TDV_SERVICES, maskPhone } from "../lib/tdelivere-client";
import { tdelivereSummaryDict } from "../lib/i18n/tdelivere-summary";
import "../ui-tdelivere-summary.css";

// Ikon per varian (pola SERVICE_ICON QuickOrder): motor/mobil
// kotak, kendaraan besar truk.
const SERVICE_ICON = {
  dhemat: "box",
  dmotor: "box",
  dmobil: "box",
  dpickup: "truck",
  dbox: "box",
  dvan: "truck",
  dcde: "truck",
  dcdd: "truck",
  dfuso: "truck",
};

const PAYMENTS = [
  { id: "Tunai", labelKey: "tdvsum.payCash", hintKey: "tdvsum.payCashHint", icon: "receipt" },
  { id: "QRIS", labelKey: "tdvsum.payQris", hintKey: "tdvsum.payQrisHint", icon: "scan" },
  { id: "Saldo", labelKey: "tdvsum.paySaldo", hintKey: "tdvsum.paySaldoHint", icon: "wallet" },
];
// QRIS order belum live (invoice+callback belum ada, server menolak
// payment QRIS) — tampil nonaktif berlabel jujur, sama seperti
// T-Bike/QuickOrder (PAYMENTS_UNAVAILABLE di sana).
const PAYMENTS_UNAVAILABLE = new Set(["QRIS"]);

// Titik lokasi fleksibel: string, atau { name, label|address }.
function placeText(place) {
  if (!place) return { name: "", address: "" };
  if (typeof place === "string") return { name: place, address: "" };
  const address = String(place.address ?? place.label ?? "").trim();
  const name = String(place.name ?? "").trim();
  return { name: name || address, address: name && address !== name ? address : "" };
}

function kmText(km, lang) {
  const s = String(Math.round(Number(km) * 10) / 10);
  return lang === "en" ? s : s.replace(".", ",");
}

export default function TDelivereSummary({
  lang = "id",
  pickup,
  destination,
  stops = [],
  distanceKm = null,
  durationMin = null,
  service,
  size = null,
  recipient = null,
  senderName = "",
  walletBalance = null,
  codeEnabled = false,
  fare = null,
  appFee = APP_FEE,
  discount = 0,
  total = null,
  voucher = null,
  onOpenVoucher,
  paymentMethod = "Tunai",
  onPaymentChange,
  submitting = false,
  error = "",
  onBack,
  onChangeService,
  onSubmit,
}) {
  const dict = tdelivereSummaryDict[lang] || tdelivereSummaryDict.id;
  const tt = (key, vars) => {
    let s = dict[key] ?? tdelivereSummaryDict.id[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    }
    return s;
  };

  const from = placeText(pickup);
  const to = placeText(destination);
  const cleanStops = (Array.isArray(stops) ? stops : [])
    .map(placeText)
    .filter((st) => st.name || st.address);

  const serviceId = typeof service === "string" ? service : service?.id;
  const tdv = TDV_SERVICES.find((s) => s.id === serviceId) || null;
  const serviceName =
    (typeof service === "object" && (service?.variant || service?.name)) ||
    tdv?.variant ||
    "T-Delivere";
  // Estimasi hanya dari durasi rute asli (durationMin dari App):
  // durasi + jam sampai (sekarang + durasi). Tanpa data rute,
  // chip tidak tampil — tidak ada menit karangan.
  const routeMinutes =
    durationMin != null && Number.isFinite(Number(durationMin)) && Number(durationMin) > 0
      ? Math.round(Number(durationMin))
      : null;
  const estimateChip = routeMinutes !== null
    ? (() => {
        const arrival = new Date(Date.now() + routeMinutes * 60000)
          .toLocaleTimeString(lang === "en" ? "en-GB" : "id-ID", {
            hour: "2-digit", minute: "2-digit",
          }).replace(":", ".");
        const dur = routeMinutes < 60
          ? `${routeMinutes} ${lang === "en" ? "min" : "mnt"}`
          : `${Math.floor(routeMinutes / 60)} ${lang === "en" ? "h" : "jam"}${routeMinutes % 60 ? ` ${routeMinutes % 60} ${lang === "en" ? "min" : "mnt"}` : ""}`;
        return `±${dur} · ±${arrival}`;
      })()
    : (typeof service === "object"
        ? service?.etaLabel || service?.estimate || service?.eta || ""
        : "");

  const sizeLabel =
    size == null
      ? ""
      : typeof size === "string"
        ? size
        : String(size.label ?? size.name ?? "").trim();
  const sizeWeightKg =
    size && typeof size === "object"
      ? Number(size.weightKg ?? size.weight ?? size.kg)
      : typeof size === "number"
        ? size
        : NaN;
  const sizeChip = [
    sizeLabel,
    Number.isFinite(sizeWeightKg) && sizeWeightKg > 0
      ? tt("tdvsum.weightChip", { kg: kmText(sizeWeightKg, lang) })
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const recipientName = String(recipient?.name ?? "").trim();
  const recipientPhone = recipient?.phone ? maskPhone(recipient.phone) : "";

  const voucherTitle =
    typeof voucher === "string"
      ? voucher
      : String(voucher?.title ?? voucher?.name ?? "").trim();
  const discountAmount = Math.max(0, Math.round(Number(discount) || 0));
  const fareAmount = fare == null ? null : Math.round(Number(fare));
  const appFeeAmount = appFee == null ? null : Math.round(Number(appFee));
  const totalAmount =
    total != null
      ? Math.round(Number(total))
      : fareAmount != null
        ? Math.max(0, fareAmount - discountAmount) + (appFeeAmount ?? 0)
        : null;
  // Pratinjau poin pola QuickOrder: dasar = ongkir sesudah diskon
  // + biaya jasa; +1 Poin per Rp1.000. Poin 0 -> baris disembunyikan.
  const points =
    fareAmount == null
      ? 0
      : Math.floor((Math.max(0, fareAmount - discountAmount) + (appFeeAmount ?? 0)) / 1000);

  const payId = paymentMethod === "Saldo Bakulanku" ? "Saldo" : paymentMethod;
  const saldoKnown = walletBalance != null && Number.isFinite(Number(walletBalance));
  const saldoInsufficient = saldoKnown && totalAmount != null && Number(walletBalance) < totalAmount;

  return (
    <div className="tdvs-page">
      <header className="tdvs-header">
        <button
          type="button"
          className="tdvs-back"
          onClick={onBack}
          aria-label={tt("tdvsum.back")}
        >
          <ServiceIcon name="back" size={22} />
        </button>
        <h1 className="tdvs-title">{tt("tdvsum.title")}</h1>
      </header>

      <main className="tdvs-scroll">
        {/* Rute ringkas */}
        <section className="tdvs-card" aria-label={tt("tdvsum.routeTitle")}>
          <div className="tdvs-card-head">
            <h2>{tt("tdvsum.routeTitle")}</h2>
            <span className="tdvs-distance">
              {distanceKm != null && Number.isFinite(Number(distanceKm))
                ? tt("tdvsum.distance", { km: kmText(distanceKm, lang) })
                : tt("tdvsum.distanceUnknown")}
            </span>
          </div>
          <ol className="tdvs-route">
            <li className="tdvs-route-row">
              <span className="tdvs-dot tdvs-dot--pickup" aria-hidden="true" />
              <div className="tdvs-route-text">
                <span className="tdvs-route-label">{tt("tdvsum.pickupLabel")}</span>
                <strong>{String(senderName || "").trim() || from.name}</strong>
                {String(senderName || "").trim() && from.name ? <small>{from.name}</small> : null}
                {from.address && <small>{from.address}</small>}
              </div>
            </li>
            {cleanStops.map((st, i) => (
              <li className="tdvs-route-row" key={`${st.name}-${i}`}>
                <span className="tdvs-dot tdvs-dot--stop" aria-hidden="true" />
                <div className="tdvs-route-text">
                  <span className="tdvs-route-label">
                    {tt("tdvsum.stopLabel", { n: i + 1 })}
                  </span>
                  <strong>{st.name}</strong>
                  {st.address && <small>{st.address}</small>}
                </div>
              </li>
            ))}
            <li className="tdvs-route-row">
              <span className="tdvs-dot tdvs-dot--dest" aria-hidden="true" />
              <div className="tdvs-route-text">
                <span className="tdvs-route-label">{tt("tdvsum.destinationLabel")}</span>
                <strong>{recipientName || to.name}</strong>
                {recipientName && to.name && <small>{to.name}</small>}
                {to.address && <small>{to.address}</small>}
                {recipientPhone && <small>{recipientPhone}</small>}
              </div>
            </li>
          </ol>
        </section>

        {/* Layanan & paket ringkas */}
        <section className="tdvs-card" aria-label={tt("tdvsum.serviceTitle")}>
          <div className="tdvs-service">
            <span className="tdvs-service-icon" aria-hidden="true">
              <ServiceIcon name={SERVICE_ICON[serviceId] || "box"} size={26} />
            </span>
            <div className="tdvs-service-text">
              <span className="tdvs-route-label">{tt("tdvsum.serviceTitle")}</span>
              <strong>{serviceName}</strong>
              {(estimateChip || sizeChip) && (
                <span className="tdvs-chips">
                  {estimateChip && <span className="tdvs-chip">{estimateChip}</span>}
                  {sizeChip && <span className="tdvs-chip">{sizeChip}</span>}
                </span>
              )}
            </div>
            <button
              type="button"
              className="tdvs-change"
              onClick={onChangeService}
              disabled={submitting}
            >
              {tt("tdvsum.changeService")}
            </button>
          </div>
        </section>

        {/* Voucher */}
        <button
          type="button"
          className="tdvs-voucher"
          onClick={onOpenVoucher}
          disabled={submitting}
          aria-label={voucherTitle ? tt("tdvsum.voucherChange") : tt("tdvsum.voucherEmpty")}
        >
          <span className="tdvs-voucher-icon" aria-hidden="true">
            <ServiceIcon name="tag" size={20} />
          </span>
          <span className="tdvs-voucher-text">
            {voucherTitle
              ? tt("tdvsum.voucherApplied", {
                  title: voucherTitle,
                  amount: rupiah(discountAmount),
                })
              : tt("tdvsum.voucherEmpty")}
          </span>
          <ServiceIcon name="chevron" size={18} />
        </button>

        {/* Bayar pakai */}
        <section className="tdvs-card" aria-label={tt("tdvsum.payTitle")}>
          <div className="tdvs-card-head">
            <h2>{tt("tdvsum.payTitle")}</h2>
          </div>
          <div className="tdvs-pays" role="radiogroup" aria-label={tt("tdvsum.payTitle")}>
            {PAYMENTS.map((p) => {
              const unavailable = PAYMENTS_UNAVAILABLE.has(p.id);
              const checked = payId === p.id && !unavailable;
              const saldoDisabled = p.id === "Saldo" && saldoInsufficient;
              const payDisabled = unavailable || saldoDisabled;
              return (
                <label
                  key={p.id}
                  className={`tdvs-pay${checked ? " tdvs-pay--checked" : ""}${payDisabled ? " tdvs-pay--disabled" : ""}`}
                >
                  <input
                    type="radio"
                    name="tdvs-payment"
                    value={p.id}
                    checked={checked}
                    disabled={submitting || payDisabled}
                    onChange={() => onPaymentChange?.(p.id)}
                  />
                  <span className="tdvs-pay-icon" aria-hidden="true">
                    <ServiceIcon name={p.icon} size={20} />
                  </span>
                  <span className="tdvs-pay-text">
                    <strong>{tt(p.labelKey)}</strong>
                    <small>
                      {p.id === "Saldo" && saldoKnown
                        ? saldoInsufficient
                          ? tt("tdvsum.paySaldoInsufficient", { balance: rupiah(Number(walletBalance)) })
                          : tt("tdvsum.paySaldoBalance", { balance: rupiah(Number(walletBalance)) })
                        : tt(p.hintKey)}
                    </small>
                  </span>
                  <span className="tdvs-radio" aria-hidden="true" />
                </label>
              );
            })}
          </div>
        </section>

        {/* Kode terima */}
        {codeEnabled && (
          <section className="tdvs-code" aria-label={tt("tdvsum.codeTitle")}>
            <span className="tdvs-code-icon" aria-hidden="true">
              <ServiceIcon name="shield" size={20} />
            </span>
            <div>
              <strong>{tt("tdvsum.codeTitle")}</strong>
              <small>{tt("tdvsum.codeBody")}</small>
            </div>
          </section>
        )}

        {/* Rincian ringkas */}
        <section className="tdvs-card" aria-label={tt("tdvsum.detailTitle")}>
          <div className="tdvs-card-head">
            <h2>{tt("tdvsum.detailTitle")}</h2>
          </div>
          <dl className="tdvs-rows">
            <div className="tdvs-row">
              <dt>{tt("tdvsum.fareRow")}</dt>
              <dd>{fareAmount != null ? rupiah(fareAmount) : "—"}</dd>
            </div>
            <div className="tdvs-row">
              <dt>{tt("tdvsum.appFeeRow")}</dt>
              <dd>{appFeeAmount != null ? rupiah(appFeeAmount) : "—"}</dd>
            </div>
            {discountAmount > 0 && (
              <div className="tdvs-row tdvs-row--discount">
                <dt>{tt("tdvsum.discountRow")}</dt>
                <dd>−{rupiah(discountAmount)}</dd>
              </div>
            )}
            <div className="tdvs-row tdvs-row--total">
              <dt>{tt("tdvsum.totalRow")}</dt>
              <dd>{totalAmount != null ? rupiah(totalAmount) : "—"}</dd>
            </div>
          </dl>
        </section>
      </main>

      {/* Tombol Pesan menempel paling bawah */}
      <footer className="tdvs-footer">
        {error && (
          <p className="tdvs-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="tdvs-order-btn"
          onClick={onSubmit}
          disabled={submitting || totalAmount == null || PAYMENTS_UNAVAILABLE.has(payId) || (payId === "Saldo" && saldoInsufficient)}
        >
          {submitting
            ? tt("tdvsum.submitting")
            : totalAmount != null
              ? tt("tdvsum.orderBtn", { total: rupiah(totalAmount) })
              : tt("tdvsum.orderBtnNoTotal")}
        </button>
        {!submitting && points > 0 && (
          <p className="tdvs-points">
            <ServiceIcon name="star" size={13} />
            {tt("tdvsum.pointsLine", {
              points: points.toLocaleString(lang === "en" ? "en-US" : "id-ID"),
            })}
          </p>
        )}
      </footer>
    </div>
  );
}
