# Pen-style plots: the code of a plot scope runs with an SVG device open
# (svglite); the page then restyles the SVG (lib/js/kit/rplot.js). Loaded in
# webR (lib/js/live/webr.js) and in native R for the PDF (lib/R/static.R), so
# both draw the same plot.
#
# While a plot scope runs:
#  - palette() maps col = 1..4 to the pens: 1 -> pen0 (ink), 2 -> pen1,
#    3 -> pen2, 4 -> pen3. The colours are placeholders that the page
#    recognises (and black, the default foreground, is pen0 too); any other
#    colour (col = "orange") is drawn as it is.
#  - axis() draws hand-drawn axes: a line with an arrow, through 0 when 0 is
#    inside the other axis's range (else along its lower edge), with sensible
#    ticks on log axes (1 2 3 ... 9 10 20 30 ..., labels thinned to fit).
#    box() draws nothing. With axis(..., line = ) or outer = TRUE, or on the
#    top and right sides, R's own axis is used.
#  - title() puts xlab and ylab at the arrow tips (main and sub as usual).
# The shown code doesn't need any of this: pasted into R, it makes an
# ordinary R plot.

.hn_pen_palette <- c("#000001", "#000002", "#000003", "#000004",   # the pens; then R's own 5..8
                     "#28E2E5", "#CD0BBC", "#F5C710", "gray62")
.hn_pen_par <- list(las = 1, mgp = c(2.3, 0.6, 0), tcl = -0.35, mar = c(2.6, 3.6, 2, 1.5))
.hn_plot_state <- new.env()
.hn_plot_state$on <- FALSE

# Runs code in env with an SVG device of the given size [inches].
# Returns list(pages = one SVG per plot page,
#              coords = c(usr[1:4], xlog, ylog, x0, x1, y0, y1)): the last
# plot's coordinate system; x0..y1 are the SVG coordinates of the plot
# region's left, right, bottom and top edges (for dragging on the plot).
.hn_plot <- function(code, env, width = 6, height = 4) {
  .hn_draw(function() eval(parse(text = code, keep.source = FALSE), env), width, height)
}

# Calls draw() with a fresh SVG device (pen palette, hand-drawn axes); the
# device that was current before stays current afterwards (refresh() draws
# frames while a plot scope's own device is open).
.hn_draw <- function(draw, width = 6, height = 4) {
  before <- grDevices::dev.cur()
  svg <- svglite::svgstring(width = width, height = height, bg = "transparent",
                            standalone = TRUE, fix_text_size = FALSE)
  dev <- grDevices::dev.cur()
  old_palette <- grDevices::palette(.hn_pen_palette)
  was_on <- .hn_plot_state$on
  .hn_plot_state$on <- TRUE
  on.exit({
    .hn_plot_state$on <- was_on
    grDevices::palette(old_palette)
    if (dev %in% grDevices::dev.list()) grDevices::dev.off(dev)
    if (before > 1 && before %in% grDevices::dev.list()) grDevices::dev.set(before)
  })
  graphics::par(.hn_pen_par)
  draw()
  coords <- c(graphics::par("usr"), graphics::par("xlog"), graphics::par("ylog"),
              graphics::grconvertX(c(0, 1), "npc", "device"),
              graphics::grconvertY(c(0, 1), "npc", "device"))
  grDevices::dev.off(dev)
  list(pages = as.character(svg()), coords = as.numeric(coords))
}

# ---- Hand-drawn axes

if (!exists(".hn_orig_axis")) {   # loading this file twice must not wrap our own versions
  .hn_orig_axis <- graphics::axis
  .hn_orig_box <- graphics::box
  .hn_orig_title <- graphics::title
}

# Where the axis of a side (1: x, 2: y) goes: pos, in data units of the
# other axis (through 0 if 0 is inside the other axis's range, else along
# its lower edge); ends, the axis's own range in data units; origin: TRUE if
# both axes cross at 0.
.hn_axis_place <- function(side) {
  usr <- graphics::par("usr")
  horizontal <- side == 1
  lim <- if (horizontal) usr[1:2] else usr[3:4]
  other <- if (horizontal) usr[3:4] else usr[1:2]
  islog <- graphics::par(if (horizontal) "xlog" else "ylog")
  otherlog <- graphics::par(if (horizontal) "ylog" else "xlog")
  inside <- function(r, log) !log && r[1] < 0 && r[2] > 0
  list(pos = if (inside(other, otherlog)) 0 else if (otherlog) 10^other[1] else other[1],
       ends = if (islog) 10^lim else lim, lim = lim, islog = islog,
       origin = inside(other, otherlog) && inside(lim, islog))
}

