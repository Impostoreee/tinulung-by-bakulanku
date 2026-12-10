"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import ServiceIcon from "./ServiceIcon";
import {
  GOOGLE_CLIENT_ID,
  getAccount,
  setSession,
  writeJSON,
} from "../lib/dashboard";

// Form Masuk / Daftar dashboard pelanggan, dipakai di /dashboard/masuk,
// /dashboard/daftar, dan di /masuk & /daftar di website Tinulung (tanpa
// redirect — form tampil langsung di domain yang dibuka). Login Google
// memakai Google Identity Services dengan Client ID "Tinulung Dashboard
// Web". Consent screen masih Testing, jadi Google membatasi login ke test
// user terdaftar.
//
// AUTH BACKEND (migrasi 002, 10 Des 2026): login TIDAK LAGI hanya menulis
// localStorage — credential dikirim ke server (POST /auth/google,
// /auth/email, /auth/otp/verify) dan server membuat sesi cookie httpOnly.
// localStorage 'tinulung-session' / 'tinulung-account' yang tersisa hanya
// cache tampilan (nama/email/HP untuk header) — bukan bukti login.
// Jalur masuk: Google, email + kata sandi (min 8 karakter), atau OTP
// nomor HP lewat WhatsApp (kode 6 digit, 5 menit). Daftar juga bisa
// lewat OTP HP (nama + nomor HP -> kode -> akun dibuat, tanpa endpoint
// baru: POST /auth/otp/verify sudah menerima `name` opsional).
// Reset kata sandi: tautan "Lupa kata sandi?" membuka panel 3 langkah
// (minta kode OTP WhatsApp -> verifikasi -> kata sandi baru, migrasi 007)
// — lihat app/lib/tinulung-password-reset.js. Akun Google-only (tanpa
// kata sandi) bisa reset lewat jalur ini juga, asal punya nomor HP
// terdaftar.
// CATATAN: akun lokal lama (hanya di localStorage, belum pernah terdaftar
// di server) harus daftar ulang — kata sandi lama tidak tersimpan di
// server, jadi tidak ada yang bisa diverifikasi.
//
// VALIDASI KLIEN (10 Des 2026): tiap kolom divalidasi sebelum submit
// (format email, HP Indonesia, kata sandi) dengan pesan error inline
// per kolom; tombol Masuk/Daftar nonaktif sampai semua valid. Pesan
// error server yang teknis (nama env/tabel, mis. DATABASE_URL) TIDAK
// PERNAH tampil — dipetakan ke kalimat ramah lewat friendlyServerError.
// Pindah panel (OTP / reset / daftar-OTP) selalu membersihkan pesan
// status supaya error basi tidak bocor antar-panel.
//
// LAYAR SAMBUTAN ALA ONBOARDING APLIKASI OJEK (10 Des 2026):
// /masuk & /daftar membuka layar sambutan dulu — splash singkat
// (layar navy + logo lockup, ~1 detik, sekali per sesi browser,
// bisa dilewati), lalu carousel 4 slide (ilustrasi beruang
// Tinulung / ikon SVG layanan), pill akun terakhir (dari cache
// tampilan, bila ada) atau "Masuk pakai nomor HP", pemisah "atau",
// tombol "Lanjut dengan Akun Lain" ke form lama, dan logo lockup
// di bawah. Ketuk pill akun -> sheet "Pilih akun untuk lanjut"
// bila ada lebih dari satu akun, atau langsung ke layar "Masukkan
// nomor HP" (panel OTP yang ditulis ulang tampilannya). Form lama
// (email/Google/OTP/reset) tetap utuh di stage "form". TIDAK ADA
// Face ID / Apple — web tidak punya keduanya.

// ---------- validasi klien ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Normalisasi nomor HP Indonesia ke E.164 — cerminan server
// (app/lib/tinulung-helpers.js normalizePhone). null = tidak valid.
function normalizePhoneClient(raw) {
  let d = String(raw ?? "").replace(/[\s\-().]/g, "");
  if (d.startsWith("+62")) d = d.slice(1);
  else if (d.startsWith("62")) d = d;
  else if (d.startsWith("0")) d = "62" + d.slice(1);
  else return null;
  if (!/^62[8-9]\d{7,12}$/.test(d)) return null;
  return `+${d}`;
}

function passwordCheck(pw) {
  const s = String(pw ?? "");
  return { len: s.length >= 8, mix: /[A-Za-z]/.test(s) && /\d/.test(s) };
}

function errNama(v) {
  return String(v ?? "").trim() ? "" : "Nama lengkap wajib diisi.";
}
function errEmail(v) {
  const s = String(v ?? "").trim();
  if (!s) return "Email wajib diisi.";
  return EMAIL_RE.test(s) ? "" : "Format email tidak valid. Contoh: nama@email.com";
}
function errHp(v) {
  const s = String(v ?? "").trim();
  if (!s) return "Nomor HP wajib diisi.";
  return normalizePhoneClient(s) ? "" : "Nomor HP tidak valid. Contoh: 0812xxxx";
}
// Masuk: server hanya memeriksa panjang (>= 8) + kecocokan hash —
// campuran huruf+angka TIDAK dipaksa di sini supaya akun lama yang
// kata sandinya tanpa angka tetap bisa masuk.
function errPasswordMasuk(v) {
  if (!v) return "Kata sandi wajib diisi.";
  return String(v).length >= 8 ? "" : "Kata sandi minimal 8 karakter.";
}
// Daftar: min 8 karakter + huruf + angka (sesuai syarat yang
// ditampilkan di panel reset kata sandi).
function errPasswordDaftar(v) {
  if (!v) return "Kata sandi wajib diisi.";
  const c = passwordCheck(v);
  if (!c.len) return "Kata sandi minimal 8 karakter.";
  if (!c.mix) return "Kata sandi harus ada huruf dan angka.";
  return "";
}

// Pesan error server yang teknis (nama env/tabel) JANGAN pernah tampil
// ke pengguna — ganti kalimat yang dimengerti. Pesan server yang sudah
// ramah (mis. "Email atau kata sandi salah.") diteruskan apa adanya.
function friendlyServerError(res) {
  const raw = String(res?.error || "");
  if (
    res?.status === 503 ||
    res?.status === 502 ||
    res?.status === 500 ||
    /DATABASE_URL|tinulung_|belum dikonfigurasi|NOT_CONFIGURED|SEND_FAILED/i.test(raw) ||
    raw === "Kesalahan server."
  ) {
    return "Layanan masuk sedang bermasalah, coba lagi sebentar lagi.";
  }
  return raw || "Tidak bisa masuk. Coba lagi.";
}

// ---------- lapisan sambutan ala onboarding aplikasi ojek
// referensi (10 Des 2026) ----------
// GAYA & ALUR saja yang disamakan; warna biru Tinulung, ilustrasi
// beruang Tinulung / ikon SVG layanan, tanpa merek/aset aplikasi
// lain. Layar sambutan (carousel 4 slide + pill akun + "Lanjut
// dengan Akun Lain") adalah lapisan atas di /masuk dan /daftar;
// form lama (email + Google + OTP + reset) tetap utuh di stage
// "form" dan dibuka lewat "Lanjut dengan Akun Lain".
const SLIDES = [
  {
    key: "welcome",
    title: "Selamat datang di Tinulung!",
    sub: "Layanan ojek online di Karesidenan Madiun. Siap antar kebutuhanmu, kapan pun, di mana pun.",
    art: "hero",
  },
  {
    key: "transport",
    title: "Transportasi & logistik",
    sub: "Antar kamu jalan atau ambil barang, tinggal pesan saja.",
    art: "transport",
  },
  {
    key: "shop",
    title: "Beli makanan & belanja",
    sub: "Belanja di toko pilihanmu lewat T-Mart dan T-Shop; T-Food segera hadir.",
    art: "shop",
  },
  {
    key: "pay",
    title: "Pembayaran",
    sub: "Bayar tunai, QRIS, atau Saldo Bakulanku.",
    art: "pay",
  },
];

// Inisial nama untuk avatar lingkaran (foto Google tidak tersimpan
// di server — hanya nama/email/nomor HP dari cache tampilan).
function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts[1] ? parts[1][0] : "")).toUpperCase();
}

// Nomor HP tersimpan (E.164 "+62…") -> bentuk ketikan lokal "08…"
// untuk kolom nomor di layar "Masukkan nomor HP".
function phoneDigitsForInput(stored) {
  const d = String(stored ?? "").replace(/[\s\-().]/g, "");
  if (d.startsWith("+62")) return `0${d.slice(3)}`;
  if (d.startsWith("62")) return `0${d.slice(2)}`;
  return d;
}

