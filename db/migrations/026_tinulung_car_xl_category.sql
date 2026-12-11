-- 026_tinulung_car_xl_category.sql
-- Kelas mobil XL (11 Des 2026, Andrea): kolom vehicle_category dipakai
-- ulang untuk MOBIL — 'standard' = Mobil Biasa, 'xl' = Mobil XL (kabin
-- lebih lega, maks. 6 penumpang). Pola sama seperti 'comfort' untuk
-- MOTOR (migrasi 011): dispatch T-Car Mobil XL hanya ke driver MOBIL +
-- 'xl'; Mobil Hemat ke semua driver MOBIL (Biasa + XL).
-- Pemicu XL di sisi pelanggan SUDAH ADA: varian "Mobil XL" (service_key
-- 'xl', tarif 1,2x Mobil Hemat) dipilih pelanggan di langkah pesan
-- T-Car (QuickOrder TILE_GROUPS hemat: ["hemat", "xl"]) — tidak ada
-- tarif/varian baru yang dibuat di sini.
-- 0 driver saat migrasi dibuat, jadi tidak ada baris yang perlu diubah;
-- driver MOBIL yang sudah ada tetap 'standard' (= Mobil Biasa).
ALTER TABLE tinulung_drivers
  DROP CONSTRAINT IF EXISTS tinulung_drivers_vehicle_category_check;
ALTER TABLE tinulung_drivers
  ADD CONSTRAINT tinulung_drivers_vehicle_category_check
  CHECK (vehicle_category IN ('standard', 'comfort', 'xl'));
