/* ============================================================================
   fluo.js  —  「回顾透镜」：行内知识点线索 → 先提取、后对照、再校准
   ---------------------------------------------------------------------------
   设计依据（不是凭感觉）：
   · 即时 JOL 偏乐观，延迟 / cue-only 学习判断才与考试同构
     (Nelson & Dunlosky 1991；Rhodes & Tauber 2011 元分析 4554 人 g=.93)；
   · 自我解释提示 g=.55（Bisra et al. 2018, 64 研究 / 5917 人），
     关键约束：提示本身不提供额外信息，且必须给反馈；
   · 判断操作必须与目标表现同构，否则只测到「刚才读着顺」的流畅感.
   因此：点开只给一条自我解释提示 → 自己写/说 → 对照教材要点 → 才做判断.
   判断结果不是掌握度：只写 learning_record 的 reflect 日志（校准用）与
   间隔重现调度，不计入 M / T，不产生任何积分、能量或达标进度.
   唯一例外：完成一次「关键一步复现出来了」时，两侧留白落一束 ≤1.4s 的
   光尘作为事件确认（瞬时、非循环、不计分、不常驻，见 LightDust）.

   用法（作者侧）：<span class="fluo" data-kind="例题" data-title="…" data-fid="…">
   data-kind ∈ {定理, 结论, 例题, 定义, 要点, 考研, 进度}；data-fid 稳定主键.
   单一来源：D:\数字教材\shared\fluo.js（两本书构建共用）
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'fluo_learned_v1';       // 键名保留，语义已改为「回顾过」，不再代表掌握
  var KIND_ICON = { '定理': '◇', '结论': '○', '例题': '▣', '进度': '⌁', '定义': '△', '要点': '✳', '考研': '◈' };

  function bookKey() {
    if (window.TOWER_BOOK) return window.TOWER_BOOK;
    var m = location.pathname.match(/([^\/]+)\/教材发布\/ch\d+\.html/);
    return m ? m[1] : 'book';
  }
  function chNum() {
    var m = location.pathname.match(/ch(\d+)\.html/);
    return m ? m[1] : '0';
  }
  function ns() { return bookKey() + ':' + chNum(); }

  function loadLearned() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; }
  }
  function saveLearned(o) {
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {}
  }
  var learned = loadLearned();

  var pop = null, activeEl = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function fidOf(el) {
    return el.getAttribute('data-fid') || el.getAttribute('data-fluo-id') ||
           (el.textContent || '').trim().slice(0, 12);
  }
  function learnedId(el) { return ns() + ':' + fidOf(el); }
  function LR() { return window.LearningRecord || null; }

  /* 该线索所在小节（章节页 h2[id] 即 LR_SECS 的锚点） */
  function secOf(el) {
    var hs = document.querySelectorAll('h2[id]'), cur = '';
    for (var i = 0; i < hs.length; i++) {
      if (hs[i].compareDocumentPosition(el) & 4) cur = hs[i].id;  // DOCUMENT_POSITION_FOLLOWING
      else break;
    }
    return cur;
  }

  /* 自我解释提示：只提问，不透露内容 */
  function cueFor(kind) {
    switch (kind) {
      case '例题': return '先合上解答：这一题的第一步为什么这样写？适用条件是什么？';
      case '考研': return '先合上解答：这道真题的入口在哪一步？换一组数字还成立吗？';
      case '定义': return '这个定义里，去掉哪一条条件结论就失效？能举一个反例吗？';
      case '定理':
      case '结论': return '定理的每个条件各起什么作用？证明的关键一步为什么成立？';
      case '要点': return '这个结论和上一节怎么连起来？用自己的话说一遍.';
      case '进度': return '这一节的核心思路是什么？它解决了前面留下的哪个问题？';
      default: return '合上材料，先试着把关键一步自己说出来.';
    }
  }

  /* 对照要点：从该知识块自动摘取，不重复标题、不带半截公式 */
  function plain(s) {
    return String(s || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\\\([\s\S]*?\\\)/g, '（式）')
      .replace(/\\\[[\s\S]*?\\\]/g, '（式）')
      .replace(/\$[^$]*\$/g, '（式）')
      .replace(/&[a-z#0-9]+;/gi, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  function sentences(txt) {
    var out = [], buf = '';
    for (var i = 0; i < txt.length; i++) {
      buf += txt.charAt(i);
      if ('.；;!?'.indexOf(txt.charAt(i)) >= 0) { out.push(buf.trim()); buf = ''; }
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }
  /* KaTeX 渲染后 textContent 会把 MathML 与 annotation 一起抽出来（出现半截
     公式与 \det 之类的命令残留），先整块换成「（式）」再取纯文本. */
  function nodeText(node) {
    var c = node.cloneNode(true);
    var ks = c.querySelectorAll('.katex, .katex-display, script, style, annotation');
    for (var i = 0; i < ks.length; i++) {
      if (ks[i].parentNode) ks[i].parentNode.replaceChild(document.createTextNode('（式）'), ks[i]);
    }
    return c.textContent;
  }
  function pointsFor(el, title) {
    if (el.getAttribute('data-points')) return plain(el.getAttribute('data-points')).slice(0, 220);
    var box = el.closest ? el.closest('.ex,.def,.thm,.cor,.cn-point,.case,.note') : null;
    if (!box) return '';
    var ps = box.querySelectorAll('p'), pool = [], order = 0;
    for (var i = 0; i < ps.length; i++) {
      var parts = sentences(plain(nodeText(ps[i])));
      for (var j = 0; j < parts.length; j++) {
        var s = parts[j];
        if (s.length < 12 || s.length > 130) continue;
        if (title && s.indexOf(title) >= 0 && s.length < 26) continue;
        var score = 0;
        if (/所以|因此|于是|即|关键|判据|意味着|等于|得到|结论|因为|只要|当且仅当|称为|记为|决定|成立|注意|一旦|从而/.test(s)) score += 2;
        if (/[0-9]/.test(s)) score += 1;
        if (/（式）/.test(s)) score -= 1;
        pool.push({ s: s, k: score, o: order++ });
      }
    }
    pool.sort(function (a, b) { return (b.k - a.k) || (a.o - b.o); });
    var picked = pool.slice(0, 3).sort(function (a, b) { return a.o - b.o; });
    var out = [], total = 0;
    picked.forEach(function (x) { if (total + x.s.length <= 220) { out.push(x.s); total += x.s.length; } });
    if (!out.length) return plain(nodeText(box)).replace(title, '').trim().slice(0, 170);
    return out.join('');
  }
  /* ---------- 判断结果：只写回顾日志与重现调度 ---------- */
  function markReviewed(el, judge, note) {
    learned[learnedId(el)] = {
      kind: el.getAttribute('data-kind') || '结论',
      title: el.getAttribute('data-title') || '',
      judge: judge || '', note: note || '', ts: Date.now()
    };
    saveLearned(learned);
    el.classList.add('is-learned', 'is-reviewed');
    el.setAttribute('title', judge === 'later' ? '已放入回顾计划' : '已回顾过');
  }
  function report(el, judge, note) {
    var lr = LR();
    if (!lr || !lr.reflect) return;
    try {
      lr.reflect(fidOf(el), {
        sec: secOf(el), ch: +chNum(), kind: el.getAttribute('data-kind') || '结论',
        title: el.getAttribute('data-title') || '', judge: judge, note: note || ''
      });
    } catch (e) {}
  }

  function closePop() {
    if (pop && pop.parentNode) pop.parentNode.removeChild(pop);
    pop = null; activeEl = null;
  }

  /* 让折射引擎绑定新卡（弹窗是动态节点，不能只在首屏扫一次） */
  function bindRefraction(p) {
    if (!window.LGRefraction || !window.LGRefraction.enabled()) return;
    if (window.LGRefraction.rebind && window.LGRefraction.rebind('lg-rf-frcard', p)) return;
    window.LGRefraction.add(
      { sel: '.fr-card', id: 'lg-rf-frcard', r: 20, bezel: 18, scale: 16, blur: 1.0 }, p);
  }
  function refreshRefraction() {
    if (window.LGRefraction && window.LGRefraction.refresh) {
      try { window.LGRefraction.refresh(); } catch (e) {}
    }
  }

  /* 最小遮挡定位：四处候选中挑与正文列相交最少的一处 */
  function overlap(a, b) {
    var w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    var h = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return w * h;
  }
  function positionPop(p, el) {
    var r = el.getBoundingClientRect();
    var pw = p.offsetWidth, ph = p.offsetHeight;
    var vw = window.innerWidth, vh = window.innerHeight;
    var col = document.querySelector('.col'), cr = col ? col.getBoundingClientRect() : null;
    if (cr) cr = { left: cr.left, right: cr.right,
                   top: Math.max(0, cr.top), bottom: Math.min(vh, cr.bottom) };
    var side = document.querySelector('.side'), sr = side ? side.getBoundingClientRect() : null;
    if (sr) sr = { left: sr.left, right: sr.right,
                   top: Math.max(0, sr.top), bottom: Math.min(vh, sr.bottom) };
    var c = [
      { x: Math.min(cr ? cr.right + 14 : r.right + 14, vw - pw - 8), y: r.top - 6 },
      { x: r.right + 14, y: r.top - 6 },
      { x: r.left - pw - 14, y: r.top - 6 },
      { x: Math.max(8, cr ? cr.left - pw - 14 : 8), y: r.top - 6 },
      { x: r.left + r.width / 2 - pw / 2, y: r.bottom + 10 },
      { x: r.left + r.width / 2 - pw / 2, y: r.top - ph - 10 }
    ];
    var best = null, bestCost = Infinity;
    c.forEach(function (o) {
      var x = Math.max(8, Math.min(o.x, vw - pw - 8));
      var y = Math.max(8, Math.min(o.y, vh - ph - 8));
      var box = { left: x, right: x + pw, top: y, bottom: y + ph };
      var cost = (cr ? overlap(box, cr) : 0) + (sr ? overlap(box, sr) * 1.2 : 0);
      cost += (Math.abs(x - o.x) + Math.abs(y - o.y)) * 12;
      if (cost < bestCost) { bestCost = cost; best = { x: x, y: y }; }
    });
    p.style.left = best.x + 'px';
    p.style.top = best.y + 'px';
  }

  function setupMic(p, ta) {
    var mic = p.querySelector('.fr-mic');
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { mic.style.display = 'none'; return; }
    var rec = null;
    mic.addEventListener('click', function () {
      if (rec && mic.classList.contains('rec')) { try { rec.stop(); } catch (e) {} return; }
      try {
        rec = new SR();
        rec.lang = 'zh-CN'; rec.interimResults = true; rec.continuous = false;
        rec.onresult = function (e) {
          var s = ''; for (var i = 0; i < e.results.length; i++) s += e.results[i][0].transcript;
          ta.value = s;
        };
        rec.onend = function () { mic.classList.remove('rec'); };
        rec.onerror = function () { mic.classList.remove('rec'); };
        rec.start();
        mic.classList.add('rec');
      } catch (e) { mic.classList.remove('rec'); }
    });
  }

  function buildPop(el) {
    closePop();
    var kind = el.getAttribute('data-kind') || '结论';
    var title = (el.getAttribute('data-title') || '').trim();
    var reviewed = !!learned[learnedId(el)];

    var p = document.createElement('div');
    p.className = 'fr-card';
    p.setAttribute('data-kind', kind);
    p.setAttribute('data-step', 'recall');
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', kind + ' · 回顾');
    p.innerHTML =
      '<div class="fr-rail"></div>' +
      '<div class="fr-head">' +
        '<span class="fr-lens"><i>' + (KIND_ICON[kind] || '◇') + '</i></span>' +
        '<span class="fr-kicker">' + esc(kind) + ' · 回顾' + (reviewed ? ' · 已看过' : '') + '</span>' +
        '<button class="fr-x" type="button" aria-label="关闭">✕</button>' +
      '</div>' +
      '<div class="fr-title">' + esc(title) + '</div>' +
      '<div class="fr-steps"><i class="on"></i><i></i><i></i><span class="fr-step-t">01 / 03 · 先自己想</span></div>' +
      '<div class="fr-cue">' +
        '<div class="fr-cue-h">合上解答，先试着自己说清这一步</div>' +
        '<div class="fr-cue-q">' + esc(cueFor(kind)) + '</div>' +
        '<div class="fr-write">' +
          '<textarea class="fr-input" placeholder="写下或说出关键一步…"></textarea>' +
          '<button class="fr-mic" type="button" title="语音输入">◉ 语音</button>' +
        '</div>' +
      '</div>' +
      '<div class="fr-points"><div class="fr-points-in">' +
        '<div class="fr-points-h">对照要点</div>' +
        '<div class="fr-points-b">' + esc(pointsFor(el, title) || '这一处没有可摘取的要点，回到原文对照即可.') + '</div>' +
      '</div></div>' +
      '<div class="fr-judge"><div class="fr-judge-h">对照之后，这个判断只记给你自己</div>' +
        '<div class="fr-judge-row">' +
          '<button class="fr-jb" type="button" data-act="ok">关键一步复现出来了</button>' +
          '<button class="fr-jb" type="button" data-act="miss">有一步没想起来</button>' +
        '</div></div>' +
      '<div class="fr-actions">' +
        '<button class="fr-ghost" type="button" data-act="later">放一放</button>' +
        '<button class="fr-main" type="button" data-act="check">对照要点</button>' +
      '</div>' +
      '<div class="fr-done"><span class="fr-done-dot"></span><span class="fr-done-t"></span></div>';

    document.body.appendChild(p);
    positionPop(p, el);
    bindRefraction(p);

    var ta = p.querySelector('.fr-input');
    setupMic(p, ta);

    function finish(judge, msg) {
      p.setAttribute('data-step', 'done');
      p.querySelectorAll('.fr-steps i').forEach(function (i) { i.classList.add('on'); });
      p.querySelector('.fr-step-t').textContent = '03 / 03 · 已记录';
      report(el, judge, ta.value.trim());
      markReviewed(el, judge, ta.value.trim());
      /* 只在「复现成功」这一真实学习事件上给一次瞬时确认；
         "有一步没想起来"与"放一放"都不撒，避免把光效变成奖励/进度. */
      if (judge === 'ok') { try { Dust.burst(el.getAttribute('data-kind')); } catch (e) {} }
      p.querySelector('.fr-done-t').textContent = msg;
      setTimeout(closePop, 1750);
    }
    var main = p.querySelector('[data-act="check"]');
    main.addEventListener('click', function () {
      if (p.getAttribute('data-step') === 'recall') {
        p.setAttribute('data-step', 'compare');
        p.querySelectorAll('.fr-steps i')[1].classList.add('on');
        p.querySelector('.fr-step-t').textContent = '02 / 03 · 对照';
        p.querySelector('.fr-write').classList.add('compact');
        ta.readOnly = true;
        main.textContent = '合上卡片，回原文';
        main.setAttribute('data-act', 'back');
        setTimeout(refreshRefraction, 60);
      } else if (p.getAttribute('data-step') === 'compare') {
        closePop();
      }
    });
    p.querySelector('.fr-x').addEventListener('click', closePop);
    p.querySelector('[data-act="later"]').addEventListener('click', function () {
      report(el, 'later', ta.value.trim());
      markReviewed(el, 'later', ta.value.trim());
      closePop();
    });
    p.querySelectorAll('.fr-jb').forEach(function (b) {
      b.addEventListener('click', function () {
        var ok = b.getAttribute('data-act') === 'ok';
        b.classList.add('on');
        finish(ok ? 'ok' : 'miss', ok
          ? '已收进学习档案，过几天会再遇到它.'
          : '已把这一节的一道题排入间隔重现.');
      });
    });
    return p;
  }

  function hasFluo(el) { return !!(el && el.querySelector && el.querySelector('.fluo')); }
  function cleanTitle(t) { return String(t || '').replace(/\s+/g, ' ').trim().replace(/^[,\s·]+|[,\s·]+$/g, '').slice(0, 42); }

  /* ---- 自动接管：给定理/定义/结论/例题/小节进度打上回顾线索 ---- */
  function autoMark() {
    var col = document.querySelector('.col');
    if (!col || col.getAttribute('data-fluo-auto') === '1') return;
    col.setAttribute('data-fluo-auto', '1');
    var ch = chNum();

    var plans = [
      { sel: '.thm > .lab', kind: '定理', key: 'thm' },
      { sel: '.def > .lab', kind: '定义', key: 'def' },
      { sel: '.cor > .lab', kind: '结论', key: 'cor' },
      { sel: '.cn-point > .lab', kind: '要点', key: 'key' },
      { sel: '.ex > .lab', kind: '例题', key: 'exa', examKeywords: true }
    ];

    plans.forEach(function (plan) {
      var labs = col.querySelectorAll(plan.sel);
      Array.prototype.forEach.call(labs, function (lab, i) {
        if (hasFluo(lab)) return;
        var kind = plan.kind;
        if (plan.examKeywords) {
          var txt = (lab.textContent || '').toLowerCase();
          if (/考研|经典|必背|精选/.test(txt)) kind = '考研';
        }
        var title = cleanTitle(lab.textContent);
        var pin = document.createElement('span');
        pin.className = 'fluo fluo-pin';
        pin.setAttribute('data-kind', kind);
        pin.setAttribute('data-title', title);
        pin.setAttribute('data-fid', 'ch' + ch + '-' + plan.key + '-' + (i + 1));
        pin.setAttribute('aria-label', kind + ' · 回顾 ' + title);
        lab.appendChild(pin);
      });
    });

    var h2s = col.querySelectorAll('h2');
    Array.prototype.forEach.call(h2s, function (h2, i) {
      var nextH2 = h2s[i + 1] || null;
      var last = h2;
      var el = h2.nextElementSibling;
      while (el && el !== nextH2) {
        if (el.nodeType === 1 && (!el.classList || !el.classList.contains('fluo-pin'))) last = el;
        el = el.nextElementSibling;
      }
      if (last === h2) return;
      var secTitle = cleanTitle(h2.textContent) || ('第' + (i + 1) + '节');
      var h2id = h2.id || ('sec-' + (i + 1));
      var fid = 'ch' + ch + '-sec-' + h2id;
      if (document.querySelector('.fluo-pin[data-fid="' + fid + '"]')) return;
      var pin = document.createElement('span');
      pin.className = 'fluo fluo-pin';
      pin.setAttribute('data-kind', '进度');
      pin.setAttribute('data-title', secTitle);
      pin.setAttribute('data-fid', fid);
      pin.setAttribute('aria-label', '回顾本节 · ' + secTitle);
      if (last.nextElementSibling === nextH2 || !last.nextElementSibling) {
        if (nextH2) last.parentNode.insertBefore(pin, nextH2);
        else last.parentNode.appendChild(pin);
      } else {
        last.parentNode.insertBefore(pin, last.nextElementSibling);
      }
    });
  }

  function assignStates() {
    var list = document.querySelectorAll('.fluo');
    Array.prototype.forEach.call(list, function (el) {
      if (!el.getAttribute('data-fluo-id') && el.getAttribute('data-fid')) {
        el.setAttribute('data-fluo-id', el.getAttribute('data-fid'));
      }
      if (learned[learnedId(el)]) el.classList.add('is-learned', 'is-reviewed');
    });
  }

  function bindElement(el) {
    if (el.getAttribute('data-fluo-bound') === '1') return;
    el.setAttribute('data-fluo-bound', '1');
    el.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (pop && pop._el === el) { closePop(); return; }
      var p = buildPop(el); p._el = el; pop = p; activeEl = el;
    });
  }
  function refresh() {
    autoMark();
    var list = document.querySelectorAll('.fluo');
    if (!list.length) return;
    assignStates();
    Array.prototype.forEach.call(list, bindElement);

    if (!document.body.getAttribute('data-fluo-listeners')) {
      document.body.setAttribute('data-fluo-listeners', '1');
      document.addEventListener('click', function (e) {
        if (!pop) return;
        if (pop.contains(e.target) || (activeEl && activeEl.contains(e.target))) return;
        closePop();
      });
      var raf = 0;
      function reposition() {
        if (!pop || !activeEl || raf) return;
        raf = window.requestAnimationFrame(function () {
          raf = 0; if (pop && activeEl) positionPop(pop, activeEl);
        });
      }
      window.addEventListener('scroll', reposition, true);
      window.addEventListener('resize', reposition);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pop) closePop(); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh);
  else refresh();

  /* ========================================================================
     LightDust · 水光
     ------------------------------------------------------------------------
     只回答「这两边空白处能不能落点光」这个具体问题，刻意不做常驻粒子：
     · 触发：仅 finish('ok')，即一次 cue-only 复现成功，miss / later 不触发；
     · 位置：只在 .col 之外、.side 之外的左右留白带，绝不进入正文与目录；
     · 走势：从视口顶部一路流到网页底线，触底溅起细水花 + 一圈涟漪；
     · 时长：≤2.6s，水滴落尽即 cancelAnimationFrame + 清空画布，页面回到零动画；
     · 语义：事件确认，不是积分/能量/达标/进度，也不写任何学习数据；
     · 色相：取刚完成的那个荧光点的类别色（fluo.css 的 --fluo-*），
       日间压深、夜间提亮以保可读；不同知识点撒下不同颜色的水光，
       让"一次复现成功"和刚回顾的内容在色彩上连起来，而不是统一装饰色；
     · 无障碍：prefers-reduced-motion 直接不启动.
     ======================================================================== */
  var Dust = (function () {
    var cv = null, ctx = null, parts = [], rips = [], raf = 0, prev = 0, styled = false;
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    function ensure() {
      if (cv) return !!ctx;
      if (!styled) {
        var st = document.createElement('style');
        /* style.css 有全局 canvas{background:#0a1118;width:300px;...}，
           必须逐项 !important 覆盖，否则这块全屏画布会把整页刷成深色. */
        st.textContent = '.ld-canvas{position:fixed;left:0;top:0;z-index:0;' +
          'pointer-events:none;opacity:0;transition:opacity .16s linear;' +
          'background:transparent!important;border-radius:0!important;' +
          'max-width:none!important;flex:none!important;border:0!important}' +
          '.ld-canvas.on{opacity:1}';
        document.head.appendChild(st);
        styled = true;
      }
      cv = document.createElement('canvas');
      cv.className = 'ld-canvas';
      cv.setAttribute('aria-hidden', 'true');
      document.body.appendChild(cv);
      try { ctx = cv.getContext('2d'); } catch (e) { ctx = null; }
      if (!ctx) return false;
      window.addEventListener('resize', size);
      size();
      return true;
    }
    function size() {
      var d = Math.min(2, window.devicePixelRatio || 1);
      var w = window.innerWidth, h = window.innerHeight;
      cv.width = Math.round(w * d); cv.height = Math.round(h * d);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      ctx.setTransform(d, 0, 0, d, 0, 0);
    }
    /* 左右留白带：由 .col / .side 的真实边界算出，随窗口与章节自适应 */
    function bands() {
      var vw = window.innerWidth;
      var col = document.querySelector('.col');
      var cr = col ? col.getBoundingClientRect() : null;
      var side = document.querySelector('.side');
      var sr = side && side.getBoundingClientRect().width > 40 ? side.getBoundingClientRect() : null;
      var L = sr ? sr.right + 12 : 0;
      var R = cr ? cr.left - 14 : vw * .28;
      var R2 = cr ? cr.right + 14 : vw * .72;
      var out = [];
      /* 右带收进 92px：避开右下角留言 FAB 与回到顶部按钮，水花不压控件 */
      if (R - L > 56) out.push({ a: L, b: R, dir: -1 });
      if (vw - 92 - R2 > 56) out.push({ a: R2, b: vw - 92, dir: 1 });
      return out;
    }
    /* 荧光点类别 → fluo.css 的类别色变量；水光与刚完成的那个点是同一色相 */
    var KIND_VAR = {
      '定理': '--fluo-thm', '结论': '--fluo-con', '例题': '--fluo-exa',
      '定义': '--fluo-def', '要点': '--fluo-key', '考研': '--fluo-ky', '进度': '--fluo-pro'
    };
    function mix(a, b, k) {
      return [Math.round(a[0] * (1 - k) + b[0] * k),
              Math.round(a[1] * (1 - k) + b[1] * k),
              Math.round(a[2] * (1 - k) + b[2] * k)];
    }
    function kindColor(kind) {
      var raw = '';
      try {
        raw = getComputedStyle(document.documentElement)
          .getPropertyValue(KIND_VAR[kind] || '--fluo-pro') || '';
      } catch (e) {}
      var m = raw.trim().match(/(\d+)\D+(\d+)\D+(\d+)/);
      var c = m ? [+m[1], +m[2], +m[3]] : [59, 130, 246];   /* 进度蓝兜底 */
      var dk = document.documentElement.classList.contains('dark');
      /* 白纸上"发光"不成立 → 与深墨蓝混 22%；夜间深底 → 与冷白混 55% */
      return dk ? mix(c, [216, 238, 255], .55) : mix(c, [26, 54, 84], .22);
    }
    function spawn(kind) {
      var bs = bands();
      var dk = document.documentElement.classList.contains('dark');
      var base = kindColor(kind);
      /* 少量高光水沫：与主体同色相，只提亮不换色 */
      var foam = dk ? mix(base, [240, 250, 255], .40) : mix(base, [235, 245, 255], .34);
      parts = []; rips = [];
      if (!bs.length) return;
      var n = 30, vh = window.innerHeight;
      for (var i = 0; i < n; i++) {
        var b = bs[i % bs.length];
        parts.push({
          kind: 'drop',
          x: b.a + (b.b - b.a) * (.16 + Math.random() * .78),
          y: -8 - Math.random() * 42,
          vx: b.dir * (5 + Math.random() * 20),
          vy: 320 + Math.random() * 150,
          g: 380 + Math.random() * 160,
          r: .9 + Math.random() * 1.4,
          t: -Math.random() * .28,
          life: 3.0,                     /* 安全上限；正常由触底结束 */
          c: (i % 6 === 0) ? foam : base,
          peak: (dk ? .60 : .50) + Math.random() * .24,
          blur: 10,
          vh: vh
        });
      }
    }
    /* 触底：一圈上半椭圆涟漪 + 2~4 粒向上散开的水花，不再连锁溅起 */
    function splash(p) {
      /* 不是每滴都起涟漪，否则底边会积成一排蓝色碎屑 */
      if (Math.random() < .45)
        rips.push({ x: p.x, y: p.vh - 3, t: 0, life: .44, c: p.c, peak: p.peak });
      var n = 1 + Math.floor(Math.random() * 2);
      for (var j = 0; j < n; j++) {
        parts.push({
          kind: 'splash',
          x: p.x, y: p.vh - 4,
          vx: (Math.random() - .5) * 140,
          vy: -(70 + Math.random() * 115),
          g: 390 + Math.random() * 160,
          r: .55 + Math.random() * .75,
          t: 0, life: .38 + Math.random() * .16,
          c: p.c, peak: p.peak * .72, blur: 6, vh: p.vh
        });
      }
    }
    function draw(dt) {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      var alive = 0;
      /* 涟漪先画，垫在水滴下方 */
      for (var r = 0; r < rips.length; r++) {
        var q = rips[r];
        q.t += dt;
        if (q.t >= q.life) continue;
        alive++;
        var u = q.t / q.life;
        var rx = 3 + 20 * u, ry = rx * .26;
        var rgb = q.c[0] + ',' + q.c[1] + ',' + q.c[2];
        ctx.globalAlpha = q.peak * .50 * (1 - u) * (1 - u);
        ctx.strokeStyle = 'rgb(' + rgb + ')';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.ellipse(q.x, q.y, rx, ry, 0, Math.PI, 2 * Math.PI);
        ctx.stroke();
      }
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        p.t += dt;
        if (p.t < 0) { alive++; continue; }
        if (p.t >= p.life) continue;
        alive++;
        p.vy += p.g * dt;
        p.x += (p.vx + Math.sin((p.t + i) * 4) * 5) * dt;
        p.y += p.vy * dt;
        /* 流到网页底线才消失；水滴触底溅起，水花落回即止 */
        if (p.kind === 'drop' && p.y >= p.vh - 3) { splash(p); continue; }
        if (p.kind === 'splash' && p.y >= p.vh - 2) continue;
        var a = p.peak * Math.min(1, p.t / .10)
          * (p.kind === 'splash' ? Math.min(1, (p.life - p.t) / .28) : 1);
        if (a <= .005) continue;
        var c = p.c[0] + ',' + p.c[1] + ',' + p.c[2];
        ctx.globalAlpha = a;
        ctx.shadowColor = 'rgba(' + c + ',' + (a * .75) + ')';
        ctx.shadowBlur = p.blur;
        ctx.fillStyle = 'rgb(' + c + ')';
        ctx.beginPath();
        if (p.kind === 'drop') ctx.ellipse(p.x, p.y, p.r * .62, p.r * 1.7, 0, 0, 6.2832);
        else ctx.arc(p.x, p.y, p.r, 0, 6.2832);
        ctx.fill();
      }
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      return alive;
    }
    function stop() {
      if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
      prev = 0; parts = []; rips = [];
      if (ctx) ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      if (cv) cv.classList.remove('on');
    }
    function frame(t) {
      raf = 0;
      if (!prev) prev = t;
      /* 按真实时间子步进：低帧率 / 后台标签页恢复时动画不会被拉长成几十秒 */
      var dt = Math.min(.5, (t - prev) / 1000);
      prev = t;
      var alive = parts.length + rips.length;   /* 首帧 dt=0 不能误判为耗尽 */
      while (dt > 0) {
        var s = Math.min(.034, dt);
        alive = draw(s);
        dt -= s;
        if (!alive) break;
      }
      if (!alive) { stop(); return; }
      raf = window.requestAnimationFrame(frame);
    }
    function burst(kind) {
      if (reduced || !ensure()) return;
      if (raf) return;                 /* 一次只许一束，避免连点堆积 */
      size(); spawn(kind);
      if (!parts.length) return;
      cv.classList.add('on');
      draw(0);
      prev = 0;
      raf = window.requestAnimationFrame(frame);
    }
    return { burst: burst, stop: stop };
  })();

  window.Fluo = { refresh: refresh, learned: function () { return learned; } };
  window.LightDust = Dust;
})();
