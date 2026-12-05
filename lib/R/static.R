# Static (PDF) evaluation of live scopes, in native R. Called by
# filters/live.lua for formats other than HTML; needs tex.R and plot.R.
#
# codes: the code of a scope and of all scopes around it, outermost first.
#   Each runs in its own environment, whose parent is the previous one's,
#   exactly like in the browser (lib/R/live.R).
# outputs: R expressions the figure needs (numbers).
# templates: equations with {{expr}} slots, filled by tex_fill().
# plot: c(width, height) [inches] for a plot scope: its own code (the last
#   one) runs with the SVG device open (lib/R/plot.R), as in the browser.
hn_static <- function(codes, outputs = character(0), templates = character(0), plot = NULL) {
  env <- globalenv()
  drawn <- NULL
  for (i in seq_along(codes)) {
    env <- new.env(parent = env)
    if (!is.null(plot) && i == length(codes)) drawn <- .hn_plot(codes[i], env, plot[1], plot[2])
    else eval(parse(text = codes[i], keep.source = FALSE), env)
  }
  list(
    outputs = lapply(outputs, function(o) as.numeric(eval(parse(text = o, keep.source = FALSE), env))),
    tex = vapply(templates, tex_fill, "", env = env, USE.NAMES = FALSE),
    plot = drawn
  )
}