// Nomor HP apa pun -> tampilan E.164 "+62…" bila valid.
function displayPhone(stored) {
  return normalizePhoneClient(stored) || String(stored ?? "");
}

// Logo "G" Google (empat warna) untuk tombol outline "Lanjut
// dengan Google" di layar nomor HP dan sheet pilih akun.
function GoogleG({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#FFC107" d="M43.611,20.083H42V20H24v8h11.303C33.654,32.657,29.223,36,24,36c-6.627,0-12-5.373-12-12s5.373-12,12-12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C12.955,4,4,12.955,4,24s8.955,20,20,20s20-8.955,20-20C44,22.659,43.862,21.35,43.611,20.083z" />
      <path fill="#FF3D00" d="M6.306,14.691l6.571,4.819C14.655,15.108,18.961,12,24,12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C16.318,4,9.656,8.337,6.306,14.691z" />
      <path fill="#4CAF50" d="M24,44c5.166,0,9.86-1.977,13.409-5.192l-6.19-5.238C29.211,35.091,26.715,36,24,36c-5.202,0-9.619-3.317-11.283-7.946l-6.522,5.025C9.505,39.556,16.227,44,24,44z" />
      <path fill="#1976D2" d="M43.611,20.083H42V20H24v8h11.303c-0.792,2.237-2.231,4.166-4.087,5.571c0.001-0.001,0.002-0.001,0.003-0.002l6.19,5.238C36.971,39.205,44,34,44,24C44,22.659,43.862,21.35,43.611,20.083z" />
    </svg>
  );
}

// Bendera Indonesia (SVG, bukan emoji) untuk pill kode negara +62.
function FlagID() {
  return (
    <span className="ao-flag" aria-hidden="true">
      <svg width="20" height="14" viewBox="0 0 20 14">
        <rect width="20" height="7" fill="#e70011" />
        <rect y="7" width="20" height="7" fill="#ffffff" />
      </svg>
    </span>
  );
}

// Ilustrasi tiap slide carousel (10 Des 2026): slide sambutan memakai
// ilustrasi beruang Tinulung yang sudah ada; slide 2–4 memakai
// adegan SVG datar bertema layanan Tinulung (warna biru, viewBox
// 800×450 = 16:9 sama seperti kartu, tampil penuh tanpa terpotong).
// Bukan artwork referensi/aplikasi lain.
function ArtTransport() {
  return (
    <svg viewBox="0 0 800 450" className="ao-art-scene" aria-hidden="true" focusable="false">
      <rect width="800" height="450" fill="#DCEAFF" />
      <circle cx="690" cy="70" r="34" fill="#FFD66B" />
      <g fill="#FFFFFF" opacity="0.9">
        <ellipse cx="140" cy="80" rx="64" ry="22" />
        <ellipse cx="190" cy="62" rx="46" ry="17" />
        <ellipse cx="470" cy="56" rx="56" ry="18" />
        <ellipse cx="520" cy="72" rx="38" ry="13" />
      </g>
      <path d="M0 310 Q180 250 380 305 T800 295 V450 H0 Z" fill="#B7D2F6" />
      <rect x="0" y="330" width="800" height="120" fill="#7E96BC" />
      <rect x="0" y="330" width="800" height="8" fill="#EAF2FF" />
      <line x1="0" y1="392" x2="800" y2="392" stroke="#FFFFFF" strokeWidth="8" strokeDasharray="42 34" />
      <path d="M400 108 c-22 0 -38 16 -38 38 c0 28 38 62 38 62 s38 -34 38 -62 c0 -22 -16 -38 -38 -38 z" fill="#274BA7" />
      <circle cx="400" cy="146" r="13" fill="#FFFFFF" />
      <rect x="64" y="322" width="72" height="56" rx="8" fill="#274BA7" />
      <rect x="95" y="322" width="10" height="56" fill="#1B9BFF" />
      <circle cx="165" cy="388" r="22" fill="#16233D" />
      <circle cx="165" cy="388" r="8" fill="#EAF2FF" />
      <circle cx="315" cy="388" r="22" fill="#16233D" />
      <circle cx="315" cy="388" r="8" fill="#EAF2FF" />
      <rect x="170" y="352" width="130" height="20" rx="10" fill="#274BA7" />
      <path d="M300 372 L330 300 L348 300 L322 372 Z" fill="#1B9BFF" />
      <line x1="330" y1="300" x2="360" y2="288" stroke="#16233D" strokeWidth="7" strokeLinecap="round" />
      <rect x="150" y="330" width="52" height="14" rx="7" fill="#16233D" />
      <path d="M225 350 L235 300 L265 300 L258 350 Z" fill="#1B9BFF" />
      <circle cx="248" cy="282" r="19" fill="#274BA7" />
      <circle cx="258" cy="280" r="7" fill="#CFE8FF" />
      <rect x="530" y="208" width="120" height="58" rx="18" fill="#274BA7" />
      <rect x="544" y="220" width="44" height="34" rx="8" fill="#CFE8FF" />
      <rect x="596" y="220" width="40" height="34" rx="8" fill="#CFE8FF" />
      <rect x="470" y="262" width="250" height="62" rx="26" fill="#1B9BFF" />
      <circle cx="712" cy="282" r="8" fill="#FFF3C4" />
      <circle cx="525" cy="326" r="24" fill="#16233D" />
      <circle cx="525" cy="326" r="10" fill="#EAF2FF" />
      <circle cx="665" cy="326" r="24" fill="#16233D" />
      <circle cx="665" cy="326" r="10" fill="#EAF2FF" />
    </svg>
  );
}

function ArtShop() {
  return (
    <svg viewBox="0 0 800 450" className="ao-art-scene" aria-hidden="true" focusable="false">
      <rect width="800" height="450" fill="#DCEAFF" />
      <circle cx="690" cy="70" r="34" fill="#FFD66B" />
      <g fill="#FFFFFF" opacity="0.9">
        <ellipse cx="140" cy="80" rx="64" ry="22" />
        <ellipse cx="190" cy="62" rx="46" ry="17" />
        <ellipse cx="520" cy="60" rx="56" ry="18" />
      </g>
      <rect x="0" y="380" width="800" height="70" fill="#C9DDF7" />
      <rect x="330" y="80" width="140" height="40" rx="20" fill="#274BA7" />
      <path d="M396 96 a6 6 0 0 1 12 0" stroke="#FFFFFF" strokeWidth="3" fill="none" />
      <rect x="390" y="96" width="20" height="16" rx="3" fill="#FFFFFF" />
      <rect x="190" y="130" width="420" height="250" rx="18" fill="#FFFFFF" stroke="#D7E3F5" strokeWidth="3" />
      <rect x="180" y="130" width="440" height="46" fill="#1B9BFF" />
      <g fill="#FFFFFF">
        <rect x="207" y="130" width="27" height="46" />
        <rect x="262" y="130" width="27" height="46" />
        <rect x="317" y="130" width="27" height="46" />
        <rect x="372" y="130" width="27" height="46" />
        <rect x="427" y="130" width="27" height="46" />
        <rect x="482" y="130" width="27" height="46" />
        <rect x="537" y="130" width="27" height="46" />
        <rect x="592" y="130" width="27" height="46" />
      </g>
      <g fill="#1B9BFF">
        <circle cx="207" cy="176" r="14" />
        <circle cx="262" cy="176" r="14" />
        <circle cx="317" cy="176" r="14" />
        <circle cx="372" cy="176" r="14" />
        <circle cx="427" cy="176" r="14" />
        <circle cx="482" cy="176" r="14" />
        <circle cx="537" cy="176" r="14" />
        <circle cx="592" cy="176" r="14" />
      </g>
      <rect x="222" y="220" width="96" height="80" rx="10" fill="#BFE3FF" />
      <line x1="270" y1="220" x2="270" y2="300" stroke="#FFFFFF" strokeWidth="5" />
      <line x1="222" y1="260" x2="318" y2="260" stroke="#FFFFFF" strokeWidth="5" />
      <rect x="482" y="220" width="96" height="80" rx="10" fill="#BFE3FF" />
      <line x1="530" y1="220" x2="530" y2="300" stroke="#FFFFFF" strokeWidth="5" />
      <line x1="482" y1="260" x2="578" y2="260" stroke="#FFFFFF" strokeWidth="5" />
      <rect x="370" y="270" width="60" height="110" rx="8" fill="#274BA7" />
      <circle cx="422" cy="325" r="4" fill="#FFFFFF" />
      <path d="M70 330 h90 l-10 70 a10 10 0 0 1 -10 8 h-50 a10 10 0 0 1 -10 -8 z" fill="#1B9BFF" />
      <path d="M95 330 a15 15 0 0 1 30 0" stroke="#274BA7" strokeWidth="5" fill="none" />
      <path d="M640 330 a50 50 0 0 1 100 0 z" fill="#274BA7" />
      <rect x="630" y="330" width="120" height="12" rx="6" fill="#16233D" />
      <circle cx="690" cy="276" r="6" fill="#FFD66B" />
      <rect x="600" y="344" width="48" height="36" rx="6" fill="#FFD66B" />
      <rect x="612" y="316" width="36" height="28" rx="6" fill="#274BA7" />
    </svg>
  );
}

