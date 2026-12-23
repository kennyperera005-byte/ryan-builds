/* The 3D city. Plain WebGL2, no libraries.
   createCity(canvas, data) lays out one tower per agent, seven districts around a
   central hub, and fills the blocks between them. It returns a small control object
   that app.js uses to move the camera, highlight towers and place labels. */
(function () {
  "use strict";

  var TAU = Math.PI * 2;
  var HUB_COLOUR = [0.94, 0.42, 0.16];
  var COLOURS = [
    [0.38, 0.82, 0.60], [1.00, 0.72, 0.32], [0.42, 0.68, 0.98], [0.76, 0.55, 0.96],
    [1.00, 0.50, 0.32], [0.32, 0.80, 0.80], [0.88, 0.80, 0.58]
  ];
  // Where a district's towers stand: [distance from the centre, angle offset]
  var PLOTS = [[18.5, 0], [26, -0.2], [26, 0.2], [34.5, 0], [34, -0.27], [34, 0.27]];

  /* ---------- Shaders ---------- */

  var SKY = `
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    vec3 skyColour(vec3 d){
      float h = max(d.y, 0.0);
      vec3 c = mix(vec3(0.022, 0.017, 0.016), vec3(0.008, 0.007, 0.007), smoothstep(0.0, 0.5, h));
      float side = 0.62 + 0.38 * dot(normalize(d.xz + 1e-4), normalize(vec2(-0.7, -0.7)));
      return c + vec3(0.21, 0.072, 0.026) * exp(-h * 10.0) * side + vec3(0.035, 0.012, 0.010) * exp(-h * 3.0) * side;
    }`;

  var CITY_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 a_pos;
    layout(location=1) in vec2 a_face;
    layout(location=2) in vec4 i_a;
    layout(location=3) in vec4 i_b;
    layout(location=4) in vec4 i_c;
    layout(location=5) in vec4 i_d;
    uniform mat4 u_vp;
    uniform float u_time, u_rise, u_flip;
    out vec3 v_world; out vec3 v_local; out vec2 v_uv; out vec3 v_size;
    flat out vec4 v_c; flat out vec4 v_d; flat out float v_face;
    void main(){
      float k = mix(1.0, i_b.w, a_pos.y);
      vec3 p = vec3(a_pos.x * i_b.x * k, i_a.y + a_pos.y * i_b.y, a_pos.z * i_b.z * k);
      float height = p.y, rot = i_a.w;
      vec2 at = i_a.xz;
      if (i_d.x > 1.5 && i_d.x < 2.5) {            // flyers circle the city
        rot = i_a.z + u_time * i_c.w / i_a.x;
        at = vec2(cos(rot), sin(rot)) * i_a.x;
      } else {
        float t = clamp(u_rise * 1.9 - i_d.w, 0.0, 1.0);
        p.y *= 1.0 - pow(1.0 - t, 3.0);
      }
      float c = cos(rot), s = sin(rot);
      vec3 w = vec3(c * p.x - s * p.z + at.x, p.y * u_flip, s * p.x + c * p.z + at.y);
      v_world = w; v_local = a_pos; v_size = i_b.xyz; v_c = i_c; v_d = i_d; v_face = a_face.x;
      float u = a_face.x < 0.5 ? a_pos.z * i_b.z : (a_face.x < 1.5 ? a_pos.x * i_b.x : a_face.y * i_b.x * 3.1416);
      v_uv = vec2(u + 40.0, height);
      gl_Position = u_vp * vec4(w, 1.0);
    }`;

  var CITY_FS = `#version 300 es
    precision highp float;
    in vec3 v_world; in vec3 v_local; in vec2 v_uv; in vec3 v_size;
    flat in vec4 v_c; flat in vec4 v_d; flat in float v_face;
    uniform vec3 u_eye; uniform float u_agent, u_district, u_focus, u_fog;
    out vec4 o;
    ${SKY}
    void main(){
      vec3 ray = v_world - u_eye; float dist = length(ray); ray /= dist;
      vec3 n = normalize(cross(dFdx(v_world), dFdy(v_world)));
      if (dot(n, ray) > 0.0) n = -n;
      bool agent = v_d.x > 0.5 && v_d.x < 1.5;
      vec3 accent = v_c.rgb;
      vec3 base = agent ? mix(vec3(0.050, 0.041, 0.037), accent, 0.085) : vec3(0.036, 0.030, 0.028);
      vec3 col = base * (0.5 + 2.6 * max(dot(n, normalize(vec3(-0.7, 0.35, -0.7))), 0.0) * vec3(1.0, 0.58, 0.36)
                             + 1.1 * max(dot(n, normalize(vec3(0.6, 0.5, 0.5))), 0.0) * vec3(0.62, 0.74, 1.0));
      vec3 glow = vec3(0.0);
      if (v_d.x > 1.5) {
        glow = accent * (v_d.x > 2.5 ? 1.0 : 2.2);
      } else if (v_face != 2.0) {
        vec2 cell = agent ? vec2(0.52, 0.74) : vec2(0.62, 0.92);
        vec2 g = v_uv / cell; vec2 id = floor(g); vec2 f = fract(g);
        float px = max(fwidth(g.x), fwidth(g.y));
        float detail = 1.0 - smoothstep(0.35, 1.3, px);
        float r = hash(id + v_c.w * 91.7 + v_face * 17.0);
        float floorLit = step(0.72, hash(vec2(id.y, v_c.w * 37.0)));
        float share = agent ? 0.56 : 0.24;
        float lit = max(step(1.0 - share, r), floorLit * step(0.25, r) * (agent ? 1.0 : 0.6));
        vec2 e = vec2(px) * 0.7 + 0.02;
        vec2 m = smoothstep(vec2(0.16, 0.24) - e, vec2(0.16, 0.24) + e, f) * (1.0 - smoothstep(vec2(0.84, 0.76) - e, vec2(0.84, 0.76) + e, f));
        float win = mix(share * 0.36, m.x * m.y * lit, detail);
        vec3 warm = mix(vec3(1.0, 0.62, 0.30), vec3(1.0, 0.86, 0.66), hash(id.yx + v_c.w));
        vec3 tone = agent ? mix(warm, accent, step(0.5, hash(id + 7.0)) * 0.8) : warm * 0.62;
        glow += tone * win * (0.45 + 0.75 * hash(id + 3.0));
        glow += vec3(0.62, 0.25, 0.09) * exp(-abs(v_world.y) * 0.85) * 0.22;
      }
      if (agent) {                                  // lit edges mark an agent's tower
        float top = v_size.y * (1.0 - v_local.y);
        float w = max(0.09, dist * 0.0011);
        float line = v_face == 2.0 ? 0.0 : 1.0 - smoothstep(w, w * 1.7, top);
        if (v_face != 3.0) {
          vec2 side = (0.5 - abs(v_local.xz)) * v_size.xz;
          float corner = v_face == 2.0 ? min(side.x, side.y) : (v_face < 0.5 ? side.y : side.x);
          line = max(line, (1.0 - smoothstep(w * 0.7, w * 1.3, corner)) * (v_face == 2.0 ? 1.0 : 0.6));
        }
        glow += accent * line * 0.8;
      }
      if (u_district > -0.5) {
        float mine = abs(v_d.z - u_district) < 0.5 ? 1.0 : 0.0;
        float k = mix(0.34, 1.12, mine);
        if (u_agent > -0.5 && mine > 0.5) k = abs(v_d.y - u_agent) < 0.5 ? 1.55 : 0.6;
        k = mix(1.0, k, u_focus); glow *= k; col *= mix(1.0, k, 0.5);
      } else if (u_agent > -0.5 && abs(v_d.y - u_agent) < 0.5) { glow *= 1.0 + 0.7 * u_focus; col *= 1.6; }
      col += glow;
      float fog = 1.0 - exp(-pow(dist * u_fog, 2.2));
      o = vec4(mix(col, skyColour(vec3(ray.x, 0.01, ray.z)), fog), 1.0);
    }`;

  var GROUND_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec2 a_pos; uniform mat4 u_vp; out vec2 v_xz;
    void main(){ v_xz = a_pos * 420.0; gl_Position = u_vp * vec4(v_xz.x, 0.0, v_xz.y, 1.0); }`;

  var GROUND_FS = `#version 300 es
    precision highp float;
    in vec2 v_xz; out vec4 o;
    uniform vec3 u_eye; uniform float u_time, u_fog, u_district, u_focus, u_rise; uniform vec3 u_colours[7];
    ${SKY}
    const float TAU = 6.2831853;
    // One road: d = distance from its middle, s = distance along it
    vec3 road(float d, float s, float w, float px, float seed){
      float body = 1.0 - smoothstep(w - px, w + px, abs(d));
      float lane = d > 0.0 ? 1.0 : -1.0;
      float x = s * 0.11 - lane * u_time * 0.55 + seed;
      float slot = floor(x), f = fract(x);
      float on = step(0.42, hash(vec2(slot, seed + lane)));
      float car = on * smoothstep(0.0, 0.32, f) * (1.0 - smoothstep(0.32, 0.36, f));
      if (lane < 0.0) car = on * smoothstep(0.36, 0.32, 1.0 - f) * smoothstep(0.0, 0.32, 1.0 - f);
      float width = max(0.13, px * 0.8);
      float beam = (1.0 - smoothstep(width * 0.4, width * 1.5, abs(abs(d) - w * 0.45)));
      vec3 tint = lane > 0.0 ? vec3(1.0, 0.80, 0.55) : vec3(1.0, 0.30, 0.08);
      return body * vec3(0.040, 0.030, 0.026) + tint * car * beam * 1.35 * min(1.0, 0.4 / max(px, 0.4));
    }
    void main(){
      vec3 ray = vec3(v_xz.x, 0.0, v_xz.y) - u_eye; float dist = length(ray); ray /= dist;
      float r = length(v_xz), a = atan(v_xz.y, v_xz.x);
      float px = max(fwidth(v_xz.x), fwidth(v_xz.y));
      float sector = TAU / 7.0, k = floor(a / sector + 0.5);
      float inside = a - k * sector;                          // angle from the district's middle
      float edge = (sector * 0.5 - abs(inside)) * r * sign(inside);
      float idx = mod(k + 7.0, 7.0);
      vec3 col = vec3(0.017, 0.014, 0.013);
      if (r > 12.5 && r < 42.0) {
        float mine = abs(idx - u_district) < 0.5 ? 1.0 : 0.0;
        col += u_colours[int(idx)] * (0.012 + 0.05 * mine * u_focus);
      }
      vec3 lines = vec3(0.0);
      if (r > 11.0) lines += road(edge, r, 1.0, px, k);
      lines += road(r - 11.0, a * 11.0, 1.0, px, 11.0);
      lines += road(r - 42.0, a * 42.0, 1.2, px, 23.0);
      lines += road(r - 66.0, a * 66.0, 1.0, px, 37.0);
      col += lines * u_rise;
      float fog = 1.0 - exp(-pow(dist * u_fog, 2.2));
      float open = clamp(length(lines) * 3.0, 0.0, 1.0);
      float fres = pow(1.0 - max(-ray.y, 0.0), 3.0);
      o = vec4(mix(col, skyColour(vec3(ray.x, 0.01, ray.z)), fog), max(mix(0.95, 0.66, fres), max(fog, open)));
    }`;

  var QUAD_VS = `#version 300 es
    precision highp float;
    layout(location=0) in vec2 a_pos; out vec2 v_uv;
    void main(){ v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;

  var SKY_FS = `#version 300 es
    precision highp float;
    in vec2 v_uv; out vec4 o; uniform mat4 u_inv; uniform vec3 u_eye;
    ${SKY}
    void main(){
      vec4 p = u_inv * vec4(v_uv * 2.0 - 1.0, 1.0, 1.0);
      vec3 d = normalize(p.xyz / p.w - u_eye);
      vec2 g = vec2(atan(d.z, d.x) * 60.0, d.y * 70.0); vec2 id = floor(g);
      float s = step(0.965, hash(id)) * (1.0 - smoothstep(0.03, 0.10, length(fract(g) - 0.5)));
      o = vec4(skyColour(d) + vec3(0.7, 0.66, 0.6) * s * smoothstep(0.08, 0.35, d.y), 1.0);
    }`;

  var BLUR_FS = `#version 300 es
    precision highp float;
    in vec2 v_uv; out vec4 o; uniform sampler2D u_tex; uniform vec2 u_step; uniform float u_cut;
    void main(){
      vec3 c = vec3(0.0); float w[5] = float[5](0.227, 0.1946, 0.1216, 0.0541, 0.0162);
      for (int i = -4; i <= 4; i++) c += max(texture(u_tex, v_uv + u_step * float(i)).rgb - u_cut, 0.0) * w[abs(i)];
      o = vec4(c, 1.0);
    }`;

  var FINAL_FS = `#version 300 es
    precision highp float;
    in vec2 v_uv; out vec4 o; uniform sampler2D u_tex, u_bloom;
    void main(){
      vec3 c = texture(u_tex, v_uv).rgb + texture(u_bloom, v_uv).rgb * 0.75;
      c = 1.0 - exp(-c * 1.5);
      c = pow(c, vec3(1.04));
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      o = vec4(c + (n - 0.5) / 255.0, 1.0);
    }`;

  /* ---------- Small maths helpers (column-major matrices) ---------- */

  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  // The shift slides the picture sideways or up, so the city can sit beside the text
  function perspective(fov, aspect, near, far, sx, sy) {
    var f = 1 / Math.tan(fov / 2);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, -sx, -sy, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
  }
  function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function lookAt(e, t) {
    var z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
  }
  function invert(m) {
    var a = [], i, j, k;
    for (i = 0; i < 4; i++) { a[i] = []; for (j = 0; j < 4; j++) { a[i][j] = m[j * 4 + i]; a[i][j + 4] = i === j ? 1 : 0; } }
    for (i = 0; i < 4; i++) {
      var p = i;
      for (j = i + 1; j < 4; j++) if (Math.abs(a[j][i]) > Math.abs(a[p][i])) p = j;
      var tmp = a[i]; a[i] = a[p]; a[p] = tmp;
      var d = a[i][i] || 1e-9;
      for (k = 0; k < 8; k++) a[i][k] /= d;
      for (j = 0; j < 4; j++) if (j !== i) { var f = a[j][i]; for (k = 0; k < 8; k++) a[j][k] -= f * a[i][k]; }
    }
    var o = new Float32Array(16);
    for (i = 0; i < 4; i++) for (j = 0; j < 4; j++) o[j * 4 + i] = a[i][j + 4];
    return o;
  }

  /* ---------- Layout: what stands where ---------- */

  function plan(data) {
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    var boxes = [], rounds = [], towers = [];
    var hub = data.departments.filter(function (d) { return d.hub; })[0] || data.departments[0];
    var outer = data.departments.filter(function (d) { return d !== hub; }).slice(0, 7);

    function part(list, x, y, z, rot, w, h, d, taper, colour, s, kind, agent, district) {
      var delay = Math.min(0.85, Math.hypot(x, z) / 100);
      list.push([x, y, z, rot, w, h, d, taper, colour[0], colour[1], colour[2], s, kind, agent, district, delay]);
    }

    // Six tower types, stacked from boxes and round sections
    function tower(x, z, rot, h, w, type, colour, id, district) {
      var s = rnd();
      function box(y, bw, bh, bd, taper) { part(boxes, x, y, z, rot, bw, bh, bd, taper || 1, colour, s, 1, id, district); }
      function round(y, bw, bh, taper) { part(rounds, x, y, z, rot, bw, bh, bw, taper || 1, colour, s, 1, id, district); }
      function mast(y, mh) { part(boxes, x, y, z, rot, 0.12, mh, 0.12, 0.4, colour, s, 3, id, district); }
      part(rounds, x, 0, z, rot, w * 2.1, 0.14, w * 2.1, 1, [colour[0] * 0.22, colour[1] * 0.22, colour[2] * 0.22], s, 3, id, district);
      if (type === 0) { box(0, w, h * 0.55, w); box(h * 0.55, w * 0.76, h * 0.29, w * 0.76); box(h * 0.84, w * 0.48, h * 0.16, w * 0.48); mast(h, h * 0.16); }
      if (type === 1) { round(0, w * 1.12, h * 0.9, 0.94); round(h * 0.9, w * 0.8, h * 0.1, 0.5); }
      if (type === 2) { box(0, w * 1.15, h, w * 1.15, 0.52); mast(h, h * 0.2); }
      if (type === 3) {
        var ox = Math.cos(rot + Math.PI / 2) * w * 0.36, oz = Math.sin(rot + Math.PI / 2) * w * 0.36;
        part(boxes, x + ox, 0, z + oz, rot, w * 0.95, h, w * 0.5, 1, colour, s, 1, id, district);
        part(boxes, x - ox, 0, z - oz, rot, w * 0.95, h * 0.78, w * 0.5, 1, colour, s + 0.3, 1, id, district);
        part(boxes, x, h * 0.5, z, rot, w * 0.5, h * 0.06, w * 0.5, 1, colour, s, 1, id, district);
      }
      if (type === 4) { round(0, w * 0.86, h, 1.22); round(h, w * 1.06, h * 0.05, 0.9); }
      if (type === 5) { box(0, w * 1.25, h * 0.4, w * 0.95); box(h * 0.4, w * 0.82, h * 0.6, w * 0.82, 0.72); }
      towers.push({ id: id, x: x, z: z, h: h, r: w * 0.7, district: district });
    }

    var hubAgents = data.agents.filter(function (a) { return a.department === hub.id; });
    hubAgents.forEach(function (a, i) {
      var id = data.agents.indexOf(a);
      if (i > 0) { var t = i * TAU / hubAgents.length; tower(Math.cos(t) * 6.5, Math.sin(t) * 6.5, t, 11, 2.6, i % 6, HUB_COLOUR, id, 7); return; }
      // The hub: one tall spire everything else is built around
      part(rounds, 0, 0, 0, 0, 13, 0.5, 13, 0.94, HUB_COLOUR, 0.1, 1, id, 7);
      part(rounds, 0, 0.5, 0, 0, 7.4, 6, 7.4, 0.86, HUB_COLOUR, 0.2, 1, id, 7);
      part(boxes, 0, 6.5, 0, 0.4, 4.4, 13, 4.4, 0.8, HUB_COLOUR, 0.3, 1, id, 7);
      part(boxes, 0, 19.5, 0, 0.4, 3, 8, 3, 0.62, HUB_COLOUR, 0.4, 1, id, 7);
      part(rounds, 0, 15.6, 0, 0, 7.6, 0.28, 7.6, 1, HUB_COLOUR, 0.5, 3, id, 7);
      part(boxes, 0, 27.5, 0, 0.4, 0.34, 8, 0.34, 0.2, HUB_COLOUR, 0.6, 3, id, 7);
      towers.push({ id: id, x: 0, z: 0, h: 27.5, r: 3.4, district: 7 });
    });

    var districts = [{ id: hub.id, index: 7, x: 0, z: 0, top: 36, angle: 0.6 }];
    outer.forEach(function (dept, i) {
      var angle = i * TAU / 7, top = 0;
      data.agents.filter(function (a) { return a.department === dept.id; }).slice(0, 6).forEach(function (a, j, all) {
        var plot = all.length === 2 ? [[24, -0.17], [27, 0.17]][j] : PLOTS[j];
        var t = angle + plot[1], h = 10.5 + rnd() * 7.5;
        top = Math.max(top, h);
        tower(Math.cos(t) * plot[0], Math.sin(t) * plot[0], t, h, 2.9 + rnd() * 0.6, (i * 2 + j) % 6, COLOURS[i], data.agents.indexOf(a), i);
      });
      districts.push({ id: dept.id, index: i, x: Math.cos(angle) * 27, z: Math.sin(angle) * 27, top: top + 4, angle: angle });
    });

    // Ordinary blocks fill the streets, lower and quieter than the agents' towers
    var grey = [1, 0.7, 0.45];
    for (var r = 14.5; r < 108; r += r < 66 ? 3.5 : 5) {
      if (Math.abs(r - 42) < 2.6 || Math.abs(r - 66) < 2.4) continue;
      var lots = Math.floor(TAU * r / (r < 66 ? 3.6 : 5.6));
      for (var n = 0; n < lots; n++) {
        var t = n / lots * TAU, sector = TAU / 7;
        var off = (sector / 2 - Math.abs(t - Math.floor(t / sector + 0.5) * sector)) * r;
        if (off < 2.5 || rnd() < 0.1 + r / 420) continue;
        var x = Math.cos(t) * r, z = Math.sin(t) * r;
        if (towers.some(function (b) { return Math.hypot(b.x - x, b.z - z) < 4.7; })) continue;
        var tall = Math.max(0, 1 - Math.abs(r - 30) / 45), h = 1.1 + rnd() * rnd() * (3 + tall * 6.5), w = 1.7 + rnd() * 1.1;
        var q = Math.floor(t / sector + 0.5) % 7;
        part(boxes, x, 0, z, t, w, h, 1.7 + rnd() * 1.1, 1, grey, rnd(), 0, -1, r < 42 ? q : -1);
        if (h > 4.6) part(boxes, x, h, z, t, w * 0.6, 0.9, 1, 1, grey, rnd(), 0, -1, r < 42 ? q : -1);
      }
    }
    // Small craft flying slow circles above the roads
    for (var f = 0; f < 34; f++) {
      var ring = [11, 42, 42, 66][f % 4] + (rnd() - 0.5) * 2, way = f % 2 ? 1 : -1;
      var c = f % 2 ? [1, 0.8, 0.58] : [1, 0.4, 0.14];
      boxes.push([ring, 0, rnd() * TAU, 0, 0.16, 0.12, 0.85, 1, c[0], c[1], c[2], way * (3 + rnd() * 3), 2, -1, -1, 0]);
      boxes[boxes.length - 1][1] = 6 + rnd() * 9;
    }
    return { boxes: boxes, rounds: rounds, towers: towers, districts: districts };
  }

  /* ---------- Geometry ---------- */

  function boxGeometry() {
    var v = [];
    function quad(a, b, c, d, face) { [a, b, c, a, c, d].forEach(function (p) { v.push(p[0], p[1], p[2], face, 0); }); }
    var h = 0.5;
    [-h, h].forEach(function (x) { quad([x, 0, -h], [x, 0, h], [x, 1, h], [x, 1, -h], 0); });
    [-h, h].forEach(function (z) { quad([-h, 0, z], [h, 0, z], [h, 1, z], [-h, 1, z], 1); });
    quad([-h, 1, -h], [h, 1, -h], [h, 1, h], [-h, 1, h], 2);
    return new Float32Array(v);
  }
  function roundGeometry(n) {
    var v = [];
    for (var i = 0; i < n; i++) {
      var a = i / n * TAU, b = (i + 1) / n * TAU;
      var A = [Math.cos(a) / 2, Math.sin(a) / 2], B = [Math.cos(b) / 2, Math.sin(b) / 2];
      [[A, 0, i], [B, 0, i + 1], [B, 1, i + 1], [A, 0, i], [B, 1, i + 1], [A, 1, i]].forEach(function (p) { v.push(p[0][0], p[1], p[0][1], 3, p[2] / n); });
      v.push(0, 1, 0, 2, 0, A[0], 1, A[1], 2, 0, B[0], 1, B[1], 2, 0);
    }
    return new Float32Array(v);
  }

  /* ---------- The city ---------- */

  window.createCity = function (canvas, data, options) {
    var gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl) return null;
    var city = plan(data), hdr = false;

    function program(vs, fs) {
      var p = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) {
        var sh = gl.createShader(s[0]);
        gl.shaderSource(sh, s[1]); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh));
        gl.attachShader(p, sh);
      });
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
      var cache = {};
      return { use: function () { gl.useProgram(p); }, at: function (n) { return n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(p, n)); } };
    }

    var P, quad, meshes, target = null, dead = false;
    function build() {
      hdr = !!gl.getExtension("EXT_color_buffer_float");    // asked again if the browser resets the graphics
      gl.getExtension("OES_texture_float_linear");
      P = {
        city: program(CITY_VS, CITY_FS), ground: program(GROUND_VS, GROUND_FS), sky: program(QUAD_VS, SKY_FS),
        blur: program(QUAD_VS, BLUR_FS), final: program(QUAD_VS, FINAL_FS)
      };
      quad = gl.createVertexArray(); gl.bindVertexArray(quad);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      meshes = [[boxGeometry(), city.boxes], [roundGeometry(28), city.rounds]].map(function (m) {
        var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, m[0], gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([].concat.apply([], m[1])), gl.STATIC_DRAW);
        for (var i = 0; i < 4; i++) {
          gl.enableVertexAttribArray(2 + i); gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, 64, i * 16); gl.vertexAttribDivisor(2 + i, 1);
        }
        return { vao: vao, verts: m[0].length / 5, count: m[1].length };
      });
      target = null;
    }

    function texture(w, h) {
      var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      var f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { tex: t, fbo: f, w: w, h: h };
    }
    function resize() {
      var w = Math.max(2, Math.round(canvas.clientWidth * ratio)), h = Math.max(2, Math.round(canvas.clientHeight * ratio));
      if (target && target.w === w && target.h === h) return;
      if (target) {
        [target.scene, target.a, target.b].forEach(function (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); });
        gl.deleteFramebuffer(target.fbo); gl.deleteRenderbuffer(target.colour); gl.deleteRenderbuffer(target.depth);
      }
      canvas.width = w; canvas.height = h;
      var samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
      var fbo = gl.createFramebuffer(), colour = gl.createRenderbuffer(), depth = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, hdr ? gl.RGBA16F : gl.RGBA8, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
        if (!hdr) throw new Error("This graphics card can't draw the city.");
        hdr = false; canvas.width = 0; target = null; return resize();    // try again with simpler colours
      }
      var bw = Math.max(1, w >> 2), bh = Math.max(1, h >> 2);
      target = { w: w, h: h, fbo: fbo, colour: colour, depth: depth, scene: texture(w, h), a: texture(bw, bh), b: texture(bw, bh) };
    }

    /* ---------- Camera ---------- */

    var maxRatio = Math.min(window.devicePixelRatio || 1, 2), ratio = maxRatio;
    var still = !!options.still, scroll = 0, selected = { district: null, tower: null }, hovered = -1;
    var spin = 0, turn = 0, tilt = 0, rise = still ? 1 : 0, clock = 0, focus = 0, lit = { agent: -1, district: -1 };
    var cam = null, vp = null, inv = null, eye = [0, 0, 0];

    function lerp(a, b, t) { return a + (b - a) * t; }
    function goal() {
      var portrait = canvas.clientWidth < 820, g;
      if (selected.district) {
        var d = selected.district, t = selected.tower;
        g = d.index === 7
          ? { yaw: 0.6 + turn, pitch: 0.42, dist: 62, x: 0, y: 13, z: 0 }
          : { yaw: d.angle + turn, pitch: 0.66, dist: 66, x: d.x, y: 6, z: d.z };
        if (t && d.index !== 7) { g.dist = 54; g.x = lerp(d.x, t.x, 0.4); g.z = lerp(d.z, t.z, 0.4); g.y = 7; }
      } else {
        var s = scroll * scroll * (3 - 2 * scroll);
        g = { yaw: 0.62 + spin + turn, pitch: lerp(0.25, 0.86, s), dist: lerp(72, 110, s), x: 0, y: lerp(11, 2, s), z: 0 };
      }
      g.pitch = Math.max(0.12, Math.min(1.35, g.pitch + tilt));
      if (portrait) {
        g.dist *= selected.district ? 1.35 : lerp(1.35, 1.8, scroll);
        g.sx = 0; g.sy = lerp(-0.34, 0.52, selected.district && scroll < 0.5 ? 0.9 : scroll);
      } else { g.sx = lerp(0.4, 0.43, scroll); g.sy = lerp(-0.2, 0, scroll); }
      return g;
    }
    function moveCamera(dt) {
      var g = goal();
      if (!cam || still) cam = g;
      else {
        var k = 1 - Math.exp(-dt * 3.4), dy = ((g.yaw - cam.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI;
        cam.yaw += dy * k;
        ["pitch", "dist", "x", "y", "z", "sx", "sy"].forEach(function (n) { cam[n] += (g[n] - cam[n]) * k; });
      }
      var c = Math.cos(cam.pitch) * cam.dist;
      eye = [cam.x + c * Math.cos(cam.yaw), cam.y + Math.sin(cam.pitch) * cam.dist, cam.z + c * Math.sin(cam.yaw)];
      vp = mul(perspective(0.72, canvas.clientWidth / Math.max(1, canvas.clientHeight), 1, 900, cam.sx, cam.sy), lookAt(eye, [cam.x, cam.y, cam.z]));
      inv = invert(vp);
    }

    /* ---------- Drawing ---------- */

    function drawCity(flip) {
      gl.uniform1f(P.city.at("u_flip"), flip);
      meshes.forEach(function (m) { gl.bindVertexArray(m.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.verts, m.count); });
    }
    function drawQuad() { gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }

    function draw() {
      resize();
      var fog = 1 / (cam.dist * 2.1), colours = new Float32Array([].concat.apply([], COLOURS));
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.w, target.h);
      gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      P.sky.use(); gl.uniformMatrix4fv(P.sky.at("u_inv"), false, inv); gl.uniform3fv(P.sky.at("u_eye"), eye); drawQuad();

      gl.enable(gl.DEPTH_TEST);
      P.city.use();
      gl.uniformMatrix4fv(P.city.at("u_vp"), false, vp); gl.uniform3fv(P.city.at("u_eye"), eye);
      gl.uniform1f(P.city.at("u_time"), clock); gl.uniform1f(P.city.at("u_rise"), rise); gl.uniform1f(P.city.at("u_fog"), fog);
      gl.uniform1f(P.city.at("u_agent"), lit.agent); gl.uniform1f(P.city.at("u_district"), lit.district); gl.uniform1f(P.city.at("u_focus"), focus);
      drawCity(-1);                                 // the reflection, seen through the wet ground
      P.ground.use(); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniformMatrix4fv(P.ground.at("u_vp"), false, vp); gl.uniform3fv(P.ground.at("u_eye"), eye);
      gl.uniform1f(P.ground.at("u_time"), clock); gl.uniform1f(P.ground.at("u_fog"), fog); gl.uniform1f(P.ground.at("u_rise"), rise);
      gl.uniform1f(P.ground.at("u_district"), lit.district); gl.uniform1f(P.ground.at("u_focus"), focus);
      gl.uniform3fv(P.ground.at("u_colours"), colours);
      drawQuad(); gl.disable(gl.BLEND);
      P.city.use(); drawCity(1);

      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.scene.fbo);
      gl.blitFramebuffer(0, 0, target.w, target.h, 0, 0, target.w, target.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      P.blur.use(); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(P.blur.at("u_tex"), 0);
      [[target.scene, target.a, 1, 0, 0.5], [target.a, target.b, 0, 1, 0], [target.b, target.a, 2.2, 0, 0], [target.a, target.b, 0, 2.2, 0]].forEach(function (b) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, b[1].fbo); gl.viewport(0, 0, b[1].w, b[1].h);
        gl.bindTexture(gl.TEXTURE_2D, b[0].tex);
        gl.uniform2f(P.blur.at("u_step"), b[2] / b[1].w, b[3] / b[1].h); gl.uniform1f(P.blur.at("u_cut"), b[4]);
        drawQuad();
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, target.w, target.h);
      P.final.use(); gl.uniform1i(P.final.at("u_tex"), 0); gl.uniform1i(P.final.at("u_bloom"), 1);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, target.b.tex);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, target.scene.tex);
      drawQuad();
    }

    var lost = 0, frame = 0, last = 0, slow = 0, smooth = 0, frames = 0, tries = 0;
    // Slower computers draw fewer pixels so movement stays smooth, but never fewer than a normal
    // screen has. Stutters while the page loads don't count, and sharpness returns once it can.
    function sharpen(raw) {
      if (frames < 60) return;
      slow = raw > 0.04 ? slow + 1 : Math.max(0, slow - 0.5);
      smooth = raw < 0.036 ? smooth + 1 : 0;
      if (slow > 24 && ratio > 1) { ratio = Math.max(1, ratio * 0.8); slow = smooth = 0; tries++; }
      else if (smooth > 150 && ratio < maxRatio && tries < 4) { ratio = Math.min(maxRatio, ratio * 1.25); smooth = 0; }
    }
    function tick(now) {
      frame = 0;
      if (dead) return;
      var raw = last ? (now - last) / 1000 : 0.016, dt = Math.min(raw, 0.05);
      last = now;
      if (!still) {
        clock += dt;
        if (!selected.district) spin += dt * 0.022;
        rise = Math.min(1, rise + dt / 2.2);
        if (raw < 0.2) { frames++; sharpen(raw); }
      }
      var want = selected.district ? { agent: selected.tower ? selected.tower.id : -1, district: selected.district.index } : { agent: hovered, district: -1 };
      var any = want.agent > -1 || want.district > -1;
      if (any) lit = want;
      focus = still ? (any ? 1 : 0) : focus + ((any ? 1 : 0) - focus) * (1 - Math.exp(-dt * 7));
      if (!any && focus < 0.01) lit = want;
      moveCamera(dt);
      try { draw(); } catch (e) { dead = true; console.warn("The 3D city stopped:", e); options.onFail(); return; }
      if (options.onFrame) options.onFrame();
      if (!still) request();
    }
    function request() { if (!frame && !dead && !document.hidden) frame = requestAnimationFrame(tick); }

    canvas.addEventListener("webglcontextlost", function (e) {
      e.preventDefault(); dead = true;
      lost = setTimeout(options.onFail, 2500);    // the browser usually gives the graphics back within a moment
    });
    canvas.addEventListener("webglcontextrestored", function () {
      clearTimeout(lost);
      try { build(); } catch (e) { options.onFail(); return; }
      dead = false; options.onBack(); request();
    });
    document.addEventListener("visibilitychange", function () { last = 0; request(); });
    window.addEventListener("resize", request);
    build(); request();

    function districtOf(id) { return city.districts.filter(function (d) { return d.id === id; })[0] || null; }
    function towerOf(i) { return city.towers.filter(function (t) { return t.id === i; })[0] || null; }

    return {
      districts: city.districts, towers: city.towers,
      setStill: function (v) { still = v; if (v) { rise = 1; ratio = maxRatio; } last = 0; request(); },
      setScroll: function (v) { scroll = v; request(); },
      select: function (districtId, agentIndex) {
        var d = districtId ? districtOf(districtId) : null;
        if (d !== selected.district) { turn = 0; tilt = 0; }
        selected = { district: d, tower: agentIndex == null ? null : towerOf(agentIndex) };
        request();
      },
      hover: function (i) { if (i !== hovered) { hovered = i; request(); } },
      drag: function (dx, dy) { turn += dx * 0.005; tilt = Math.max(-0.5, Math.min(0.6, tilt + dy * 0.003)); request(); },
      // Where a point in the city lands on screen, in CSS pixels
      project: function (x, y, z) {
        var w = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
        return { x: ((vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / w * 0.5 + 0.5) * canvas.clientWidth,
          y: (0.5 - (vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / w * 0.5) * canvas.clientHeight, depth: w };
      },
      // Which agent's tower is under the pointer, or -1
      pick: function (px, py) {
        var nx = px / canvas.clientWidth * 2 - 1, ny = 1 - py / canvas.clientHeight * 2, q = [];
        for (var i = 0; i < 4; i++) q[i] = inv[i] * nx + inv[4 + i] * ny + inv[8 + i] + inv[12 + i];
        var d = norm([q[0] / q[3] - eye[0], q[1] / q[3] - eye[1], q[2] / q[3] - eye[2]]), best = -1, near = 1e9;
        city.towers.forEach(function (t) {
          var lo = -1e9, hi = 1e9, r = t.r + 0.5;
          [[t.x - r, t.x + r], [0, t.h + 1], [t.z - r, t.z + r]].forEach(function (s, k) {
            var a = (s[0] - eye[k]) / d[k], b = (s[1] - eye[k]) / d[k];
            lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
          });
          if (hi > Math.max(lo, 0) && lo < near) { near = lo; best = t.id; }
        });
        return best;
      },
      stats: function () { return { ratio: ratio, frames: frames, blocks: city.boxes.length + city.rounds.length, hdr: hdr }; }
    };
  };
})();
