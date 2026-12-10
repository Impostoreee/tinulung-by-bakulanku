"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, getDriverSession, setDriverSession, DRIVER_DOC_TYPES, driverHeaders } from "../../lib/tinulung-api";

// Dokumen driver: 5 jenis (KTP, SIM, STNK, FOTO_KENDARAAN wajib;
// SKCK opsional — ditulis jelas). API: POST /api/tinulung/drivers/[id]/documents
// dengan metadata JSON { doc_type, file_url, expires_at? } — file biner
// diunggah klien ke storage lalu file_url dikirim; status awal PENDING.
//
// BATASAN API SAAT INI: belum ada storage file Tinulung dan belum ada GET
// status dokumen untuk driver (status hanya terlihat admin lewat
// docs_summary). Jadi halaman ini: pilih file (nama/ukuran dicatat di
// layar), tempel tautan file bila kamu sudah mengunggahnya ke penyimpanan
// sendiri, lalu kirim metadata. Status dari server belum bisa dibaca —
// halaman ini menjelaskannya jujur, bukan menampilkan status karangan.
const STATUS_LABEL = {
  PENDING: "Menunggu verifikasi",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  EXPIRED: "Kedaluwarsa",
};

export default function DriverDokumen() {
  const [driver, setDriver] = useState(null);
  const [driverIdInput, setDriverIdInput] = useState("");
  const [files, setFiles] = useState({}); // type -> File
  const [urls, setUrls] = useState({}); // type -> file_url
  const [sent, setSent] = useState({}); // type -> true (POST sukses)
  const [sending, setSending] = useState(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    const s = getDriverSession();
    if (s) setDriver(s);
  }, []);

  function saveDriverId(e) {
    e.preventDefault();
    const id = driverIdInput.trim();
    if (!id) return;
    setDriverSession({ id });
    setDriver({ id });
  }

  async function submit(typeId) {
    const url = (urls[typeId] || "").trim();
    if (!url) {
      setMsg("Tempel dulu tautan file untuk dokumen ini (lihat penjelasan di atas).");
      return;
    }
    setSending(typeId);
    setMsg("");
    const r = await apiFetch(`/drivers/${driver.id}/documents`, {
      method: "POST",
      headers: driverHeaders(),
      body: { doc_type: typeId, file_url: url },
    });
    setSending(null);
    if (r.ok) {
      setSent((s) => ({ ...s, [typeId]: true }));
      setMsg(`${typeId}: metadata terkirim — status Menunggu verifikasi (admin yang menyetujui).`);
    } else if (r.error === "unavailable") {
      setMsg("Pengiriman belum bisa dilakukan — layanan dokumen belum aktif. Coba lagi nanti.");
    } else {
      setMsg(`Pengiriman gagal: ${r.error}`);
    }
  }

  if (!driver) {
    return (
      <>
        <h1>Dokumen driver</h1>
        <p className="lead">Masukkan ID driver kamu untuk melihat dan mengunggah dokumen.</p>
        <form onSubmit={saveDriverId} className="card" style={{ maxWidth: 480 }}>
          <div className="field"><label>ID driver</label><input value={driverIdInput} onChange={(e) => setDriverIdInput(e.target.value)} placeholder="ID dari pendaftaran" /></div>
          <button className="btn" type="submit">Lanjut</button>
        </form>
        <p>Belum daftar? <Link href="/driver/daftar">Daftar jadi driver</Link></p>
      </>
    );
  }

  return (
    <>
      <h1>Dokumen driver</h1>
      <p className="lead">Kirim metadata dokumenmu untuk verifikasi admin. SKCK bersifat opsional.</p>
      <div className="card" style={{ borderColor: "#f5c542", background: "#fffbe6" }}>
        <p style={{ margin: 0 }}>
          <strong>Unggah file langsung belum tersedia</strong> — penyimpanan file Tinulung belum aktif.
          Untuk sementara: foto/scan dokumenmu, unggah ke penyimpananmu sendiri (mis. Google Drive dengan
          tautan "Siapa saja yang memiliki tautan"), lalu tempel tautannya di bawah. Status verifikasi
          tiap dokumen belum bisa dibaca di halaman ini (hanya admin yang bisa melihatnya) — kami akan
          menampilkan statusnya begitu API menyediakannya.
        </p>
      </div>
      {msg && <p>{msg}</p>}
      <div className="grid grid-2">
        {DRIVER_DOC_TYPES.map((t) => {
          const file = files[t.id];
          const wasSent = sent[t.id];
          return (
            <div className="card" key={t.id}>
              <h3>{t.label} {t.optional && <span className="badge" style={{ background: "#eef2f9", color: "#5b6b8c" }}>Opsional</span>}</h3>
              <p>{t.note}</p>
              {wasSent && <p><span className="doc-badge doc-pending">{STATUS_LABEL.PENDING}</span></p>}
              <div className="field">
                <label>Pilih file (foto/scan, JPG/PNG/PDF)</label>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setFiles((m) => ({ ...m, [t.id]: f }));
                  }}
                />
                {file && <small style={{ color: "#5b6b8c" }}>Dipilih: {file.name} ({Math.round(file.size / 1024)} KB) — file belum terunggah ke server.</small>}
              </div>
              <div className="field">
                <label>Tautan file</label>
                <input
                  type="url"
                  placeholder="https://… (tautan file yang sudah kamu unggah)"
                  value={urls[t.id] || ""}
                  onChange={(e) => setUrls((m) => ({ ...m, [t.id]: e.target.value }))}
                />
              </div>
              <button
                type="button"
                className="btn"
                disabled={sending === t.id || !(urls[t.id] || "").trim()}
                onClick={() => submit(t.id)}
              >
                {sending === t.id ? "Mengirim…" : wasSent ? "Kirim ulang metadata" : "Kirim metadata"}
              </button>
            </div>
          );
        })}
      </div>
      <p><Link href="/driver/dashboard">Ke dashboard driver →</Link></p>
    </>
  );
}
