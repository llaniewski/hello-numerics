# Book helpers: eigenvalues in the complex plane. Loaded on every page
# (lib/R/helpers.R); "Full code" includes the functions its code calls.

# Eigenvalues in the complex plane, with circles around 1 (where we want them
# for a preconditioned matrix P^-1 S)
plot.eigenvals <- function(lam) {
  plot(lam + 0i, asp = 1, xlim = c(-1, 3), col = 2, xlab = "Re", ylab = "Im")
  a <- seq(0, 2 * pi, length.out = 200)
  for (d in seq(0.2, 1, 0.2)) lines(d * sin(a) + 1, d * cos(a), lty = 2, col = 8)
}

# Eigenvalues of an iteration matrix, with the unit circle: those outside
# (red) make the iteration diverge
plot.iteration.eigenvals <- function(lam) {
  plot(lam + 0i, asp = 1, xlim = c(-2, 2), col = ifelse(Mod(lam) < 1, 1, 2),
       xlab = "Re", ylab = "Im")
  a <- seq(0, 2 * pi, length.out = 200)
  lines(sin(a), cos(a), lty = 2, col = 8)
}
