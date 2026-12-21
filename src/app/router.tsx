import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { AskPage } from "../features/ask/AskPage";
import { MemoryPage } from "../features/memory/MemoryPage";
import { TimelinePage } from "../features/timeline/TimelinePage";
import { ToolsPage } from "../features/tools/ToolsPage";
import { AppShell } from "../shared/layout/AppShell";

export function AppRouter() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<AskPage />} />
          <Route path="memory" element={<MemoryPage />} />
          <Route path="timeline" element={<TimelinePage />} />
          <Route path="tools" element={<ToolsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
