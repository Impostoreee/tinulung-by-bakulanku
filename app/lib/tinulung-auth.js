// Auth ringan API Tinulung.
//
// KONTEKS: login pelanggan/driver di dashboard Tinulung hari ini masih
// localStorage (client-side) — belum ada sesi backend. Header di bawah ini
// hanya membawa identitas yang diklaim klien, jadi ini BUKAN bukti login.
// TODO SEBELUM GO-LIVE: ganti dengan sesi backend (JWT HttpOnly / sesi DB
// + OTP WhatsApp untuk login HP). Sampai saat itu, keamanan mengandalkan
// anti-IDOR di tiap route: customer_id/driver_id di query/body WAJIB sama
// dengan id di header, dan order hanya bisa dibuka pemilik/driver-nya.
//
// - Pelanggan: header `x-tinulung-user: {"id","name","phone"}`
// - Driver:    header `x-tinulung-driver: {"id","name"}`
// - Admin:     header `x-admin-pin` harus sama dengan env TINULUNG_ADMIN_PIN.
//              Bila env belum diset, semua endpoint admin menjawab 503
//              "admin belum dikonfigurasi" (bukan 401) — supaya jelas bahwa
//              ini soal konfigurasi, bukan PIN salah.
import { fail } from "./tinulung-helpers.js";

function parseIdentityHeader(request, headerName) {
  const raw = request.headers.get(headerName);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.id !== "string" || !parsed.id.trim()) return null;
    return { id: parsed.id.trim(), name: parsed.name ?? null, phone: parsed.phone ?? null };
  } catch {
    return null;
  }
}

export function getCustomer(request) {
  return parseIdentityHeader(request, "x-tinulung-user");
}

export function getDriver(request) {
  return parseIdentityHeader(request, "x-tinulung-driver");
}

export function isAdmin(request) {
  const pin = process.env.TINULUNG_ADMIN_PIN;
  return Boolean(pin && request.headers.get("x-admin-pin") === pin);
}

export function requireCustomer(request) {
  const customer = getCustomer(request);
  if (!customer) {
    return { error: fail("Butuh header x-tinulung-user (sesi pelanggan).", 401, "UNAUTHORIZED") };
  }
  return { customer };
}

export function requireDriver(request) {
  const driver = getDriver(request);
  if (!driver) {
    return { error: fail("Butuh header x-tinulung-driver (sesi driver).", 401, "UNAUTHORIZED") };
  }
  return { driver };
}

// Salah satu dari pelanggan ATAU driver (untuk chat, SOS, rating).
export function requireCustomerOrDriver(request) {
  const customer = getCustomer(request);
  if (customer) return { customer, role: "CUSTOMER" };
  const driver = getDriver(request);
  if (driver) return { driver, role: "DRIVER" };
  return { error: fail("Butuh header x-tinulung-user atau x-tinulung-driver.", 401, "UNAUTHORIZED") };
}

export function requireAdmin(request) {
  const pin = process.env.TINULUNG_ADMIN_PIN;
  if (!pin) {
    return {
      error: fail(
        "Admin belum dikonfigurasi (env TINULUNG_ADMIN_PIN belum diset).",
        503,
        "ADMIN_NOT_CONFIGURED",
      ),
    };
  }
  if (request.headers.get("x-admin-pin") !== pin) {
    return { error: fail("PIN admin salah.", 403, "FORBIDDEN") };
  }
  return { admin: true };
}
