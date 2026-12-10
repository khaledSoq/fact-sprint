import { createFileRoute } from "@tanstack/react-router";
import { SprintApp } from "@/components/sprint-app";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <SprintApp />;
}
