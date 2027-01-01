import { parseGameJson } from "./model.js";
import { createSimulatorView } from "./simulator-view.js";
import "./style.css";

const container = document.querySelector("#simulator");
try {
  const game = parseGameJson(document.querySelector("#simulator-game").textContent);
  document.title = game.name;
  const view = createSimulatorView(container, () => game);
  container.querySelector(".sim-heading h2").textContent = game.name;
  view.enter();
} catch (error) {
  container.textContent = "Cannot start the simulator: " + error.message;
}
