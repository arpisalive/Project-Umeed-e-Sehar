/* Shared page behaviour: scroll reveals, sticky nav border, payment/copy, team, contact, home evidence teaser. */
(function () {
  "use strict";

  var d = window.projectData || {};
  var doc = document;
  doc.documentElement.classList.add("js");

  function $(id) { return doc.getElementById(id); }
  function setText(id, val) { var el = $(id); if (el && val) el.textContent = val; }

  // Calm reveal on scroll
  var reveals = [].slice.call(doc.querySelectorAll(".rv"));
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -5% 0px" });

    reveals.forEach(function (el) { io.observe(el); });

    new MutationObserver(function (mutations) {
      mutations.forEach(function (m) {
        [].slice.call(m.addedNodes).forEach(function (n) {
          if (n.classList && n.classList.contains("rv")) io.observe(n);
          if (n.querySelectorAll) {
            [].slice.call(n.querySelectorAll(".rv")).forEach(function (el) { io.observe(el); });
          }
        });
      });
    }).observe($("main") || doc.body, { childList: true, subtree: true });
  } else {
    reveals.forEach(function (el) { el.classList.add("in"); });
  }

  // Sticky header hairline
  var nav = $("nav");
  function onScroll() { if (nav) nav.classList.toggle("on", window.scrollY > 8); }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  setText("year", String(new Date().getFullYear()));

  // Payment details & clipboard copy with fallback
  var p = d.payment || {};
  setText("payMethod", p.method || "NayaPay");
  setText("payName", p.accountName || "");
  setText("payId", p.accountId || "");
  var qr = $("payQr");
  if (qr && p.qrImage) qr.src = p.qrImage;

  var copyBtn = $("copyId");
  var copyStatus = $("copyStatus");
  var copyTimer;
  if (copyBtn && p.accountId) {
    copyBtn.addEventListener("click", function () {
      function ok() {
        copyBtn.textContent = "Copied";
        if (copyStatus) copyStatus.textContent = "Account number copied.";
      }
      function fallbackCopy() {
        try {
          var ta = doc.createElement("textarea");
          ta.value = p.accountId;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          doc.body.appendChild(ta);
          ta.select();
          var done = doc.execCommand("copy");
          doc.body.removeChild(ta);
          if (done) ok();
          else fail();
        } catch (e) {
          fail();
        }
      }
      function fail() {
        copyBtn.textContent = "Select to copy";
        if (copyStatus) copyStatus.textContent = "Could not copy automatically.";
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(p.accountId).then(ok, fallbackCopy);
      } else {
        fallbackCopy();
      }
      clearTimeout(copyTimer);
      copyTimer = setTimeout(function () {
        copyBtn.textContent = "Copy number";
        if (copyStatus) copyStatus.textContent = "";
      }, 2200);
    });
  } else if (copyBtn) {
    copyBtn.hidden = true;
  }

  // Affiliation & team
  var aff = $("affiliation");
  if (aff && d.affiliation) {
    aff.textContent = d.affiliation;
    aff.hidden = false;
  }
  var teamList = $("teamList");
  if (teamList) {
    (d.team || []).forEach(function (member) {
      if (member && member.name) {
        var li = doc.createElement("li");
        li.textContent = member.name;
        teamList.appendChild(li);
      }
    });
    if (!teamList.children.length && teamList.closest) {
      var sec = teamList.closest("section");
      if (sec) sec.hidden = true;
    }
  }

  // Contact links
  var contact = d.contact || {};
  var ce = $("contact");
  var links = [];
  if (contact.email) links.push(["mailto:" + contact.email, contact.email]);
  if (contact.instagram) {
    var handle = String(contact.instagram).replace(/^@/, "");
    links.push(["https://www.instagram.com/" + encodeURIComponent(handle) + "/", "@" + handle]);
  }
  if (ce && links.length) {
    links.forEach(function (item, idx) {
      if (idx > 0) ce.appendChild(doc.createTextNode(" \u00b7 "));
      var a = doc.createElement("a");
      a.href = item[0];
      a.textContent = item[1];
      if (item[0].indexOf("http") === 0) {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
      ce.appendChild(a);
    });
  }

  // Homepage evidence teaser (stays hidden until real verified reports are added)
  var allReports = ((window.evidenceData || {}).collections || []).slice();
  var topReports = allReports
    .sort(function (a, b) { return String(b.date || "").localeCompare(String(a.date || "")); })
    .slice(0, 3);
  var homeField = $("homeField");
  if (homeField && topReports.length) {
    topReports.forEach(function (item, idx) {
      var li = doc.createElement("li");
      li.className = "rv";
      li.style.setProperty("--d", idx * 0.08 + "s");

      var a = doc.createElement("a");
      a.href = "evidence.html?c=" + encodeURIComponent(item.slug);

      var media = doc.createElement("div");
      media.className = "card__media";
      var ph = (item.photos || [])[0];
      if (ph) {
        var im = doc.createElement("img");
        im.src = String(ph.thumb || ph.src || "").replace(/^\/+/, "");
        im.alt = ph.alt || "";
        im.loading = "lazy";
        im.decoding = "async";
        im.width = ph.thumb ? 640 : ph.width || 800;
        im.height = ph.thumb ? 480 : ph.height || 600;
        media.appendChild(im);
      } else {
        var stub = doc.createElement("div");
        stub.className = "ph";
        media.appendChild(stub);
      }
      a.appendChild(media);

      if (item.projectLabel) {
        var tag = doc.createElement("span");
        tag.className = item.project === "project-2" ? "proj-pill proj-pill--p2" : "proj-pill";
        tag.textContent = item.projectLabel;
        a.appendChild(tag);
      }

      var h = doc.createElement("h2");
      h.textContent = item.title;
      a.appendChild(h);

      if (item.amount) {
        var pm = doc.createElement("p");
        pm.className = "meta";
        pm.textContent = "Rs. " + Math.round(item.amount).toLocaleString("en-US");
        a.appendChild(pm);
      }
      li.appendChild(a);
      homeField.appendChild(li);
    });

    var spent = allReports.reduce(function (acc, x) { return acc + (Number(x.amount) || 0); }, 0);
    if (spent > 0) {
      setText(
        "fieldSum",
        "Rs. " +
          Math.round(spent).toLocaleString("en-US") +
          " spent across " +
          allReports.length +
          (allReports.length === 1 ? " documented activity" : " documented activities") +
          ", each with photographs and redacted receipts."
      );
    }
    var fieldSec = $("field");
    if (fieldSec) fieldSec.hidden = false;
  }
})();
