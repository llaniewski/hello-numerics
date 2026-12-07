# The book's helpers (lib/R/helpers/) and their loader (lib/R/helpers.R)
root <- file.path(testthat::test_path(), "../..")
source(file.path(root, "lib/R/helpers.R"))
dir <- file.path(root, "lib/R/helpers")

test_that("index.txt lists exactly the helper files", {
  expect_setequal(.hn_helpers_files(dir), list.files(dir, pattern = "\\.R$"))
})

test_that("helper files only define functions, with unique names", {
  names <- character(0)
  for (f in .hn_helpers_files(dir)) {
    exprs <- parse(file.path(dir, f), keep.source = FALSE)
    for (e in exprs) {
      ok <- is.call(e) && as.character(e[[1]]) %in% c("<-", "=") && is.symbol(e[[2]]) &&
        is.call(e[[3]]) && identical(e[[3]][[1]], as.name("function"))
      expect_true(ok, label = paste(f, ": a top-level", deparse(e)[1], "that is not a function definition"))
      if (ok) names <- c(names, as.character(e[[2]]))
    }
  }
  expect_equal(anyDuplicated(names), 0)
})

test_that("the loader attaches the helpers and indexes each function with its comment", {
  index <- .hn_helpers_attach_dir(dir)
  on.exit(detach("hn:helpers", character.only = TRUE))
  expect_true("hn:helpers" %in% search())
  expect_true(exists("show.sparse"))
  i <- match("show.sparse", index$name)
  expect_equal(index$file[i], "matrices.R")
  expect_match(index$text[i], "^# Where a matrix has nonzero entries")   # the comment above it
  expect_match(index$text[i], "invisible\\(NULL\\)\n}$")                 # up to its end
  expect_true("rect" %in% strsplit(index$calls[i], " ")[[1]])
  # a page's own function of the same name comes first
  show.sparse <- function(...) "mine"
  expect_equal(show.sparse(), "mine")
})

test_that("show.sparse draws one square per nonzero entry, 70% of a cell", {
  .hn_helpers_attach_dir(dir)
  on.exit(detach("hn:helpers", character.only = TRUE))
  squares <- function(M, ...) {
    svg <- svglite::svgstring(width = 4, height = 4)
    show.sparse(M, ...)
    grDevices::dev.off()
    s <- svg()
    regmatches(s, gregexpr("<rect [^>]*>", s))[[1]]
  }
  base <- length(squares(matrix(0, 3, 3)))   # the background
  K <- matrix(c(2, -1, 0, -1, 2, -1, 0, -1, 2), 3)
  r <- squares(K)
  expect_length(r, base + 7)
  expect_length(squares(Matrix::Matrix(K, sparse = TRUE)), base + 7)
  # all squares the same size; with size = 0.35, half as wide
  w <- function(r) as.numeric(sub(".*width='([0-9.]+)'.*", "\\1", r[-seq_len(base)]))
  expect_equal(length(unique(round(w(r), 2))), 1)
  expect_equal(w(squares(K, size = 0.35))[1] / w(r)[1], 0.5, tolerance = 0.01)
})
