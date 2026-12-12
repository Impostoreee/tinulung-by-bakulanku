import assert from "node:assert";
import fs from "node:fs";
import { claimChunkReload, isChunkLoadError } from "../app/lib/tinulung-chunk-recovery.js";

const dash = fs.readFileSync("app/driver/dashboard/page.jsx", "utf8");
const err = fs.readFileSync("app/driver/error.jsx", "utf8");

// Akar crash 12 Des 18:27 WIB: focusNonce dipakai useMemo focusPoint
// sebelum deklarasi useState-nya (TDZ ReferenceError, log Vercel
// "Cannot access 'cm' before initialization" di SSR dashboard).
const decl = dash.indexOf("const [focusNonce, setFocusNonce] = useState(0)");
const use = dash.indexOf("const focusPoint = useMemo(");
assert.ok(decl > -1 && use > -1 && decl < use, "focusNonce harus dideklarasikan sebelum useMemo focusPoint");

// Pemindaian TDZ umum dashboard: identifier di dependency array
// useMemo/useCallback/useEffect tidak boleh dideklarasikan (const/let)
// sesudah pemakaiannya — kelas crash yang sama.
// Hanya wilayah komponen DriverDashboard (komponen lain di file yang
// sama punya prop/lokal bernama sama, mis. earnings di EarningsPanel)
// dan deklarasi level komponen (indentasi 2 spasi).
const dashStart = dash.indexOf("export default function DriverDashboard");
assert.ok(dashStart > -1);
const body = dash.slice(dashStart);
const decls = new Map();
for (const m of body.matchAll(/^ {2}(?:const|let)\s+(?:\[\s*)?([A-Za-z_$][\w$]*)/gm)) {
  if (!decls.has(m[1])) decls.set(m[1], m.index);
}
const violations = [];
for (const m of body.matchAll(/use(?:Memo|Callback|Effect)\([\s\S]*?,\s*\[([^\]]*)\]\s*\)/g)) {
  for (const id of m[1].matchAll(/[A-Za-z_$][\w$]*/g)) {
    const d = decls.get(id[0]);
    if (d !== undefined && d > m.index) violations.push(`${id[0]} dipakai @${m.index} dideklarasikan @${d}`);
  }
}
assert.deepEqual(violations, [], `TDZ dependency array: ${violations.join("; ")}`);

// ChunkLoadError: dikenali, muat ulang sekali, guard anti-loop.
assert.equal(isChunkLoadError({ name: "ChunkLoadError", message: "Loading chunk 123 failed" }), true);
assert.equal(isChunkLoadError(new Error("Failed to fetch dynamically imported module")), true);
assert.equal(isChunkLoadError(new Error("Cannot access 'cm' before initialization")), false);
assert.equal(isChunkLoadError(null), false);
const store = new Map();
const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
assert.equal(claimChunkReload(storage, 1_000_000), true);
assert.equal(claimChunkReload(storage, 1_030_000), false, "dalam 60 detik tidak loop");
assert.equal(claimChunkReload(storage, 1_061_000), true, "sesudah jendela boleh lagi");
assert.match(err, /isChunkLoadError\(error\) && claimChunkReload\(window\.sessionStorage\)/);
assert.match(err, /window\.location\.reload\(\)/);

console.log("test-driver-crash-fix: SEMUA LULUS");
