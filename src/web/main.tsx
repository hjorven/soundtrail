/**
 * Entry of the browser build (GitHub Pages). The shim goes first so the
 * Spicetify global exists before any module reads it.
 */
import "./shim";
import "./web.css";
import { createRoot } from "react-dom/client";
import { render } from "../app/index";

const el = document.getElementById("app");
if (el) createRoot(el).render(render());
