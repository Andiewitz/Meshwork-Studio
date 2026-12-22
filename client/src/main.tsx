import { createRoot } from "react-dom/client";
import App from "./App";
import "./lib/sketch/sketch.css";
import "./lib/sketch/sketch-chrome.css";
import "./index.css";
import "./app-chrome-theme.css";

createRoot(document.getElementById("root")!).render(<App />);
