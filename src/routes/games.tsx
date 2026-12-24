import { createFileRoute } from "@tanstack/react-router";
import GamesPage from "@/components/home/GamesPage";

export const Route = createFileRoute("/games")({
  component: GamesPage,
});
