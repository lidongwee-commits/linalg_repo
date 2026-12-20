/* ===================================================================
 * 本节练习 section_quiz.js（右侧面板版 · 诚实判分）
 *   - 教材在左、练习在右：点击小节末的「本节小练」卡片，在页面右侧
 *     滑出练习面板，绝不跳转、不离开当前阅读位置.
 *   - 每批 15 题起：本节客观题优先，不足 15 道用同章其他小节补足.
 *   - 选择题点选即判；填空题做“等价核对”：形式相同/数值等价即判对，
 *     否则展示参考答案，请学生自查（机器不妄断对错，避免误判伤积极性）.
 *   - 全部作答后按“机器判对”数累积能量（EnergyBar.awardPractice，共用 study_v1）.
 *   - 「换一批」重新随机抽题，可反复练.
 *   - 题库懒加载（exam_data.js 挂 window.EXAM_QUESTIONS）.
 * =================================================================== */
(function () {
  "use strict";
  var BATCH = 15;                       // 每批最少题数
  var CJK_PUNCT = ".，、；：？！）（《》【】";

  /* ---------- 公式定界符修复 / 转义（与 exam_app.js 一致） ---------- */
  function fixMathDelims(s) {
    if (typeof s !== "string") return s;
    var out = [], depth = 0, i = 0, n = s.length;
    while (i < n) {
      if (s.slice(i, i + 2) === "\\(") {
        if (depth > 0) { out.push("\\)"); depth--; }
        out.push("\\("); depth++; i += 2; continue;
      }
      if (s.slice(i, i + 2) === "\\)") {
        if (depth === 0) { i += 2; continue; }
        out.push("\\)"); depth--; i += 2; continue;
      }
      if (s[i] === "\\" && CJK_PUNCT.indexOf(s[i + 1]) >= 0) {
        var p = s[i + 1];
        if (p === "." || p === "）") { if (depth > 0) { out.push("\\)"); depth--; } }
        out.push(p); i += 2; continue;
      }
      out.push(s[i]); i++;
    }
    while (depth-- > 0) out.push("\\)");
    return out.join("");
  }
  function esc(s) {
    return fixMathDelims((s == null ? "" : String(s)).replace(/[&<>]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c];
    }));
  }
  function norm(s) {
    return (s == null ? "" : String(s))
      .replace(/\s+/g, "").replace(/[（）()]/g, "").replace(/[－—–―]/g, "-")
      .replace(/[，,]/g, ",").replace(/[..]/g, ".").replace(/[ＸXⅩ]/g, "x").toLowerCase();
  }
  /* 去掉题干自身已有的序号，避免与批内序号 (i+1). 叠加成 "4. 1." */
  function stripStemNo(s) {
    if (typeof s !== "string") return s;
    return s.replace(/^\s*\d+[\..、\)\]）]\s*/, "");
  }
  function RT(el) {
    if (window.renderMathInElement) {
      try {
        renderMathInElement(el, {
          delimiters: [
            { left: "$$", right: "$$", display: true },
            { left: "\\[", right: "\\]", display: true },
            { left: "\\(", right: "\\)", display: false }
          ],
          throwOnError: false,
          macros: { "\\xlongequal": "\\overset{#1}{=\\!=\\!=}" },
          ignoredClasses: ["katex"]
        });
        if (window.fixVdots) fixVdots(el);
      } catch (e) {}
    }
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ---------- 懒加载题库（exam_data.js 顶部为 window.EXAM_QUESTIONS =） ---------- */
  var loading = false, loadCbs = [];
  function loadBank(cb) {
    if (window.EXAM_QUESTIONS && window.EXAM_QUESTIONS.length) { cb(); return; }
    loadCbs.push(cb);
    if (loading) return;
    loading = true;
    var sc = document.createElement("script");
    sc.src = "exam_data.js";
    sc.onload = function () {
      var err = (window.EXAM_QUESTIONS && window.EXAM_QUESTIONS.length) ? null : new Error("empty bank");
      loadCbs.forEach(function (f) { try { f(err); } catch (e) {} }); loadCbs = [];
    };
    sc.onerror = function () {
      loading = false;
      loadCbs.forEach(function (f) { try { f(new Error("load fail")); } catch (e) {} }); loadCbs = [];
    };
    document.head.appendChild(sc);
  }

  function isObj(q) { return q.type === "mc" || q.type === "fill"; }

  /* ---------- 知识点准入：只练「已经学到」的内容 ----------
     题库 dep = 该题意图考查的最早可用小节（见 _optimize_bank.py）.
     章测试 / 考研精选的 dep = adv{ch}，不进任何小节练习.
     小节顺序直接取页面注入的 LR_SECS，不在组件里另写一套. */
  var SEC_ORDER = null;
  function secOrder() {
    /* LR_SECS 由页面底部的脚本注入，组件在 head 加载，故须惰性取一次 */
    if (SEC_ORDER && SEC_ORDER.length) return SEC_ORDER;
    var m = window.LR_SECS || {}, out = [];
    Object.keys(m).sort(function (a, b) { return (+a) - (+b); }).forEach(function (c) {
      var list = (m[c] && m[c].list) || m[c] || [];
      list.forEach(function (it) {
        if (it && it[0] && !/^adv/.test(it[0])) out.push(it[0]);
      });
    });
    return (SEC_ORDER = out);
  }
  function secIdx(s) { return secOrder().indexOf(s); }
  function eligible(q, sec, cur) {
    if (!isObj(q)) return false;
    /* 旧题库兜底：无 dep 时只认本节习题，绝不猜 */
    if (!q.dep) return q.src === "hw" && q.sec === sec;
    var d = secIdx(q.dep);
    return d >= 0 && d <= cur;
  }
  /* 本节优先；不足 BATCH 时补「前序知识复习题」，知识点越近越优先，
     桶内随机，换一批仍有变化.绝不用后续小节的题凑数. */
  function pickBatch(sec, ch) {
    var cur = secIdx(sec);
    if (cur < 0) return [];
    var pool = (window.EXAM_QUESTIONS || []).filter(function (q) { return eligible(q, sec, cur); });
    var self = shuffle(pool.filter(function (q) { return q.sec === sec; }));
    var rest = shuffle(pool.filter(function (q) { return q.sec !== sec; }));
    var buckets = {};
    rest.forEach(function (q) {
      var d = cur - secIdx(q.dep);
      (buckets[d] || (buckets[d] = [])).push(q);
    });
    var ordered = [];
    Object.keys(buckets).map(Number).sort(function (a, b) { return a - b; }).forEach(function (d) {
      ordered = ordered.concat(buckets[d]);
    });
    var picked = self.concat(ordered).slice(0, BATCH);
    var mcs = picked.filter(function (q) { return q.type === "mc"; });
    var fills = picked.filter(function (q) { return q.type === "fill"; });
    return mcs.concat(fills);
  }

  /* ---------- 右侧练习面板（单例） ---------- */
  var drawer = null, dTitle = null, dProg = null, dBody = null;
  function ensureDrawer() {
    if (drawer) return;
    if (!document.getElementById("sq-drawer-styles")) {
      var st = document.createElement("style"); st.id = "sq-drawer-styles";
      /* 底栏不再用负外边距：旧写法比抽屉宽 40px，在左侧露出一条白边（视觉上"不对齐"）.
         抽屉本身是 flex 列，底栏作为最后一个 flex:none 子元素天然贴底. */
      st.textContent = '.sq-dfoot{flex:0 0 auto;position:relative;margin:0;padding:12px 16px 16px;' +
        'background:linear-gradient(180deg,rgba(255,255,255,0),#fff 34%);text-align:center;z-index:5}' +
        ':root.dark .sq-dfoot{background:linear-gradient(180deg,rgba(18,24,30,0),#12181e 34%)}' +
        '.sq-dfoot .sq-close-bottom{padding:10px 30px;border-radius:999px;border:none;background:linear-gradient(135deg,#ef4444,#dc2626);color:#fff;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 4px 14px rgba(220,38,38,.35);transition:.15s}.sq-dfoot .sq-close-bottom:hover{transform:translateY(-1px);box-shadow:0 6px 18px rgba(220,38,38,.45)}';
      document.head.appendChild(st);
    }
    drawer = document.createElement("div");
    drawer.className = "sq-drawer";
    drawer.innerHTML =
      '<div class="sq-dhead">' +
        '<div class="sq-dtitles"><b class="sq-dtitle"></b><span class="sq-dprog"></span></div>' +
        '<button class="sq-close" title="收起练习面板">✕</button>' +
      '</div>' +
      '<div class="sq-dbody"></div>' +
      '<div class="sq-dfoot"><button class="sq-close-bottom" title="收起练习面板">✕ 收起练习面板</button></div>';
    document.body.appendChild(drawer);
    dTitle = drawer.querySelector(".sq-dtitle");
    dProg = drawer.querySelector(".sq-dprog");
    dBody = drawer.querySelector(".sq-dbody");
    drawer.querySelector(".sq-close").addEventListener("click", closeDrawer);
    drawer.querySelector(".sq-close-bottom").addEventListener("click", closeDrawer);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeDrawer();
    });
  }
  function openDrawer() { ensureDrawer(); drawer.classList.add("open"); document.body.classList.add("sq-open"); }
  function closeDrawer() { if (drawer) { drawer.classList.remove("open"); document.body.classList.remove("sq-open"); } }

  /* ---------- 渲染一批题到面板 ---------- */
  function renderBatch(sec, ch, secTitle) {
    var qs = pickBatch(sec, ch);
    var nSelf = qs.filter(function (q) { return q.sec === sec; }).length;
    var nReview = qs.length - nSelf;
    var st = { total: qs.length, done: 0, right: 0, awarded: false, ch: ch };
    dTitle.textContent = "本节小练 · " + (secTitle || sec);
    function prog() {
      dProg.textContent = "已答 " + st.done + " / " + st.total + " · 机器判对 " + st.right;
    }
    prog();

    var html = "";
    if (!qs.length) {
      html += '<p class="sq-mix">本节暂无可即时判分的客观题，可到章末「本章测试」或题库中练习.</p>';
    } else if (nReview) {
      html += '<p class="sq-mix">本节 ' + nSelf + ' 道 · 已学前序知识复习 ' + nReview +
        ' 道. 只出现你已经学过的内容.</p>';
    } else if (st.total < BATCH) {
      html += '<p class="sq-mix">本节可用客观题 ' + st.total + ' 道，已全部给出.</p>';
    }
    html += qs.map(function (q, i) {
      var h = '<div class="sq-q" data-i="' + i + '">';
      h += '<div class="sq-stem"><b>' + (i + 1) + '.</b> ' + esc(stripStemNo(q.stem)) + "</div>";
      if (q.type === "mc") {
        h += '<div class="sq-opts">' + (q.options || []).map(function (o) {
          return '<div class="sq-opt" data-v="' + esc(o[0]) + '"><b>' + esc(o[0]) + '.</b> <span>' + esc(o[1]) + "</span></div>";
        }).join("") + "</div>";
      } else {
        h += '<div>答：<input type="text" class="sq-fillin"> <button class="sq-btn sq-check" style="margin-left:8px;padding:5px 14px">检查</button></div>';
      }
      h += '<div class="sq-fb"></div></div>';
      return h;
    }).join("");
    html += '<div class="sq-actions" style="display:flex">' +
      '<span class="sq-result"></span><span class="sq-energy"></span>' +
      '<button class="sq-btn sq-again">🔄 换一批再练</button></div>';
    dBody.innerHTML = html;
    dBody.scrollTop = 0;
    RT(dBody);

    // 每完成一题（或被学生自查确认）调用：更新进度，全部完成则结算能量
    function afterOne() {
      prog();
      if (st.done === st.total) {
        var bar = dBody.querySelector(".sq-actions");
        bar.querySelector(".sq-result").textContent = "本批完成：作答 " + st.done + " / " + st.total + " · 机器判对 " + st.right;
        if (!st.awarded) {
          st.awarded = true;
          var gain = 0;
          try {
            if (window.EnergyBar && window.EnergyBar.awardPractice) {
              gain = window.EnergyBar.awardPractice(st.right, st.total);
              if (window.EnergyBar.refresh) window.EnergyBar.refresh();
            }
          } catch (e) {}
          if (gain) bar.querySelector(".sq-energy").textContent = "⚡ 能量 +" + gain;
          // 同时累积本章掌握度（机器判对数 / 总题数）
          try {
            if (window.EnergyBar && window.EnergyBar.recordMastery) {
              window.EnergyBar.recordMastery(st.ch, st.right, st.total);
            }
            // 知识之塔联动：章节测试完成后塔即时刷新并提示
            if (window.TowerGame && window.TowerGame.onChapterTest) {
              window.TowerGame.onChapterTest(st.ch, st.right, st.total);
            }
          } catch (e) {}
        }
      }
    }

    qs.forEach(function (q, i) {
      var qEl = dBody.querySelector('.sq-q[data-i="' + i + '"]');
      if (q.type === "mc") {
        var opts = qEl.querySelectorAll(".sq-opt");
        var answered = false;
        opts.forEach(function (op) {
          op.addEventListener("click", function () {
            if (answered) return;
            answered = true;
            var v = op.getAttribute("data-v");
            var ok = v === q.ans;
            opts.forEach(function (o2) {
              if (o2.getAttribute("data-v") === q.ans) o2.classList.add("right");
            });
            if (!ok) op.classList.add("wrongpick");
            var fb = qEl.querySelector(".sq-fb");
            fb.className = "sq-fb " + (ok ? "ok" : "bad");
            if (ok) {
              fb.innerHTML = '<div class="sq-ans">✅ 正确</div>' + (q.fb ? '<div class="sq-exp">' + esc(q.fb) + '</div>' : "");
            } else {
              fb.innerHTML = '<div class="sq-ans">❌ 正确答案：<b>' + esc(q.ans) + '</b></div>' + (q.fb ? '<div class="sq-exp">' + esc(q.fb) + '</div>' : "");
            }
            RT(fb); fb.style.display = "block";
            st.done++; if (ok) st.right++;
            // 测量层：一次真实作答 → 覆盖度/掌握度/迁移度
            try { if (window.LearningRecord) window.LearningRecord.record(q.id, ok, { mode: "quiz" }); } catch (e) {}
            afterOne();
          });
        });
      } else {
        // —— 填空题：诚实核对 ——
        var btn = qEl.querySelector(".sq-check"), inp = qEl.querySelector(".sq-fillin");
        var resolved = false;
        function looseFillMatch(v, a) {
          if (!a) return true;                // 无标准答案 -> 不判错
          var nv = norm(v), na = norm(a);
          if (nv === na) return true;
          var strip = function (s) { return s.replace(/[\\{}\[\]()^]/g, "").replace(/\\\\/g, ""); };
          if (strip(nv) === strip(na)) return true;
          // 数值近似：若两边都能算成数字，误差 < 1e-6
          try {
            var ev = Function('"use strict"; return (' + nv.replace(/x/g, '1').replace(/n/g, '2') + ')')();
            var ea = Function('"use strict"; return (' + na.replace(/x/g, '1').replace(/n/g, '2') + ')')();
            if (typeof ev === 'number' && typeof ea === 'number' && isFinite(ev) && isFinite(ea) && Math.abs(ev - ea) < 1e-6) return true;
          } catch (e) {}
          return false;
        }
        function showRef(cls, head) {
          var fb = qEl.querySelector(".sq-fb");
          fb.className = "sq-fb " + cls;
          fb.innerHTML = head + "📖 参考答案：" + esc(q.ans) + (q.fb ? "<br>" + esc(q.fb) : "");
          RT(fb); fb.style.display = "block";
        }
        var check = function () {
          if (resolved) return;
          var v = inp.value.trim();
          if (!v) { inp.focus(); return; }
          if (looseFillMatch(v, q.ans)) {
            resolved = true; btn.disabled = true; inp.disabled = true;
            st.done++; st.right++;
            try { if (window.LearningRecord) window.LearningRecord.record(q.id, true, { mode: "quiz" }); } catch (e) {}
            showRef("ok", "✅ 答对了！<br>");
            afterOne();
          } else {
            // 机器无法逐字判定：展示参考答案，请学生自查
            var fb = qEl.querySelector(".sq-fb");
            fb.className = "sq-fb info";
            fb.innerHTML = "📖 参考答案：" + esc(q.ans) + (q.fb ? "<br>" + esc(q.fb) : "") +
              '<br><small>你输入了：' + esc(v) + '.形式不同但等价也算对——请对照自查，你觉得自己做对了吗？</small>' +
              '<div class="sq-self">' +
                '<button class="sq-btn sq-yes" type="button">✓ 我确认做对了</button>' +
                '<button class="sq-btn sq-no" type="button">✗ 重做 / 我还没做对</button>' +
              '</div>';
            RT(fb); fb.style.display = "block";
            fb.querySelector(".sq-yes").addEventListener("click", function () {
              if (resolved) return;
              resolved = true; btn.disabled = true; inp.disabled = true;
              st.done++;
              // 对照参考答案后自查确认 = 看过提示，测量层按 0.5 计
              try { if (window.LearningRecord) window.LearningRecord.record(q.id, true, { mode: "quiz", hint: true }); } catch (e) {}
              fb.className = "sq-fb info";
              fb.innerHTML = "📖 参考答案：" + esc(q.ans) + (q.fb ? "<br>" + esc(q.fb) : "") +
                '<br><small>已自查确认.机器未能逐字核对，但你的练习已记录 ✦</small>';
              RT(fb); fb.style.display = "block";
              afterOne();
            });
            fb.querySelector(".sq-no").addEventListener("click", function () {
              fb.style.display = "none"; fb.innerHTML = "";
              inp.disabled = false; btn.disabled = false; inp.focus();
            });
          }
        };
        btn.addEventListener("click", check);
        inp.addEventListener("keydown", function (e) { if (e.key === "Enter") check(); });
      }
    });
    var again = dBody.querySelector(".sq-again");
    if (again) again.addEventListener("click", function () { renderBatch(sec, ch, secTitle); });
  }

  /* ---------- 小节末卡片：只做入口，练习在右侧面板 ---------- */
  function initCard(card) {
    var sec = card.getAttribute("data-sec");
    var ch = card.getAttribute("data-ch") || (sec ? sec[1] : "");
    var nSec = parseInt(card.getAttribute("data-n") || "0", 10);
    // 小节标题（用于面板抬头）
    var secTitle = "";
    var h2 = document.getElementById(sec);
    if (h2) secTitle = (h2.textContent || "").replace(/\s+/g, " ").trim();
    card.innerHTML = '<div class="sq-header">' +
      '<span class="sq-title">⚡ 学完就练</span>' +
      '<button class="sq-btn">开始练习 ▶</button></div>';
    var btn = card.querySelector(".sq-btn");
    btn.addEventListener("click", function () {
      btn.disabled = true;
      var t0 = btn.textContent;
      btn.textContent = "题目加载中…";
      loadBank(function (err) {
        btn.disabled = false;
        btn.textContent = t0;
        if (err) { btn.textContent = "题库加载失败，点击重试"; return; }
        openDrawer();
        renderBatch(sec, ch, secTitle);
      });
    });
  }

  function boot() {
    document.querySelectorAll(".sec-quiz[data-sec]").forEach(initCard);
    /* 扫码自动打开练习：URL 含 ?quiz=auto#sNN 时自动展开对应小节抽屉 */
    try {
      var p = new URLSearchParams(location.search);
      if (p.get("quiz") === "auto" && location.hash) {
        var secId = location.hash.slice(1);
        var card = document.querySelector('.sec-quiz[data-sec="' + secId + '"]');
        if (card) {
          var h2 = document.getElementById(secId);
          if (h2) h2.scrollIntoView({ behavior: "smooth", block: "start" });
          var btn = card.querySelector(".sq-btn");
          if (btn) setTimeout(function () { btn.click(); }, 600);
        }
      }
    } catch (e) {}
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
