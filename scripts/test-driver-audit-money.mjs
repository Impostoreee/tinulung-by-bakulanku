// Audit kritis uang 1/9/13/14/15 — murni + pemeriksaan sumber.
import assert from "node:assert";
import { readFileSync } from "node:fs";
const bal = await import("../app/lib/tinulung-driver-balance.js");
// 1 voucher Tunai: bersih = bagian tarif penuh
const due = bal.commissionDueForOrder({total_fare:13250,fare_snapshot:{total:16250,app_fee:2000}},{commissionPct:5,appFee:2000});
assert.equal(due.driverShare,15438); assert.equal(due.amount,-2188);
assert.equal(13250-due.amount,15438);
// 13 snapshot menang atas persen baru
const snap = bal.commissionDueForOrder({total_fare:13250,fare_snapshot:{total:16250,money:{commission_percent:5,driver_share:15438,commission_due:-2188}}},{commissionPct:50,appFee:2000});
assert.equal(snap.amount,-2188);
// 14 reserve trip mengurangi tarik
assert.equal(bal.validatePayoutRequest({amount:25000,wallet:30000,payoutReserve:10000,hasActiveRequest:false}).code,"INSUFFICIENT");
const read=(p)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
assert.match(read("app/lib/tinulung-fare.js"),/if \(client && typeof client\.query/); // 9 strict tx
assert.match(read("app/lib/tinulung-helpers.js"),/driverActiveTripReserve/); // 14
assert.match(read("app/api/tinulung/admin/driver-balances/route.js"),/IDEMPOTENCY_KEY_REQUIRED/); // 15
assert.match(read("app/admin/driver-balances/page.jsx"),/idempotency_key: adjustKeyRef\.current/);
assert.match(read("app/api/tinulung/orders/route.js"),/snapshot\.money =/); // 13
console.log("OK audit-money");