# A number as an axis label: plain (0.01, 20, 300), or with sci = TRUE, as
# a power of ten in plotmath (10^-8, 2 %*% 10^-8; drawn in the plot's font)
.hn_tick_label <- function(v, sci = FALSE) {
  if (v == 0 || !sci) return(format(v, scientific = FALSE, drop0trailing = TRUE, trim = TRUE))
  k <- floor(log10(abs(v)) + 1e-9)
  m <- round(v / 10^k, 6)
  if (m == 1) bquote(10^.(k)) else bquote(.(m) %*% 10^.(k))
}

# Ticks of a log axis with limits lim (log10): every 1..9 x 10^k inside.
# Labels: all of them if they fit (1 2 3 ... 9 10 20 30 ...), else 1-6 and 8,
# else 1, 2, 3, 5, else 1, 2, 5, else powers of ten (every n-th if needed);
# the others are minor ticks. Less than a factor of 3: ordinary ticks.
.hn_log_ticks <- function(lim, horizontal) {
  d <- floor(lim[1]):ceiling(lim[2])
  at <- as.vector(outer(1:9, 10^d))
  m <- rep(1:9, length(d))
  keep <- log10(at) >= lim[1] - 1e-9 & log10(at) <= lim[2] + 1e-9
  at <- at[keep]
  m <- m[keep]
  if (length(at) < 3) {
    at <- pretty(10^lim)
    at <- at[at >= 10^lim[1] & at <= 10^lim[2]]
    return(list(at = at, labels = vapply(at, .hn_tick_label, ""), major = rep(TRUE, length(at))))
  }
  # plain numbers for 0.001 .. 10000, else powers of ten (the whole axis alike)
  sci <- min(at) < 1e-3 || max(at) >= 1e5
  labels <- lapply(at, .hn_tick_label, sci = sci)
  pos <- if (horizontal) graphics::grconvertX(at, "user", "inches") else graphics::grconvertY(at, "user", "inches")
  size <- if (horizontal) {
    vapply(labels, function(l) graphics::strwidth(if (is.language(l)) as.expression(l) else l, "inches"), 0)
  } else {
    rep(1.5 * graphics::strheight("0", "inches"), length(at))
  }
  fits <- function(sel) {
    i <- which(sel)
    length(i) < 2 || all(diff(pos[i]) >= (size[i][-1] + size[i][-length(i)]) / 2 + 0.03)
  }
  choices <- list(rep(TRUE, length(at)), m %in% c(1:6, 8), m %in% c(1, 2, 3, 5), m %in% c(1, 2, 5))
  # then powers of ten, every n-th (or every n-th tick, without two powers)
  base <- if (sum(m == 1) >= 2) which(m == 1) else seq_along(at)
  for (n in 1:20) choices[[length(choices) + 1]] <- seq_along(at) %in% base[seq(1, length(base), by = n)]
  sel <- choices[[length(choices)]]
  for (choice in choices) if (fits(choice)) { sel <- choice; break }
  list(at = at, labels = if (sci) as.expression(labels) else unlist(labels), major = sel)
}

