# lib/R/matrix-fast.R must give exactly Matrix's own results: same class,
# slots, dimnames, warnings and errors. Each case is computed with Matrix as
# it is, then with the fast methods, and compared with identical().
suppressMessages(library(Matrix))

ops <- c("+", "-", "*", "/", "^", "%%", "%/%")

# value, warnings and error of an expression
outcome <- function(f) {
  warnings <- character(0)
  value <- withCallingHandlers(
    tryCatch(f(), error = function(e) structure(conditionMessage(e), class = "failed")),
    warning = function(w) { warnings <<- c(warnings, conditionMessage(w)); invokeRestart("muffleWarning") })
  list(value = value, warnings = warnings)
}

set.seed(1)
dge <- function(nr, nc, x = rnorm(nr * nc)) new("dgeMatrix", Dim = as.integer(c(nr, nc)), x = as.numeric(x))
named <- function(M, rows = NULL, cols = NULL) { M@Dimnames <- list(rows, cols); M }
cached <- local({ A <- dge(4, 4); lu(A); A })   # a cached LU factorization in @factors
setClass("hnSubDge", contains = "dgeMatrix")
sub <- new("hnSubDge", dge(5, 1))

pairs <- list(
  "column vectors"             = list(dge(252, 1), dge(252, 1)),
  "3 x 4"                      = list(dge(3, 4), dge(3, 4)),
  "NA, NaN, Inf, 0"            = list(dge(5, 1, c(NA, NaN, Inf, 0, -2)), dge(5, 1, c(1, 0, -Inf, 0, 0.5))),
  "row names on e1"            = list(named(dge(3, 1), letters[1:3]), dge(3, 1)),
  "column names on e2"         = list(dge(3, 2), named(dge(3, 2), NULL, c("u", "v"))),
  "the same names"             = list(named(dge(2, 2), c("a", "b"), c("u", "v")), named(dge(2, 2), c("a", "b"), c("u", "v"))),
  "different names"            = list(named(dge(2, 1), c("a", "b")), named(dge(2, 1), c("c", "d"))),
  "factors cached on e1"       = list(cached, dge(4, 4)),
  "factors cached on e2"       = list(dge(4, 4), cached),
  "recycled column"            = list(dge(4, 3), dge(4, 1)),
  "different shapes"           = list(dge(4, 2), dge(3, 2)),
  "subclass"                   = list(sub, dge(5, 1)),
  "dgeMatrix and numeric"      = list(dge(3, 1), c(1, 2, 3)),
  "scalar and dgeMatrix"       = list(2, dge(3, 1)),
  "dgeMatrix and sparse"       = list(dge(3, 3), Matrix(diag(3), sparse = TRUE)),
  "dgeMatrix and symmetric"    = list(dge(3, 3), forceSymmetric(dge(3, 3))),
  "dgeMatrix and base matrix"  = list(dge(2, 2), matrix(1:4, 2))
)

run_all <- function() {
  out <- list()
  for (name in names(pairs)) for (op in ops) {
    p <- pairs[[name]]
    out[[paste(name, op)]] <- outcome(function() get(op)(p[[1]], p[[2]]))
  }
  out
}

test_that("matrix-fast.R gives exactly Matrix's results, and is used for plain dgeMatrix arithmetic", {
  expected <- run_all()
  source(file.path(testthat::test_path(), "../../lib/R/matrix-fast.R"))
  on.exit(for (op in ops) removeMethod(op, signature("dgeMatrix", "dgeMatrix"), where = globalenv()))
  expect_true(existsMethod("+", signature("dgeMatrix", "dgeMatrix"), where = globalenv()))
  got <- run_all()
  for (case in names(expected)) expect_identical(got[[case]], expected[[case]], label = case)
  # factors cached on e1 are not passed on to the result
  expect_length((cached + dge(4, 4))@factors, 0)
  # and it is the fast path: no validity check on the plain case
  a <- dge(3, 1); b <- dge(3, 1)
  trace("validObject", quote(stop("validity checked")), print = FALSE, where = asNamespace("methods"))
  on.exit(untrace("validObject", where = asNamespace("methods")), add = TRUE)
  expect_no_error(a + b)
})
