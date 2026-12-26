/*
 * Pin Indicator · 笔记锁定指示器
 *
 * 笔记「锁定」（= Obsidian 的 pin）之后，右上角那个 ⋯ 按钮变成锁图标 + 红色，
 * 一眼就看得出来当前这篇笔记是不是锁着的。
 *
 * 原理：
 *   Obsidian 给每个视图挂了 moreOptionsButtonEl（就是右上角的 ⋯ 按钮），
 *   标签页有 leaf.pinned 状态。两边一配对，换图标 + 加 class 就完事。
 *
 * 关键坑（实测踩过）：
 *   1) pinned-change 事件是在【leaf】上触发的，不是 app.workspace 上。
 *      源码：setPinned = function(e){ this.pinned=e; this.trigger("pinned-change", e); ... }
 *      所以必须逐个 leaf 监听，只在 workspace 上监听是收不到的。
 *   2) Obsidian 1.16 里，视图的 ⋯ 按钮是「晚于 leaf 创建」才插进 DOM 的
 *      （手机端尤其明显：打开空白标签页再开笔记，按钮是新建的，
 *       而 layout-change 已经过去了）→ 之前刷新时按钮还不存在，图标永远不换。
 *      解决：用 MutationObserver 盯着 .view-action 的出现，一出现就刷。
 *
 * 为什么不写 CSS 片段？
 *   Obsidian 只给侧边抽屉加了 .is-pinned，标签页本身没有对应的祖先 class，
 *   纯 CSS 选不到「当前锁定标签页里的 ⋯」。（:has() 在手机端不保证可用，不能依赖）
 */

const { Plugin, setIcon, Notice } = require("obsidian");

const CSS_CLASS = "pin-indicator-active";
const VIEW_CLASS = "pin-indicator-pinned";
const DATA_ATTR = "data-pin-indicator";
const ICON_PINNED = "lock";
const ICON_NORMAL = "more-vertical";

