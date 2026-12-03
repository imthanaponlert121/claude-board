import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { App } from "./App";
import "./index.css";

// class-based dark mode: follows the system until the user picks one; the choice is kept in localStorage.
createRoot(document.getElementById("root")!).render(
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="claude-board-theme" disableTransitionOnChange>
    <App />
  </ThemeProvider>,
);
