/* ===================================================================
 * 学习档案 · Learning Record（测量层）
 *
 * 设计立场：教材不该用「展示层」冒充「测量层」.
 * 能量 / 经验 / 点亮层数都是行为计数，刷简单题即可拉满；
 * 本模块把已有的作答日志聚合成四个可解释指标：
 *   C 覆盖度 = 走到哪（该小节触及题目数 / 该小节题库题数）
 *   M 掌握度 = 难度加权正确率（按题取最近一次，提示做对半计）
 *   R 保持度 = 间隔到期后重现的正确率（AI 无法代劳）
 *   T 迁移度 = 真题 / 高难 / 主观表达题的独立做对率
 * 并据此给出跨章的「可以考虑的入口」——把教材从内容容器变成学习导航系统.
 *
 * 边界（勿回退为每日任务清单）：教材所有章节始终开放，不设日程/配额/解锁.
 * 采用 shared instructional control：系统按证据筛出候选并说明依据，
 * 最终去哪里由学生决定；候选须跨章、混合活动类型，避免内容窄化.
 *
 * 数据来源：window.EXAM_QUESTIONS（991 题，含 sec/diff/type/src/ans/fb）
 * 存储：localStorage lr_events_v1（逐题事件）+ lr_sched_v1（间隔重现调度）
 * 对外：window.LearningRecord
 * =================================================================== */
