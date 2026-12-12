"use client";
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/tinulung-api";
import { useLanguage } from "./LanguageProvider";
import { tAdmin } from "../lib/i18n/admin";

// Gerbang PIN admin: semua halaman /admin minta PIN dulu; PIN ditukar
// sesi ADMIN lewat POST /api/tinulung/auth/admin (migrasi 002) dan
// disimpan sebagai cookie httpOnly — PIN TIDAK LAGI dikirim per-request
// dan TIDAK LAGI disimpan di sessionStorage.
// Bila backend menjawab 503 → "Admin belum dikonfigurasi — minta pemilik
// mengatur TINULUNG_ADMIN_PIN". Children menerima pin lewat function child
// (pin kini selalu "" — dipertahankan demi kompat; halaman /admin memakai
// cookie sesi lewat apiFetch).
// Teks gerbang dua bahasa (kamus adm.gate.*, tindak lanjut i18n
// 10 Des 2026): bahasa dari useLanguage() batch pertama. Percabangan
// error memakai nilai apiFetch — 503 dipetakan apiFetch menjadi
// error "not-configured", gagal jaringan menjadi "unavailable",
// 401/403 memakai status (pesan server-nya sudah diterjemahkan,
// tapi teks yang tampil di sini tetap dari kamus).
export default function AdminPinGate({ children }) {
  const { lang } = useLanguage();
  const t = (key) => tAdmin(lang, key);
  const [loggedIn, setLoggedIn] = useState(false);
  const [checking, setChecking] = useState(true);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Sesi admin masih berlaku? (cookie httpOnly dibaca server.)
    // Gerbang admin: selalu cek sesi segar, bukan cache.
    apiFetch("/auth/me", { fresh: true }).then((r) => {
      setLoggedIn(Boolean(r.ok && r.data?.user?.role === "ADMIN"));
      setChecking(false);
    });
  }, []);

  async function submit(e) {
    e.preventDefault();
    const p = input.trim();
    if (!p) return;
    setBusy(true);
    setError("");
    const r = await apiFetch("/auth/admin", { method: "POST", body: { pin: p } });
    setBusy(false);
    if (r.ok) {
      setLoggedIn(true);
      setInput("");
    } else if (r.error === "not-configured") {
      setError(t("adm.gate.notConfigured"));
    } else if (r.error === "unavailable") {
      setError(t("adm.gate.unavailable"));
    } else if (r.status === 401 || r.status === 403) {
      setError(t("adm.gate.wrongPin"));
    } else {
      setError(t("adm.gate.verifyFailed"));
    }
  }

  async function logout() {
    await apiFetch("/auth/logout", { method: "POST", body: {} });
    setLoggedIn(false);
    setInput("");
  }

  if (checking) {
    return <p>{t("adm.gate.checkingSession")}</p>;
  }

  if (!loggedIn) {
    return (
      <div className="card auth-card" style={{ maxWidth: 440, margin: "0 auto" }}>
        <h1 style={{ fontSize: "1.5rem" }}>{t("adm.gate.title")}</h1>
        <p className="lead">{t("adm.gate.lead")}</p>
        <form onSubmit={submit}>
          <div className="field">
            <label>{t("adm.gate.pinLabel")}</label>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="••••••"
            />
          </div>
          <button className="btn" type="submit" disabled={busy || !input.trim()} style={{ width: "100%" }}>
            {busy ? t("adm.gate.checking") : t("adm.gate.submit")}
          </button>
        </form>
        {error && <p>{error}</p>}
        <p style={{ fontSize: "0.85rem" }}>{t("adm.gate.pinNote")}</p>
      </div>
    );
  }

  // Children menerima (pin, logout): logout dipakai AdminShell
  // di header dashboard (tombol "Keluar Admin"), bukan lagi
  // baris tombol sendiri di atas konten (11 Des 2026).
  return <>{typeof children === "function" ? children("", logout) : children}</>;
}
