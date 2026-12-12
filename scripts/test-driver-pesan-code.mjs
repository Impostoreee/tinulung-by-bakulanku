// Uji logika Pesan driver + kode TL-xxxx (12 Des 2026).
import assert from "node:assert";
import { DRIVER_CHATS_SQL, serializeDriverChatRow } from "../app/lib/tinulung-driver-chats.js";
import { formatDriverCode, normalizeDriverCodeInput, isDriverCode } from "../app/lib/tinulung-driver-code.js";

// Cast parameter: driver_id uuid + receiver_id text, parameter sama.
assert.match(DRIVER_CHATS_SQL, /o\.driver_id = \$1::uuid/);
assert.match(DRIVER_CHATS_SQL, /receiver_id = \$1::text/);
assert.doesNotMatch(DRIVER_CHATS_SQL, /o\.driver_id = \$1\s/);

// Serialisasi baris + retensi.
const row = serializeDriverChatRow({ order_id: "o1", status: "ASSIGNED", last_message: "halo", unread_count: 2 });
assert.equal(row.order_id, "o1"); assert.equal(row.unread_count, 2);
assert.equal(row.chat_delete_at, null);
const done = serializeDriverChatRow({ order_id: "o2", status: "COMPLETED", completed_at: "2026-12-12T00:00:00Z" }, new Date("2026-12-12T01:00:00Z"));
assert.equal(done.chat_delete_at, "2026-12-13T00:00:00.000Z");

// Kode TL-xxxx urut.
assert.equal(formatDriverCode(1), "TL-0001");
assert.equal(formatDriverCode(42), "TL-0042");
assert.equal(formatDriverCode(10000), "TL-10000");
assert.equal(formatDriverCode(0), null);
assert.equal(normalizeDriverCodeInput("tl-1"), "TL-0001");
assert.equal(normalizeDriverCodeInput("TL0001"), "TL-0001");
assert.equal(normalizeDriverCodeInput("0001"), "TL-0001");
assert.equal(normalizeDriverCodeInput("Fajar"), null);
assert.ok(isDriverCode("TL-0001")); assert.ok(!isDriverCode("ec4a20fd"));
console.log("test-driver-pesan-code: SEMUA LULUS");
