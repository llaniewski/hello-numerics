# Faster plain operations of the Matrix package, for webR only (loaded by
# lib/js/live/webr.js; not in "Full code", the PDF or the browser check's
# native runs, which use Matrix as it is).
#
# Why: Matrix builds the result of arithmetic between two dense matrices
# (e.g. `x + alpha * p` or `r * Ap`, where `S %*% x` made the vectors
# dgeMatrix objects) with new("dgeMatrix", ...), whose validity check walks
# Matrix's class hierarchy. For a 252 x 1 vector that is about 0.5 ms in
# native R and 2 ms in webR, while the arithmetic itself takes microseconds.
#
# What: the same result, built by copying the first operand and replacing
# its slots, which needs no validity check: the numbers come from base R
# arithmetic on the two `x` slots (equal lengths, as the dimensions are
# equal), the dimnames from Matrix's own rule. Only for the plain case:
#   - both operands exactly of class "dgeMatrix" (not a subclass),
#   - with equal dimensions.
# Anything else (different dimensions, subclasses) runs Matrix's own
# method. The return type never changes: tests/testthat/test-matrix-fast.R
# compares every result with Matrix's own, with identical().
#
# Candidates not covered (also slow, ~0.5 ms natively): comparisons
# (`D > 0`, `D > E`, giving lgeMatrix), logic (`&`, `|`), sparse + sparse.

.hn_matrix_fast <- function() {
  sig <- signature("dgeMatrix", "dgeMatrix")
  # Matrix's own method, run as it is for everything but the plain case
  # (evaluated in the fast method's frame, which has the same arguments and
  # .Generic, so its callGeneric() works as in Matrix)
  own <- body(selectMethod("Arith", sig))
  arith <- function(e1, e2) {
    if (identical(class(e1), class(e2)) && identical(e1@Dim, e2@Dim) &&
        class(e1) == "dgeMatrix") {   # exactly dgeMatrix, not a subclass
      dn <- .Ops.checkDimNames(dimnames(e1), dimnames(e2))
      x <- callGeneric(e1@x, e2@x)
      e1@x <- x
      e1@Dimnames <- dn
      e1@factors <- list()   # cached factorizations belong to e1, not to the result
      return(e1)
    }
    eval(own)
  }
  # Matrix's internal functions (.Ops.checkDimNames, ...) as in Matrix's method
  environment(arith) <- list2env(list(own = own), parent = asNamespace("Matrix"))
  # One method per operator: they come before Matrix's group method
  # Arith(dgeMatrix, dgeMatrix) in dispatch
  for (op in c("+", "-", "*", "/", "^", "%%", "%/%")) setMethod(op, sig, arith, where = globalenv())
  invisible(TRUE)
}

# When Matrix is loaded (in webR: by library(Matrix) in a page's code), or now
# if it is loaded already
if (isNamespaceLoaded("Matrix")) {
  .hn_matrix_fast()
} else {
  setHook(packageEvent("Matrix", "onLoad"), function(...) .hn_matrix_fast())
}
