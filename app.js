/* Ryan Builds: connects the 3D city (city.js) to the page, using agents.json.
   All text is added with textContent, so names in agents.json always show as plain text. */
(function () {
  "use strict";

  var COLOURS = ["#6FD6A2", "#FFC061", "#7DB7F0", "#CB9BEF", "#FF9A6B", "#63D3D0", "#E2D3A0"], HUB = "#F07832";
  var STATUS = [["doing", "Now"], ["done", "Last done"], ["next", "Next"]];
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $("city"), view = $("view"), tag = $("tag"), directory = $("directory"), motion = $("motion");
  var data = null, city = null, open = { district: null, agent: null }, progress = 0, labels = [];
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)"), still = reduce.matches;

  function el(name, props, children) {
    var node = document.createElement(name);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "text") node.textContent = props[k];
      else if (k === "onclick") node.addEventListener("click", props[k]);
      else node.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }
  function agentsIn(id) { return data.agents.filter(function (a) { return a.department === id; }); }
  function district(id) { return data.departments.filter(function (d) { return d.id === id; })[0]; }
  function colour(d) {
    if (d.hub) return HUB;
    return COLOURS[data.departments.filter(function (x) { return !x.hub; }).indexOf(d) % COLOURS.length];
  }

  /* ---------- Directory ---------- */

  function showAll(focusId) {
    open = { district: null, agent: null };
    var rows = data.departments.map(function (d) {
      var n = agentsIn(d.id).length, dot = el("i", { "class": "dot", "aria-hidden": "true" });
      dot.style.backgroundColor = colour(d);
      return el("li", {}, [el("button", { "class": "row", type: "button", "data-id": d.id, onclick: function () { showDistrict(d.id, null, true); toDirectory(); } }, [
        dot, el("strong", { text: d.name }), el("span", { text: d.blurb }), el("span", { "class": "count", text: n + (n === 1 ? " agent" : " agents") })
      ])]);
    });
    view.replaceChildren(
      el("h2", { id: "directory-title", tabindex: "-1", text: "Directory" }),
      el("p", { "class": "lead", text: data.agents.length + " agents in " + data.departments.length + " districts. Pick a district to see who works there." }),
      el("ul", { "class": "rows" }, rows));
    if (focusId) { var b = view.querySelector('[data-id="' + CSS.escape(focusId) + '"]'); if (b) b.focus(); }
    sync();
  }

  function showDistrict(id, agentId, focusTitle) {
    var d = district(id);
    open = { district: id, agent: agentId };
    var rows = agentsIn(id).map(function (a) {
      var detail = el("div", { "class": "detail", id: "detail-" + a.id }, [
        el("p", { text: a.focus }),
        el("dl", {}, STATUS.reduce(function (list, s) {
          return a.status && a.status[s[0]] ? list.concat(el("dt", { text: s[1] }), el("dd", { text: a.status[s[0]] })) : list;
        }, []))
      ]);
      detail.hidden = a.id !== agentId;
      return el("li", {}, [
        el("button", { "class": "row agent", type: "button", "data-agent": a.id, "aria-expanded": String(a.id === agentId), "aria-controls": detail.id,
          onclick: function () { setAgent(open.agent === a.id ? null : a.id); } },
          [el("strong", { text: a.name }), el("span", { text: a.role })]), detail]);
    });
    var title = el("h2", { id: "directory-title", tabindex: "-1", text: d.name });
    view.replaceChildren(
      el("button", { "class": "back", type: "button", text: "All districts", onclick: function () { showAll(id); } }),
      title, el("p", { "class": "lead", text: d.blurb }), el("ul", { "class": "rows" }, rows));
    if (focusTitle) title.focus({ preventScroll: true });
    sync();
  }

  function setAgent(id) {
    open.agent = id;
    view.querySelectorAll("[data-agent]").forEach(function (b) {
      var on = b.getAttribute("data-agent") === id;
      b.setAttribute("aria-expanded", String(on));
      b.parentNode.querySelector(".detail").hidden = !on;
    });
    sync();
  }

  function visit(index) {
    var a = data.agents[index];
    showDistrict(a.department, a.id, true);
    toDirectory();
  }
  // Brings the city and the open district into view together
  function toDirectory() { directory.scrollIntoView({ behavior: still ? "auto" : "smooth" }); }

  /* ---------- City ---------- */

  function sync() {
    if (!city) return;
    var there = progress > 0.35;
    city.select(there ? open.district : null, there && open.agent ? data.agents.findIndex(function (a) { return a.id === open.agent; }) : null);
  }
  function onScroll() {
    progress = Math.max(0, Math.min(1, window.scrollY / Math.max(1, directory.offsetTop)));
    hideTag();
    // With motion off the camera cuts between the two views instead of flying
    if (city) { city.setScroll(still ? Math.round(progress) : progress); sync(); }
  }
  function hideTag() { tag.hidden = true; canvas.classList.remove("over"); if (city) city.hover(-1); }

  function makeLabels() {
    city.districts.forEach(function (d) {
      labels.push({ node: el("span", { "class": "label", text: district(d.id).name }), district: d.id, x: d.x, y: d.top, z: d.z });
    });
    city.towers.forEach(function (t) {
      var a = data.agents[t.id];
      labels.push({ node: el("span", { "class": "label", text: a.name }), district: a.department, agent: a.id, x: t.x, y: t.h + 3, z: t.z });
    });
    labels.forEach(function (l) { $("labels").appendChild(l.node); });
  }
  function placeLabels() {
    var there = progress > 0.6;
    labels.forEach(function (l) {
      var on = there && (l.agent ? l.district === open.district : !open.district);
      if (on) {
        var p = city.project(l.x, l.y, l.z);
        on = p.depth > 0;
        l.node.style.transform = "translate(" + p.x.toFixed(1) + "px," + p.y.toFixed(1) + "px) translate(-50%,-100%)";
      }
      l.node.classList.toggle("on", on);
      l.node.classList.toggle("current", !!l.agent && l.agent === open.agent);
    });
  }

  // Without 3D, a still picture of the city takes its place, with a note saying why
  function no3d(on) { document.documentElement.classList.toggle("no-3d", on); $("no-city").hidden = !on; motion.hidden = on; }

  function startCity() {
    try { city = window.createCity(canvas, data, { still: still, onFrame: function () { if (city) placeLabels(); }, onFail: function () { no3d(true); }, onBack: function () { no3d(false); } }); }
    catch (e) { console.warn("The 3D city could not start:", e); }
    if (!city) { no3d(true); return; }
    makeLabels();

    var from = null, moved = false;
    canvas.addEventListener("pointerdown", function (e) { if (e.button) return; from = { x: e.clientX, y: e.clientY }; moved = false; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", function (e) {
      if (from) {
        var dx = e.clientX - from.x, dy = e.clientY - from.y;
        if (!moved && Math.hypot(dx, dy) < 6) return;
        moved = true; hideTag(); canvas.classList.add("dragging");
        city.drag(dx, e.pointerType === "touch" ? 0 : dy); from = { x: e.clientX, y: e.clientY };
        return;
      }
      if (e.pointerType === "touch") return;
      var i = city.pick(e.clientX, e.clientY);
      if (i < 0) { hideTag(); return; }
      city.hover(i); canvas.classList.add("over");
      tag.firstChild.textContent = data.agents[i].name; tag.lastChild.textContent = data.agents[i].role; tag.hidden = false;
      var x = Math.min(e.clientX + 16, window.innerWidth - tag.offsetWidth - 12), y = Math.max(12, e.clientY - tag.offsetHeight - 12);
      tag.style.transform = "translate(" + x + "px," + y + "px)";
    });
    canvas.addEventListener("pointerup", function (e) {
      if (from && !moved) { var i = city.pick(e.clientX, e.clientY); hideTag(); if (i > -1) visit(i); }
      from = null; canvas.classList.remove("dragging");
    });
    canvas.addEventListener("pointercancel", function () { from = null; canvas.classList.remove("dragging"); });
    canvas.addEventListener("pointerleave", function () { if (!from) hideTag(); });

    function setStill(v) { still = v; document.documentElement.classList.toggle("still", v); motion.textContent = v ? "Play motion" : "Pause motion"; city.setStill(v); onScroll(); }
    motion.hidden = false; setStill(still);
    motion.addEventListener("click", function () { setStill(!still); });
    reduce.addEventListener("change", function () { setStill(reduce.matches); });
  }

  /* ---------- Start ---------- */

  fetch("agents.json").then(function (r) { if (!r.ok) throw new Error("agents.json returned " + r.status); return r.json(); }).then(function (json) {
    data = json;
    if (/^https:\/\/github\.com\//.test(data.site.repoUrl || "")) document.querySelectorAll(".repo-link").forEach(function (a) { a.href = data.site.repoUrl; a.hidden = false; });
    if (data.site.statusUpdated) $("updated").textContent = "Agent notes updated " + data.site.statusUpdated + ".";
    $("count").textContent = data.agents.length;
    showAll(); startCity(); onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
  }).catch(function (e) {
    console.error(e);
    document.documentElement.classList.add("no-3d");
    var m = $("message"); if (m) m.textContent = "The directory could not load. Reload the page to try again.";
  });
})();
