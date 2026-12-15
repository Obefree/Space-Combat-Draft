import { FleetLab } from "./FleetLab";
import "./fleet-lab.css";

export const metadata = {
  title: "Fleet Lab · Space Combat Draft",
  description: "27 кораблей и три фракции. Экспериментальный космический бой против тактического ИИ.",
};

export default async function FleetLabPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  return <FleetLab initialTab={view === "gallery" ? "gallery" : "battle"} />;
}
