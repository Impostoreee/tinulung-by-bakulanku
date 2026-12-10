import HelpCenter from "../components/HelpCenter";
import { getServerLang } from "../lib/i18n/server";
import { t } from "../lib/i18n/index";

export async function generateMetadata() {
  const lang = await getServerLang();
  return { title: t(lang, "help.meta.help") };
}

export default function HelpPage() {
  return <HelpCenter />;
}