(function () {
  "use strict";

  var EV_KEY = "lr_events_v1";
  var SC_KEY = "lr_sched_v1";
  var RF_KEY = "lr_reflect_v1";              // 回顾判断日志：只用于校准，不进 M/R/T
  var DAY = 86400000;
  var GAPS = [1, 3, 7, 14, 30, 60];            // 间隔重现阶梯（天）
  var REPLAY_GAP = 7;                          // 记入保持度的间隔门槛
  var MIGRATE_TYPES = { calc: 1, proof: 1, app: 1 };
  var PAGE_CH = (function () {
    if (window.LR_CH) return +window.LR_CH;    // 构建时注入，最可靠
    var m = String(location.pathname || "").match(/ch(\d+)\.html/i);
    return m ? +m[1] : 0;
  })();

  // 知识之塔已降级为课外叙事层：首访引导不再占据教材主位
  try { localStorage.setItem('tb_intro_seen2', '1'); } catch (e) {}

  /* ---------------- 存储 ---------------- */
  function read(k, def) {
    try { var v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? def : v; }
    catch (e) { return def; }
  }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function events() { var a = read(EV_KEY, []); return Array.isArray(a) ? a : []; }
  function sched() { var o = read(SC_KEY, {}); return (o && typeof o === "object") ? o : {}; }
  function reflects() { var a = read(RF_KEY, []); return Array.isArray(a) ? a : []; }

  /* ---------------- 题库索引 ---------------- */
  var QS = [], BY_ID = {}, BY_SEC = {}, SEC_LIST = [], SEC_NAME = {};
  function index() {
    QS = (window.EXAM_QUESTIONS || []).slice();
    BY_ID = {}; BY_SEC = {};
    QS.forEach(function (q) {
      BY_ID[q.id] = q;
      var s = q.sec || "";
      if (!s) return;
      if (!BY_SEC[s]) BY_SEC[s] = [];
      BY_SEC[s].push(q);
    });
    SEC_LIST = Object.keys(BY_SEC).sort(function (a, b) {
      return (chOf(a) - chOf(b)) || a.localeCompare(b);
    });
    // 教材章节页注入的真实小节名（window.LR_SECS: {ch:[[sid,title],...]}）
    var m = window.LR_SECS || {};
    Object.keys(m).forEach(function (c) {
      (m[c].list || m[c] || []).forEach(function (it) {
        if (it && it[0] && it[1] && !SEC_NAME[it[0]]) SEC_NAME[it[0]] = it[1];
      });
    });
  }
  function chOf(sec) { return parseInt(String(sec).replace(/^s/, "").charAt(0), 10) || 0; }
  function secName(sec) { return SEC_NAME[sec] || ("§" + chOf(sec) + "." + (parseInt(String(sec).slice(2), 10) || 0)); }
  function isMigrate(q) {
    return q.src === "jingxuan" || q.diff === 3 || !!MIGRATE_TYPES[q.type];
  }
  function weight(q) {
    var w = 1 + 0.5 * ((q.diff || 2) - 1);
    if (q.type === "fill") w += 0.2;
    if (MIGRATE_TYPES[q.type]) w += 0.4;
    if (q.src === "jingxuan") w += 0.3;
    return w;
  }

  /* ---------------- 记录一次真实作答 ---------------- */
  /* opts: {hint:是否看过提示, mode:'exam'|'quiz'|'replay'|'reflect'} */
  function record(qid, ok, opts) {
    var q = BY_ID[qid]; if (!q) return null;
    opts = opts || {};
    var a = (ok === true || ok === 1 || ok === "1") ? 1 : 0;
    var mode = opts.mode || "quiz";
    var e = {
      q: qid, s: q.sec || "", c: q.ch || chOf(q.sec),
      d: q.diff || 2, t: q.type, r: q.src || "",
      ts: Date.now(), ok: a, h: opts.hint ? 1 : 0, p: mode
    };
    var arr = events(); arr.push(e);
    if (arr.length > 4000) arr = arr.slice(-4000);
    write(EV_KEY, arr);

    // 间隔重现调度：错/半对重置阶梯，独立做对推进一阶
    var S = sched(), st = S[qid];
    if (!st) st = { stage: 0, due: 0 };
    if (mode === "replay") {
      if (a && !e.h) st.stage = Math.min(st.stage + 1, GAPS.length - 1);
      else st.stage = 0;
      st.due = Date.now() + GAPS[st.stage] * DAY;
      S[qid] = st;
    } else if (!a || e.h) {
      st.stage = 0;
      st.due = Date.now() + GAPS[0] * DAY;
      S[qid] = st;
    } else if (S[qid]) {
      delete S[qid];                      // 已独立做对且无待重现，移出调度
    }
    write(SC_KEY, S);
    refresh();
    return e;
  }

  /* 阅读/荧光确认只影响覆盖度，不计入掌握度 */
  function touch(sec, qid) {
    if (!BY_SEC[sec]) return;
    var arr = events(), now = Date.now();
    // 同一天同节只记一次，避免刷屏
    if (arr.some(function (e) { return e.p === "read" && e.s === sec && now - e.ts < DAY; })) return;
    arr.push({ q: qid || "", s: sec, c: chOf(sec), d: 2, t: "read", r: "", ts: now, ok: 0, h: 0, p: "read" });
    write(EV_KEY, arr.slice(-4000));
    refresh();
  }

  /* ---------------- 指标计算 ---------------- */
  function metrics(sec) {
    var qs = BY_SEC[sec] || [], n = qs.length;
    var E = events(), seen = {}, latest = {}, touched = {};
    E.forEach(function (e) {
      if (e.s !== sec) return;
      if (e.p === "read") { touched[sec] = 1; return; }
      if (!BY_ID[e.q]) return;
      touched[e.q] = 1;
      if (e.p === "replay") return;             // 重现不参与掌握度，单独进 R
      var prev = latest[e.q];
      if (!prev || e.ts >= prev.ts) latest[e.q] = e;
    });
    var C = n ? Math.min(1, Object.keys(touched).length / Math.min(n, 8)) : 0;
    var sw = 0, sa = 0, cnt = 0, hintCnt = 0;
    Object.keys(latest).forEach(function (qid) {
      var e = latest[qid], q = BY_ID[qid], w = weight(q);
      sw += w; sa += w * (e.ok ? (e.h ? 0.5 : 1) : 0);
      cnt++; if (e.h) hintCnt++;
    });
    var M = sw ? sa / sw : null;
    var rp = E.filter(function (e) {
      return e.s === sec && e.p === "replay" && gapOf(e) >= REPLAY_GAP;
    });
    var ra = rp.reduce(function (s, e) { return s + (e.ok && !e.h ? 1 : 0); }, 0);
    var R = rp.length ? ra / rp.length : null;
    var mg = {}, mw = 0, ma = 0;
    Object.keys(latest).forEach(function (qid) {
      var q = BY_ID[qid]; if (!isMigrate(q)) return;
      var e = latest[qid], w = weight(q);
      mg[qid] = 1; mw += w; ma += w * (e.ok && !e.h ? 1 : (e.ok && e.h ? 0.5 : 0));
    });
    E.forEach(function (e) {
      if (e.s !== sec || e.p !== "replay" || !isMigrate(BY_ID[e.q] || {})) return;
      if (mg[e.q]) return;
      var q = BY_ID[e.q], w = weight(q);
      mg[e.q] = 1; mw += w; ma += w * (e.ok && !e.h ? 1 : 0);
    });
    var T = mw ? ma / mw : null;
    return { sec: sec, name: secName(sec), ch: chOf(sec), n: n, C: C, M: M, R: R, T: T,
      attempted: cnt, hints: hintCnt, ripples: rp.length,
      migrateTotal: qs.filter(isMigrate).length };
  }
  // 重现事件与该题首次作答的间隔（天）；无历史时按调度阶梯视为达标
  function gapOf(e) {
    var E = events(), first = 0;
    for (var i = 0; i < E.length; i++) {
      if (E[i].q === e.q && E[i].p !== "replay") { first = E[i].ts; break; }
    }
    if (!first) return REPLAY_GAP;
    return (e.ts - first) / DAY;
  }
  function matrix() { return SEC_LIST.map(metrics); }
  function summary(ch) {
    if (ch === undefined) ch = PAGE_CH;         // 默认只看当前章，避免全书均值稀释成 1%
    var M = matrix().filter(function (x) { return !ch || x.ch === ch; }),
        ok = function (v) { return v == null ? 0 : v; };
    var avg = function (k) { return M.length ? M.reduce(function (s, x) { return s + ok(x[k]); }, 0) / M.length : 0; };
    return { secs: M.length, C: avg("C"), M: avg("M"), R: avg("R"), T: avg("T"),
      attempted: M.reduce(function (s, x) { return s + x.attempted; }, 0),
      active: M.filter(function (x) { return x.attempted > 0; }).length };
  }

  /* ---------------- 间隔重现调度 ---------------- */
  function due(limit) {
    var S = sched(), now = Date.now(), out = [];
    Object.keys(S).forEach(function (qid) {
      var q = BY_ID[qid]; if (!q) return;
      var st = S[qid];
      if (!st.due || st.due <= now) out.push({ q: q, stage: st.stage || 0, overdue: (now - st.due) / DAY });
    });
    out.sort(function (a, b) { return b.overdue - a.overdue; });
    return limit ? out.slice(0, limit) : out;
  }
  function forceReplay(qid) {          // 「现在重现」：把该题设为到期（不改变真实指标）
    var S = sched(); S[qid] = { stage: 0, due: Date.now() - DAY }; write(SC_KEY, S);
  }

  /* ---------------- 回顾判断（fluo.js 调用） ----------------
     一次「先提取→对照→判断」的结果不是能力证据：只记校准日志、覆盖度与重现调度.
     明确不进 M / R / T，也不产生任何积分、能量或达标. */
  function reflect(fid, opts) {
    opts = opts || {};
    var R = reflects();
    R.push({ f: fid, s: opts.sec || "", c: opts.ch || 0, k: opts.kind || "",
      t: opts.title || "", j: opts.judge || "", n: opts.note || "", ts: Date.now() });
    write(RF_KEY, R.slice(-600));
    if (opts.sec) touch(opts.sec, "");                 // 覆盖度只记「走到哪」
    if (opts.judge === "miss" || opts.judge === "later") {
      var cand = QS.filter(function (q) { return q.sec === opts.sec; });
      if (cand.length) {
        var done = {}, E = events();
        E.forEach(function (e) { if (e.ok && !e.h && e.p !== "read") done[e.q] = 1; });
        var pick = cand.filter(function (q) { return !done[q.id]; })[0] || cand[0];
        forceReplay(pick.id);
      }
    }
    return true;
  }
  /* 「你当时的判断」与「后来真实作答」的对照：项目辨别，不是评分 */
  function calibration() {
    var R = reflects(), E = events(), out = { later: 0 };
    ["ok", "miss"].forEach(function (j) { out[j] = { all: 0, seen: 0, right: 0 }; });
    R.forEach(function (r) {
      if (r.j === "later") { out.later++; return; }
      var g = out[r.j]; if (!g) return;
      g.all++;
      var ev = E.filter(function (e) {
        return e.s === r.s && e.ts > r.ts && (e.p === "quiz" || e.p === "exam") && !!BY_ID[e.q];
      });
      if (!ev.length) return;
      g.seen++;
      if (ev.some(function (e) { return e.ok && !e.h; })) g.right++;
    });
    out.ok.p = out.ok.seen ? out.ok.right / out.ok.seen : null;
    out.miss.p = out.miss.seen ? out.miss.right / out.miss.seen : null;
    out.gap = (out.ok.p != null && out.miss.p != null) ? out.ok.p - out.miss.p : null;
    return out;
  }
  function renderCalibration() {
    var c = calibration();
    var row = function (label, g) {
      return '<div class="lr-cal-row"><b>' + label + '</b><span>标了 ' + g.all + ' 处 · 之后有作答 ' + g.seen + ' 处</span>' +
        '<span class="lr-cal-v">' + (g.p == null ? '—' : Math.round(g.p * 100) + '%') + '</span>' +
        '<div class="lr-cal-bar"><i style="width:' + Math.round((g.p || 0) * 100) + '%"></i></div></div>';
    };
    return '<div class="lr-cal" id="lr-cal"><div class="lr-cal-h">判断与实测 · 只给你自己看' +
      '<span>右边是「标记之后、这一小节后来的独立做对率」.两栏拉开，说明你的自我判断能分辨哪些真会、哪些只是读着顺；拉不开也正常，多试几次.这里不评分、不排序、不上传，也不影响 C / M / R / T.</span></div>' +
      row('当时说「复现出来了」', c.ok) + row('当时说「有一步没想起来」', c.miss) +
      '<div class="lr-cal-foot">另有 ' + c.later + ' 处选了「放一放」，已排入间隔重现.' +
      (c.gap == null ? '等有后续作答，这里才会出现辨别差值.' :
        '目前辨别差值 ' + (c.gap >= 0 ? '+' : '') + Math.round(c.gap * 100) + ' 个百分点.') +
      '</div></div>';
  }

  /* ---------------- 诊断式下一步：给出「可以考虑的入口」，不是指派任务 ---------------- */
  function nextTask(sec) {
    var m = metrics(sec), d = due(), dueHere = d.filter(function (x) { return x.q.sec === sec; });
    if (dueHere.length) return { kind: "R", sec: sec,
      text: "回头看 " + dueHere.length + " 道放了一阵子的题", act: "replay", qid: dueHere[0].q.id };
    if (m.C < 0.12) return { kind: "C", sec: sec,
      text: m.name + " 的定义与图", act: "read", href: "ch" + m.ch + ".html#" + sec };
    if (m.M != null && m.M < 0.6) return { kind: "M", sec: sec,
      text: m.name + " 的例题，配一组基础题", act: "quiz", href: "ch" + m.ch + ".html#" + sec };
    if (m.migrateTotal && (m.T == null || m.T < 0.45)) return { kind: "T", sec: sec,
      text: m.name + " 的一道考研真题或表达题", act: "migrate", sec2: sec };
    if (m.R != null && m.R < 0.6) return { kind: "R", sec: sec,
      text: m.name + " 的一次间隔重现", act: "replay" };
    return { kind: "C", sec: sec, text: m.name + " 之后的内容",
      act: "read", href: "ch" + m.ch + ".html#" + sec };
  }
  /* 共享教学控制：系统按证据筛出一小组候选，最终去哪里由学生决定.
     候选跨章、混合活动类型，并附「学习相关」的依据，使选择有认知意义.
     教材所有章节始终开放，这里不设日程、不设配额、不设解锁. */
  function entries(n) {
    n = n || 4;
    var M = matrix(), pool = [], dueMap = {};
    due().forEach(function (x) { dueMap[x.q.sec] = (dueMap[x.q.sec] || 0) + 1; });
    M.forEach(function (m) {
      var t = nextTask(m.sec), pri, why;
      if (t.kind === "R" && t.qid) { pri = 100; why = dueMap[m.sec] + " 道旧题到了该回头看的时候"; }
      else if (t.kind === "M") { pri = 70 - (m.M || 0) * 30; why = "掌握度 " + pct(m.M); }
      else if (t.kind === "T") { pri = 60 - (m.T || 0) * 20; why = "真题与表达题尚未检验迁移"; }
      else if (t.kind === "R") { pri = 62; why = "保持度 " + pct(m.R); }
      else if (m.C < 0.12) { pri = 20 + m.C * 10;
        why = "题库 " + m.n + " 题" + (m.migrateTotal ? "（含 " + m.migrateTotal + " 道真题 / 表达题）" : "") + "，尚无作答记录"; }
      else { pri = 22; why = "这一节已达标"; }
      if (m.attempted) pri += 8;              // 手头正在学的略微靠前，但不垄断
      pool.push({ t: t, pri: pri, m: m, why: why });
    });
    pool.sort(function (a, b) { return b.pri - a.pri; });
    var byCh = {}, chs = [];
    pool.forEach(function (o) {
      if (!byCh[o.m.ch]) { byCh[o.m.ch] = []; chs.push(o.m.ch); }
      byCh[o.m.ch].push(o);
    });
    // 当前章优先，其余按章轮转每章取一个，保证「全书」在侧栏可见
    var order = [PAGE_CH].concat(chs.filter(function (c) { return c !== PAGE_CH; }).sort(function (a, b) { return a - b; }));
    var out = [], acts = {};
    order.forEach(function (c) {
      if (out.length >= n || !byCh[c]) return;
      var o = byCh[c][0]; out.push(o); acts[o.t.act] = (acts[o.t.act] || 0) + 1;
    });
    // 章数不足或需补足时按证据强度补，且避免活动类型过度重复
    pool.forEach(function (o) {
      if (out.length >= n || out.indexOf(o) >= 0 || (acts[o.t.act] || 0) >= 2) return;
      out.push(o); acts[o.t.act] = (acts[o.t.act] || 0) + 1;
    });
    return out;
  }
  function today(n) { return entries(n); }   // 兼容旧调用
  /* 能力边界移动记录：从「需提示」到「独立做对」的真实证据 */
  function shifts(limit) {
    var E = events(), byQ = {}, out = [];
    E.forEach(function (e) { (byQ[e.q] = byQ[e.q] || []).push(e); });
    Object.keys(byQ).forEach(function (qid) {
      var a = byQ[qid].sort(function (x, y) { return x.ts - y.ts; });
      var i = a.findIndex(function (e) { return e.h === 1 || e.ok === 0; });
      if (i < 0) return;
      var j = a.findIndex(function (e, k) { return k > i && e.ok === 1 && e.h === 0; });
      if (j < 0) return;
      var q = BY_ID[qid]; if (!q) return;
      out.push({ qid: qid, sec: q.sec, name: secName(q.sec), at: a[j].ts,
        days: Math.max(0, Math.round((a[j].ts - a[i].ts) / DAY)) });
    });
    out.sort(function (a, b) { return b.at - a.at; });
    return limit ? out.slice(0, limit) : out;
  }

  /* ---------------- 学生端 UI ---------------- */
  var panel = null, mask = null, curCh = PAGE_CH, focusSec = null;
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c];
    });
  }
  function pct(v) { return v == null ? "—" : Math.round(v * 100) + "%"; }
  function bar(v) { return '<div class="lr-cbar"><i style="width:' + Math.round((v || 0) * 100) + '%"></i></div>'; }

  /* 侧栏只留一个入口：目录栏的第一职能是目录，能力矩阵收在面板里 */
  function renderCard() {
    var host = document.getElementById("lr-slot");
    if (!host) return;
    var d = due(), n = 0;
    try { n = events().length; } catch (e) {}
    host.innerHTML = '<button class="lr-entry-btn" data-lr="open">' +
      '<span class="lr-entry-ic">◎</span>' +
      '<span class="lr-entry-txt"><b>学习档案</b><small>' +
      (n ? '已记录 ' + n + ' 次作答' : '尚无作答记录') +
      (d.length ? ' · ' + d.length + ' 道旧题可回头看' : '') +
      '</small></span><span class="lr-entry-go">↗</span></button>';
    var b = host.querySelector('[data-lr="open"]');
    if (b) b.addEventListener("click", function () { open(); });
  }

  function runTask(o) {
    if (!o) return;
    var t = o.t;
    if (t.act === "read" || t.act === "quiz") { if (t.href) location.href = t.href; return; }
    if (t.act === "replay") { focusSec = t.sec || null; if (!panel || !panel.classList.contains("show")) open("replay"); else renderPanel("replay"); return; }
    if (t.act === "migrate") {
      focusSec = t.sec || t.sec2 || null;
      if (!panel) buildPanel();
      if (!panel.classList.contains("show")) {
        mask.classList.add("show"); panel.classList.add("show"); document.body.style.overflow = "hidden";
      }
      openMigrate(); return;
    }
  }

  function buildPanel() {
    mask = el("div", "lr-mask");
    panel = el("div", "lr-panel");
    document.body.appendChild(mask); document.body.appendChild(panel);
    mask.addEventListener("click", close);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  }
  function open(tab) {
    if (!panel) buildPanel();
    renderPanel(tab || "matrix");
    mask.classList.add("show"); panel.classList.add("show");
    document.body.style.overflow = "hidden";
  }
  function close() {
    if (!panel) return;
    mask.classList.remove("show"); panel.classList.remove("show");
    document.body.style.overflow = "";
  }

  function renderPanel(tab) {
    var S = summary();
    var h = '<div class="lr-phead"><div><h2>学习档案 · 能力矩阵</h2>' +
      '<p>四个指标全部由你的真实作答记录计算：覆盖度只记「走到哪」，掌握度按难度加权且按题取最近一次（看提示做对半计），保持度只认间隔到期后的重现，迁移度只认真题与表达题.进度不作考核依据.</p></div>' +
      '<button class="lr-close" data-lr="close" title="关闭">✕</button></div><div class="lr-pbody">';
    h += '<div class="lr-legend">' +
      '<div class="lr-lg" data-k="C"><div class="lr-lgk">C 覆盖度</div><div class="lr-lgd">触及题目 / 本节题库.只回答走到哪，不写成已掌握.</div></div>' +
      '<div class="lr-lg" data-k="M"><div class="lr-lgk">M 掌握度</div><div class="lr-lgd">难度加权正确率，按题取最近一次；看提示做对按 0.5 计.</div></div>' +
      '<div class="lr-lg" data-k="R"><div class="lr-lgk">R 保持度</div><div class="lr-lgd">间隔到期后重现的正确率，直接测是否真的记住.</div></div>' +
      '<div class="lr-lg" data-k="T"><div class="lr-lgk">T 迁移度</div><div class="lr-lgd">考研真题、高难题与表达题的独立做对率.</div></div></div>';

    var M = matrix(), chs = [];
    M.forEach(function (m) { if (chs.indexOf(m.ch) < 0) chs.push(m.ch); });
    h += '<div class="lr-secbar">';
    h += '<button class="lr-chip' + (curCh === 0 ? ' on' : '') + '" data-lr="ch" data-c="0">全部</button>';
    chs.forEach(function (c) {
      h += '<button class="lr-chip' + (curCh === c ? ' on' : '') + '" data-lr="ch" data-c="' + c + '">第 ' + c + ' 章</button>';
    });
    h += '<button class="lr-chip" data-lr="migrate">真题 / 表达题</button>';
    h += '<button class="lr-chip" data-lr="calib">判断与实测</button>';
    h += '<button class="lr-chip" data-lr="export">⬇ 导出学习档案</button></div>';

    h += '<table class="lr-matrix"><thead><tr><th>知识点（小节）</th><th>C 覆盖</th><th>M 掌握</th><th>R 保持</th><th>T 迁移</th><th>诊断出的下一步</th><th></th></tr></thead><tbody>';
    M.filter(function (m) { return !curCh || m.ch === curCh; }).forEach(function (m) {
      var t = nextTask(m.sec);
      h += '<tr><td class="lr-mname">' + esc(m.name) + '<small>' + m.sec + ' · 题库 ' + m.n + ' 题 · 已作答 ' + m.attempted + '</small></td>' +
        ['C', 'M', 'R', 'T'].map(function (k) {
          return '<td class="lr-cell"><span class="lr-cval' + (m[k] == null ? ' na' : '') + '">' + pct(m[k]) + '</span>' + bar(m[k]) + '</td>';
        }).join("") +
        '<td class="lr-next">' + esc(t.text) + '</td>' +
        '<td><button class="lr-goto" data-lr="task" data-sec="' + m.sec + '">前往 →</button></td></tr>';
    });
    h += '</tbody></table>';

    h += renderReplay();
    h += renderCalibration();
    var sh = shifts(5);
    h += '<div class="lr-foot"><b>能力边界移动记录</b> · ' +
      (sh.length ? sh.map(function (x) { return esc(x.name) + ' 第 ' + x.days + ' 天独立做对'; }).join('；') : '暂无.当一道题从「需提示/做错」变成「独立做对」，这里会记下真实证据.') +
      '<br>验证口径：这套指标必须能预测撤掉一切辅助后的独立作答与期末真题得分；预测不了就改权重，而不是改界面.</div>';
    h += '</div>';
    panel.innerHTML = h;
    panel.scrollTop = 0;
    panel.querySelectorAll("[data-lr]").forEach(function (b) {
      b.addEventListener("click", function () {
        var a = b.getAttribute("data-lr");
        if (a === "close") close();
        else if (a === "ch") { curCh = +b.getAttribute("data-c"); renderPanel("matrix"); }
        else if (a === "migrate") openMigrate();
        else if (a === "export") exportRecord();
        else if (a === "calib") {
          var cal = panel.querySelector("#lr-cal");
          if (cal) try { cal.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (e) {}
        }
        else if (a === "task") { var sec = b.getAttribute("data-sec"); runTask({ t: nextTask(sec) }); }
        else if (a === "rop") answerReplay(b);
        else if (a === "fb") { var f = b.parentNode.querySelector(".lr-rfb-full"); if (f) f.style.display = "block"; b.style.display = "none"; }
      });
    });
    if (tab === "replay") {
      var rp = panel.querySelector(".lr-replay");
      if (rp) setTimeout(function () { try { rp.scrollIntoView({ block: "start" }); } catch (e) {} }, 80);
    }
    if (window.renderMathInElement) {
      try { window.renderMathInElement(panel, { delimiters: [
        { left: "$$", right: "$$", display: true }, { left: "\\[", right: "\\]", display: true },
        { left: "\\(", right: "\\)", display: false }], throwOnError: false }); } catch (e) {}
    }
  }

  /* 到期重现：直接在这里做题，不用跳转到别处 */
  function renderReplay() {
    var d = due(6);
    var h = '<div class="lr-replay"><div class="lr-replay-h">间隔重现 · 放了一阵子的题' +
      '<span>按 1 / 3 / 7 / 14 / 30 / 60 天的阶梯安排，做对才推进；这里的分数只影响 R，不产生任何奖励积分，也不限定何时回来做.</span></div>';
    if (!d.length) {
      h += '<div class="lr-rq" style="color:#5c707c;font-size:11.5px">暂无到期题目.错题与「看提示才做对」的题会自动排入重现计划.</div>';
    }
    d.forEach(function (o) {
      var q = o.q;
      h += '<div class="lr-rq" data-q="' + esc(q.id) + '"><div class="lr-rqmeta">' + esc(secName(q.sec)) +
        ' · 第 ' + (o.stage + 1) + ' 阶 · 难度 ' + (q.diff || 2) + ' · ' + esc(q.type) + '</div>' +
        '<div class="lr-rqstem">' + esc(q.stem || "") + '</div>';
      if (q.options && q.options.length) {
        h += '<div class="lr-rops">' + q.options.map(function (op) {
          return '<button class="lr-rop" data-lr="rop" data-q="' + esc(q.id) + '" data-v="' + esc(op[0]) + '">' +
            esc(op[0]) + '. ' + op[1] + '</button>';
        }).join("") + '</div>';
      } else {
        h += '<div class="lr-rops"><input class="lr-rop-in" data-qi="' + esc(q.id) +
          '" placeholder="填入答案" style="font-size:12px;padding:5px 9px;border:1px solid #dfe6eb;border-radius:7px;min-width:160px">' +
          '<button class="lr-rop" data-lr="rop" data-q="' + esc(q.id) + '" data-v="__fill__">提交</button></div>';
      }
      h += '<div class="lr-rfb"></div></div>';
    });
    h += '</div>';
    return h;
  }
  function answerReplay(b) {
    var qid = b.getAttribute("data-q"), q = BY_ID[qid];
    if (!q) return;
    var box = b.closest(".lr-rq"), fb = box.querySelector(".lr-rfb");
    var v = b.getAttribute("data-v");
    if (v === "__fill__") {
      var inp = box.querySelector(".lr-rop-in"); v = inp ? inp.value.trim() : "";
    }
    var norm = function (s) { return String(s == null ? "" : s).replace(/\s+/g, "").replace(/[（）()]/g, "").replace(/[..]/g, ".").toLowerCase(); };
    var ok = (q.type === "mc") ? (v === q.ans) : (q.ans && norm(v) === norm(q.ans));
    if (ok) b.classList.add("right"); else b.classList.add("wrong");
    record(qid, ok, { mode: "replay", hint: false });
    // 双层反馈：先给关键提示，完整解析按需展开
    fb.innerHTML = '<b>' + (ok ? '独立做对，保持度已记录.' : '尚未独立做对，已重新排入最近一阶.') + '</b>' +
      '参考答案 ' + esc(q.ans || "见解析") +
      '　<button class="lr-goto" data-lr="fb">展开完整解析</button>' +
      '<div class="lr-rfb-full" style="display:none;margin-top:6px">' + String(q.fb || "本题暂无解析").replace(/&(?![a-z#])/g, "&amp;") + '</div>';
    fb.querySelector("[data-lr=fib]"); // no-op
    var more = fb.querySelector("[data-lr]");
    if (more) more.addEventListener("click", function () {
      var f = fb.querySelector(".lr-rfb-full"); if (f) f.style.display = "block"; more.style.display = "none";
    });
    renderCard();
  }
  /* 真题 / 表达题入口：把迁移题设为到期，用同一套重现机制做（抗外包） */
  function openMigrate() {
    var dues = sched(), n = 0, sec = focusSec;
    focusSec = null;
    var cand = QS.filter(function (q) {
      return isMigrate(q) && (sec ? q.sec === sec : (!curCh || q.ch === curCh));
    });
    cand = cand.filter(function (q) { return !dues[q.id]; });
    cand.sort(function () { return Math.random() - 0.5; });
    cand.slice(0, 4).forEach(function (q) { forceReplay(q.id); n++; });
    renderPanel("replay");
    var hd = panel.querySelector(".lr-replay-h");
    if (hd) hd.innerHTML = '真题 / 表达题 · 迁移度检验' + (sec ? '（' + esc(secName(sec)) + '）' : '') +
      '<span>已抽 ' + n + ' 道进入重现队列：这类题必须独立讲清过程，AI 代劳不算掌握.</span>';
  }

  function exportRecord() {
    var payload = {
      book: window.LR_BOOK || (window.TOWER_BOOK || "linalg"),
      uid: (function () { try { return localStorage.getItem("exam_uid_v1") || "student"; } catch (e) { return "student"; } })(),
      exported: new Date().toISOString(),
      events: events(), matrix: matrix(), summary: summary(0),
      reflects: reflects(), calibration: calibration()
    };
    var blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "学习档案_" + payload.uid + "_" + payload.exported.slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  /* ---------------- 教师端：班级热力图 ---------------- */
  function renderAdmin() {
    var host = document.getElementById("lr-admin-host");
    if (!host) return;
    var state = { files: [] };
    var h = '<div class="lr-admin"><div class="lr-admin-h"><h2>班级能力热力图</h2>' +
      '<label class="lr-import">⬆ 导入学生学习档案（可多选 JSON）<input type="file" id="lr-files" multiple accept=".json" style="display:none"></label>' +
      '<span id="lr-adm-cnt" style="font-size:11.5px;color:#5c707c">尚未导入</span></div>' +
      '<div id="lr-heat-box"></div>' +
      '<div class="lr-admin-note">导入学生端「⬇ 导出学习档案」得到的 JSON，按小节聚合 C/M/R/T 班级均值.' +
      '<b>讲评优先级看 R 与 T</b>：普遍偏低说明知识没有保持下来、或只能套题型不会迁移；C 低只说明还没学到.' +
      '单个学生的原始作答事件不会被改动，本页只读.</div></div>';
    host.innerHTML = h;
    document.getElementById("lr-files").addEventListener("change", function (e) {
      var fs = Array.prototype.slice.call(e.target.files || []), left = fs.length;
      if (!left) return;
      state.files = [];
      fs.forEach(function (f) {
        var r = new FileReader();
        r.onload = function () {
          try { state.files.push(JSON.parse(r.result)); } catch (er) {}
          if (--left === 0) drawHeat(state.files);
        };
        r.readAsText(f);
      });
      document.getElementById("lr-adm-cnt").textContent = "已读取 " + fs.length + " 份";
    });
    drawHeat([]);
  }
  function drawHeat(files) {
    var box = document.getElementById("lr-heat-box"); if (!box) return;
    var M = matrix();
    var agg = {};
    files.forEach(function (f) {
      (f.matrix || []).forEach(function (m) {
        if (!agg[m.sec]) agg[m.sec] = { C: [], M: [], R: [], T: [] };
        ['C', 'M', 'R', 'T'].forEach(function (k) { if (m[k] != null) agg[m.sec][k].push(m[k]); });
      });
    });
    var avg = function (a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; };
    var h = '<table class="lr-heat"><thead><tr><th>知识点</th><th>C 覆盖</th><th>M 掌握</th><th>R 保持</th><th>T 迁移</th><th>讲评建议</th></tr></thead><tbody>';
    M.forEach(function (m) {
      var a = agg[m.sec] || {};
      var v = { C: avg(a.C || []), M: avg(a.M || []), R: avg(a.R || []), T: avg(a.T || []) };
      var cell = function (x) {
        if (x == null) return '<td class="lr-hc" style="background:#f4f7f9;color:#b9c6ce">—</td>';
        var p = Math.round(x * 100);
        var bg = p >= 75 ? '#e3f5ee' : p >= 50 ? '#fdf6e4' : '#fdeceb';
        var fg = p >= 75 ? '#12694b' : p >= 50 ? '#96691a' : '#a63c38';
        return '<td class="lr-hc" style="background:' + bg + ';color:' + fg + '">' + p + '</td>';
      };
      var advice = files.length ? ((v.R != null && v.R < 0.6) ? '安排间隔重现'
        : (v.T != null && v.T < 0.45) ? '讲迁移与表征转换'
        : (v.M != null && v.M < 0.6) ? '回定义与例题' : (v.C != null && v.C < 0.3) ? '尚未覆盖' : '维持') : '待导入';
      h += '<tr><td>' + esc(m.name) + '</td>' + cell(v.C) + cell(v.M) + cell(v.R) + cell(v.T) +
        '<td style="font-size:11px;color:#5c707c">' + advice + '</td></tr>';
    });
    h += '</tbody></table>';
    box.innerHTML = h;
  }

  /* ---------------- 刷新与初始化 ---------------- */
  function refresh() {
    if (document.getElementById("lr-slot")) renderCard();
    if (panel && panel.classList.contains("show")) {
      // 做题过程中不重绘面板，避免打断作答；只延后更新侧栏
    }
  }
  function init() {
    index();
    if (!QS.length) {
      // exam_data.js 晚于本脚本加载时重试
      var tries = 0, t = setInterval(function () {
        if (window.EXAM_QUESTIONS && window.EXAM_QUESTIONS.length) { clearInterval(t); index(); boot(); }
        else if (++tries > 40) clearInterval(t);
      }, 100);
      return;
    }
    boot();
  }
  function boot() {
    // 兜底：若塔引导已渲染，收起它（塔只在课外折叠层里出现）
    var intro = document.getElementById("tbintro");
    if (intro) intro.classList.remove("open");
    renderCard();
    renderAdmin();
    // 阅读覆盖度：学生停在某小节 20 秒以上视为触及（不计入掌握度）
    if (!document.getElementById("lr-slot")) return;
    var cur = null, timer = null;
    function watch() {
      var hs = document.querySelectorAll('.col h2[id^="s"]'), best = null, top = 1e9;
      hs.forEach(function (x) {
        var r = x.getBoundingClientRect();
        if (r.top < 260 && Math.abs(r.top) < top) { top = Math.abs(r.top); best = x; }
      });
      var id = best ? best.id : null;
      if (id === cur) return;
      cur = id; if (timer) clearTimeout(timer);
      if (id && BY_SEC[id]) timer = setTimeout(function () { touch(id); }, 20000);
    }
    window.addEventListener("scroll", watch, { passive: true });
    watch();
  }

  window.LearningRecord = {
    record: record, touch: touch, events: events, metrics: metrics, matrix: matrix,
    summary: summary, due: due, forceReplay: forceReplay, nextTask: nextTask,
    today: today, shifts: shifts, reflect: reflect, calibration: calibration, open: open, close: close, export: exportRecord,
    refresh: refresh, index: index
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
