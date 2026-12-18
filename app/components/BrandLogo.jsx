import Image from "next/image";

// Logo customer Tinulung — rebuild monokrom (Andrea 18 Des 2026
// 16:51 WIB): HANYA mark infinity+bintang gradasi abu file asli,
// wordmark "Tinulung. by Bakulanku" dihapus. variant "dark"
// memakai varian abu muda→putih untuk latar gelap.
export default function BrandLogo({ variant = "light", priority = false }) {
  const dark = variant === "dark";
  return (
    <Image
      src={dark ? "/tinulung-logo-mono-dark.png" : "/tinulung-logo-mono.png"}
      alt="Tinulung"
      width={512}
      height={404}
      sizes="64px"
      className="brand-img"
      priority={priority}
    />
  );
}
