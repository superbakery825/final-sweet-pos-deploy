/**
 * Application DOM Mount Entry Point
 * ==================================
 * Mounts the top-level React root element with index stylesheet into #root.
 */

import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { installCsrfFetchInterceptor } from "./lib/csrf-fetch";

// Install global transparent CSRF protection interceptor
installCsrfFetchInterceptor();

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Failed to locate root DOM element with id 'root'.");
}

createRoot(rootElement).render(<App />);
