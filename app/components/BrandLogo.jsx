import Image from "next/image";

// Logo header Tinulung: wordmark (PNG transparan 420x158, ukuran tampil ±110px) dengan
// titik biru #1B9BFF yang sudah digambar ke dalam aset, tepat setelah
// huruf "g" — jadi titik biru khas "Tinulung." tetap ada.
// variant "light" (default): wordmark navy, gambar langsung, untuk
// header terang.
// variant "dark": wordmark PUTIH transparan (tinulung-wordmark-white.png,
// dibuat dari aset yang sama sehingga titik birunya tetap #1B9BFF),
// langsung menempel di latar gelap sidebar/drawer (#0c1b3f) tanpa
// chip/kotak putih.
export default function BrandLogo({ variant = "light", priority = false }) {
  const dark = variant === "dark";
  return (
    <Image
      src={dark ? "/tinulung-wordmark-white.png" : "/tinulung-wordmark.png"}
      alt="Tinulung by Bakulanku"
      width={420}
      height={158}
      sizes="120px"
      className="brand-img"
      priority={priority}
    />
  );
}
