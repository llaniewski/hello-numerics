source(file.path(testthat::test_path(), "..", "..", "lib", "R", "plot.R"))

# Runs plot code like a plot scope does; returns the result of .hn_plot
draw <- function(code, ...) .hn_plot(code, new.env(), ...)
texts <- function(svg) regmatches(svg, gregexpr("(?<=>)[^<>]*(?=</text>)", svg, perl = TRUE))[[1]]

test_that("a plot scope returns one SVG per plot, and the plot's coordinates", {
  r <- draw("plot(1:10); plot(1:3)", width = 6, height = 4)
  expect_length(r$pages, 2)
  expect_match(r$pages[1], "^<\\?xml")
  expect_length(r$coords, 10)
  expect_equal(r$coords[1:2], c(0.92, 3.08))       # usr of the last plot (x: 1..3, plus 4%)
  expect_equal(r$coords[5:6], c(0, 0))             # not log
  expect_lt(r$coords[7], r$coords[8])              # left < right
  expect_gt(r$coords[9], r$coords[10])             # bottom below top (SVG y down)
})

test_that("pens are placeholder colours, other colours stay", {
  svg <- draw("plot(1:3, col = 2, pch = 19); lines(1:3, col = 3); points(2, 2, col = 'orange')")$pages
  expect_match(svg, "#000002")
  expect_match(svg, "#000003")
  expect_match(svg, "#FFA500")
  expect_equal(palette()[2], "#DF536B")            # restored afterwards
})

test_that("errors close the device and restore the state", {
  n <- length(dev.list())
  expect_error(draw("plot(1:3); stop('oops')"), "oops")
  expect_length(dev.list(), n)
  expect_false(.hn_plot_state$on)
})

test_that("axes are hand-drawn only inside a plot scope", {
  svg <- draw("plot(1:10)")$pages
  expect_false(grepl("<rect x=", gsub("(?s)<clipPath.*?</clipPath>", "", svg, perl = TRUE)))   # no box
  png(f <- tempfile(fileext = ".png"))
  expect_silent(plot(1:3, main = "outside"))       # R's own axes, box and title
  dev.off()
})

test_that("log axes: 1 2 3 ... where it fits, powers of ten for wide ranges", {
  small <- texts(draw("x <- 1:100; plot(x, x, log = 'x')")$pages)
  expect_true(all(c("1", "2", "3", "5", "10", "20", "50", "100") %in% small))
  wide <- texts(draw("h <- 10^(-8:0); plot(h, h, log = 'xy')")$pages)
  expect_false(any(grepl("e-0", wide)))            # no 1e-08 labels
  expect_true("10" %in% wide)                      # plotmath 10^k: "10" and the exponent
})

test_that("tick labels", {
  expect_equal(.hn_tick_label(0.001), "0.001")
  expect_equal(.hn_tick_label(20), "20")
  expect_equal(.hn_tick_label(1e-8, sci = TRUE), quote(10^-8))
  expect_equal(.hn_tick_label(2e5, sci = TRUE), quote(2 %*% 10^5))
})

test_that("a narrow log range falls back to ordinary ticks", {
  t <- .hn_log_ticks(log10(c(1.4, 2.8)), TRUE)
  expect_true(all(t$at >= 1.4 & t$at <= 2.8))
  expect_gte(length(t$at), 2)
})
