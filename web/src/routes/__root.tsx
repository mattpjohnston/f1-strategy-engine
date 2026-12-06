import type { JSX } from "@solidjs/web";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/solid-router";
import { Loading } from "solid-js";
import globalCssUrl from "../styles/global.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "F1 Pit-Wall Strategy Replay Inspector" },
    ],
    links: [
      { rel: "stylesheet", href: globalCssUrl },
      ...(import.meta.env.DEV ? [{ rel: "stylesheet", href: "/virtual:stylex.css" }] : []),
    ],
  }),
  component: () => (
    <RootDocument>
      <Outlet />
    </RootDocument>
  ),
});

function RootDocument(props: { children: JSX.Element }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <Loading fallback={<div>Loading pit-wall telemetry...</div>}>{props.children}</Loading>
        <Scripts />
      </body>
    </html>
  );
}
