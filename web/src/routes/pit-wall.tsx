import { createFileRoute } from "@tanstack/solid-router";
import { PitWallCommand } from "../components/PitWallCommand";

export const Route = createFileRoute("/pit-wall")({
  component: PitWallCommand,
});
