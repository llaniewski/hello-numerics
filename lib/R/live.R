# Browser runtime for live scopes (loaded into webR by lib/js/live/webr.js,
# together with tex.R). Not used by the PDF build.
#
# Every live scope has an environment, whose parent is the environment of the
# enclosing scope (or the global environment). A run recreates the
# environments of the scopes it runs, so no values linger from earlier runs;
# the caller always runs a scope together with all scopes inside it, parents
# first.

.hn_envs <- new.env()

# ids, parents, codes: one entry per scope to run, parents before children
#   (parent "" = top level).
# plots: per scope, "" or "width,height" [inches]: a plot scope runs with an
#   SVG device open (lib/R/plot.R); its pages are read back with kind "plot".
# read_*: values to read back afterwards, one entry per value:
#   read_scope: scope id; read_kind: "out" (numbers), "slot" (LaTeX entries)
#   or "plot" (the scope's plot: 10 coordinates, then one SVG per page);
#   read_expr: R expression; read_digits: significant digits for slots (NA or -1: default).
# Returns list(errors = one message per scope ("" if fine),
#              reads  = one character vector per read,
#              read_errors = one message per read).
.hn_plots <- new.env()

.hn_run <- function(ids, parents, codes, read_scope, read_kind, read_expr, read_digits,
                    plots = character(length(ids))) {
  errors <- character(length(ids))
  for (i in seq_along(ids)) {
    if (i > 1 && identical(errors[i - 1], .hn_stopped)) { errors[i] <- .hn_stopped; next }   # stopped: the rest too
    parent <- if (nzchar(parents[i])) .hn_envs[[parents[i]]] else globalenv()
    env <- new.env(parent = parent)
    assign(ids[i], env, envir = .hn_envs)
    .hn_scope_start(ids[i])
    errors[i] <- tryCatch({
      if (nzchar(plots[i])) {
        size <- as.numeric(strsplit(plots[i], ",")[[1]])
        assign(ids[i], .hn_plot(codes[i], env, size[1], size[2]), envir = .hn_plots)
      } else {
        eval(parse(text = codes[i], keep.source = FALSE), env)
      }
      ""
    }, hn_stop = function(e) .hn_stopped, error = function(e) conditionMessage(e))
    .hn_live$current <- NULL
  }
  .hn_live$run <- NULL
  read_errors <- character(length(read_scope))
  reads <- lapply(seq_along(read_scope), function(j) {
    env <- .hn_envs[[read_scope[j]]]
    tryCatch({
      value <- eval(parse(text = read_expr[j], keep.source = FALSE), env)
      if (read_kind[j] == "plot") {
        p <- .hn_plots[[read_scope[j]]]
        if (is.null(p)) character(0) else c(format(p$coords, digits = 15, trim = TRUE), p$pages)
      } else if (read_kind[j] == "out") {
        format(as.numeric(value), digits = 15, scientific = FALSE, trim = TRUE)
      } else {
        digits <- if (is.na(read_digits[j]) || read_digits[j] < 0) NULL else read_digits[j]
        e <- tex_entries(value, digits)
        c(nrow(e), ncol(e), as.vector(t(e)))
      }
    }, error = function(e) {
      read_errors[j] <<- conditionMessage(e)
      character(0)
    })
  })
  list(errors = errors, reads = reads, read_errors = read_errors)
}

# Packages from the list that are not installed yet (to install from
# repo.r-wasm.org before the first run).
.hn_missing_packages <- function(pkgs) {
  pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly = TRUE)]
}

# ---- refresh(): frames while code runs, and stopping
#
# Every evaluation (.hn_run) is started with .hn_run_start(run, ...) in the
# same call. While it runs, each refresh(plot) in the code:
#  - asks the page's service worker (sw.js) whether the run should stop, at
#    most every check_every seconds (a synchronous request from webR's worker:
#    the one way a message gets in while R runs; about 4 ms each). If so, it
#    signals an `hn_stop` condition: not an error, so tryCatch(error = ) in
#    the code does not catch it; .hn_run() reports the scope (and the scopes
#    after it) as stopped. The page stops a run when its data change, or when
#    a run="visible" scope leaves the view.
#  - sends a frame to the page, at most every frame_every seconds (and so
#    that frames take at most about a quarter of the time): `plot` (drawn
#    only then, on a fresh SVG device, for a plot scope) and the scope's
#    equation slots, evaluated where refresh() was called. The page receives
#    it through a BroadcastChannel (messages from webR's worker do get out
#    while R runs). What a scope's frame holds is set once by .hn_frame_setup().
# Outside an evaluation (and in native R: "Full code", the PDF) it does nothing.

.hn_stopped <- "\u0001stopped"
.hn_live <- new.env()
.hn_live$run <- NULL
.hn_live$current <- NULL
.hn_frame_specs <- new.env()

