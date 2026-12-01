// A mesh computed in R, shown on its own (no shape, no drawing), e.g. again
// next to sliders that change it. Same board as the mesh figure.
//
//   outputs  nodes       mesh nodes, an n x 2 matrix
//            triangles   an m x 3 matrix of node numbers (from 1)
import { matrixRows, drawMesh } from "../kit/index.js";
import { board } from "./mesh.js";

export const inputs = [];
export const outputs = ["nodes", "triangles"];

export function draw(svg, state, opts = {}) {
  svg.classed("hn-figure", true).attr("viewBox", board.viewBox());
  drawMesh(svg, board, { nodes: matrixRows(state.nodes, 2), triangles: matrixRows(state.triangles, 3) });
}

export function interact() {
  return { set() {} };
}
