/* Evidence archive and single field-report view (with accessible lightbox). */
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

  var slug = new URLSearchParams(location.search).get("c");
  var report = collections.filter(function (x) { return x.slug === slug; })[0];
  collections.sort(function (a, b) { return String(b.date || "").localeCompare(String(a.date || "")); });

  if (report) {
    view.innerHTML = "";
    document.title = report.title + " | Umeed-e-Sehar";
    view.appendChild(el("a", { class: "link", href: "evidence.html", text: "\u2190 All field reports" }));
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
    if (photos.length) {
      var gal = el("ul", { class: "gal" });
      var lb = document.getElementById("lb");
      var lbImg = document.getElementById("lbImg");
      var lbCap = document.getElementById("lbCap");
      var lbP = document.getElementById("lbP");
      var lbN = document.getElementById("lbN");
      var cur = 0;
      var lastFocus = null;

      function show(i) {
        cur = (i + photos.length) % photos.length;
        var p = photos[cur];
        lbImg.src = relSrc(p.src);
        lbImg.alt = p.alt || "";
        lbCap.textContent = p.caption || "";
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

      function close() {
        if (lb.close) lb.close();
        else lb.removeAttribute("open");
        if (lastFocus && lastFocus.focus) lastFocus.focus();
      }

      photos.forEach(function (p, i) {
        var btn = el("button", { type: "button", "aria-label": "View image " + (i + 1) + (p.caption ? ": " + p.caption : "") }, [makeImg(p)]);
        btn.addEventListener("click", function () { open(i, btn); });
        gal.appendChild(el("li", { class: "rv" }, [btn, p.caption ? el("p", { class: "cap", text: p.caption }) : null]));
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
      view.appendChild(el("h2", { text: "Supporting records (redacted)" }));
      var ul = el("ul", { class: "docs" });
      docs.forEach(function (d) {
        ul.appendChild(
          el("li", {}, [
            el("a", { href: relSrc(d.url), target: "_blank", rel: "noopener noreferrer", text: d.label }),
            el("span", { class: "meta", text: "Opens record \u2197" }),
          ])
        );
      });
      view.appendChild(ul);
    }

    view.appendChild(
      el("p", {
        class: "note pledge rv",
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
    var totalSpent = collections.reduce(function (acc, x) { return acc + (Number(x.amount) || 0); }, 0);
    if (totalSpent > 0) {
      view.appendChild(
        el("p", {
          class: "sum",
          text:
            rs(totalSpent) +
            " spent across " +
            collections.length +
            (collections.length === 1 ? " documented activity" : " documented activities") +
            ".",
        })
      );
    }

    var grid = el("ul", { class: "cards" });
    collections.forEach(function (x, i) {
      var cover = (x.photos || [])[0];
      var media = el("div", { class: "card__media" }, [cover ? makeImg(cover, i === 0, true) : el("div", { class: "ph" })]);
      grid.appendChild(
        el("li", {}, [
          el("a", { href: "evidence.html?c=" + encodeURIComponent(x.slug) }, [
            media,
            el("h2", { text: x.title }),
            el("p", { class: "meta", text: fmtDate(x.date) + (x.amount ? " \u00b7 " + rs(x.amount) : "") }),
            el("p", { text: x.summary || "" }),
          ]),
        ])
      );
    });
    view.appendChild(grid);
  }

  view.appendChild(
    el("p", {
      class: "note pledge",
      text: "We never publish children\u2019s names or identity documents, and every receipt is redacted to protect personal privacy.",
    })
  );
})();
