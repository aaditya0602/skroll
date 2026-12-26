import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { film } from "./Film.tsx";
import "./player.css";

const root = createRoot(document.getElementById("root")!);
const reelId = /^#film=([\w-]+)$/.exec(location.hash)?.[1];
if (reelId) void film(root, reelId); else root.render(<App />);
