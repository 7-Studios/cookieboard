import { createFileRoute } from "@tanstack/react-router";
import WarmupPage from "@/components/home/warmup/WarmupPage";

export const Route = createFileRoute("/warmup")({
  component: WarmupPage,
});
