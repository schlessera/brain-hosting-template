import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  ActivityPage, AppShell, ChatPage, ConnectionGate, GraphPage,
  anyStreaming, configureBrainUi, hasPendingShare, useChatStore,
  useHashRoutes, useServiceWorkerUpdates, useShareStore, useUIStore, useVoiceStore,
} from "@schlessera/brain-ui-react";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import "./styles.css";

declare const __APP_NAME__: string;
configureBrainUi({ appName: __APP_NAME__, pdfWorkerUrl });

function Host() {
  useHashRoutes();
  const view = useUIStore(state => state.activeView);
  const streaming = useChatStore(anyStreaming);
  const sharing = useShareStore(hasPendingShare);
  const recording = useVoiceStore(state =>
    state.mode !== "idle" || state.connecting || state.draining || !!state.reviewText.trim()
  );
  useServiceWorkerUpdates({ enabled: true, isBusy: streaming || sharing || recording });

  return (
    <ConnectionGate>
      <AppShell>
        <div className={view === "chat" ? "contents" : "hidden"}><ChatPage /></div>
        {view === "graph" && <GraphPage />}
        {view === "activity" && <ActivityPage />}
      </AppShell>
    </ConnectionGate>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><Host /></StrictMode>);
