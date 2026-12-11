import "@/lib/sentry/sentry.client.config";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { EdukambaErrorBoundary } from "@/components/EdukambaErrorBoundary";
import { initNativeShell } from "@/lib/nativeShell";
import "./index.css";
import "@/i18n/config";

void initNativeShell();

createRoot(document.getElementById("root")!).render(
  <EdukambaErrorBoundary>
    <App />
  </EdukambaErrorBoundary>,
);
