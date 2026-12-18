import Image from "next/image";

// Logo header Tinulung — rebuild monokrom (Andrea 18 Des 2026):
// wordmark hitam hasil recolor file asli (bentuk infinity+bintang
// dan proporsi persis, tanpa titik biru). variant "dark" memakai
// wordmark putih untuk latar gelap (sidebar/drawer monokrom).
export default function BrandLogo({ variant = "light", priority = false }) {
  const dark = variant === "dark";
  return (
    <Image
      src={dark ? "/tinulung-wordmark-mono-white.png" : "/tinulung-wordmark-mono.png"}
      alt="Tinulung by Bakulanku"
      width={840}
      height={300}
      sizes="120px"
      className="brand-img"
      priority={priority}
    />
  );
}
