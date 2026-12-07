# Static (PDF) evaluation of live scopes, in native R. Called by
# filters/live.lua for formats other than HTML; needs tex.R and plot.R.

# In the PDF (and in "Full code") refresh() does nothing; the figure shows
# the state at the end of the run.
refresh <- function(plot) invisible(NULL)

# A whole page, like the browser reading it from top to bottom: every scope
# runs once, in page order, in an environment whose parent is its enclosing
# scope's (kept for the whole page, so `<<-` into an enclosing scope
# collects results across scopes, as in the browser). Each task is
#   list(id, parent, code, dir, read, outputs, templates, plot)   a scope, or
#   list(chain, dir, outputs, templates, plot)                    a separate
#     evaluation of a scope with its enclosing scopes' code (pdf-states).
# dir: the working directory (the page's folder, for data files).
# site, local: URLs in the code that start with the book's site-url are read
# from the project instead (e.g. download.file() of a data file: the PDF
# builds without the network, and before the site is online).
# Returns one entry per task: NULL, or list(outputs, tex, plot).
hn_static_page <- function(tasks, site = "", local = "") {
  rebase <- function(code) if (nzchar(site)) gsub(site, local, code, fixed = TRUE) else code
  envs <- new.env()
  lapply(tasks, function(t) {
    old <- setwd(t$dir)
    on.exit(setwd(old))
    if (!is.null(t$chain)) return(hn_static(rebase(t$chain), t$outputs, t$templates, t$plot))
    parent <- if (nzchar(t$parent)) get(t$parent, envir = envs) else globalenv()
    env <- new.env(parent = parent)
    assign(t$id, env, envir = envs)
    code <- rebase(t$code)
    drawn <- if (!is.null(t$plot)) .hn_plot(code, env, t$plot[1], t$plot[2]) else {
      eval(parse(text = code, keep.source = FALSE), env)
      NULL
    }
    if (isTRUE(t$read)) hn_static_read(env, t$outputs, t$templates, drawn)
  })
}

# One scope with the code of all scopes around it, in fresh environments.
# codes: outermost first; plot: c(width, height) for a plot scope (its own,
# last, code runs with the SVG device open).
hn_static <- function(codes, outputs = character(0), templates = character(0), plot = NULL) {
  env <- globalenv()
  drawn <- NULL
  for (i in seq_along(codes)) {
    env <- new.env(parent = env)
    if (!is.null(plot) && i == length(codes)) drawn <- .hn_plot(codes[i], env, plot[1], plot[2])
    else eval(parse(text = codes[i], keep.source = FALSE), env)
  }
  hn_static_read(env, outputs, templates, drawn)
}

hn_static_read <- function(env, outputs, templates, drawn) {
  list(
    outputs = lapply(outputs, function(o) as.numeric(eval(parse(text = o, keep.source = FALSE), env))),
    tex = vapply(templates, tex_fill, "", env = env, USE.NAMES = FALSE),
    plot = drawn
  )
}
