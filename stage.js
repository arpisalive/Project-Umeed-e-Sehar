/* Stage Mode (/live.html): fast 3s polling while visible, backoff on errors,
   45-minute auto-slowdown to protect free-tier quotas, and quiet celebration on increase. */
(function () {
  "use strict";

  var FAST_MS = 3000;
  var SLOW_MS = 30000;
  var MAX_BACKOFF_MS = 30000;
  var FAST_LIMIT_MS = 45 * 60 * 1000; // Auto-return to 30s polling after 45 min

  var d = window.projectData || {};
  var doc = document;
  var reduce = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  function $(id) { return doc.getElementById(id); }
  function num(x) { var v = Number(x); return isFinite(v) ? v : 0; }
  function money(x) { return "Rs. " + Math.round(num(x)).toLocaleString("en-US"); }

  // Populate static payment details for projector footer
  var pay = d.payment || {};
  if ($("stageMethod") && pay.method) $("stageMethod").textContent = pay.method;
  if ($("stageAccName") && pay.accountName) $("stageAccName").textContent = pay.accountName;
  if ($("stageAccId") && pay.accountId) $("stageAccId").textContent = pay.accountId;
  if ($("stageQr") && pay.qrImage) $("stageQr").src = pay.qrImage;

  // Theme toggle (light paper vs deep forest projector mode)
  var themeBtn = $("themeToggle");
  if (themeBtn) {
    if (/[?&]dark=1(?:&|$)/.test(location.search)) {
      doc.body.classList.add("stage--dark");
      themeBtn.setAttribute("aria-pressed", "true");
      themeBtn.textContent = "Light view";
    }
    themeBtn.addEventListener("click", function () {
      var dark = doc.body.classList.toggle("stage--dark");
      themeBtn.setAttribute("aria-pressed", String(dark));
      themeBtn.textContent = dark ? "Light view" : "Dark view";
    });
  }

  var state = {
    total: num(d.totalRaised),
    shown: num(d.totalRaised),
    initialized: false,
    live: false,
    opening: null,
    recent: [],
    lastUpdated: null,
    monitoring: null,
    failCount: 0,
    fastUntil: Date.now() + FAST_LIMIT_MS,
    timer: null,
    toastTimer: null,
  };

  function tweenTo(target) {
    var el = $("stageRaised");
    var from = state.shown;
    state.shown = target;
    if (reduce || from === target) {
      el.textContent = money(target);
      return;
    }
    var t0 = null;
    var duration = 1250;
    function step(ts) {
      if (t0 === null) t0 = ts;
      var k = Math.min(1, (ts - t0) / duration);
      var eased = 1 - Math.pow(1 - k, 3);
      el.textContent = money(from + (target - from) * eased);
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function celebrate(delta) {
    var numEl = $("stageRaised");
    if (!reduce) {
      numEl.classList.remove("pulse");
      void numEl.offsetWidth;
      numEl.classList.add("pulse");
    }
    var toast = $("stageToast");
    toast.textContent = money(delta) + " just received. Thank you.";
    toast.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      toast.classList.remove("show");
    }, 7000);
  }

  function fmtAgo(iso) {
    if (!iso) return "";
    var ms = Date.now() - new Date(iso).getTime();
    if (!isFinite(ms) || ms < 0) return "just now";
    var sec = Math.floor(ms / 1000);
    if (sec < 5) return "just now";
    if (sec < 60) return sec + "s ago";
    var min = Math.floor(sec / 60);
    if (min < 60) return min + "m ago";
    var hr = Math.floor(min / 60);
    return hr + "h ago";
  }

  function paintHealth() {
    var dot = $("stageDot");
    var txt = $("stageHealthText");
    var resumeBtn = $("resumeFast");
    var isFast = Date.now() < state.fastUntil;
    resumeBtn.hidden = isFast;

    if (!state.live) {
      dot.className = "dot dot--warn";
      txt.textContent = state.failCount ? "Reconnecting\u2026" : "Offline preview";
      return;
    }

    var mon = state.monitoring;
    if (mon && mon.lastCheckedAt) {
      dot.className = mon.ok ? "dot dot--ok" : "dot dot--warn";
      var label = mon.ok
        ? (mon.mode === "demo" ? "Stage fast mode" : "Monitoring OK")
        : "Monitor check delayed";
      txt.textContent = label + " \u00b7 checked " + fmtAgo(mon.lastCheckedAt);
    } else {
      dot.className = "dot dot--ok";
      txt.textContent = isFast ? "Live \u00b7 3s refresh" : "Live \u00b7 30s refresh";
    }
  }

  function paint() {
    var goal = num(d.fundraisingGoal);
    var pct = goal > 0 ? Math.max(0, Math.min(100, (state.total / goal) * 100)) : 0;
    $("stageGoal").textContent = money(goal);
    $("stagePct").textContent = Math.round(pct) + "% reached";
    $("stageRem").textContent = money(Math.max(0, goal - state.total)) + " to go";
    $("stageBar").style.transform = "scaleX(" + pct / 100 + ")";
    $("stageMeter").setAttribute("aria-valuenow", String(Math.round(pct)));

    tweenTo(state.total);

    var latestEl = $("stageLatest");
    if (state.live && state.recent.length) {
      var top = state.recent[0];
      var dt = new Date(top.date + "T00:00:00");
      var dateLabel = isNaN(dt.getTime())
        ? top.date
        : dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      latestEl.textContent = "Latest contribution: " + money(top.amount) + " \u00b7 " + dateLabel;
    } else if (state.live) {
      latestEl.textContent = "Listening live for incoming donations.";
    } else {
      latestEl.textContent = "";
    }

    var noteEl = $("stageNote");
    if (!state.live) {
      noteEl.textContent = "Live backend unreachable. Showing last saved figure.";
    } else if (state.opening) {
      var od = new Date(state.opening.date + "T00:00:00");
      var odTxt = !isNaN(od.getTime())
        ? " on " + od.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
        : "";
      noteEl.textContent =
        "Includes " +
        money(state.opening.amount) +
        " received before automatic tracking began" +
        odTxt +
        ". Donations since are read from email notifications (not verified directly with NayaPay).";
    } else {
      noteEl.textContent =
        "Updated automatically from donation email notifications (not verified directly with NayaPay; refunds are skipped, not subtracted).";
    }

    paintHealth();
  }

  function nextDelayMs() {
    var base = Date.now() < state.fastUntil ? FAST_MS : SLOW_MS;
    if (state.failCount <= 0) return base;
    return Math.min(MAX_BACKOFF_MS, base * Math.pow(2, Math.min(4, state.failCount)));
  }

  function schedule() {
    clearTimeout(state.timer);
    if (doc.hidden) return;
    state.timer = setTimeout(poll, nextDelayMs());
  }

  function fetchStageTotals() {
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, 6000);
    return fetch("/.netlify/functions/totals?stage=1", ctl ? { signal: ctl.signal, cache: "no-store" } : {})
      .then(function (r) {
        if (!r.ok) throw new Error("http_" + r.status);
        return r.json();
      })
      .then(function (j) {
        clearTimeout(to);
        if (typeof j.totalRaised !== "number" || !isFinite(j.totalRaised)) throw new Error("bad_data");
        return j;
      }, function (e) {
        clearTimeout(to);
        throw e;
      });
  }

  function poll() {
    if (doc.hidden) return;
    fetchStageTotals().then(
      function (j) {
        var prev = state.total;
        var next = j.totalRaised;
        state.total = next;
        state.opening = j.opening || null;
        state.recent = Array.isArray(j.recent) ? j.recent : [];
        state.lastUpdated = j.lastUpdated || null;
        state.monitoring = j.monitoring || null;
        state.live = true;
        state.failCount = 0;

        paint();
        if (state.initialized && next > prev) {
          celebrate(next - prev);
        }
        state.initialized = true;
        schedule();
      },
      function () {
        state.failCount++;
        state.live = false;
        paint();
        schedule();
      }
    );
  }

  $("resumeFast").addEventListener("click", function () {
    state.fastUntil = Date.now() + FAST_LIMIT_MS;
    state.failCount = 0;
    paintHealth();
    poll();
  });

  doc.addEventListener("visibilitychange", function () {
    if (doc.hidden) clearTimeout(state.timer);
    else poll();
  });

  // Refresh the "checked Ns ago" timestamp smoothly every 5s without making network requests.
  setInterval(function () { if (!doc.hidden) paintHealth(); }, 5000);

  paint();
  poll();
})();
