// A drawing board: the reader draws a closed shape, R meshes it.
//
// The figure only draws and handles interaction; the mesh comes from R.
// Drawing and mesh helpers are in lib/js/kit/mesh.js.
//
//   inputs   x, y        the corners of the shape [m] (vectors)
//   outputs  nodes       mesh nodes, an n x 2 matrix
//            triangles   an m x 3 matrix of node numbers (from 1)
//
// The board is 10 m x 6 m. The drawn line is closed and reduced to at most
// 30 corners on a 0.1 m grid (closedShape), then sent to R as x and y.
// To show the same mesh again elsewhere without the shape, use mesh-view.
import { frame, matrixRows, drawMesh, drawOutline, drawBoard, drawingBoard } from "../kit/index.js";

export const inputs = ["x", "y"];
export const outputs = ["nodes", "triangles"];
export const colors = { x: "pen1", y: "pen1" };

export const board = frame({ width: 10, height: 6, scale: 60 });

export function draw(svg, state, opts = {}) {
  svg.classed("hn-figure", true).attr("viewBox", board.viewBox());
  drawBoard(svg, board);
  drawMesh(svg, board, { nodes: matrixRows(state.nodes, 2), triangles: matrixRows(state.triangles, 3) });
  const xs = [state.x].flat(), ys = [state.y].flat();
  drawOutline(svg, board, xs.map((x, i) => [x, ys[i]]));
}

export function interact(svg, state, onChange, opts = {}) {
  drawingBoard(svg, board, (corners) => {
    state = { ...state, x: corners.map((p) => p[0]), y: corners.map((p) => p[1]) };
    onChange(state);
  });
  return { set(newState) { state = newState; } };
}
