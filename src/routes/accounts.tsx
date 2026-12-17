import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import AccountsPage from "@/components/home/AccountsPage";

const searchSchema = z.object({
  view: z.string().optional(),
});

export const Route = createFileRoute("/accounts")({
  component: AccountsPage,
  validateSearch: searchSchema,
});
