import ReactDOM from "react-dom/client";
import { createHashHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import "@fontsource/geist/latin.css";
import { viewedThreadIdForPathname } from "@/lib/sidebar-thread-indicators";
import { useRoderStore } from "@/stores/roder-store";
import { routeTree } from "./routeTree.gen";
import "./style.css";

const router = createRouter({
  routeTree,
  history: createHashHistory(),
});

useRoderStore.getState().setViewingThreadId(viewedThreadIdForPathname(router.state.location.pathname));
router.subscribe("onResolved", ({ toLocation }) => {
  useRoderStore.getState().setViewingThreadId(viewedThreadIdForPathname(toLocation.pathname));
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

ReactDOM.createRoot(document.getElementById("app")!).render(<RouterProvider router={router} />);
