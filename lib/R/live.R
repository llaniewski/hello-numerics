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
    .hn_long$current <- ids[i]
    errors[i] <- tryCatch({
      if (nzchar(plots[i])) {
        size <- as.numeric(strsplit(plots[i], ",")[[1]])
        assign(ids[i], .hn_plot(codes[i], env, size[1], size[2]), envir = .hn_plots)
      } else {
        eval(parse(text = codes[i], keep.source = FALSE), env)
      }
      ""
    }, hn_stop = function(e) .hn_stopped, error = function(e) conditionMessage(e))
    .hn_long$current <- NULL
  }
  .hn_long$run <- NULL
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

# ---- Long runs: refresh()
#
# A scope whose code calls refresh() is a long run (lib/js/live/page.js). The
# page starts it with .hn_long_start(...) in the same call as .hn_run(). Then
# each refresh(plot):
#  - asks the page's service worker (sw.js) whether the run should stop, at
#    most every check_every seconds (a synchronous request from webR's worker:
#    the one way a message gets in while R runs; about 4 ms each). If so, it
#    signals an `hn_stop` condition: not an error, so tryCatch(error = ) in
#    the code does not catch it; .hn_run() reports the scope as stopped.
#  - sends a frame to the page, at most every frame_every seconds (and so
#    that frames take at most about a quarter of the time): `plot`
#    (drawn only then, on a fresh SVG device) and the scope's equation slots,
#    evaluated where refresh() was called. The page receives it through a
#    BroadcastChannel (messages from webR's worker do get out while R runs).
# Outside a long run (and in native R: "Full code", the PDF) it does nothing.

.hn_stopped <- "\u0001stopped"
.hn_long <- new.env()
.hn_long$run <- NULL
.hn_long$current <- NULL

.hn_long_start <- function(run, scope, channel, control = "", width = 6, height = 4,
                           slot_keys = character(0), slot_exprs = character(0),
                           slot_digits = numeric(0), frame_every = 0.1, check_every = 0.1) {
  list2env(list(run = run, scope = scope, channel = channel, control = control,
                width = width, height = height, slot_keys = slot_keys,
                slot_exprs = slot_exprs, slot_digits = slot_digits,
                frame_every = frame_every, check_every = check_every,
                sent = -Inf, gap = frame_every, checked = .hn_now(), frames = 0), envir = .hn_long)
  invisible(NULL)
}

.hn_now <- function() as.numeric(Sys.time())

refresh <- function(plot) {
  if (is.null(.hn_long$run) || !identical(.hn_long$current, .hn_long$scope)) return(invisible(NULL))
  now <- .hn_now()
  if (nzchar(.hn_long$control) && now - .hn_long$checked >= .hn_long$check_every) {
    .hn_long$checked <- now
    if (.hn_stop_requested()) {
      stop(structure(class = c("hn_stop", "condition"),
                     list(message = "stopped by the page", call = NULL)))
    }
  }
  if (now - .hn_long$sent >= .hn_long$gap) {
    .hn_long$frames <- .hn_long$frames + 1
    env <- parent.frame()
    pages <- if (missing(plot)) character(0) else
      .hn_draw(function() plot, .hn_long$width, .hn_long$height)$pages
    .hn_send_frame(pages, env)
    # frames take at most about a quarter of the time: a frame that took
    # long to draw and send is followed by a longer gap
    done <- .hn_now()
    .hn_long$sent <- done
    .hn_long$gap <- max(.hn_long$frame_every, 3 * (done - now))
  }
  invisible(NULL)
}

.hn_stop_requested <- function() {
  answer <- tryCatch(webr::eval_js(paste0(
    "var x = new XMLHttpRequest(); x.open('GET', ", .hn_js(.hn_long$control), ", false); ",
    "x.send(); x.status === 200 ? x.responseText : '0'")), error = function(e) "0")
  identical(as.character(answer), "1")
}

.hn_send_frame <- function(pages, env) {
  slots <- vapply(seq_along(.hn_long$slot_exprs), function(j) {
    entries <- tryCatch({
      value <- eval(parse(text = .hn_long$slot_exprs[j], keep.source = FALSE), env)
      digits <- if (is.na(.hn_long$slot_digits[j]) || .hn_long$slot_digits[j] < 0) NULL else .hn_long$slot_digits[j]
      e <- tex_entries(value, digits)
      c(nrow(e), ncol(e), as.vector(t(e)))
    }, error = function(e) character(0))
    paste0(.hn_js(.hn_long$slot_keys[j]), ":[", paste(.hn_js(entries), collapse = ","), "]")
  }, "")
  msg <- paste0("{\"run\":", .hn_js(.hn_long$run), ",\"frame\":", .hn_long$frames,
                ",\"pages\":[", paste(.hn_js(pages), collapse = ","), "]",
                ",\"slots\":{", paste(slots, collapse = ","), "}}")
  webr::eval_js(paste0("(globalThis.hnFrames ??= new BroadcastChannel(", .hn_js(.hn_long$channel),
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
