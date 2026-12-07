# Book helpers: showing matrices. Loaded on every page (lib/R/helpers.R);
# "Full code" includes the functions its code calls.

# Where a matrix has nonzero entries, drawn as an equation: name = [ squares ].
# Each nonzero entry is a square of `size` (0.7: 70%) of its cell.
show.sparse <- function(M, name = deparse(substitute(M)), size = 0.7, col = 1, ...) {
  n <- nrow(M); m <- ncol(M)
  ij <- which(as.matrix(M) != 0, arr.ind = TRUE)
  op <- par(mar = c(0.5, 0.5, 0.5, 0.5)); on.exit(par(op))
  gap <- 0.3 + 0.02 * max(n, m)    # between the entries and the brackets
  tick <- 0.25 + 0.03 * max(n, m)  # the brackets' horizontal ends
  label <- paste(name, "=")
  # room for the label: its width in inches, turned into matrix units
  # (asp = 1: the scale is set by the tighter of the two directions)
  yr <- n + 2 * gap
  xr <- m + 2 * gap
  for (k in 1:3) {
    s <- max(xr / par("pin")[1], yr / par("pin")[2])   # units per inch
    lw <- strwidth(label, units = "inches") * s
    xr <- m + 2 * gap + lw * 1.5
  }
  plot.new()
  plot.window(xlim = c(m + 0.5 + gap - xr, m + 0.5 + gap), ylim = c(0.5 - gap, n + 0.5 + gap), asp = 1)
  y <- n + 1 - ij[, 1]   # row 1 at the top
  h <- size / 2
  rect(ij[, 2] - h, y - h, ij[, 2] + h, y + h, col = col, border = NA, ...)
  bracket <- function(x, dir) {
    lines(x + dir * c(tick, 0, 0, tick), c(0.5 - gap, 0.5 - gap, n + 0.5 + gap, n + 0.5 + gap))
  }
  bracket(0.5 - gap, 1)
  bracket(m + 0.5 + gap, -1)
  text(0.5 - gap - lw * 0.3, (n + 1) / 2, label, adj = c(1, 0.5))
  invisible(NULL)
}
