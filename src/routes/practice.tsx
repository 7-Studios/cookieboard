import { createFileRoute } from "@tanstack/react-router";
import MistakesPage from "@/components/home/MistakesPage";

export const Route = createFileRoute("/practice")({
  component: MistakesPage,
});