.hn_axis <- function(side, at = NULL, labels = TRUE, tick = TRUE, line = NA, pos = NA,
                     outer = FALSE, font = NA, lty = "solid", lwd = 1, lwd.ticks = lwd,
                     col = NULL, col.ticks = NULL, hadj = NA, padj = NA, gap.axis = NA, ...) {
  if (!isTRUE(.hn_plot_state$on) || outer || !is.na(line) || side > 2) {
    return(.hn_orig_axis(side, at = at, labels = labels, tick = tick, line = line, pos = pos,
                         outer = outer, font = font, lty = lty, lwd = lwd, lwd.ticks = lwd.ticks,
                         col = col, col.ticks = col.ticks, hadj = hadj, padj = padj,
                         gap.axis = gap.axis, ...))
  }
  if (is.null(labels)) labels <- TRUE   # Axis() passes NULL for "the default labels"
  horizontal <- side == 1
  place <- .hn_axis_place(side)
  own_pos <- !is.na(pos)
  if (!own_pos) pos <- place$pos
  ends <- place$ends
  ink <- if (is.null(col)) graphics::par("fg") else col

  # the axis: a line with an arrow at the end
  if (horizontal) graphics::arrows(ends[1], pos, ends[2], pos, length = 0.09, angle = 22, lwd = lwd, col = ink, xpd = NA)
  else graphics::arrows(pos, ends[1], pos, ends[2], length = 0.09, angle = 22, lwd = lwd, col = ink, xpd = NA)
  if (!tick && isFALSE(labels)) return(invisible(at))

  minor <- NULL
  if (is.null(at)) {
    if (place$islog) {
      t <- .hn_log_ticks(place$lim, horizontal)
      minor <- t$at[!t$major]
      at <- t$at[t$major]
      if (isTRUE(labels)) labels <- t$labels[t$major]
    } else {
      at <- graphics::axTicks(side)
    }
  }
  # where both axes cross at 0, a single 0 goes below left of the crossing
  if (place$origin && !own_pos) {
    keep <- abs(at) > 1e-9 * diff(place$lim)
    if (length(labels) == length(at)) labels <- labels[keep]
    at <- at[keep]
    if (horizontal && !isFALSE(labels)) {
      graphics::text(0, 0, "0", adj = c(1.5, 1.5), xpd = NA, col = ink, cex = graphics::par("cex.axis"))
    }
  }
  args <- list(side, pos = pos, lwd = 0, lwd.ticks = lwd.ticks, col = col, col.ticks = col.ticks,
               font = font, hadj = hadj, padj = padj, gap.axis = gap.axis, ...)
  if (length(minor)) do.call(.hn_orig_axis, c(args, list(at = minor, labels = FALSE, tcl = 0.6 * graphics::par("tcl"))))
  do.call(.hn_orig_axis, c(args, list(at = at, labels = labels, tick = tick)))
  invisible(at)
}

# xlab at the tip of the x axis (above it, ending at the arrow), ylab at the
# tip of the y axis (to its right, not turned)
.hn_title <- function(main = NULL, sub = NULL, xlab = NULL, ylab = NULL, line = NA, outer = FALSE, ...) {
  if (!isTRUE(.hn_plot_state$on) || outer || !is.na(line)) {
    return(.hn_orig_title(main = main, sub = sub, xlab = xlab, ylab = ylab, line = line, outer = outer, ...))
  }
  .hn_orig_title(main = main, sub = sub, ...)
  given <- function(l) length(l) > 0 && !identical(l, "") && !identical(l, NA)
  cex <- graphics::par("cex.lab")
  ink <- graphics::par("col.lab")
  if (given(xlab)) {
    x <- .hn_axis_place(1)
    graphics::text(x$ends[2], x$pos, xlab, adj = c(1, -0.7), xpd = NA, cex = cex, col = ink)
  }
  if (given(ylab)) {
    y <- .hn_axis_place(2)
    graphics::text(y$pos, y$ends[2], ylab, adj = c(-0.35, 0.5), xpd = NA, cex = cex, col = ink)
  }
  invisible(NULL)
}

.hn_box <- function(which = "plot", lty = "solid", ...) {
  if (isTRUE(.hn_plot_state$on)) return(invisible(NULL))
  .hn_orig_box(which = which, lty = lty, ...)
}

# Install them in the graphics namespace, so plot(), hist(), curve() ... use
# them too (they only change anything while a plot scope runs).
local({
  for (f in c("axis", "box", "title")) {
    fun <- get(paste0(".hn_", f))
    for (where in list(asNamespace("graphics"), as.environment("package:graphics"))) {
      locked <- bindingIsLocked(f, where)
      if (locked) unlockBinding(f, where)
      assign(f, fun, envir = where)
      if (locked) lockBinding(f, where)
    }
  }
})
