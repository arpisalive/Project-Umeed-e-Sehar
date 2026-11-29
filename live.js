/* Normal-page live donation counter (gentle 30s poll, only while tab is visible).
   Falls back cleanly to the saved figure in data/project.js if offline or opened from Finder. */
(function () {
  "use strict";

  var POLL_MS = 30000;
  var MAX_BACKOFF_MS = 120000;

  var d = window.projectData || {};
  var doc = document;
  var reduce = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  function $(id) { return doc.getElementById(id); }
  function num(x) { var v = Number(x); return isFinite(v) ? v : 0; }
  function money(x) { return "Rs. " + Math.round(num(x)).toLocaleString("en-US"); }

  if (!$("raised")) return;

  var total = num(d.totalRaised);
  var shown = 0;
  var live = false;
  var seen = false;
  var opening = null;
  var monitoring = null;
  var failCount = 0;
  var timer = null;

  function tween(to) {
    var el = $("raised");
    var from = shown;
    shown = to;
    if (reduce || from === to) {
      el.textContent = money(to);
      return;
    }
    var t0 = null;
    function step(ts) {
      if (t0 === null) t0 = ts;
      var k = Math.min(1, (ts - t0) / 1400);
      var eased = 1 - Math.pow(1 - k, 3);
      el.textContent = money(from + (to - from) * eased);
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function fmtAgo(iso) {
    if (!iso) return "";
    var ms = Date.now() - new Date(iso).getTime();
    if (!isFinite(ms) || ms < 0) return "just now";
    var sec = Math.floor(ms / 1000);
    if (sec < 60) return sec + "s ago";
    var min = Math.floor(sec / 60);
    if (min < 60) return min + "m ago";
    return Math.floor(min / 60) + "h ago";
  }

  function paint() {
    var goal = num(d.fundraisingGoal);
    var pct = goal > 0 ? Math.max(0, Math.min(100, (total / goal) * 100)) : 0;

    $("goal").textContent = money(goal);
    $("pct").textContent = Math.round(pct) + "%";
    $("rem").textContent = money(Math.max(0, goal - total));
    $("bar").style.transform = "scaleX(" + pct / 100 + ")";
    $("meter").setAttribute("aria-valuenow", String(Math.round(pct)));

    if (seen) tween(total);

    var liveNote = $("live");
    var isLocalFile = location.protocol === "file:";
    if (live) {
      var od = opening && new Date(opening.date + "T00:00:00");
      var odTxt = od && !isNaN(od.getTime())
        ? " on " + od.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
        : "";
      liveNote.textContent = opening
        ? "Includes " + money(opening.amount) + " received before automatic tracking began" + odTxt + ". Every donation since is read from payment email notifications (not verified directly with NayaPay; refunds and reversals are skipped, not subtracted)."
        : "Updated automatically from our donation account\u2019s payment email notifications (not verified directly with NayaPay; refunds and reversals are skipped, not subtracted).";
    } else if (isLocalFile) {
      liveNote.textContent = "Viewing local file. Showing the saved figure in data/project.js.";
    } else {
      liveNote.textContent = "Live updates are temporarily unavailable. Showing our last saved figure.";
    }

    var hWrap = $("health");
    var hDot = $("healthDot");
    var hTxt = $("healthText");
    if (hWrap && hDot && hTxt) {
      if (live && monitoring && monitoring.lastCheckedAt) {
        hWrap.hidden = false;
        hDot.className = monitoring.ok ? "dot dot--ok" : "dot dot--warn";
        hTxt.textContent = (monitoring.ok ? "Monitoring OK" : "Check delayed") + " \u00b7 " + fmtAgo(monitoring.lastCheckedAt);
      } else {
        hWrap.hidden = true;
      }
    }
  }

  function renderRecent(list) {
    var wrap = $("recentWrap");
    var ul = $("recent");
    if (!ul) return;
    ul.innerHTML = "";
    if (!live || !list.length) {
      if (wrap) wrap.hidden = true;
      return;
    }
    if (wrap) wrap.hidden = false;
    list.forEach(function (r) {
      var li = doc.createElement("li");
      var amt = doc.createElement("span");
      amt.className = "recent__amt";
      amt.textContent = money(r.amount);
      var dt = new Date(r.date + "T00:00:00");
      var dateEl = doc.createElement("span");
      dateEl.className = "recent__date";
      dateEl.textContent = isNaN(dt.getTime())
        ? r.date
        : dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      li.appendChild(amt);
      li.appendChild(dateEl);
      ul.appendChild(li);
    });
  }

  function fetchTotals() {
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, 6000);
    return fetch("/.netlify/functions/totals", ctl ? { signal: ctl.signal } : {})
      .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
      .then(function (j) {
        clearTimeout(to);
        if (typeof j.totalRaised !== "number" || !isFinite(j.totalRaised)) throw new Error("bad");
        return j;
      }, function (e) {
        clearTimeout(to);
        throw e;
      });
  }

  function schedule() {
    clearTimeout(timer);
    if (doc.hidden || location.protocol === "file:") return;
    var delay = failCount ? Math.min(MAX_BACKOFF_MS, POLL_MS * Math.pow(2, Math.min(2, failCount))) : POLL_MS;
    timer = setTimeout(poll, delay);
  }

  function poll() {
    if (doc.hidden || location.protocol === "file:") return;
    fetchTotals().then(
      function (j) {
        total = j.totalRaised;
        opening = j.opening || null;
        monitoring = j.monitoring || null;
        live = true;
        failCount = 0;
        paint();
        renderRecent(Array.isArray(j.recent) ? j.recent : []);
        schedule();
      },
      function () {
        failCount++;
        live = false;
        paint();
        schedule();
      }
    );
  }

  paint();
  poll();

  doc.addEventListener("visibilitychange", function () {
    if (doc.hidden) clearTimeout(timer);
    else poll();
  });

  var box = $("raised");
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries, obs) {
      if (entries[0].isIntersecting) {
        seen = true;
        tween(total);
        obs.disconnect();
      }
    }, { threshold: 0.35 }).observe(box);
  } else {
    seen = true;
    tween(total);
  }
})();
