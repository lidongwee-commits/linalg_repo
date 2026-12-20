/* toc_nav.js —— 目录栏导航层
   章节地图的导航职能并入目录：本章小节折叠与滚动高亮、全书章节达标状态、
   每章主题色与知识塔世界地图同源（window.TowerGame.chapterWorld）.
   不新增任何游戏化元素，不改写版式；无 TowerGame 时静默降级为中性配色. */
(function () {
  var nav = document.getElementById('side-toc');
  if (!nav) return;
  var BOOK = window.TOWER_BOOK || 'linalg';
  var TOTAL = 5;
  var chs = Array.prototype.slice.call(nav.querySelectorAll('.side-toc-ch'));
  var stat = nav.querySelector('#toc-stat');
  var secs = Array.prototype.slice.call(nav.querySelectorAll('.side-toc-sec'));

  /* 章条底部 1px 数据微线 + hover 扫描高光：宽度直接由真实作答掌握度驱动，
     无作答记录时为 0（不编造进度）.二者都是装饰层，不参与达标统计. */
  chs.forEach(function (a) {
    var bar = document.createElement('i');
    bar.className = 'toc-ch-bar';
    bar.appendChild(document.createElement('i'));
    var scan = document.createElement('i');
    scan.className = 'toc-ch-scan';
    a.appendChild(bar);
    a.appendChild(scan);
  });

  /* 达标口径 = 真实作答证据.回顾透镜的自评判断不参与（fluo_learned_v1 已脱钩）.
     优先用 learning_record 的按题加权掌握度 M 与覆盖度 C；无作答时回退节测记录. */
  function lrRate(ch) {
    try {
      var LR = window.LearningRecord;
      if (!LR || !LR.matrix) return null;
      var M = LR.matrix().filter(function (x) { return x.ch === ch; });
      var withM = M.filter(function (x) { return x.M != null; });
      if (!withM.length) return null;
      var m = withM.reduce(function (s, x) { return s + x.M; }, 0) / withM.length;
      var c = M.length ? M.reduce(function (s, x) { return s + x.C; }, 0) / M.length : 0;
      return Math.min(1, m * 0.8 + c * 0.2);
    } catch (e) { return null; }
  }
  function mastery(ch) {
    var real = lrRate(ch);
    if (real != null) return real;
    var quiz = 0;
    try {
      var s = JSON.parse(localStorage.getItem('study_v1') || '{}');
      var m = s.mastery && s.mastery[ch];
      if (m && m.total) quiz = m.right / m.total;
    } catch (e) {}
    return Math.min(1, quiz * 0.65);
  }
  function paintStat() {
    var n = 0;
    chs.forEach(function (a) {
      var ch = +a.getAttribute('data-ch') || 0;
      var rate = mastery(ch);
      var ok = rate >= 0.6;
      a.classList.toggle('done', ok);
      a.setAttribute('title', '第' + ch + '章 · 掌握度 ' + Math.round(rate * 100) + '%（按真实作答记录）');
      var fill = a.querySelector('.toc-ch-bar>i');
      if (fill) fill.style.width = (Math.round(rate * 100)) + '%';
      if (ok) n++;
    });
    if (stat) stat.textContent = '已达标 ' + n + '/' + (chs.length || TOTAL) + ' 章';
  }
  /* 主题色同源：目录条底纹取 chapterWorld(ch).ground / sky[0]，不另写一套调色 */
  function paintWorld() {
    var TG = window.TowerGame;
    if (!TG || !TG.chapterWorld) return false;
    chs.forEach(function (a) {
      var w = TG.chapterWorld(+a.getAttribute('data-ch') || 1);
      if (!w) return;
      a.style.setProperty('--toc-ground', w.ground);
      a.style.setProperty('--toc-sky', (w.sky && w.sky[0]) || w.ground);
      var no = a.querySelector('.toc-ch-no');
      if (no) no.style.setProperty('--toc-ground', w.ground);
    });
    return true;
  }
  var tries = 0;
  (function waitWorld() {
    if (paintWorld()) return;
    if (tries++ < 20) setTimeout(waitWorld, 120);
  })();
  paintStat();
  setInterval(paintStat, 2500);
  window.addEventListener('storage', function (e) {
    if (e.key === 'study_v1' || e.key === 'fluo_learned_v1') paintStat();
  });

  /* 本章小节：折叠状态记忆 + 视口内当前小节高亮（青色导轨） */
  var grp = nav.querySelector('#toc-secs');
  if (grp) {
    try {
      var saved = localStorage.getItem('toc_secs_open');
      if (saved !== null) grp.open = saved !== '0';
      grp.addEventListener('toggle', function () {
        try { localStorage.setItem('toc_secs_open', grp.open ? '1' : '0'); } catch (e) {}
      });
    } catch (e) {}
  }
  if (secs.length && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        secs.forEach(function (a) { a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id); });
      });
    }, { rootMargin: '-12% 0px -72% 0px', threshold: 0 });
    secs.forEach(function (a) {
      var id = (a.getAttribute('href') || '').slice(1);
      var el = id && document.getElementById(id);
      if (el) io.observe(el);
    });
  }
})();
