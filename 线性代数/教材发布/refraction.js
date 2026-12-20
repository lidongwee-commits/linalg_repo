/* refraction.js —— 真折射液态玻璃（不是 backdrop-filter:blur 的假毛玻璃）
 *
 * 依据：用户素材「别让 AI 画假毛玻璃了！19 个真折射液态玻璃」，以及公开实现
 * 的共同做法（Vaso / liquid-glass-svg / Liquid Glass Design）：
 *   1. 造一张「位移图」：圆角矩形有符号距离场 (SDF) 求边缘带，按折射剖面把
 *      每个像素该往哪偏写成 R(水平)/G(垂直) 通道，中灰 128 = 不偏移；
 *      中心保持中性清晰，位移只集中在 bezel 边缘带 —— 这是「真折射」与
 *      均匀 blur 的本质区别.
 *   2. SVG 滤镜链 feImage → feGaussianBlur(SourceGraphic) → feDisplacementMap，
 *      通过 backdrop-filter: url(#id) 把元素背后的像素真正掰弯.
 *   3. 只在 Chromium 上开启（SVG filter 作为 backdrop-filter 目前仅 Chromium 能渲染）；
 *      其他引擎保留 liquid_glass.css 的 blur 降级.CSS.supports 不能单独作判断
 *      （Firefox 会解析通过但不绘制），所以先做引擎检测.
 *   4. 位移图只在元素尺寸变化时生成一次，浏览器每帧只是查表采样；相同规格共享滤镜.
 *
 * 单通道折射，不做三通道 screen 色散：实测 screen 三次混合会把深色前景/文字提亮成
 * 白（见探针截图），教材长文可读性优先，虹彩细边由 liquid_glass.css 的 --lg-iris 负责.
 * 纯前端、零依赖，不改动任何版式、字号、滚动与内容层级. */
