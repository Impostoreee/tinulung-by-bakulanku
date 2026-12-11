"use client";
import { useEffect, useRef, useState } from "react";
import { apiFetch, CHAT_POLL_MS, formatDateTime, customerHeaders, driverHeaders } from "../lib/tinulung-api";
import { useTinulungRealtime } from "../lib/tinulung-realtime-client";
import { useLanguage } from "./LanguageProvider";
import { moderateChatMessage } from "../lib/tinulung-chat-moderation";
import { driverDict } from "../lib/i18n/driver";

// Chat order driver–penumpang. Hanya dipakai saat order ASSIGNED /
// ARRIVED / IN_TRIP (pemanggil yang memutuskan — komponen ini tidak
// pernah merender dirinya sendiri di luar status itu), KECUALI sebagai
// riwayat baca-saja: GET chat order selesai/batal tetap mengembalikan
// pesan + chat_closed, dan form dikunci.
//
// LAMPIRAN (migrasi 020): pesan boleh membawa satu lampiran — gambar
// JPG/PNG/WebP (tampil thumbnail di bubble) atau dokumen PDF (tautan
// unduh), maks 5 MB. Dikirim sebagai multipart ke POST /chat yang sama
// (teks + file, atau file saja); teks saja tetap JSON seperti dulu.
//
// RIWAYAT (inspeksi 11 Des 2026 temuan 14): muat awal mengambil 20
// pesan TERBARU dari server; tombol "Muat pesan sebelumnya" di atas
// daftar mengambil halaman yang lebih lama dengan kursor
// before/before_id (tanpa duplikat, urutan lama→baru dipertahankan,
// posisi gulir tidak melompat). Pesan baru realtime menempel di bawah.
//
// REALTIME: pesan baru diterima lewat WebSocket (Pusher, channel privat
// order — otorisasi pakai sesi backend) dan langsung ditambahkan ke
// daftar; bila WebSocket tidak tersedia, hook otomatis memakai polling
// cerdas ke /orders/[id]/events?since=. Koneksi dibagi dengan peta
// trip untuk order yang sama (satu koneksi, lihat
// tinulung-realtime-client). Chat riwayat (selesai/batal/terhapus)
// TIDAK membuka realtime/polling sama sekali dan labelnya jujur
// "riwayat" — bukan live/polling (temuan 15). Kirim tetap via POST ke
// /orders/[id]/chat — server yang menerbitkan event chat:message.
// Bila API belum live: tampilkan daftar kosong yang jujur + pesan kirim
// gagal dengan penjelasan, bukan balasan otomatis/palsu.
//
// MODERASI (Andrea, 11 Des 2026): nomor telepon (format apa pun) dan
// kata terlarang (rasis/kata kotor/pelecehan) tidak boleh terkirim.
// Dicek di klien sebelum kirim (umpan balik instan) DAN di server
// sebelum insert (penegakan). Pesan yang melanggar: tidak terkirim,
// teks langsung dihapus (input dikosongkan), pengirim melihat
// peringatan merah + notice lokal "Pesan ini melanggar S&K Tinulung"
// di daftar chat — notice itu hanya lokal, tidak dikirim ke lawan
// bicara dan tidak disimpan di DB. Isi foto tidak bisa dimoderasi
// otomatis (tidak ada layanan moderasi eksternal).
//
// PESAN CEPAT (Andrea, 11 Des 2026): deretan chip di atas kolom tulis;
// ketuk satu chip langsung mengirim teks itu (lewat moderasi yang sama).
//
// RETENSI CHAT (Andrea, 11 Des 2026, Paket C): chat terhapus permanen
// 24 jam setelah order COMPLETED — pesan, lampiran, DAN kartu
// percakapan. Server mengirim chat_delete_at (ISO, hanya order
// COMPLETED <24 jam) untuk banner sisa waktu, dan chat_deleted=true
// + messages=[] + chat_closed=true bila sudah kedaluwarsa; keadaan
// terhapus ditampilkan apa adanya dan composer nonaktif. Teks
// retensi dari kamus driver (drv.chat.*) untuk kedua peran supaya
// bunyinya sama persis; gaya gelembung/composer token pratinjau
// (.drv2-chat) HANYA peran driver — tampilan customer tidak berubah.