.hn_frame_setup <- function(scope, width = NA, height = NA, slot_keys = character(0),
                            slot_exprs = character(0), slot_digits = numeric(0)) {
  assign(scope, list(width = width, height = height, slot_keys = slot_keys,
                     slot_exprs = slot_exprs, slot_digits = slot_digits), envir = .hn_frame_specs)
  invisible(NULL)
}

.hn_run_start <- function(run, channel, control = "", frame_every = 0.1, check_every = 0.1) {
  list2env(list(run = run, channel = channel, control = control,
                frame_every = frame_every, check_every = check_every,
                checked = .hn_now(), frames = 0), envir = .hn_live)
  invisible(NULL)
}

# A scope starts running (called by .hn_run): its first refresh() sends a frame
.hn_scope_start <- function(id) {
  .hn_live$current <- id
  .hn_live$sent <- -Inf
  .hn_live$gap <- if (is.null(.hn_live$frame_every)) 0.1 else .hn_live$frame_every
}

.hn_now <- function() as.numeric(Sys.time())

refresh <- function(plot) {
  if (is.null(.hn_live$run) || is.null(.hn_live$current)) return(invisible(NULL))
  now <- .hn_now()
  if (nzchar(.hn_live$control) && now - .hn_live$checked >= .hn_live$check_every) {
    .hn_live$checked <- now
    if (.hn_stop_requested()) {
      stop(structure(class = c("hn_stop", "condition"),
                     list(message = "stopped by the page", call = NULL)))
    }
  }
  spec <- .hn_frame_specs[[.hn_live$current]]
  if (!is.null(spec) && now - .hn_live$sent >= .hn_live$gap) {
    .hn_live$frames <- .hn_live$frames + 1
    env <- parent.frame()
    pages <- if (missing(plot) || is.na(spec$width)) character(0) else
      .hn_draw(function() plot, spec$width, spec$height)$pages
    .hn_send_frame(spec, pages, env)
    # frames take at most about a quarter of the time: a frame that took
    # long to draw and send is followed by a longer gap
    done <- .hn_now()
    .hn_live$sent <- done
    .hn_live$gap <- max(.hn_live$frame_every, 3 * (done - now))
  }
  invisible(NULL)
}

.hn_stop_requested <- function() {
  answer <- tryCatch(webr::eval_js(paste0(
    "var x = new XMLHttpRequest(); x.open('GET', ", .hn_js(.hn_live$control), ", false); ",
    "x.send(); x.status === 200 ? x.responseText : '0'")), error = function(e) "0")
  identical(as.character(answer), "1")
}

.hn_send_frame <- function(spec, pages, env) {
  slots <- vapply(seq_along(spec$slot_exprs), function(j) {
    entries <- tryCatch({
      value <- eval(parse(text = spec$slot_exprs[j], keep.source = FALSE), env)
      digits <- if (is.na(spec$slot_digits[j]) || spec$slot_digits[j] < 0) NULL else spec$slot_digits[j]
      e <- tex_entries(value, digits)
      c(nrow(e), ncol(e), as.vector(t(e)))
    }, error = function(e) character(0))
    paste0(.hn_js(spec$slot_keys[j]), ":[", paste(.hn_js(entries), collapse = ","), "]")
  }, "")
  msg <- paste0("{\"run\":", .hn_js(.hn_live$run), ",\"scope\":", .hn_js(.hn_live$current),
                ",\"frame\":", .hn_live$frames,
                ",\"pages\":[", paste(.hn_js(pages), collapse = ","), "]",
                ",\"slots\":{", paste(slots, collapse = ","), "}}")
  webr::eval_js(paste0("(globalThis.hnFrames ??= new BroadcastChannel(", .hn_js(.hn_live$channel),
                       ")).postMessage(", msg, "); 0"))
  invisible(NULL)
}

# Strings as JavaScript string literals (non-ASCII and control characters as \uXXXX)
.hn_js <- function(x) {
  vapply(enc2utf8(as.character(x)), function(s) {
    s <- gsub("\\", "\\\\", s, fixed = TRUE)
    s <- gsub("\"", "\\\"", s, fixed = TRUE)
    code <- utf8ToInt(s)
    special <- code < 32 | code > 126
    if (any(special)) {
      parts <- intToUtf8(code, multiple = TRUE)
      parts[special] <- vapply(code[special], function(u) {
        if (u <= 0xFFFF) return(sprintf("\\u%04x", u))
        u <- u - 0x10000   # beyond the BMP: a surrogate pair
        sprintf("\\u%04x\\u%04x", 0xD800 + u %/% 1024, 0xDC00 + u %% 1024)
      }, "")
      s <- paste(parts, collapse = "")
    }
    paste0("\"", s, "\"")
  }, "", USE.NAMES = FALSE)
}
