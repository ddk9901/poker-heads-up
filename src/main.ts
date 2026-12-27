import "./style.css";
import { mount } from "./ui";

const root = document.querySelector("#app");
if (!root) throw new Error("missing #app");
mount(root);