module.exports = class PinIndicatorPlugin extends Plugin {
  onload() {
    // 已经挂过监听器的 leaf，避免重复注册
    this._hooked = new WeakSet();

    // 刷单个标签页
    this.refreshLeaf = (leaf) => {
      const btn = leaf && leaf.view && leaf.view.moreOptionsButtonEl;
      if (!btn) return;

      const pinned = !!leaf.pinned;
      btn.classList.toggle(CSS_CLASS, pinned);

      // 手机端原生界面（native chrome）里右上角按钮由系统绘制，CSS 染不上色。
      // 给 leaf 容器挂一个 class，让 styles.css 在笔记标题上补一个红色「已锁定」标记。
      if (leaf.containerEl) leaf.containerEl.classList.toggle(VIEW_CLASS, pinned);

      // 换图标：锁定 → 锁；未锁定 → 原来的三个点
      // 只在状态真的变了时才重设，避免每次刷新都重建 SVG
      const want = pinned ? ICON_PINNED : ICON_NORMAL;
      if (btn.getAttribute(DATA_ATTR + "-icon") !== want) {
        setIcon(btn, want);
        btn.setAttribute(DATA_ATTR + "-icon", want);
      }

      if (pinned) {
        btn.setAttribute(DATA_ATTR, "1");
        btn.setAttribute("aria-description", "This note is pinned");
      } else {
        btn.removeAttribute(DATA_ATTR);
        btn.removeAttribute("aria-description");
      }
    };

    // 刷所有标签页，并给新出现的 leaf 挂上监听
    this.refreshAll = () => {
      this.patchTabSwitcher();   // 手机上「标签页切换器」的滑动关闭也要拦住
      this.patchLeafDetach();    // 兜底：任何 close 路径对锁定标签页都拦一道
      this.app.workspace.iterateAllLeaves((leaf) => {
        this.refreshLeaf(leaf);

        // pinned-change 在 leaf 上，不在 workspace 上
        if (!this._hooked.has(leaf)) {
          this._hooked.add(leaf);
          leaf.on("pinned-change", () => {
            this.refreshLeaf(leaf);
            // Obsidian 在 pinned-change 之后还会跑 updateHeader()，
            // 可能把图标刷回去，隔一拍再补两次（幂等，不会死循环）
            setTimeout(() => this.refreshLeaf(leaf), 150);
            setTimeout(() => this.refreshLeaf(leaf), 600);
          });
        }
      });
    };

    // 1.16 之后视图按钮是后插入 DOM 的 → 盯着它出现
    // 只在新增节点里出现 .view-action / .view-header 时才干活，平时几乎零开销
    this._timer = null;
    this.scheduleRefresh = () => {
      if (this._timer) return;
      this._timer = setTimeout(() => {
        this._timer = null;
        this.refreshAll();
      }, 120);
    };

    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.classList && n.classList.contains("view-action")) {
            this.scheduleRefresh();
            return;
          }
          if (n.querySelector && n.querySelector(".view-action, .view-header")) {
            this.scheduleRefresh();
            return;
          }
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    this.register(() => obs.disconnect());

    // 布局变化 / 切换标签页时重刷（同时把新 leaf 挂上）
    this.registerEvent(this.app.workspace.on("layout-change", () => this.refreshAll()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.refreshAll()));

    // 布局就绪后刷一遍
    this.app.workspace.onLayoutReady(() => this.refreshAll());

    // 还要直接刷一次：
    // 实测插件在布局已就绪的情况下加载时，onLayoutReady 不一定回调，
    // 结果一个 leaf 都没挂上监听，点锁定后完全不响应。
    this.refreshAll();
    // 再兜一次，防界面还没渲染完
    setTimeout(() => this.refreshAll(), 1500);

    // 手机端 1.16：锁定的标签页仍能被「关闭」命令关掉
    // （Obsidian 自己的逻辑：workspace:close → (!isPhone && pinned) ? 解锁 : 关闭）
    // 这里把手机端也改成「锁定时关闭 → 先解锁，不关页」
    this.patchCloseCommand();
  }

  // 兜底：手机端任何把标签页 detach 掉的路径，遇到锁定的就改成「解锁」不关闭
  // （比如手机上的「关闭全部」命令、原生界面里的关闭）
  patchLeafDetach() {
    if (this._detachPatched) return;
    let any = null;
    this.app.workspace.iterateAllLeaves((l) => { if (!any) any = l; });
    if (!any) return;
    const proto = Object.getPrototypeOf(any);
    if (!proto || typeof proto.detach !== "function" || proto.__pinIndicatorOrigDetach) {
      this._detachPatched = true;
      return;
    }
    const orig = proto.detach;
    const self = this;
    proto.__pinIndicatorOrigDetach = orig;
    proto.detach = function () {
      // 手机端：锁定的标签页不给关（也不解锁）——想关就先点解锁
      if (this.pinned && self.app.isMobile) {
        self.notifyPinned();
        return;
      }
      return orig.apply(this, arguments);
    };
    this._detachPatched = true;
  }

  // 手机端「标签页切换器」里左右滑动卡片 = 关闭（closeTab），它不看 pinned。
  // 这里包一层：锁定的卡片滑到一半弹回、不关闭（并解锁），和桌面一致。
  patchTabSwitcher() {
    const sw = this.app && this.app.mobileTabSwitcher;
    if (!sw || typeof sw.closeTab !== "function" || sw.__pinIndicatorOrig) return;
    const orig = sw.closeTab;
    const self = this;
    sw.__pinIndicatorOrig = orig;
    sw.closeTab = function (tab) {
      const leaf = tab && tab.leaf;
      if (leaf && leaf.pinned) {
        self.notifyPinned();
        return;
      }
      return orig.apply(this, arguments);
    };
  }

  // 把 workspace:close 包一层：手机端 + 当前标签页处于锁定时，改成解锁
  patchCloseCommand() {
    const cmd = this.app && this.app.commands && this.app.commands.commands
      && this.app.commands.commands["workspace:close"];
    if (!cmd || typeof cmd.checkCallback !== "function" || cmd.__pinIndicatorOrig) return;
    const orig = cmd.checkCallback;
    const self = this;
    cmd.__pinIndicatorOrig = orig;
    cmd.checkCallback = function (checking) {
      if (!checking && self.app.isMobile) {
        const leaf = self.app.workspace.activeLeaf;
        if (leaf && leaf.pinned) {
          self.notifyPinned();
          return true;   // 命令仍然"可用"，但什么也不做
        }
      }
      return orig.apply(this, arguments);
    };
  }

  // 锁定状态下试图关闭时的提示（1.5 秒内只弹一次，免得刷屏）
  notifyPinned() {
    const now = Date.now();
    if (now - (this._lastNotice || 0) < 1500) return;
    this._lastNotice = now;
    try {
      new Notice("已锁定：先解锁再关闭");
    } catch (e) {
      /* Notice 不可用就算了 */
    }
  }

  onunload() {
    // 还原被包过的 detach 守卫
    if (this._detachPatched) {
      let any = null;
      this.app.workspace.iterateAllLeaves((l) => { if (!any) any = l; });
      const proto = any && Object.getPrototypeOf(any);
      if (proto && proto.__pinIndicatorOrigDetach) {
        proto.detach = proto.__pinIndicatorOrigDetach;
        delete proto.__pinIndicatorOrigDetach;
      }
      this._detachPatched = false;
    }
    // 还原被包过的切换器关闭
    const sw = this.app && this.app.mobileTabSwitcher;
    if (sw && sw.__pinIndicatorOrig) {
      sw.closeTab = sw.__pinIndicatorOrig;
      delete sw.__pinIndicatorOrig;
    }
    // 还原被包过的关闭命令
    const cmd = this.app && this.app.commands && this.app.commands.commands
      && this.app.commands.commands["workspace:close"];
    if (cmd && cmd.__pinIndicatorOrig) {
      cmd.checkCallback = cmd.__pinIndicatorOrig;
      delete cmd.__pinIndicatorOrig;
    }
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    // 卸载时把加的东西清干净，别留残影
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf && leaf.containerEl) leaf.containerEl.classList.remove(VIEW_CLASS);
      const btn = leaf && leaf.view && leaf.view.moreOptionsButtonEl;
      if (!btn) return;
      btn.classList.remove(CSS_CLASS);
      btn.removeAttribute(DATA_ATTR);
      btn.removeAttribute(DATA_ATTR + "-icon");
      btn.removeAttribute("aria-description");
      try {
        setIcon(btn, ICON_NORMAL);
      } catch (e) {
        /* 恢复失败不影响卸载 */
      }
    });
  }
};
