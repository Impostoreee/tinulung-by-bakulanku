"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/tinulung-api";
import {
  useTm, useMerchant, MerchantNav, MerchantTopBar, MerchantGate, OutletPicker, Msg,
  roleAtLeast, useLoadSeq, useSyncGuard, isSuspended, MerchantLoadError,
} from "../merchant-shared";

// Ulasan warung (Batch F Fase 3): ulasan pelanggan outlet terpilih
// + rata-rata bintang asli. STAFF hanya melihat; MANAGER+ membalas
// SATU kali per ulasan (API reviews.reply juga menolak STAFF 403).
// Nama pelanggan tersamar dari server, tanpa HP/email. Ulasan yang
// disembunyikan admin tampil sebagai tanda saja tanpa isi.

function Stars({ value }) {
  return (
    <span aria-hidden="true" className="mrc-review-stars">
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={n <= Math.round(Number(value) || 0) ? "mrc-star-on" : "mrc-star-off"}>
          ★
        </span>
      ))}
    </span>
  );
}

function formatDateTime(iso, lang) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(lang === "en" ? "en-GB" : "id-ID", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export default function MerchantReviews() {
  const { tm, lang } = useTm();
  const state = useMerchant();
  const m = state.merchant;
  const suspended = isSuspended(m);
  // SUSPENDED hanya lihat (bug sisa C): balas ulasan nonaktif di UI,
  // API reply juga menolak 403.
  const canReply = m ? roleAtLeast(m, "MANAGER") && !suspended : false;
  const merchantId = m?.id || null;
  const [data, setData] = useState(null); // { rating_avg, rating_count, reviews }
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  // Gagal muat dipisah (bug sisa C): "Belum ada ulasan" tidak boleh
  // tampil bersamaan error muat.
  const [loadError, setLoadError] = useState("");

  const seq = useLoadSeq();
  const guard = useSyncGuard();
  // API ulasan memakai page/limit (pagination helper) + meta total:
  // halaman berikutnya dimuat tombol "Muat lagi", bukan terpotong 50.
  const load = useCallback(async (page = 1, append = false) => {
    if (!merchantId) return;
    const token = seq.next();
    const r = await apiFetch(
      `/merchants/me/reviews?merchant_id=${encodeURIComponent(merchantId)}&limit=50&page=${page}`,
    );
    if (!seq.isCurrent(token)) return; // ulasan outlet lama, buang
    if (r.ok) {
      const pageReviews = Array.isArray(r.data?.reviews) ? r.data.reviews : [];
      setData((prev) => {
        if (!append || !prev) return r.data || null;
        const prevReviews = Array.isArray(prev.reviews) ? prev.reviews : [];
        return {
          ...r.data,
          reviews: [
            ...prevReviews,
            ...pageReviews.filter(
              (rev) => !prevReviews.some((old) => String(old.id) === String(rev.id)),
            ),
          ],
        };
      });
      setLoadError("");
    } else if (append) {
      // Halaman lama tetap tampil; kegagalan muat lagi tidak
      // mengosongkan daftar yang sudah terbaca.
      setError(r.error || `HTTP ${r.status}`);
    } else {
      setData(null);
      setLoadError(tm("mrc.bugC.reviewLoadFailed", { error: r.error || `HTTP ${r.status}` }));
    }
  }, [merchantId, seq, tm]);

  async function loadMore() {
    const meta = data?.pagination;
    if (loadingMore || !meta || meta.page >= meta.total_pages) return;
    setLoadingMore(true);
    setError("");
    try {
      await load(meta.page + 1, true);
    } finally {
      setLoadingMore(false);
    }
  }
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    seq.invalidate();
    setData(null); setDrafts({}); setMsg(""); setError(""); setLoadError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merchantId]);

  async function submitReply(review) {
    const reply = String(drafts[review.id] || "").trim();
    if (!reply || busy || !guard.tryLock()) return;
    setBusy(review.id); setMsg(""); setError("");
    try {
      const r = await apiFetch(`/merchants/me/reviews/${review.id}/reply`, {
        method: "POST",
        body: { merchant_id: merchantId, reply },
      });
      if (r.ok) {
        setMsg(tm("mrc.review.replySent"));
        setDrafts((d) => ({ ...d, [review.id]: "" }));
        // Perbarui ulasan ini di tempat: memuat ulang halaman pertama
        // akan membuang halaman "Muat lagi" yang sudah terbuka.
        // Nama pelanggan dipertahankan dari daftar (respons balas
        // mengirim customer_name null).
        setData((prev) =>
          prev
            ? {
                ...prev,
                reviews: (prev.reviews || []).map((rev) =>
                  String(rev.id) === String(review.id)
                    ? { ...rev, reply: r.data?.review?.reply ?? reply }
                    : rev,
                ),
              }
            : prev,
        );
      } else {
        setError(r.error || `HTTP ${r.status}`);
      }
    } finally {
      setBusy("");
      guard.unlock();
    }
  }

  const reviews = Array.isArray(data?.reviews) ? data.reviews : [];

  return (
    <>
      <MerchantTopBar tm={tm} title={tm("mrc.review.title")} />
      <p className="lead">{tm("mrc.review.lead")}</p>
      <MerchantGate tm={tm} state={state}>
        {m && (
          <div style={{ maxWidth: 560 }}>
            <OutletPicker tm={tm} merchants={state.merchants} merchant={m} />
            <MerchantNav tm={tm} merchantId={m.id} merchant={m} active="ulasan" />
            <Msg msg={msg} error={error} />
            {suspended && <p className="mrc-msg mrc-msg-err">{tm("mrc.common.suspendedNote")}</p>}
            {!suspended && !canReply && <p className="mrc-msg mrc-msg-ok">{tm("mrc.review.staffNote")}</p>}
            {loadError && <MerchantLoadError tm={tm} text={loadError} onRetry={load} />}

            {!loadError && (
            <div className="card" style={{ marginBottom: "1rem" }}>
              {data === null ? (
                <p style={{ margin: 0 }}>{tm("mrc.common.loading")}</p>
              ) : data.rating_count > 0 ? (
                <p style={{ margin: 0, fontWeight: 800, color: "#274BA7" }}>
                  <Stars value={data.rating_avg} />{" "}
                  {tm("mrc.review.average", {
                    avg: Number(data.rating_avg).toFixed(1),
                    count: data.rating_count,
                  })}
                </p>
              ) : (
                <p style={{ margin: 0, color: "#5b6b8c" }}>{tm("mrc.review.noReviews")}</p>
              )}
            </div>
            )}

            {data !== null && reviews.length > 0 && (
              <div className="card">
                {reviews.map((review) => (
                  <div key={review.id} className="mrc-review-row">
                    {review.hidden_by_admin ? (
                      <p style={{ margin: 0, color: "#5b6b8c", fontWeight: 700 }}>
                        {tm("mrc.review.hiddenByAdmin")}
                        <span style={{ fontWeight: 400 }}>
                          {" · "}{formatDateTime(review.created_at, lang)}
                        </span>
                      </p>
                    ) : (
                      <>
                        <p style={{ margin: 0, fontWeight: 800 }}>
                          {review.customer_name || tm("mrc.review.customer")}{" "}
                          <Stars value={review.stars} />{" "}
                          <span style={{ color: "#41619e" }}>
                            {Number(review.stars).toFixed(1)}
                          </span>
                        </p>
                        <p style={{ margin: "0.2rem 0 0", color: "#5b6b8c", fontSize: "0.88rem" }}>
                          {formatDateTime(review.created_at, lang)}
                        </p>
                        {review.comment && (
                          <p style={{ margin: "0.45rem 0 0" }}>{review.comment}</p>
                        )}
                        {review.reply && (
                          <div className="mrc-review-reply">
                            <p style={{ margin: 0, fontWeight: 800, color: "#274BA7" }}>
                              {tm("mrc.review.yourReply")}
                            </p>
                            <p style={{ margin: "0.25rem 0 0" }}>{review.reply}</p>
                          </div>
                        )}
                        {review.reply_hidden_by_admin && (
                          <p style={{ margin: "0.45rem 0 0", color: "#5b6b8c", fontWeight: 700 }}>
                            {tm("mrc.review.replyHiddenByAdmin")}
                          </p>
                        )}
                        {canReply && !review.reply && !review.reply_hidden_by_admin && (
                          <div style={{ marginTop: "0.6rem" }}>
                            <div className="field">
                              <label htmlFor={`reply-${review.id}`}>
                                {tm("mrc.review.replyLabel")}
                              </label>
                              <textarea
                                id={`reply-${review.id}`}
                                rows={2}
                                maxLength={1000}
                                value={drafts[review.id] || ""}
                                onChange={(e) =>
                                  setDrafts((d) => ({ ...d, [review.id]: e.target.value }))
                                }
                                placeholder={tm("mrc.review.replyPh")}
                              />
                              <small style={{ color: "#5b6b8c" }}>
                                {tm("mrc.review.replyHint")}
                              </small>
                            </div>
                            <button
                              type="button"
                              className="btn"
                              disabled={busy === review.id || !String(drafts[review.id] || "").trim()}
                              onClick={() => submitReply(review)}
                              style={{ padding: "0.45rem 1rem" }}
                            >
                              {busy === review.id
                                ? tm("mrc.common.saving")
                                : tm("mrc.review.replySubmit")}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
            {data?.pagination && data.pagination.page < data.pagination.total_pages && (
              <div className="mrc-load-more">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={loadingMore}
                  onClick={loadMore}
                >
                  {loadingMore ? tm("mrc.bugA.loadingMore") : tm("mrc.bugA.loadMore")}
                </button>
                <small>
                  {tm("mrc.bugA.showingOf", {
                    shown: reviews.length,
                    total: data.pagination.total,
                  })}
                </small>
              </div>
            )}
          </div>
        )}
      </MerchantGate>
    </>
  );
}
