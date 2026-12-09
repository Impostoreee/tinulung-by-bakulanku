import { REGIONS } from "../lib/fares";
export const metadata = { title: "Wilayah Layanan — Tinulung" };
export default function Wilayah() {
  return (
    <>
      <h1>Wilayah Layanan</h1>
      <p className="lead">Karesidenan Madiun. Penjemputan dan pengantaran di enam daerah berikut, termasuk perjalanan antardaerah di dalamnya — misalnya Ponorogo ke Madiun atau Magetan ke Ngawi.</p>
      <div className="grid grid-3">
        {REGIONS.map((r) => (
          <div className="card" key={r.name}>
            <span className="badge">{r.code}</span>
            <h3 style={{ marginTop: "0.5rem" }}>{r.name}</h3>
            <p>{r.desc}</p>
          </div>
        ))}
      </div>
    </>
  );
}
