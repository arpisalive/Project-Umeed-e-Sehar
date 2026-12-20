/* Evidence archive (with Project 1 / Project 2 filter) and single field-report view with accessible lightbox. */
(function () {
  "use strict";

  var collections = ((window.evidenceData || {}).collections || []).slice();
  var view = document.getElementById("view");
  if (!view) return;

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    var map = attrs || {};
    for (var k in map) {
      if (k === "text") node.textContent = map[k];
      else node.setAttribute(k, map[k]);
    }
    (children || []).forEach(function (c) {
      if (c) node.appendChild(c);
    });
    return node;
  }

  function rs(n) {
    return "Rs. " + Math.round(Number(n) || 0).toLocaleString("en-US");
  }

  function fmtDate(s) {
    var d = new Date(String(s || "") + "T00:00:00");
    return isNaN(d.getTime())
      ? String(s || "")
      : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }

  function relSrc(p) {
    return String(p || "").replace(/^\/+/, "");
  }

  function makeImg(p, eager, useThumb) {
    var attrs = {
      src: relSrc(useThumb && p.thumb ? p.thumb : p.src),
      alt: p.alt || "",
      loading: eager ? "eager" : "lazy",
      decoding: "async",
      width: String(useThumb && p.thumb ? 640 : p.width || 800),
      height: String(useThumb && p.thumb ? 480 : p.height || 600),
    };
    if (eager) attrs.fetchpriority = "high";
    return el("img", attrs);
  }

  function projectBadge(item) {
    if (!item || !item.projectLabel) return null;
    var cls = item.project === "project-2" ? "proj-pill proj-pill--p2" : "proj-pill";
    return el("span", { class: cls, text: item.projectLabel });
  }

  var slug = new URLSearchParams(location.search).get("c");
  var report = collections.filter(function (x) { return x.slug === slug; })[0];
  collections.sort(function (a, b) { return String(b.date || "").localeCompare(String(a.date || "")); });

  if (report) {
    view.innerHTML = "";
    document.title = report.title + " | Umeed-e-Sehar";
    view.appendChild(el("a", { class: "link", href: "evidence.html", text: "\u2190 All field reports" }));
    var badge = projectBadge(report);
    if (badge) view.appendChild(el("p", { class: "report-badge" }, [badge]));
    view.appendChild(el("h1", { text: report.title }));
    view.appendChild(el("p", { class: "meta", text: fmtDate(report.date) }));
    if (report.summary) view.appendChild(el("p", { class: "lede", text: report.summary }));

    var details = Object.assign(report.amount ? { "Amount spent": rs(report.amount) } : {}, report.details || {});
    var keys = Object.keys(details);
    if (keys.length) {
      view.appendChild(
        el(
          "dl",
          { class: "facts" },
          keys.map(function (k) {
            return el("div", {}, [el("dt", { text: k }), el("dd", { text: String(details[k]) })]);
          })
        )
      );
    }

    var photos = report.photos || [];
    var openLightbox = null;
    if (photos.length) {
      var gal = el("ul", { class: "gal" });
      var lb = document.getElementById("lb");
      var lbImg = document.getElementById("lbImg");
      var lbCap = document.getElementById("lbCap");
      var lbOpen = document.getElementById("lbOpen");
      var lbP = document.getElementById("lbP");
      var lbN = document.getElementById("lbN");
      var cur = 0;
      var lastFocus = null;

      function show(i) {
        cur = (i + photos.length) % photos.length;
        var p = photos[cur];
        var fullUrl = relSrc(p.src);
        lbImg.src = fullUrl;
        lbImg.alt = p.alt || "";
        lbCap.textContent = p.caption || "";
        if (lbOpen) lbOpen.href = fullUrl;
        var multi = photos.length > 1;
        lbP.hidden = !multi;
        lbN.hidden = !multi;
      }

      function open(i, trigger) {
        lastFocus = trigger || document.activeElement;
        show(i);
        if (lb.showModal) lb.showModal();
        else lb.setAttribute("open", "");
      }
      openLightbox = open;

      function close() {
        if (lb.close) lb.close();
        else lb.removeAttribute("open");
        if (lastFocus && lastFocus.focus) lastFocus.focus();
      }

      photos.forEach(function (p, i) {
        var btn = el(
          "button",
          { type: "button", "aria-label": "View full receipt " + (i + 1) + (p.caption ? ": " + p.caption : "") },
          [makeImg(p, i === 0, false)]
        );
        btn.addEventListener("click", function () { open(i, btn); });
        var capRow = el("div", { class: "cap-row" }, [
          p.caption ? el("p", { class: "cap", text: p.caption }) : null,
          el("a", {
            class: "cap__link",
            href: relSrc(p.src),
            target: "_blank",
            rel: "noopener noreferrer",
            text: "Open full size \u2197",
          }),
        ]);
        gal.appendChild(el("li", {}, [btn, capRow]));
      });
      view.appendChild(gal);

      document.getElementById("lbX").addEventListener("click", close);
      lbP.addEventListener("click", function () { show(cur - 1); });
      lbN.addEventListener("click", function () { show(cur + 1); });
      lb.addEventListener("keydown", function (k) {
        if (k.key === "ArrowLeft") show(cur - 1);
        if (k.key === "ArrowRight") show(cur + 1);
      });
      lb.addEventListener("click", function (k) { if (k.target === lb) close(); });
      lb.addEventListener("close", function () { if (lastFocus && lastFocus.focus) lastFocus.focus(); });
    }

    var docs = report.documents || [];
    if (docs.length) {
      view.appendChild(el("h2", { text: "Supporting receipts" }));
      var ul = el("ul", { class: "docs" });
      docs.forEach(function (d, idx) {
        var actions = [];
        if (openLightbox && idx < photos.length) {
          var qBtn = el("button", { type: "button", class: "doc__btn", text: "Quick view" });
          qBtn.addEventListener("click", function () { openLightbox(idx, qBtn); });
          actions.push(qBtn);
        }
        actions.push(
          el("a", {
            class: "doc__open",
            href: relSrc(d.url),
            target: "_blank",
            rel: "noopener noreferrer",
            text: "Open image \u2197",
          })
        );
        ul.appendChild(
          el("li", {}, [
            el("a", { href: relSrc(d.url), target: "_blank", rel: "noopener noreferrer", text: d.label }),
            el("span", { class: "doc__acts" }, actions),
          ])
        );
      });
      view.appendChild(ul);
    }

    view.appendChild(
      el("p", {
        class: "note pledge",
        text: "We never publish children\u2019s names or identity documents, and all receipts are redacted before publication to protect personal privacy.",
      })
    );
    return;
  }

  // Archive listing view (header is already painted statically in HTML to prevent CLS)
  if (!collections.length) {
    view.appendChild(
      el("p", {
        class: "empty",
        text: "Our documented field reports are being prepared and will appear here as each record is verified and redacted.",
      })
    );
  } else {
    var p1Count = collections.filter(function (x) { return x.project === "project-1"; }).length;
    var p2Count = collections.filter(function (x) { return x.project === "project-2"; }).length;
    var activeFilter = "all";

    var sumEl = el("p", { class: "sum" });
    var filterBar = el("div", { class: "filters", role: "group", "aria-label": "Filter reports by project" });
    var grid = el("ul", { class: "cards" });

    var filterDefs = [
      { id: "all", label: "All work (" + collections.length + ")" },
      { id: "project-1", label: "Project 1 \u00b7 Immediate relief (" + p1Count + ")" },
      { id: "project-2", label: "Project 2 \u00b7 Long-term support (" + p2Count + ")" },
    ];
    var filterBtns = [];

    function renderList() {
      var list = activeFilter === "all"
        ? collections
        : collections.filter(function (x) { return x.project === activeFilter; });

      var totalSpent = list.reduce(function (acc, x) { return acc + (Number(x.amount) || 0); }, 0);
      var scopeLabel =
        activeFilter === "project-1"
          ? " in Project 1 (immediate relief)"
          : activeFilter === "project-2"
            ? " in Project 2 (long-term support)"
            : "";
      sumEl.textContent =
        rs(totalSpent) +
        " documented across " +
        list.length +
        (list.length === 1 ? " activity" : " activities") +
        scopeLabel +
        ".";

      grid.innerHTML = "";
      list.forEach(function (x, i) {
        var cover = (x.photos || [])[0];
        var media = el("div", { class: "card__media" }, [cover ? makeImg(cover, i === 0, true) : el("div", { class: "ph" })]);
        var receiptCount = (x.documents || x.photos || []).length;
        var metaText =
          fmtDate(x.date) +
          (x.amount ? " \u00b7 " + rs(x.amount) : "") +
          (receiptCount ? " \u00b7 " + receiptCount + (receiptCount === 1 ? " receipt" : " receipts") : "");
        grid.appendChild(
          el("li", {}, [
            el("a", { href: "evidence.html?c=" + encodeURIComponent(x.slug) }, [
              media,
              projectBadge(x),
              el("h2", { text: x.title }),
              el("p", { class: "meta", text: metaText }),
              el("p", { text: x.summary || "" }),
            ]),
          ])
        );
      });

      filterBtns.forEach(function (pair) {
        var isOn = pair.id === activeFilter;
        pair.btn.setAttribute("aria-pressed", String(isOn));
        pair.btn.classList.toggle("filter-btn--on", isOn);
      });
    }

    filterDefs.forEach(function (f) {
      var btn = el("button", { type: "button", class: "filter-btn", "aria-pressed": String(f.id === "all"), text: f.label });
      btn.addEventListener("click", function () {
        activeFilter = f.id;
        renderList();
      });
      filterBtns.push({ id: f.id, btn: btn });
      filterBar.appendChild(btn);
    });

    view.appendChild(sumEl);
    view.appendChild(filterBar);
    view.appendChild(grid);
    renderList();
  }

  view.appendChild(
    el("p", {
      class: "note pledge",
      text: "We never publish children\u2019s names or identity documents, and every receipt is redacted to protect personal privacy.",
    })
  );
})();
