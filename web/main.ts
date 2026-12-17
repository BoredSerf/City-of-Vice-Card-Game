import "../src/ui/styles.css";
import "../src/ui/map.css";
import { mount } from "../src/ui/app.ts";

const root = document.getElementById("vice-smart");
if (root) mount(root);
