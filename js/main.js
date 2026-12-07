import "./demo_api.js?v=demo1";
import { Part0 } from "./part0.js?v=demo1";

Part0.init().catch((e) => { console.error(e); alert("Error: " + e.message); });
