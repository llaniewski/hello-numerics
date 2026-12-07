# The book's helper functions (lib/R/helpers/*.R, listed in index.txt):
# small functions that pages share, e.g. show.sparse(). They are loaded on
# every page, in webR (lib/js/live/webr.js) and in the PDF build
# (lib/R/static.R), into an environment attached behind the global one
# ("hn:helpers"): page code finds them like functions of a package, and a
# function a page defines itself (of the same name) comes first.
#
# "Full code" includes the helpers its code calls (and the helpers those
# call), one function at a time, with the comment lines just above it; see
# .hn_helpers_index() and lib/js/live/page.js.

# Attach the helpers. files: names (for "Full code"), texts: their R code.
# Returns the index of the functions they define (see .hn_helpers_index).
.hn_helpers_attach <- function(files, texts) {
  if ("hn:helpers" %in% search()) detach("hn:helpers", character.only = TRUE)
  env <- attach(NULL, pos = 2L, name = "hn:helpers")
  index <- list(name = character(0), file = character(0), text = character(0),
                calls = character(0), packages = character(0))
  for (k in seq_along(files)) {
    exprs <- parse(text = texts[k], keep.source = TRUE, srcfile = srcfilecopy(files[k], texts[k]))
    for (e in exprs) eval(e, env)
    one <- .hn_helpers_index(files[k], texts[k], exprs)
    for (f in names(index)) index[[f]] <- c(index[[f]], one[[f]])
  }
  invisible(index)
}

# The same, from the folder (native R: the PDF build)
.hn_helpers_attach_dir <- function(dir) {
  files <- .hn_helpers_files(dir)
  .hn_helpers_attach(files, vapply(file.path(dir, files), function(f) paste(readLines(f), collapse = "\n"), ""))
}

# The files listed in index.txt (comments and blank lines left out)
.hn_helpers_files <- function(dir) {
  lines <- trimws(readLines(file.path(dir, "index.txt")))
  lines[nzchar(lines) & !startsWith(lines, "#")]
}

# For each top-level `name <- function(...)` of a file: its name, its text
# (with the comment lines just above it), the functions it calls and the
# packages it uses (as pkg::f: helpers don't call library()), the last two
# space-separated.
.hn_helpers_index <- function(file, text, exprs) {
  lines <- strsplit(text, "\n", fixed = TRUE)[[1]]
  pd <- getParseData(exprs)
  refs <- attr(exprs, "srcref")
  out <- list(name = character(0), file = character(0), text = character(0),
              calls = character(0), packages = character(0))
  for (i in seq_along(exprs)) {
    e <- exprs[[i]]
    is_def <- is.call(e) && as.character(e[[1]]) %in% c("<-", "=") && is.symbol(e[[2]]) &&
      is.call(e[[3]]) && identical(e[[3]][[1]], as.name("function"))
    if (!is_def) next
    first <- refs[[i]][1]
    last <- refs[[i]][3]
    while (first > 1 && grepl("^\\s*#", lines[first - 1])) first <- first - 1
    inside <- pd$line1 >= refs[[i]][1] & pd$line2 <= last
    calls <- unique(pd$text[inside & pd$token == "SYMBOL_FUNCTION_CALL"])
    pkgs <- unique(pd$text[inside & pd$token == "SYMBOL_PACKAGE"])
    out$name <- c(out$name, as.character(e[[2]]))
    out$file <- c(out$file, file)
    out$text <- c(out$text, paste(lines[first:last], collapse = "\n"))
    out$calls <- c(out$calls, paste(calls, collapse = " "))
    out$packages <- c(out$packages, paste(pkgs, collapse = " "))
  }
  out
}
