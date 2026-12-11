// Penarikan saldo pelanggan (Andrea 11 Des 2026, item 14 inspeksi
// website) — meniru pola penarikan saldo driver yang sudah live
// (app/api/tinulung/drivers/me/payouts + migrasi 027).
// Parameter: min Rp25.000 (sama seperti driver), TANPA biaya
// penarikan, hanya satu permintaan PENDING per pelanggan, saldo
// dipotong hanya saat admin menandai dibayar setelah transfer
// manual, admin bisa menolak (alasan wajib).
// Tabel: tinulung_customer_payouts (migrasi 033, BELUM diterapkan
// ke VPS saat file ini ditulis).
import { maskPhone } from "./tinulung-helpers.js";

export const CUSTOMER_PAYOUT_MIN = 25000;

// Serialisasi untuk pelanggan itu sendiri (nomor rekening penuh
// hanya boleh tampil ke pemiliknya dan admin).
export function serializeCustomerPayout(row) {
  if (!row) return null;
  return {
    id: row.id,
    customer_id: row.customer_id,
    amount: Number(row.amount) || 0,
    bank_name: row.bank_name ?? null,
    account_number: row.account_number ?? null,
    account_holder: row.account_holder ?? null,
    status: row.status ?? null,
    admin_note: row.admin_note ?? null,
    created_at: row.created_at ?? null,
    processed_at: row.processed_at ?? null,
  };
}

// Serialisasi untuk admin: + nama/HP tersensor/email pelanggan
// (JOIN tinulung_users). Nomor rekening penuh memang dibutuhkan
// admin untuk transfer manual.
export function serializeCustomerPayoutAdmin(row) {
  if (!row) return null;
  return {
    ...serializeCustomerPayout(row),
    customer_name: row.customer_name ?? null,
    customer_phone: maskPhone(row.customer_phone),
    customer_email: row.customer_email ?? null,
  };
}

export const CUSTOMER_PAYOUT_ADMIN_COLUMNS = `p.*, u.name AS customer_name,
  u.phone AS customer_phone, u.email AS customer_email
  FROM tinulung_customer_payouts p
  JOIN tinulung_users u ON u.id = p.customer_id`;