// Sisa waktu sebelum chat terhapus, dari chat_delete_at server.
// Mengembalikan {h, m} atau null bila tidak ada/sudah lewat.
export function chatDeleteRemaining(deleteAt, now = Date.now()) {
  if (!deleteAt) return null;
  const ms = new Date(deleteAt).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const totalMin = Math.ceil(ms / 60000);
  return { h: Math.floor(totalMin / 60), m: totalMin % 60 };
}

// Label pill daftar Pesan: "Terhapus dalam X jam Y menit".
export function chatDeleteLabel(deleteAt, td, now = Date.now()) {
  const r = chatDeleteRemaining(deleteAt, now);
  if (!r) return null;
  return r.h > 0 ? td("drv.chat.deleteIn", r) : td("drv.chat.deleteInMin", r);
}

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
const ATTACHMENT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];
const ATTACHMENT_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function OrderChat({ orderId, role = "customer" }) {
  const { lang, t } = useLanguage();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiDown, setApiDown] = useState(false);
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [chatClosed, setChatClosed] = useState(false);
  // Retensi 24 jam: chat_delete_at (banner sisa waktu) + chat_deleted
  // (sudah terhapus permanen) dari GET /orders/[id]/chat.
  const [chatDeleteAt, setChatDeleteAt] = useState(null);
  const [chatDeleted, setChatDeleted] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  // Paging riwayat: masih ada pesan lebih lama + sedang memuatnya.
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadOlderError, setLoadOlderError] = useState(false);
  // Riwayat awal sudah termuat: realtime baru dibuka sesudahnya,
  // supaya chat yang ternyata sudah tutup tidak pernah polling.
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const td = (key, vars) => {
    let str = driverDict[lang]?.[key] ?? driverDict.id[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) str = str.replaceAll(`{${k}}`, String(v));
    return str;
  };
  // Notice pelanggaran — HANYA lokal di layar pengirim (lihat header).
  const [notices, setNotices] = useState([]);
  const bottomRef = useRef(null);
  const listRef = useRef(null);
  // Saat memuat pesan lama, jangan gulir ke bawah; posisi baca dijaga.
  const prependRef = useRef(false);
  const loadingOlderRef = useRef(false);

  // Template pesan cepat per peran: driver dari kamus driver
  // (drv.orderchat.quick.*), customer dari kamus dashboard.
  const quickTemplates =
    role === "driver"
      ? [1, 2, 3, 4].map((n) => {
          const k = `drv.orderchat.quick.${n}`;
          return (driverDict[lang] && driverDict[lang][k]) || driverDict.id[k] || k;
        })
      : [1, 2, 3].map((n) => t(`dash.orderchat.quick.${n}`));

  // Pesan melanggar aturan: tidak terkirim, teks langsung dihapus
  // (input dikosongkan), pengirim melihat peringatan merah + notice
  // S&K di daftar chat.
  function blockSend(reason) {
    setError(
      reason === "phone"
        ? t("dash.orderchat.blockedPhone")
        : t("dash.orderchat.blockedContent"),
    );
    setNotices((prev) => [
      ...prev,
      {
        id: `notice-${Date.now()}-${prev.length}`,
        notice: true,
        message: t("dash.orderchat.violationNotice"),
        created_at: new Date().toISOString(),
      },
    ]);
    setText("");
    setFile(null);
  }

  const headers = role === "driver" ? driverHeaders() : customerHeaders();

  const { transport, connected } = useTinulungRealtime({
    orderId,
    // Hanya chat yang masih aktif yang realtime: riwayat selesai/
    // batal/terhapus tidak polling dan tidak berlabel live.
    enabled: Boolean(orderId) && historyLoaded && !chatClosed && !chatDeleted && !apiDown,
    pollIntervalMs: CHAT_POLL_MS,
    onChatMessage: (m) => {
      if (!m) return;
      // Dedupe: pesan yang baru dikirim pengirim sendiri sudah
      // ditambahkan dari respons POST, lalu datang lagi lewat WS.
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
    },
    onOrderStatus: (s) => {
      if (s?.status === "COMPLETED" || s?.status === "CANCELLED") setChatClosed(true);
    },
  });

  // Muat riwayat sekali saat dibuka (bukan polling — live update lewat
  // hook): 20 pesan terbaru; yang lebih lama lewat tombol di atas.
  useEffect(() => {
    if (!orderId) { setLoading(false); setApiDown(true); return; }
    let cancelled = false;
    (async () => {
      const r = await apiFetch(`/orders/${orderId}/chat?limit=20`, { headers });
      if (cancelled) return;
      if (r.ok) {
        const list = Array.isArray(r.data) ? r.data : r.data?.messages || [];
        setMessages(list);
        setHasMoreOlder(Boolean(r.data?.has_more));
        if (r.data && r.data.chat_closed) setChatClosed(true);
        setChatDeleteAt(r.data?.chat_delete_at || null);
        setChatDeleted(Boolean(r.data?.chat_deleted));
        if (r.data?.chat_deleted) setChatClosed(true);
        setApiDown(false);
      } else {
        setApiDown(true);
      }
      setLoading(false);
      setHistoryLoaded(true);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  // Muat halaman pesan yang lebih lama (kursor dari pesan tertua yang
  // tampil). Hasil ditempel di atas tanpa duplikat; posisi gulir
  // dijaga supaya pesan yang sedang dibaca tidak melompat.
  async function loadOlder() {
    if (loadingOlderRef.current || !hasMoreOlder || messages.length === 0) return;
    const oldest = messages.reduce((a, b) =>
      new Date(a.created_at || 0) <= new Date(b.created_at || 0) ? a : b,
    );
    if (!oldest?.created_at || !oldest?.id) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    setLoadOlderError(false);
    const listEl = listRef.current;
    const prevHeight = listEl ? listEl.scrollHeight : 0;
    const prevTop = listEl ? listEl.scrollTop : 0;
    const q = new URLSearchParams({
      limit: "20",
      before: oldest.created_at,
      before_id: oldest.id,
    });
    const r = await apiFetch(`/orders/${orderId}/chat?${q.toString()}`, { headers });
    loadingOlderRef.current = false;
    setLoadingOlder(false);
    if (!r.ok) {
      setLoadOlderError(true);
      return;
    }
    const older = Array.isArray(r.data) ? r.data : r.data?.messages || [];
    prependRef.current = true;
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      return [...older.filter((m) => !seen.has(m.id)), ...prev];
    });
    setHasMoreOlder(Boolean(r.data?.has_more));
    // Pulihkan posisi baca sesudah daftar yang lebih panjang ter-render.
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (el) el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
    });
  }

  useEffect(() => {
    if (prependRef.current) {
      prependRef.current = false;
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length, notices.length]);

  // Sisa waktu banner retensi berkurang mengikuti waktu nyata.
  useEffect(() => {
    if (!chatDeleteAt || chatDeleted) return;
    const timer = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [chatDeleteAt, chatDeleted]);

  function pickFile(f) {
    setError("");
    if (!f) { setFile(null); return; }
    const ext = String(f.name || "").split(".").pop()?.toLowerCase();
    const typeOk = ATTACHMENT_MIME_TYPES.includes(f.type) ||
      ["jpg", "jpeg", "png", "webp", "pdf"].includes(ext);
    if (!typeOk) { setError(t("dash.orderchat.attachInvalid")); return; }
    if (f.size > MAX_ATTACHMENT_BYTES) { setError(t("dash.orderchat.attachTooBig")); return; }
    setFile(f);
  }

  // Satu pintu kirim — dipakai form tulis dan chip pesan cepat.
  // Moderasi klien dulu (umpan balik instan); server tetap menegakkan
  // lagi sebelum insert, jadi penolakan server ditangani sama.
  async function doSend(body, attachedFile) {
    if ((!body && !attachedFile) || sending || chatClosed || chatDeleted) return;
    if (body) {
      const mod = moderateChatMessage(body);
      if (!mod.ok) { blockSend(mod.reason); return; }
    }
    setSending(true);
    setError("");
    if (attachedFile) {
      // Multipart: teks (opsional) + file. fetch langsung — apiFetch
      // selalu mengirim JSON.
      const form = new FormData();
      if (body) form.append("message", body);
      form.append("file", attachedFile);
      let res = null;
      let raw = null;
      try {
        res = await fetch(`/api/tinulung/orders/${orderId}/chat`, {
          method: "POST",
          credentials: "include",
          body: form,
        });
        try { raw = await res.json(); } catch { raw = null; }
      } catch {
        res = null;
      }
      setSending(false);
      if (res && res.ok) {
        const sent = raw?.data?.message || null;
        setText("");
        setFile(null);
        if (sent) {
          setMessages((m) => (m.some((x) => x.id === sent.id) ? m : [...m, sent]));
        } else {
          setMessages((m) => [...m, { id: `tmp-${Date.now()}`, sender_role: role, message: body, created_at: new Date().toISOString() }]);
        }
      } else if (res && res.status === 409) {
        setChatClosed(true);
        setError(t("dash.orderchat.closed"));
      } else if (raw && (raw.code === "MODERATION_PHONE" || raw.code === "MODERATION_CONTENT")) {
        blockSend(raw.code === "MODERATION_PHONE" ? "phone" : "content");
      } else {
        setError(!res ? t("dash.orderchat.downShort") : t("dash.orderchat.attachFailed"));
      }
      return;
    }
    const r = await apiFetch(`/orders/${orderId}/chat`, {
      method: "POST",
      headers,
      body: { message: body },
    });
    setSending(false);
    if (r.ok) {
      setText("");
      const sent = r.data?.message || null;
      if (sent) {
        setMessages((m) => (m.some((x) => x.id === sent.id) ? m : [...m, sent]));
      } else {
        const list = Array.isArray(r.data) ? r.data : r.data?.messages || null;
        if (list) setMessages(list);
        else setMessages((m) => [...m, { id: `tmp-${Date.now()}`, sender_role: role, message: body, created_at: new Date().toISOString() }]);
      }
    } else if (r.status === 409) {
      setChatClosed(true);
      setError(t("dash.orderchat.closed"));
    } else if (r.data && (r.data.code === "MODERATION_PHONE" || r.data.code === "MODERATION_CONTENT")) {
      blockSend(r.data.code === "MODERATION_PHONE" ? "phone" : "content");
    } else {
      setError(r.error === "unavailable"
        ? t("dash.orderchat.downShort")
        : t("dash.orderchat.sendFailed"));
    }
  }

  function send(e) {
    e.preventDefault();
    doSend(text.trim(), file);
  }

  const mine = (m) => (m.sender_role || "").toLowerCase() === role.toLowerCase()
    || (role === "customer" && (m.sender_role === "CUSTOMER" || m.sender === "customer"))
    || (role === "driver" && (m.sender_role === "DRIVER" || m.sender === "driver"));

  const deleteRemaining = chatDeleted ? null : chatDeleteRemaining(chatDeleteAt, nowTick);
  const composerOff = chatClosed || chatDeleted;

  return (
    <>
      {deleteRemaining && (
        <div className="drv2-chat-banner" role="status">
          <p className="drv2-chat-banner-title">{td("drv.chat.retentionTitle")}</p>
          <p className="drv2-chat-banner-sub">
            {deleteRemaining.h > 0
              ? td("drv.chat.retentionLeft", deleteRemaining)
              : td("drv.chat.retentionLeftMin", deleteRemaining)}
          </p>
        </div>
      )}
    <div className={`chat-box ui-card act-chat${role === "driver" ? " drv2-chat" : ""}`}>
      <h3 className="ui-section-title">{t("dash.orderchat.title")}</h3>
      {!loading && !apiDown && !chatDeleted && (
        <p className="ui-meta">
          {chatClosed
            ? t("dash.orderchat.historyLabel")
            : connected
              ? t("dash.orderchat.live")
              : transport === "polling"
                ? t("dash.orderchat.polling")
                : t("dash.orderchat.connecting")}
        </p>
      )}
      {loading && <p className="ui-meta">{t("dash.orderchat.loading")}</p>}
      {!loading && apiDown && (
        <p className="ui-meta">{t("dash.orderchat.down")}</p>
      )}
      {!loading && !apiDown && chatDeleted && (
        <div className="drv2-chat-deleted">
          <span className="drv2-chat-deleted-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h18" />
              <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              <path d="M10 11v6M14 11v6" />
            </svg>
          </span>
          <p className="drv2-chat-deleted-title">{td("drv.chat.deletedTitle")}</p>
          <p className="drv2-chat-deleted-sub">{td("drv.chat.deletedSub")}</p>
        </div>
      )}
      {!loading && !apiDown && !chatDeleted && messages.length === 0 && (
        <p className="ui-meta">{t("dash.orderchat.empty")}</p>
      )}
      {!loading && !apiDown && !chatDeleted && hasMoreOlder && (
        <div className="act-chat-older-wrap">
          <button
            type="button"
            className="ui-chip act-chat-older"
            disabled={loadingOlder}
            onClick={loadOlder}
          >
            {loadingOlder ? t("dash.common.loadingMore") : t("dash.orderchat.loadOlder")}
          </button>
          {loadOlderError && <p className="ui-meta">{t("dash.orderchat.loadOlderFailed")}</p>}
        </div>
      )}
      <div className="chat-list" ref={listRef}>
        {[...messages, ...notices]
          .slice()
          .sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0))
          .map((m) =>
            m.notice ? (
              <div key={m.id} className="chat-notice">
                {m.message}
              </div>
            ) : (
              <div key={m.id || `${m.created_at}-${m.message}`} className={`chat-msg ${mine(m) ? "chat-mine" : "chat-theirs"}`}>
                {m.attachment?.type === "image" ? (
                  <a href={m.attachment.url} target="_blank" rel="noreferrer">
                    <img src={m.attachment.url} alt={m.attachment.name || t("dash.orderchat.photoLabel")} className="chat-attach-img" />
                  </a>
                ) : m.attachment ? (
                  <a href={m.attachment.url} target="_blank" rel="noreferrer" className="chat-attach-file">
                    {m.attachment.name || t("dash.orderchat.fileLabel")}
                    {m.attachment.size_bytes ? ` · ${formatBytes(m.attachment.size_bytes)}` : ""}
                  </a>
                ) : null}
                {m.message || m.text ? <p>{m.message || m.text}</p> : null}
                <span>{formatDateTime(m.created_at || m.at, lang)}</span>
              </div>
            ),
          )}
        <div ref={bottomRef} />
      </div>
      {chatClosed && !chatDeleted && (
        <p className="ui-meta">{t("dash.orderchat.closed")}</p>
      )}
      {!composerOff && !loading && !apiDown && (
        <div className="chat-quick" aria-label={t("dash.orderchat.quickLabel")}>
          {quickTemplates.map((q) => (
            <button key={q} type="button" className="ui-chip act-quick-chip" disabled={sending} onClick={() => doSend(q, null)}>
              {q}
            </button>
          ))}
        </div>
      )}
      <form onSubmit={send} className="chat-form act-chat-form">
        <label className="act-attach" title={t("dash.orderchat.attachLabel")} style={{ cursor: composerOff || sending ? "not-allowed" : "pointer", opacity: composerOff || sending ? 0.6 : 1 }}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21.4 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.2-9.19a4 4 0 0 1 5.65 5.66l-9.2 9.19a2 2 0 0 1-2.82-2.83l8.49-8.48" />
          </svg>
          <input
            type="file"
            accept={ATTACHMENT_ACCEPT}
            style={{ display: "none" }}
            disabled={composerOff || sending}
            onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }}
          />
        </label>
        <input
          className="ui-field act-chat-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={role === "driver" ? t("dash.orderchat.placeholderDriver") : t("dash.orderchat.placeholder")}
          maxLength={500}
          aria-label={t("dash.orderchat.inputLabel")}
          disabled={composerOff}
        />
        <button
          className="act-send"
          type="submit"
          aria-label={t("dash.orderchat.send")}
          title={t("dash.orderchat.send")}
          disabled={sending || (!text.trim() && !file) || composerOff}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m22 2-7 20-4-9-9-4Z" />
            <path d="M22 2 11 13" />
          </svg>
        </button>
      </form>
      {file && (
        <p className="act-file-row">
          <span>{t("dash.orderchat.attachPicked")}: {file.name} ({formatBytes(file.size)})</span>
          <button type="button" className="act-file-remove" aria-label={t("dash.common.cancel")} onClick={() => setFile(null)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </p>
      )}
      {error && <p className="chat-error">{error}</p>}
    </div>
    </>
  );
}