(function () {
  var root = document.documentElement;
  if (root.dataset && root.dataset.lgRefraction) return;
  if (root.dataset) root.dataset.lgRefraction = 'probe';

  var ua = navigator.userAgent || '';
  var chromium = /Chrome\/|Chromium\/|Edg\/|OPR\/|CriOS\//.test(ua) && !/Firefox|FxiOS/.test(ua);
  var reduced = (window.matchMedia && matchMedia('(prefers-reduced-transparency: reduce)').matches);
  var CS = window.CSS && CSS.supports;
  var canUrl = CS && (CSS.supports('backdrop-filter', 'url(#lg-ref-probe)') ||
                      CSS.supports('-webkit-backdrop-filter', 'url(#lg-ref-probe)'));
  if (!chromium || !canUrl || reduced) return;   // 降级：保留 blur 毛玻璃

  /* 每类玻璃透镜的光学参数.radius 取元素实际 border-radius 的近似值；
     bezel = 弯折边缘带宽度；scale = feDisplacementMap 位移量(px)；blur = 霜化. */
  var SPECS = [
    { sel: '.tt-track',          id: 'lg-rf-track', r: 17, bezel: 9,  scale: 7,  blur: .7 },
    { sel: '.tt-knob',           id: 'lg-rf-knob',  r: 14, bezel: 8,  scale: 6,  blur: .5 },
    { sel: '.toc-ch-no',         id: 'lg-rf-no',    r: 8,  bezel: 7,  scale: 6,  blur: .4 },
    { sel: '.side .side-toc-ch', id: 'lg-rf-ch',    r: 14, bezel: 13, scale: 15, blur: .9 },
    { sel: '.ch-cover',          id: 'lg-rf-cover', r: 20, bezel: 26, scale: 22, blur: 1.2 },
    { sel: '.side',              id: 'lg-rf-side',  r: 2,  bezel: 24, scale: 18, blur: 1.3 }
  ];
  var SVGNS = 'http://www.w3.org/2000/svg';

  /* ---- 1. 位移图：SDF 边缘带 + 向心法线，R=X / G=Y / 128=中性 ---- */
  function makeMap(w, h, r, bezel) {
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d');
    if (!ctx) return null;
    var img = ctx.createImageData(w, h), D = img.data, hw = w / 2, hh = h / 2;
    r = Math.max(1, Math.min(r, Math.min(hw, hh) - 1));
    function sdf(x, y) {
      var qx = Math.abs(x - hw) - (hw - r), qy = Math.abs(y - hh) - (hh - r);
      var ax = Math.max(qx, 0), ay = Math.max(qy, 0);
      return Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(qx, qy), 0) - r;
    }
    function smooth(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var d = -sdf(x + .5, y + .5);              // 内部为正：到边界的距离
        var edge = 1 - smooth(d / bezel);          // 边缘 1，中心 0
        var amp = edge * edge;                    // 衰减剖面，不是均匀平移
        var nx = (x + .5 - hw) / hw, ny = (y + .5 - hh) / hh;
        var L = Math.sqrt(nx * nx + ny * ny) || 1;
        nx /= L; ny /= L;
        var i = (y * w + x) * 4;
        D[i]     = 128 - nx * 127 * amp;          // 向心取样 = 透镜放大/边缘弯折
        D[i + 1] = 128 - ny * 127 * amp;
        D[i + 2] = 128;
        D[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL('image/png');
  }

  /* ---- 2. SVG 滤镜链与样式注入 ---- */
  var svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  var defs = document.createElementNS(SVGNS, 'defs');
  svg.appendChild(defs);
  var st = document.createElement('style');
  st.id = 'lg-refraction-css';

  function filterNode(s, w, h, url) {
    var f = document.createElementNS(SVGNS, 'filter');
    f.setAttribute('id', s.id);
    f.setAttribute('x', '0'); f.setAttribute('y', '0');
    f.setAttribute('width', '1'); f.setAttribute('height', '1');
    f.setAttribute('filterUnits', 'objectBoundingBox');
    f.setAttribute('primitiveUnits', 'userSpaceOnUse');
    f.setAttribute('color-interpolation-filters', 'sRGB');
    var feImage = document.createElementNS(SVGNS, 'feImage');
    feImage.setAttribute('href', url);
    feImage.setAttribute('x', '0'); feImage.setAttribute('y', '0');
    feImage.setAttribute('width', String(w)); feImage.setAttribute('height', String(h));
    feImage.setAttribute('preserveAspectRatio', 'none');
    feImage.setAttribute('result', 'MAP');
    var blur = document.createElementNS(SVGNS, 'feGaussianBlur');
    blur.setAttribute('in', 'SourceGraphic');
    blur.setAttribute('stdDeviation', String(s.blur));
    blur.setAttribute('result', 'BASE');
    var disp = document.createElementNS(SVGNS, 'feDisplacementMap');
    disp.setAttribute('in', 'BASE'); disp.setAttribute('in2', 'MAP');
    disp.setAttribute('scale', String(s.scale));
    disp.setAttribute('xChannelSelector', 'R'); disp.setAttribute('yChannelSelector', 'G');
    f.appendChild(feImage); f.appendChild(blur); f.appendChild(disp);
    return f;
  }

  var state = [], ro = null;        // { spec, el, w, h }
  function buildOne(item, w, h) {
    var s = item.spec;
    var old = document.getElementById(s.id);
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var url = makeMap(w, h, s.r, s.bezel);
    if (!url) return;
    defs.appendChild(filterNode(s, w, h, url));
    item.w = w; item.h = h;
  }
  function measure(item) {
    var r = item.el.getBoundingClientRect();
    var w = Math.max(2, Math.round(r.width)), h = Math.max(2, Math.round(r.height));
    if (w === item.w && h === item.h) return false;
    if (w * h > 900000) return false;             // 超大元素不生成位移图（性能护栏）
    buildOne(item, w, h);
    return true;
  }
  /* 动态玻璃（如点击荧光后出现的回顾卡）：由组件在插入 DOM 后注册.
     只生成一次位移图，尺寸变化时由 refresh() 重建. */
  function addSpec(s, targetEl) {
    if (!root.classList.contains('lg-refract')) return false;
    for (var i = 0; i < state.length; i++) if (state[i].spec.id === s.id) return false;
    var el = targetEl || document.querySelector(s.sel);
    if (!el) return false;
    var item = { spec: s, el: el, w: 0, h: 0 };
    state.push(item);
    measure(item);
    st.textContent += '\nhtml.lg-refract ' + s.sel +
      '{backdrop-filter:url(#' + s.id + ');-webkit-backdrop-filter:url(#' + s.id + ')}';
    if (window.ResizeObserver && ro) ro.observe(el);
    return true;
  }
  function rebind(id, el) {
    for (var i = 0; i < state.length; i++) {
      if (state[i].spec.id === id) {
        state[i].el = el; state[i].w = 0; state[i].h = 0;
        measure(state[i]);
        return true;
      }
    }
    return false;
  }
  window.LGRefraction = {
    add: addSpec, rebind: rebind,
    refresh: function () { state.forEach(measure); },
    enabled: function () { return root.classList.contains('lg-refract'); }
  };
  function install() {
    document.body.appendChild(svg);
    document.head.appendChild(st);
    var rules = [];
    SPECS.forEach(function (s) {
      var el = document.querySelector(s.sel);
      if (!el) return;
      var item = { spec: s, el: el, w: 0, h: 0 };
      state.push(item);
      rules.push('html.lg-refract ' + s.sel +
        '{backdrop-filter:url(#' + s.id + ');-webkit-backdrop-filter:url(#' + s.id + ')}');
    });
    st.textContent = rules.join('\n');
    if (!state.length) return;
    /* 小元件先出效果，大元件（封面/侧栏）放到空闲时段，不抢首屏 */
    var small = state.filter(function (x) { return x.spec.id !== 'lg-rf-cover' && x.spec.id !== 'lg-rf-side'; });
    var large = state.filter(function (x) { return x.spec.id === 'lg-rf-cover' || x.spec.id === 'lg-rf-side'; });
    small.forEach(measure);
    root.classList.add('lg-refract');
    root.dataset.lgRefraction = 'on';
    var later = window.requestIdleCallback
      ? function (fn) { requestIdleCallback(fn, { timeout: 1200 }); }
      : function (fn) { setTimeout(fn, 260); };
    later(function () { large.forEach(measure); });
    /* 某些玻璃（章节封面）由 ux-enhancer 异步创建，延迟补挂一次 */
    setTimeout(function () {
      var added = [];
      SPECS.forEach(function (s) {
        for (var i = 0; i < state.length; i++) if (state[i].spec === s) return;
        var el = document.querySelector(s.sel);
        if (!el) return;
        var item = { spec: s, el: el, w: 0, h: 0 };
        state.push(item);
        measure(item);
        added.push('html.lg-refract ' + s.sel +
          '{backdrop-filter:url(#' + s.id + ');-webkit-backdrop-filter:url(#' + s.id + ')}');
      });
      if (added.length) st.textContent += '\n' + added.join('\n');
    }, 900);
    /* 尺寸变化时重建位移图（不每帧跑，只在布局变化时跑一次） */
    if (window.ResizeObserver) {
      ro = new ResizeObserver(function () {
        var t = setTimeout(function () { clearTimeout(t); state.forEach(measure); }, 120);
      });
      state.forEach(function (x) { ro.observe(x.el); });
    } else {
      window.addEventListener('resize', function () {
        var t = setTimeout(function () { clearTimeout(t); state.forEach(measure); }, 200);
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
})();
