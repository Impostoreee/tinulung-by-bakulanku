import Image from "next/image";

// Logo header Tinulung: wordmark HD (PNG transparan 1722x649) dengan
// titik biru #1B9BFF yang sudah digambar ke dalam aset, tepat setelah
// huruf "g" — jadi titik biru khas "Tinulung." tetap ada.
// variant "light" (default): gambar langsung, untuk header terang.
// variant "dark": gambar dibungkus chip putih supaya wordmark navy
// tetap terbaca di atas latar gelap sidebar/drawer (#0c1b3f),
// tanpa mengubah wordmark-nya.
export default function BrandLogo({ variant = "light", priority = false }) {
  const img = (
    <Image
      src="/tinulung-wordmark.png"
      alt="Tinulung by Bakulanku"
      width={1722}
      height={649}
      className="brand-img"
      priority={priority}
    />
  );
  if (variant === "dark") {
    return <span className="brand-chip">{img}</span>;
  }
  return img;
}
