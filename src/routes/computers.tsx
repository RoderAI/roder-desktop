import { createFileRoute } from "@tanstack/react-router";
import { ComputersPage } from "@/components/computers-page";

export const Route = createFileRoute("/computers")({ component: ComputersPage });