function ArtPay() {
  return (
    <svg viewBox="0 0 800 450" className="ao-art-scene" aria-hidden="true" focusable="false">
      <rect width="800" height="450" fill="#DCEAFF" />
      <g fill="#FFFFFF" opacity="0.9">
        <ellipse cx="140" cy="70" rx="64" ry="22" />
        <ellipse cx="520" cy="56" rx="56" ry="18" />
      </g>
      <circle cx="120" cy="90" r="26" fill="#FFD66B" stroke="#F2B705" strokeWidth="4" />
      <circle cx="120" cy="90" r="13" fill="none" stroke="#D99A06" strokeWidth="3" />
      <circle cx="680" cy="120" r="20" fill="#FFD66B" stroke="#F2B705" strokeWidth="4" />
      <circle cx="680" cy="120" r="10" fill="none" stroke="#D99A06" strokeWidth="3" />
      <rect x="150" y="140" width="150" height="64" rx="10" fill="#FFFFFF" stroke="#D7E3F5" strokeWidth="3" />
      <rect x="150" y="158" width="150" height="14" fill="#1B9BFF" />
      <rect x="166" y="184" width="40" height="8" rx="4" fill="#D7E3F5" />
      <rect x="110" y="180" width="320" height="170" rx="30" fill="#274BA7" />
      <rect x="110" y="180" width="320" height="70" rx="30" fill="#1B9BFF" />
      <circle cx="390" cy="265" r="24" fill="#FFD66B" />
      <path d="M380 265 l7 7 l13 -14" stroke="#16233D" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="490" y="150" width="180" height="180" rx="18" fill="#FFFFFF" stroke="#D7E3F5" strokeWidth="3" />
      <g fill="#16233D">
        <rect x="510" y="170" width="44" height="44" />
        <rect x="606" y="170" width="44" height="44" />
        <rect x="510" y="266" width="44" height="44" />
        <rect x="566" y="176" width="14" height="14" />
        <rect x="586" y="196" width="14" height="14" />
        <rect x="566" y="216" width="14" height="14" />
        <rect x="606" y="226" width="14" height="14" />
        <rect x="626" y="246" width="14" height="14" />
        <rect x="566" y="246" width="14" height="14" />
        <rect x="586" y="266" width="14" height="14" />
        <rect x="626" y="286" width="14" height="14" />
        <rect x="566" y="286" width="14" height="14" />
        <rect x="606" y="286" width="14" height="14" />
        <rect x="646" y="176" width="14" height="14" />
        <rect x="646" y="206" width="14" height="14" />
      </g>
      <g fill="#FFFFFF">
        <rect x="522" y="182" width="20" height="20" />
        <rect x="618" y="182" width="20" height="20" />
        <rect x="522" y="278" width="20" height="20" />
      </g>
      <g fill="#16233D">
        <rect x="528" y="188" width="8" height="8" />
        <rect x="624" y="188" width="8" height="8" />
        <rect x="528" y="284" width="8" height="8" />
      </g>
      <circle cx="660" cy="350" r="28" fill="#1B9BFF" />
      <path d="M648 350 l8 8 l16 -16" stroke="#FFFFFF" strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SlideArt({ art }) {
  if (art === "hero") {
    return <img src="/hero-banner.jpg" alt="Ilustrasi Tinulung" className="ao-art-img" />;
  }
  if (art === "transport") return <ArtTransport />;
  if (art === "shop") return <ArtShop />;
  return <ArtPay />;
}

export default function DashboardAuth({ mode, authBase = "/dashboard", initialStage = "welcome" }) {
  const isLogin = mode === "masuk";
  const router = useRouter();
  const [nama, setNama] = useState("");
  const [email, setEmail] = useState("");
  const [hp, setHp] = useState("");
  const [password, setPassword] = useState("");
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);
  // Error inline per kolom + kolom mana yang sudah disentuh / sudah
  // dicoba submit (error baru tampil setelah itu, supaya form kosong
  // tidak langsung merah semua).
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [tried, setTried] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const googleBtn = useRef(null);
  const otpPhoneRef = useRef(null);
  // OTP HP (jalur tambahan untuk mode masuk).
  const [showOtp, setShowOtp] = useState(false);
  const [otpPhone, setOtpPhone] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  // Daftar via OTP HP (mode daftar): nama + HP -> kode -> akun dibuat.
  const [showRegOtp, setShowRegOtp] = useState(false);
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regCode, setRegCode] = useState("");
  const [regSent, setRegSent] = useState(false);
  const [regBusy, setRegBusy] = useState(false);
  const [regErrors, setRegErrors] = useState({});
  // Reset kata sandi (3 langkah: minta kode -> verifikasi OTP -> kata sandi
  // baru). Token reset hanya disimpan di state komponen (bukan localStorage)
  // dan hanya hidup selama panel ini terbuka.
  const [showReset, setShowReset] = useState(false);
  const [resetStep, setResetStep] = useState(1);
  const [resetIdentifier, setResetIdentifier] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const resetIdRef = useRef(null);
  // --- Lapisan sambutan (10 Des 2026) ---
  // stage: "welcome" (carousel + pill akun) -> "phone" (layar
  // "Masukkan nomor HP" + kode OTP) -> "form" (form lama: email +
  // Google + OTP + reset, tetap utuh). Default "welcome" supaya
  // /masuk dan /daftar langsung menampilkan layar sambutan — kecuali
  // dibuka lewat tautan "Daftar di sini"/"Masuk di sini" yang memakai
  // ?form=1 (initialStage="form" dari halaman), supaya pengguna
  // langsung masuk form, bukan kembali ke sambutan (cacat 10 Des
  // 21:01 WIB).
  const [stage, setStage] = useState(initialStage === "form" ? "form" : "welcome");
  const [slide, setSlide] = useState(0);
  // Splash singkat di /masuk (lihat efek di bawah).
  const [splash, setSplash] = useState(false);
  const [showAccountSheet, setShowAccountSheet] = useState(false);
  // Akun terakhir dari cache tampilan (localStorage
  // 'tinulung-account': nama/email/HP) — BUKAN bukti login; hanya
  // untuk pill akun di layar sambutan. Tidak pernah di-hardcode.
  const [lastAccount, setLastAccount] = useState(null);
  const [phoneTouched, setPhoneTouched] = useState(false);
  // GSI: skrip dimuat + init saat mount (sheet akun di layar
  // sambutan juga memakai One Tap); tombol GIS baru di-render
  // saat stage "form" karena div-nya hanya ada di sana.
  const [gisLoaded, setGisLoaded] = useState(false);
  const gisInitDone = useRef(false);
  const touchX = useRef(null);

  // Tampilkan pesan status; isError = true untuk kegagalan (merah),
  // false untuk info/progres (biru). say("") membersihkan pesan.
  function say(text, isError = false) {
    setMsg(text);
    setMsgError(Boolean(text) && isError);
  }

  function showFieldError(key) {
    return Boolean(errors[key]) && (touched[key] || tried);
  }
  function touchField(key, err) {
    setTouched((t) => ({ ...t, [key]: true }));
    setErrors((e) => ({ ...e, [key]: err }));
  }
  function clearFieldError(key) {
    setErrors((e) => (e[key] ? { ...e, [key]: "" } : e));
  }

  // Pindah panel SELALU membersihkan pesan status (error basi dari
  // panel sebelumnya tidak boleh bocor ke panel baru).
  function openOtpLogin() {
    say("");
    setShowOtp(true);
    setShowReset(false);
  }
  function openReset() {
    say("");
    setShowReset(true);
    setShowOtp(false);
    setResetStep(1);
    setResetCode("");
    setResetToken("");
    setNewPassword("");
    setNewPasswordConfirm("");
    setResetDone(false);
    setTimeout(() => resetIdRef.current && resetIdRef.current.focus(), 50);
  }
  function openRegOtp() {
    say("");
    setShowRegOtp(true);
  }
  function closeRegOtp() {
    say("");
    setShowRegOtp(false);
    setRegSent(false);
    setRegCode("");
    setRegErrors({});
  }

  // Cache tampilan saja (bukan bukti login — sesi ada di cookie httpOnly).
  function saveSession(name, emailValue, hpValue, via) {
    const acc = getAccount();
    if (!acc || acc.email !== emailValue) {
      writeJSON("tinulung-account", { name, email: emailValue, hp: hpValue || (acc && acc.hp) || "" });
    }
    setSession({ name, email: emailValue, via });
    // Setelah masuk/daftar berhasil langsung ke /beranda (bukan
    // /dashboard lama) — pengguna tidak boleh kembali ke sambutan.
    router.push("/beranda");
  }

  async function postAuth(path, body) {
    const res = await fetch(`/api/tinulung${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    let raw = null;
    try { raw = await res.json(); } catch { raw = null; }
    return { ok: res.ok, status: res.status, data: raw?.data ?? null, error: raw?.error || null };
  }

  // Callback Google bersama — dipakai tombol GIS maupun tombol
  // fallback (One Tap prompt).
  async function handleGoogleCredential(res) {
    // id_token diverifikasi server (POST /auth/google) — payload
    // JWT tidak lagi dipercaya dari hasil decode klien.
    say("Memverifikasi login Google…");
    const r = await postAuth("/auth/google", { id_token: res.credential || "" });
    if (!r.ok || !r.data?.user) {
      say(friendlyServerError(r), true);
      return;
    }
    const u = r.data.user;
    window.__tinulungVia = { google: true };
    saveSession(u.name || u.email.split("@")[0], u.email, u.phone || "", "google");
  }

  // Muat skrip GSI sekali + init saat `accounts.id` siap. Skrip
  // dimuat sejak mount (bukan menunggu form dibuka) karena sheet
  // akun di layar sambutan juga memakai One Tap Google.
  useEffect(() => {
    let cancelled = false;
    let timer = null;
    if (!document.querySelector('script[src="https://accounts.google.com/gsi/client"]')) {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.defer = true;
      document.head.appendChild(s);
    }
    const started = Date.now();
    timer = setInterval(() => {
      if (cancelled) return;
      const g = window.google?.accounts?.id;
      if (!g) {
        if (Date.now() - started > 10000) clearInterval(timer);
        return;
      }
      clearInterval(timer);
      if (gisInitDone.current) return;
      try {
        g.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: handleGoogleCredential,
        });
        gisInitDone.current = true;
        setGisLoaded(true);
      } catch {
        /* abaikan — tombol Google fallback tetap tersedia */
      }
    }, 150);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Render tombol GIS hanya saat stage "form" — div-nya hanya ada
  // di sana. Cek childElementCount supaya div yang di-mount ulang
  // (bolak-balik sambutan <-> form) di-render lagi, bukan dibiarkan
  // kosong.
  useEffect(() => {
    if (stage !== "form" || !gisLoaded) return;
    const g = window.google?.accounts?.id;
    const el = googleBtn.current;
    if (!g || !el) return;
    if (el.childElementCount > 0) {
      setGoogleReady(true);
      setGoogleFailed(false);
      return;
    }
    try {
      g.renderButton(el, {
        theme: "outline",
        size: "large",
        width: 320,
        text: isLogin ? "signin_with" : "signup_with",
      });
      setGoogleReady(true);
      setGoogleFailed(false);
    } catch {
      setGoogleFailed(true);
    }
  }, [stage, gisLoaded, isLogin]);

  // Bila tombol GIS tak kunjung ter-render di form, tampilkan
  // tombol fallback (One Tap) — tanpa pesan error yang bocor ke
  // layar sambutan. Penanda gagal baru dihitung SETELAH skrip GSI
  // termuat (gisLoaded): sebelum itu, tombol memang belum bisa
  // di-render, jadi bukan kegagalan — tanpa penjaga ini tombol
  // fallback sempat tampil berdampingan dengan tombol GIS.
  useEffect(() => {
    if (stage !== "form" || !gisLoaded) return;
    const t = setTimeout(() => {
      const el = googleBtn.current;
      if (el && el.childElementCount === 0) setGoogleFailed(true);
    }, 5000);
    return () => clearTimeout(t);
  }, [stage, gisLoaded]);

  // Akun terakhir dari cache tampilan (sekali saat mount).
  useEffect(() => {
    try {
      const acc = getAccount();
      if (acc && (acc.name || acc.hp || acc.email)) setLastAccount(acc);
    } catch {
      /* abaikan — pill akun memakai "Masuk pakai nomor HP" */
    }
  }, []);

  // Pengguna yang SUDAH masuk lalu membuka /masuk atau /daftar
  // langsung diarahkan ke /beranda — jangan tampilkan layar
  // sambutan/form login lagi (cacat 10 Des 21:01 WIB: setelah
  // "Masuk" pengguna kembali ke halaman awal, karena tidak ada
  // penjaga sesi di halaman auth). Cek sesi ASLI ke server
  // (GET /api/tinulung/auth/me, cookie httpOnly), BUKAN cache
  // localStorage: cache bisa basi (sesi dicabut server) dan
  // mengalihkan berdasar cache saja bisa berputar — middleware
  // menolak /beranda tanpa cookie, kembali ke /masuk, cek lagi.
  // GET /me 200 = sesi valid -> ke /beranda; 401 = tamu -> tetap
  // di sini. Tidak ada loop: /beranda bukan halaman auth.
  const redirecting = useRef(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/tinulung/auth/me", { credentials: "include" });
        if (cancelled || !res.ok) return;
        redirecting.current = true;
        router.replace("/beranda");
      } catch {
        /* abaikan — tamu tetap di layar masuk/daftar */
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Splash singkat (video referensi 10 Des 2026): layar navy gelap
  // + logo lockup Tinulung di tengah, maks ~1 detik, bisa dilewati
  // dengan ketuk. Hanya saat pertama membuka /masuk dalam satu sesi
  // browser (sessionStorage) supaya tidak mengganggu tiap kali
  // kembali ke /masuk. /daftar langsung ke sambutan tanpa splash.
  // Logo di-preload dulu sebelum splash tampil, supaya splash tidak
  // pernah hanya menampilkan latar kosong (temuan HP 10 Des 20:32).
  function dismissSplash() {
    setSplash(false);
    try {
      sessionStorage.setItem("tinulung-splash-shown", "1");
    } catch {
      /* abaikan — splash tampil lagi di kunjungan berikut */
    }
  }
  useEffect(() => {
    // Bila dibuka lewat ?form=1 langsung ke form — tanpa splash.
    if (!isLogin || initialStage === "form") return;
    let shown = false;
    try {
      shown = sessionStorage.getItem("tinulung-splash-shown") === "1";
    } catch {
      /* abaikan */
    }
    if (shown) return;
    let done = false;
    let cancelled = false;
    const show = () => {
      // Jangan tampilkan splash bila pengguna sudah masuk dan sedang
      // dialihkan ke /beranda (cek sesi di atas).
      if (done || cancelled || redirecting.current) return;
      done = true;
      setSplash(true);
    };
    const img = new window.Image();
    img.onload = show;
    img.onerror = show; // tetap tampil (latar navy saja) bila gambar gagal
    img.src = "/tinulung-logo-lockup-white.png";
    const fallback = setTimeout(show, 600); // jangan tunggu selamanya
    return () => {
      cancelled = true;
      clearTimeout(fallback);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Timer penutup splash, mulai dihitung sejak splash benar-benar tampil.
  useEffect(() => {
    if (!splash) return;
    const t = setTimeout(() => dismissSplash(), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splash]);

  // Carousel sambutan jalan otomatis tiap 4,5 detik (berhenti saat
  // pindah stage); geser/dots mengubah slide manual.
  useEffect(() => {
    if (stage !== "welcome") return;
    const t = setInterval(() => setSlide((s) => (s + 1) % SLIDES.length), 4500);
    return () => clearInterval(t);
  }, [stage]);

  // Setiap ganti tampilan (sambutan -> form, form -> sambutan, dst.)
  // mulai dari atas halaman, supaya logo/kepala tidak terpotong
  // oleh posisi gulir sebelumnya (temuan HP 10 Des 20:32).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [stage]);

  // Fallback bila tombol GIS tidak ter-render: One Tap prompt
  // (pemilih akun Google) dengan callback yang sama. Mengembalikan
  // true bila prompt dibuka, false bila GSI belum siap — dipakai
  // sheet pilih akun supaya kegagalan tidak diam.
  function googleFallback() {
    say("Membuka pilihan akun Google…");
    try {
      const g = window.google?.accounts?.id;
      if (!g) {
        say("Tombol Google belum bisa dimuat. Periksa koneksi lalu coba lagi.", true);
        return false;
      }
      if (!gisInitDone.current) {
        g.initialize({ client_id: GOOGLE_CLIENT_ID, callback: handleGoogleCredential });
        gisInitDone.current = true;
        setGisLoaded(true);
      }
      g.prompt();
      return true;
    } catch {
      say("Tombol Google belum bisa dimuat. Coba pakai email.", true);
      return false;
    }
  }

  // Validasi form email sebelum submit; error tampil inline per kolom.
  function validateEmailForm() {
    const errs = isLogin
      ? { email: errEmail(email), password: errPasswordMasuk(password) }
      : {
          nama: errNama(nama),
          hp: errHp(hp),
          email: errEmail(email),
          password: errPasswordDaftar(password),
        };
    setErrors(errs);
    return errs;
  }

  const emailFormValid = isLogin
    ? agree && !errEmail(email) && !errPasswordMasuk(password)
    : agree &&
      !errNama(nama) &&
      !errHp(hp) &&
      !errEmail(email) &&
      !errPasswordDaftar(password);

  async function submit(e) {
    e.preventDefault();
    setTried(true);
    const errs = validateEmailForm();
    if (Object.values(errs).some(Boolean)) {
      say("Masih ada kolom yang belum benar. Periksa lagi.", true);
      return;
    }
    if (!agree) {
      say("Centang dulu persetujuan Syarat & Ketentuan dan Kebijakan Privasi.", true);
      return;
    }
    say(isLogin ? "Masuk…" : "Membuat akun…");
    const r = await postAuth("/auth/email", {
      mode: isLogin ? "masuk" : "daftar",
      email: email.trim(),
      password,
      name: isLogin ? undefined : nama.trim(),
      phone: isLogin ? undefined : hp.trim(),
    });
    if (!r.ok || !r.data?.user) {
      say(friendlyServerError(r), true);
      return;
    }
    const u = r.data.user;
    saveSession(u.name || nama || u.email.split("@")[0], u.email, u.phone || hp, "email");
  }

  async function requestOtpCode(e) {
    e.preventDefault();
    if (!otpPhone.trim()) { say("Isi nomor HP dulu (contoh: 0812xxxx).", true); return; }
    if (!normalizePhoneClient(otpPhone)) { say("Nomor HP tidak valid. Contoh: 0812xxxx", true); return; }
    setOtpBusy(true);
    say("Mengirim kode OTP lewat WhatsApp…");
    const r = await postAuth("/auth/otp/request", { phone: otpPhone.trim() });
    setOtpBusy(false);
    if (!r.ok) { say(friendlyServerError(r), true); return; }
    setOtpSent(true);
    say("Kode OTP dikirim lewat WhatsApp — berlaku 5 menit.");
  }

  async function verifyOtpCode(e) {
    e.preventDefault();
    if (otpCode.replace(/\D/g, "").length !== 6) { say("Kode OTP 6 digit.", true); return; }
    setOtpBusy(true);
    say("Memeriksa kode…");
    const r = await postAuth("/auth/otp/verify", { phone: otpPhone.trim(), code: otpCode });
    setOtpBusy(false);
    if (!r.ok || !r.data?.user) { say(friendlyServerError(r), true); return; }
    const u = r.data.user;
    saveSession(u.name || u.phone, u.email || "", u.phone || "", "otp");
  }

  // --- Daftar via OTP HP (mode daftar) ---
  // Memakai endpoint OTP yang sama dengan login OTP; verify sudah
  // menerima `name` opsional dan membuat akun bila nomor belum
  // terdaftar — tanpa endpoint/migrasi baru.
  async function requestRegOtp(e) {
    e.preventDefault();
    const errs = { nama: errNama(regName), hp: errHp(regPhone) };
    setRegErrors(errs);
    if (errs.nama || errs.hp) {
      say("Periksa lagi nama dan nomor HP.", true);
      return;
    }
    setRegBusy(true);
    say("Mengirim kode OTP lewat WhatsApp…");
    const r = await postAuth("/auth/otp/request", { phone: regPhone.trim() });
    setRegBusy(false);
    if (!r.ok) { say(friendlyServerError(r), true); return; }
    setRegSent(true);
    say("Kode OTP dikirim lewat WhatsApp — berlaku 5 menit.");
  }

  async function verifyRegOtp(e) {
    e.preventDefault();
    if (regCode.replace(/\D/g, "").length !== 6) { say("Kode OTP 6 digit.", true); return; }
    setRegBusy(true);
    say("Memeriksa kode…");
    const r = await postAuth("/auth/otp/verify", {
      phone: regPhone.trim(),
      code: regCode,
      name: regName.trim(),
    });
    setRegBusy(false);
    if (!r.ok || !r.data?.user) { say(friendlyServerError(r), true); return; }
    const u = r.data.user;
    saveSession(u.name || regName.trim(), u.email || "", u.phone || "", "otp");
  }

  // --- Reset kata sandi (migrasi 007) ---
  // Langkah 1: minta kode reset ke email/nomor HP akun. Respons server
  // SELALU generik (akun ada/tidak ada sama saja) — tampilkan apa adanya.
  async function requestResetCode(e) {
    e.preventDefault();
    if (!resetIdentifier.trim()) { say("Isi email atau nomor HP akunmu dulu.", true); return; }
    setResetBusy(true);
    say("Meminta kode reset…");
    const r = await postAuth("/auth/password-reset/request", { identifier: resetIdentifier.trim() });
    setResetBusy(false);
    if (!r.ok) { say(friendlyServerError(r), true); return; }
    setResetStep(2);
    say(r.data?.message || "Kode reset dikirim bila akun itu ada. Berlaku 5 menit.");
  }

  // Langkah 2: verifikasi OTP reset -> terima token reset sekali pakai.
  async function verifyResetCode(e) {
    e.preventDefault();
    if (resetCode.replace(/\D/g, "").length !== 6) { say("Kode reset 6 digit.", true); return; }
    setResetBusy(true);
    say("Memeriksa kode reset…");
    const r = await postAuth("/auth/password-reset/verify", { identifier: resetIdentifier.trim(), code: resetCode });
    setResetBusy(false);
    if (!r.ok || !r.data?.reset_token) { say(friendlyServerError(r), true); return; }
    setResetToken(r.data.reset_token);
    setResetStep(3);
    say("Kode benar. Masukkan kata sandi baru.");
  }

  // Langkah 3: kata sandi baru (2x). Server yang memvalidasi; klien hanya
  // menampilkan aturan. Berhasil -> semua sesi lama dicabut server.
  function resetStrength(pw) {
    return {
      len: pw.length >= 8,
      mix: /[A-Za-z]/.test(pw) && /\d/.test(pw),
    };
  }

  async function confirmReset(e) {
    e.preventDefault();
    if (newPassword.length < 8) { say("Kata sandi baru minimal 8 karakter.", true); return; }
    if (newPassword !== newPasswordConfirm) { say("Konfirmasi kata sandi tidak cocok.", true); return; }
    setResetBusy(true);
    say("Mengubah kata sandi…");
    const r = await postAuth("/auth/password-reset/confirm", {
      reset_token: resetToken,
      password: newPassword,
      password_confirm: newPasswordConfirm,
    });
    setResetBusy(false);
    if (!r.ok) { say(friendlyServerError(r), true); return; }
    setResetToken("");
    setResetDone(true);
    say(r.data?.message || "Kata sandi berhasil diubah. Masuk dengan kata sandi baru.");
  }

  function closeReset() {
    say("");
    setShowReset(false);
    setResetStep(1);
    setResetCode("");
    setResetToken("");
    setNewPassword("");
    setNewPasswordConfirm("");
    setResetDone(false);
  }

  // --- Alur layar sambutan / nomor HP (10 Des 2026) ---
  // "Lanjut dengan Akun Lain" SELALU ke halaman MASUK (form login),
  // dari layar sambutan mana pun (cacat 10 Des 21:16 WIB: dari
  // /daftar, tombol ini membuka form daftar lagi karena hanya
  // setStage("form") di tempat — form yang terbuka mengikuti mode
  // halaman saat itu). Di /masuk cukup buka form di tempat; di
  // /daftar (dan /dashboard/daftar) pindah ke /masuk?form=1 — pindah
  // halaman me-remount komponen sehingga initialStage="form" dipakai
  // dan form login langsung tampil (tanpa splash).
  function openForm() {
    say("");
    if (isLogin) {
      setStage("form");
      return;
    }
    router.push("/masuk?form=1");
  }

  // Buka layar "Masukkan nomor HP", opsional dengan nomor yang
  // sudah terisi (dari pill akun / sheet pilih akun). Mode daftar
  // juga mengisi nama tersimpan karena daftar via OTP butuh nama.
  function openPhone(prefill) {
    say("");
    if (prefill) {
      if (isLogin) setOtpPhone(phoneDigitsForInput(prefill));
      else {
        setRegPhone(phoneDigitsForInput(prefill));
        if (lastAccount?.name) setRegName(lastAccount.name);
      }
    }
    setShowAccountSheet(false);
    setPhoneTouched(false);
    setStage("phone");
  }

  // Ketuk pill akun di layar sambutan: bila ada akun tersimpan,
  // tampilkan sheet pilih akun (akun tersimpan + Google One Tap +
  // "Pakai nomor HP aja") — Google memang tersedia lewat One Tap
  // di perangkat ini. Bila belum ada akun tersimpan, langsung ke
  // layar nomor HP kosong.
  function onAccountPill() {
    if (lastAccount?.hp) setShowAccountSheet(true);
    else openPhone("");
  }

  // Nilai nomor HP / kode OTP di layar nomor HP — masuk dan daftar
  // memakai state yang berbeda (otp* vs reg*), jadi disatukan di
  // sini supaya JSX layar nomor HP tidak bercabang di mana-mana.
  const phoneValue = isLogin ? otpPhone : regPhone;
  const setPhoneValue = (v) => {
    if (isLogin) setOtpPhone(v);
    else setRegPhone(v);
  };
  const phoneSent = isLogin ? otpSent : regSent;
  const codeValue = isLogin ? otpCode : regCode;
  const setCodeValue = (v) => {
    if (isLogin) setOtpCode(v);
    else setRegCode(v);
  };
  const phoneBusy = isLogin ? otpBusy : regBusy;
  const phoneErr = phoneTouched ? errHp(phoneValue) : "";
  const phoneValid = !errHp(phoneValue) && (isLogin || !errNama(regName));

  // "Lanjut" di layar nomor HP: kirim OTP (alur yang sudah ada).
  function submitPhone(e) {
    if (isLogin) return requestOtpCode(e);
    return requestRegOtp(e);
  }

  // "Verifikasi" di layar kode OTP: periksa kode (alur yang sudah ada).
  function submitCode(e) {
    if (isLogin) return verifyOtpCode(e);
    return verifyRegOtp(e);
  }

  // "Kirim ulang kode": kembali ke isian nomor supaya pengguna
  // menekan "Lanjut" lagi (pola "Minta kode baru" yang sudah ada).
  function resendCode() {
    say("");
    if (isLogin) {
      setOtpSent(false);
      setOtpCode("");
    } else {
      setRegSent(false);
      setRegCode("");
    }
  }

  // Geser carousel sambutan (sentuh): kiri = slide berikut,
  // kanan = slide sebelumnya. Ambang 40px.
  function onCarouselTouchStart(e) {
    touchX.current = e.touches[0].clientX;
  }
  function onCarouselTouchEnd(e) {
    if (touchX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (Math.abs(dx) < 40) return;
    setSlide((s) => (s + (dx < 0 ? 1 : SLIDES.length - 1)) % SLIDES.length);
  }

  const pwCheck = passwordCheck(password);

  return (
    <div className="auth-wrap">
      {splash && (
        <div
          className="ao-splash"
          onClick={dismissSplash}
          role="button"
          aria-label="Lanjut ke sambutan"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") dismissSplash();
          }}
        >
          <img
            src="/tinulung-logo-lockup-white.png"
            alt="Tinulung by Bakulanku"
            className="ao-splash-logo"
          />
        </div>
      )}
      {stage === "welcome" && (
        <div className="ao-wrap">
          <div className="ao-top">
            <span className="ao-lang">
              <ServiceIcon name="languages" size={18} /> Bahasa Indonesia
            </span>
          </div>
          <div
            className="ao-carousel"
            onTouchStart={onCarouselTouchStart}
            onTouchEnd={onCarouselTouchEnd}
          >
            <div className="ao-art">
              <SlideArt art={SLIDES[slide].art} />
            </div>
            <h1 className="ao-slide-title">{SLIDES[slide].title}</h1>
            <p className="ao-slide-sub">{SLIDES[slide].sub}</p>
            <div className="ao-dots" role="tablist" aria-label="Slide sambutan">
              {SLIDES.map((s, i) => (
                <button
                  key={s.key}
                  type="button"
                  className={`ao-dot${i === slide ? " on" : ""}`}
                  aria-label={`Slide ${i + 1}: ${s.title}`}
                  onClick={() => setSlide(i)}
                />
              ))}
            </div>
          </div>
          <p className="ao-consent">
            Dengan melanjutkan, saya setuju data pribadi saya diproses sesuai{" "}
            <Link href="/ketentuan-layanan">Ketentuan Layanan</Link> &amp;{" "}
            <Link href="/tanya-jawab">Pemberitahuan Privasi Tinulung</Link>.
          </p>
          <button type="button" className="ao-account" onClick={onAccountPill}>
            {lastAccount?.hp ? (
              <>
                <span className="ao-avatar" aria-hidden="true">
                  {initials(lastAccount.name)}
                </span>
                <span className="ao-account-text">
                  <span className="ao-account-name">{lastAccount.name}</span>
                  <span className="ao-account-phone">{displayPhone(lastAccount.hp)}</span>
                </span>
              </>
            ) : (
              <>
                <span className="ao-avatar" aria-hidden="true">
                  <ServiceIcon name="smartphone" size={22} />
                </span>
                <span className="ao-account-text">
                  <span className="ao-account-name">Masuk pakai nomor HP</span>
                  <span className="ao-account-phone">Kode OTP dikirim lewat WhatsApp</span>
                </span>
              </>
            )}
            <ServiceIcon name="chevron" size={24} className="ao-account-chev" />
          </button>
          <div className="ao-or">
            <span>atau</span>
          </div>
          <button type="button" className="btn btn-ghost ao-other" onClick={openForm}>
            Lanjut dengan Akun Lain
          </button>
          {msg && (
            <p role="alert" className={msgError ? "auth-msg auth-msg-error" : "auth-msg auth-msg-info"}>
              {msg}
            </p>
          )}
          <img src="/tinulung-logo-lockup.png" alt="Tinulung by Bakulanku" className="ao-lockup" />
        </div>
      )}
      {stage === "phone" && (
        <div className="ao-wrap ao-phone">
          <div className="ao-phone-top">
            <button
              type="button"
              className="ao-back"
              aria-label="Kembali ke sambutan"
              onClick={() => {
                say("");
                setStage("welcome");
              }}
            >
              <ServiceIcon name="back" size={24} />
            </button>
            <span className="ao-phone-top-right">
              <Link href="/tanya-jawab" className="ao-help" aria-label="Bantuan">
                <ServiceIcon name="help" size={24} />
              </Link>
              <span className="ao-lang">
                <ServiceIcon name="languages" size={18} /> Bahasa Indonesia
              </span>
            </span>
          </div>
          {!phoneSent ? (
            <>
              <h1 className="ao-phone-title">Masukkan nomor HP</h1>
              <p className="ao-phone-sub">
                Nomor HP kamu akan dipakai untuk proses verifikasi dan masuk ke akun Tinulung
              </p>
              <form onSubmit={submitPhone} noValidate>
                {!isLogin && (
                  <div className={`field${regErrors.nama ? " invalid" : ""}`}>
                    <label htmlFor="ao-nama">
                      Nama lengkap<span className="ao-required">*</span>
                    </label>
                    <input
                      id="ao-nama"
                      value={regName}
                      placeholder="Contoh: Budi Santoso"
                      autoComplete="name"
                      onChange={(e) => {
                        setRegName(e.target.value);
                        setRegErrors((er) => ({ ...er, nama: "" }));
                      }}
                      onBlur={() => setRegErrors((er) => ({ ...er, nama: errNama(regName) }))}
                    />
                    {regErrors.nama && (
                      <p className="field-error" role="alert">
                        {regErrors.nama}
                      </p>
                    )}
                  </div>
                )}
                <div className={`ao-field${phoneErr || (!isLogin && regErrors.hp) ? " invalid" : ""}`}>
                  <label htmlFor="ao-hp">
                    Nomor HP<span className="ao-required">*</span>
                  </label>
                  <div className="ao-phone-row">
                    <span className="ao-cc">
                      <FlagID /> +62
                    </span>
                    <input
                      id="ao-hp"
                      value={phoneValue}
                      placeholder="812xxxx"
                      inputMode="tel"
                      autoComplete="tel"
                      onChange={(e) => setPhoneValue(e.target.value)}
                      onBlur={() => setPhoneTouched(true)}
                    />
                  </div>
                  {(phoneErr || (!isLogin && regErrors.hp)) && (
                    <p className="field-error" role="alert">
                      {phoneErr || regErrors.hp}
                    </p>
                  )}
                </div>
                <p>
                  <Link href="/tanya-jawab" className="ao-trouble">
                    Ada kendala atau lupa nomor?
                  </Link>
                </p>
                <button className="btn ao-continue" type="submit" disabled={phoneBusy || !phoneValid}>
                  {phoneBusy ? "Mengirim…" : "Lanjut"}
                </button>
              </form>
              <div className="ao-or">
                <span>atau</span>
              </div>
              <button type="button" className="btn btn-ghost ao-google" onClick={googleFallback}>
                <GoogleG /> Lanjut dengan Google
              </button>
            </>
          ) : (
            <>
              <h1 className="ao-phone-title">Masukkan kode OTP</h1>
              <p className="ao-phone-sub">
                Kode 6 digit dikirim lewat WhatsApp ke {displayPhone(phoneValue)} — berlaku 5 menit.
              </p>
              <form onSubmit={submitCode} noValidate>
                <div className="ao-field">
                  <label htmlFor="ao-otp">Kode OTP</label>
                  <input
                    id="ao-otp"
                    value={codeValue}
                    onChange={(e) => setCodeValue(e.target.value)}
                    placeholder="••••••"
                    inputMode="numeric"
                    maxLength={6}
                    className="ao-otp-input"
                  />
                </div>
                <button
                  className="btn ao-continue"
                  type="submit"
                  disabled={phoneBusy || codeValue.replace(/\D/g, "").length !== 6}
                >
                  {phoneBusy ? "Memeriksa…" : "Verifikasi"}
                </button>
              </form>
              <p className="ao-code-links">
                <button type="button" className="link-btn" onClick={resendCode}>
                  Kirim ulang kode
                </button>
                {" · "}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    say("");
                    resendCode();
                  }}
                >
                  Ganti nomor HP
                </button>
              </p>
            </>
          )}
          {msg && (
            <p role="alert" className={msgError ? "auth-msg auth-msg-error" : "auth-msg auth-msg-info"}>
              {msg}
            </p>
          )}
          <img src="/tinulung-logo-lockup.png" alt="Tinulung by Bakulanku" className="ao-lockup" />
        </div>
      )}
      {stage === "form" && (
      <>
      <button type="button" className="ao-form-back" aria-label="Kembali ke sambutan" onClick={() => { say(""); setStage("welcome"); }}>
        <ServiceIcon name="back" size={22} />
      </button>
      <img src="/tinulung-logo-hd.png" alt="Tinulung" className="ao-form-logo" />
      <h1>{isLogin ? "Masuk ke akunmu" : "Buat akunmu"}</h1>
      <p className="lead">
        {isLogin
          ? "Masuk ke dashboard pelanggan Tinulung — pesan T-Bike, T-Car, T-Delivere, dan T-Food di Karesidenan Madiun."
          : "Daftar ke dashboard pelanggan Tinulung — satu akun untuk toko Bakulanku dan Tinulung, dengan nama Google dan dompet yang sama."}
      </p>
      <div className="card auth-card">
        <div ref={googleBtn} className="google-btn" />
        {!googleReady && !googleFailed && (
          <div className="google-skeleton" role="status">
            <span className="spin" aria-hidden="true" />
            Memuat tombol Google…
          </div>
        )}
        {googleFailed && (
          <button type="button" className="btn btn-ghost" style={{ width: "100%", marginBottom: "0.5rem" }} onClick={googleFallback}>
            Lanjutkan dengan Google
          </button>
        )}
        <p style={{ textAlign: "center", color: "#5b6b8c" }}>— atau pakai email —</p>
        <form onSubmit={submit} noValidate>
          {!isLogin && (
            <>
              <div className={`field${showFieldError("nama") ? " invalid" : ""}`}>
                <label htmlFor="auth-nama">Nama lengkap</label>
                <input
                  id="auth-nama" value={nama} placeholder="Contoh: Budi Santoso" autoComplete="name"
                  onChange={(e) => { setNama(e.target.value); clearFieldError("nama"); }}
                  onBlur={() => touchField("nama", errNama(nama))}
                />
                {showFieldError("nama") && <p className="field-error" role="alert">{errors.nama}</p>}
              </div>
              <div className={`field${showFieldError("hp") ? " invalid" : ""}`}>
                <label htmlFor="auth-hp">No. HP / WhatsApp</label>
                <input
                  id="auth-hp" value={hp} placeholder="0812xxxx" inputMode="tel" autoComplete="tel"
                  onChange={(e) => { setHp(e.target.value); clearFieldError("hp"); }}
                  onBlur={() => touchField("hp", errHp(hp))}
                />
                {showFieldError("hp") && <p className="field-error" role="alert">{errors.hp}</p>}
              </div>
            </>
          )}
          <div className={`field${showFieldError("email") ? " invalid" : ""}`}>
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email" type="email" value={email} placeholder="nama@email.com" inputMode="email" autoComplete="email"
              onChange={(e) => { setEmail(e.target.value); clearFieldError("email"); }}
              onBlur={() => touchField("email", errEmail(email))}
            />
            {showFieldError("email") && <p className="field-error" role="alert">{errors.email}</p>}
          </div>
          <div className={`field${showFieldError("password") ? " invalid" : ""}`}>
            <label htmlFor="auth-password">Kata sandi</label>
            <input
              id="auth-password" type="password" value={password}
              placeholder={isLogin ? "Kata sandi akunmu" : "Contoh: Tinulung123"}
              autoComplete={isLogin ? "current-password" : "new-password"}
              onChange={(e) => { setPassword(e.target.value); clearFieldError("password"); }}
              onBlur={() => touchField("password", isLogin ? errPasswordMasuk(password) : errPasswordDaftar(password))}
            />
            {showFieldError("password") && <p className="field-error" role="alert">{errors.password}</p>}
            {!isLogin && (
              <ul className="pw-hints" aria-label="Syarat kata sandi">
                <li className={pwCheck.len ? "ok" : ""}>{pwCheck.len ? "✓" : "•"} Minimal 8 karakter</li>
                <li className={pwCheck.mix ? "ok" : ""}>{pwCheck.mix ? "✓" : "•"} Ada huruf dan angka</li>
              </ul>
            )}
          </div>
          {isLogin && (
            <p style={{ textAlign: "right", margin: "0.25rem 0 0" }}>
              <button type="button" className="link-btn" onClick={openReset}>
                Lupa kata sandi?
              </button>
            </p>
          )}
          <label className="agree">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>Saya menyetujui Syarat &amp; Ketentuan dan Kebijakan Privasi Tinulung by Bakulanku.</span>
          </label>
          <button className="btn" type="submit" style={{ width: "100%" }} disabled={!emailFormValid}>
            {isLogin ? "Masuk" : "Daftar"}
          </button>
        </form>
        {isLogin && (
          <div style={{ marginTop: "1rem", borderTop: "1px solid #e5e9f2", paddingTop: "1rem" }}>
            {showReset ? (
              // Panel reset kata sandi (3 langkah). Terpisah dari masuk OTP:
              // reset mengganti kata sandi, masuk OTP tidak.
              <div>
                <p style={{ fontWeight: 700, marginTop: 0 }}>Reset kata sandi</p>
                {resetDone ? (
                  <>
                    <p>Kata sandi berhasil diubah. Semua perangkat lain keluar otomatis — masuk lagi dengan kata sandi baru.</p>
                    <button type="button" className="btn" style={{ width: "100%" }} onClick={closeReset}>
                      Masuk dengan kata sandi baru
                    </button>
                  </>
                ) : resetStep === 1 ? (
                  <form onSubmit={requestResetCode}>
                    <p style={{ fontSize: "0.9rem" }}>Masukkan email atau nomor HP akunmu. Kode reset dikirim lewat WhatsApp ke nomor HP yang terdaftar di akun itu.</p>
                    <div className="field"><label>Email atau nomor HP</label><input ref={resetIdRef} value={resetIdentifier} onChange={(e) => setResetIdentifier(e.target.value)} placeholder="email@contoh.id atau 0812xxxx" inputMode="email" /></div>
                    <button className="btn" type="submit" style={{ width: "100%" }} disabled={resetBusy}>{resetBusy ? "Mengirim…" : "Kirim kode reset"}</button>
                  </form>
                ) : resetStep === 2 ? (
                  <form onSubmit={verifyResetCode}>
                    <p style={{ fontSize: "0.9rem" }}>Kode reset 6 digit dikirim lewat WhatsApp — berlaku 5 menit. Bila akun itu tidak punya nomor HP terdaftar, kode tidak akan sampai; hubungi dukungan Tinulung.</p>
                    <div className="field"><label>Kode reset (6 digit)</label><input value={resetCode} onChange={(e) => setResetCode(e.target.value)} placeholder="••••••" inputMode="numeric" maxLength={6} /></div>
                    <button className="btn" type="submit" style={{ width: "100%" }} disabled={resetBusy}>{resetBusy ? "Memeriksa…" : "Verifikasi kode"}</button>
                    <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={() => { setResetStep(1); setResetCode(""); }}>Minta kode baru</button></p>
                  </form>
                ) : (
                  <form onSubmit={confirmReset}>
                    <p style={{ fontSize: "0.9rem" }}>Kata sandi baru berlaku 15 menit sejak kode diverifikasi.</p>
                    <div className="field"><label>Kata sandi baru</label><input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></div>
                    <div className="field"><label>Ulangi kata sandi baru</label><input type="password" value={newPasswordConfirm} onChange={(e) => setNewPasswordConfirm(e.target.value)} /></div>
                    <ul style={{ fontSize: "0.85rem", margin: "0 0 0.75rem", paddingLeft: "1.25rem", color: "#5b6b8c" }}>
                      <li>{resetStrength(newPassword).len ? "✓" : "•"} Minimal 8 karakter</li>
                      <li>{resetStrength(newPassword).mix ? "✓" : "•"} Ada huruf dan angka</li>
                      <li>{newPassword && newPassword === newPasswordConfirm ? "✓" : "•"} Kedua kolom sama</li>
                    </ul>
                    <button className="btn" type="submit" style={{ width: "100%" }} disabled={resetBusy}>{resetBusy ? "Mengubah…" : "Ubah kata sandi"}</button>
                  </form>
                )}
                {!resetDone && (
                  <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={closeReset}>Batal, kembali masuk</button></p>
                )}
              </div>
            ) : !showOtp ? (
              <button type="button" className="btn btn-ghost" style={{ width: "100%" }} onClick={openOtpLogin}>
                Masuk pakai nomor HP (OTP WhatsApp)
              </button>
            ) : !otpSent ? (
              <form onSubmit={requestOtpCode}>
                <p style={{ fontSize: "0.9rem" }}>Masuk dengan OTP tidak memerlukan kata sandi.</p>
                <div className="field"><label>No. HP / WhatsApp</label><input ref={otpPhoneRef} value={otpPhone} onChange={(e) => setOtpPhone(e.target.value)} placeholder="0812xxxx" inputMode="tel" /></div>
                <button className="btn" type="submit" style={{ width: "100%" }} disabled={otpBusy}>{otpBusy ? "Mengirim…" : "Kirim kode OTP"}</button>
              </form>
            ) : (
              <form onSubmit={verifyOtpCode}>
                <div className="field"><label>Kode OTP (6 digit, dikirim ke WhatsApp {otpPhone})</label><input value={otpCode} onChange={(e) => setOtpCode(e.target.value)} placeholder="••••••" inputMode="numeric" maxLength={6} /></div>
                <button className="btn" type="submit" style={{ width: "100%" }} disabled={otpBusy}>{otpBusy ? "Memeriksa…" : "Masuk dengan OTP"}</button>
                <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={() => { setOtpSent(false); setOtpCode(""); }}>Minta kode baru</button></p>
              </form>
            )}
          </div>
        )}
        {!isLogin && (
          <div style={{ marginTop: "1rem", borderTop: "1px solid #e5e9f2", paddingTop: "1rem" }}>
            {!showRegOtp ? (
              <button type="button" className="btn btn-ghost" style={{ width: "100%" }} onClick={openRegOtp}>
                Daftar pakai nomor HP (OTP WhatsApp)
              </button>
            ) : !regSent ? (
              <form onSubmit={requestRegOtp} noValidate>
                <p style={{ fontSize: "0.9rem" }}>Daftar dengan OTP tidak memerlukan kata sandi — akun dibuat dari nomor HP-mu.</p>
                <div className={`field${regErrors.nama ? " invalid" : ""}`}>
                  <label htmlFor="reg-nama">Nama lengkap</label>
                  <input
                    id="reg-nama" value={regName} placeholder="Contoh: Budi Santoso" autoComplete="name"
                    onChange={(e) => { setRegName(e.target.value); setRegErrors((er) => ({ ...er, nama: "" })); }}
                    onBlur={() => setRegErrors((er) => ({ ...er, nama: errNama(regName) }))}
                  />
                  {regErrors.nama && <p className="field-error" role="alert">{regErrors.nama}</p>}
                </div>
                <div className={`field${regErrors.hp ? " invalid" : ""}`}>
                  <label htmlFor="reg-hp">No. HP / WhatsApp</label>
                  <input
                    id="reg-hp" value={regPhone} placeholder="0812xxxx" inputMode="tel" autoComplete="tel"
                    onChange={(e) => { setRegPhone(e.target.value); setRegErrors((er) => ({ ...er, hp: "" })); }}
                    onBlur={() => setRegErrors((er) => ({ ...er, hp: errHp(regPhone) }))}
                  />
                  {regErrors.hp && <p className="field-error" role="alert">{regErrors.hp}</p>}
                </div>
                <button className="btn" type="submit" style={{ width: "100%" }} disabled={regBusy}>{regBusy ? "Mengirim…" : "Kirim kode OTP"}</button>
                <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={closeRegOtp}>Batal, daftar pakai email</button></p>
              </form>
            ) : (
              <form onSubmit={verifyRegOtp}>
                <div className="field"><label>Kode OTP (6 digit, dikirim ke WhatsApp {regPhone})</label><input value={regCode} onChange={(e) => setRegCode(e.target.value)} placeholder="••••••" inputMode="numeric" maxLength={6} /></div>
                <button className="btn" type="submit" style={{ width: "100%" }} disabled={regBusy}>{regBusy ? "Memeriksa…" : "Buat akun dengan OTP"}</button>
                <p style={{ fontSize: "0.85rem" }}><button type="button" className="btn btn-ghost" onClick={() => { setRegSent(false); setRegCode(""); }}>Minta kode baru</button></p>
              </form>
            )}
          </div>
        )}
        {msg && <p role="alert" className={msgError ? "auth-msg auth-msg-error" : "auth-msg auth-msg-info"}>{msg}</p>}
        <p>
          {isLogin ? (
            <>Belum punya akun? <Link href={`${authBase}/daftar?form=1`}>Daftar di sini</Link></>
          ) : (
            <>Sudah punya akun? <Link href={`${authBase}/masuk?form=1`}>Masuk di sini</Link></>
          )}
        </p>
      </div>
      </>
      )}
      {showAccountSheet && lastAccount?.hp && (
        <div className="qo-overlay" onClick={() => setShowAccountSheet(false)}>
          <div
            className="qo-dialog ao-sheet"
            role="dialog"
            aria-label="Pilih akun untuk lanjut"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="qo-dialog-x"
              aria-label="Tutup"
              onClick={() => setShowAccountSheet(false)}
            >
              ✕
            </button>
            <h2 className="qo-sheet-title ao-sheet-title">Pilih akun untuk lanjut</h2>
            <div className="qo-rider-rows">
              <button type="button" className="qo-rider-row" onClick={() => openPhone(lastAccount.hp)}>
                <span className="qo-avatar" aria-hidden="true">
                  {initials(lastAccount.name)}
                </span>
                <span className="ao-sheet-row-text">
                  <span className="ao-sheet-row-name">Lanjut sebagai {lastAccount.name}</span>
                  <span className="ao-sheet-row-sub">{displayPhone(lastAccount.hp)}</span>
                </span>
                <ServiceIcon name="chevron" size={20} />
              </button>
              <button
                type="button"
                className="qo-rider-row"
                onClick={() => {
                  setShowAccountSheet(false);
                  googleFallback();
                }}
              >
                <span className="qo-avatar" aria-hidden="true">
                  <GoogleG size={22} />
                </span>
                <span className="ao-sheet-row-text">
                  <span className="ao-sheet-row-name">Lanjut dengan Google</span>
                  <span className="ao-sheet-row-sub">Pilih akun Google di perangkatmu</span>
                </span>
                <ServiceIcon name="chevron" size={20} />
              </button>
            </div>
            <div className="ao-sheet-foot">
              <button type="button" className="btn btn-ghost" onClick={() => openPhone("")}>
                Pakai nomor HP aja
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
