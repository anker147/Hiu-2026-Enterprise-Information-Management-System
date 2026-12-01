/**
 * 关联图谱算法 —— 移植并适配自 luoluo-121/neural-creator-dashboard
 * 原始文件：src/neural/graph.js（PolyForm Noncommercial 1.0.0）
 * Required Notice: Copyright (c) 2026 luoluo-121 and neural-creator-dashboard contributors
 *
 * 本项目为课程学习用途（非商业），按原许可条款使用；算法已适配企业资料库数据模型：
 * 节点 = 资料库 / 分类 / 文档 / 标签，边 = 归属 / 引用 / 标签 / 共振。
 * 相较原实现省略了 concept 词表与 [[双链]]（企业场景无 Markdown 双链），
 * 以「文档 tags + refs」承担同等作用：共同标签 ≥2 视为双向共振。
 */

/** 节点类型（配色沿用本项目 tokens，见组件层） */
export const KINDS = {
  core: '资料库',
  folder: '分类',
  doc: '文档',
  tag: '标签',
  ghost: '未收录',
};

/** 边类型（每条边都有业务含义） */
export const LINK_KINDS = {
  contain: '归属',
  ref: '引用',
  tag: '标签',
  resonance: '双向共振',
};

export const CONTENT = new Set(['doc']);

/**
 * 由图谱数据推导节点与边。
 * @param {{folders: Array, files: Array}} data
 *   folders: { id, name, count }
 *   files:   { id, name, cat, owner, time, tags?: string[], refs?: number[] }
 */
export function buildGraph({ folders = [], files = [] } = {}) {
  const nodes = new Map();
  const add = (n) => {
    if (!nodes.has(n.id)) nodes.set(n.id, { tags: [], text: '', ...n });
    return nodes.get(n.id);
  };

  const edges = new Map();
  /** 登记一条边；同向多次累加 ab/ba，权重取最大值 */
  const link = (s, t, kind, w = 1) => {
    if (!nodes.has(s) || !nodes.has(t) || s === t) return;
    const [a, b] = s < t ? [s, t] : [t, s];
    const key = `${a}|${b}|${kind}`;
    const e = edges.get(key) || { a, b, kind, ab: 0, ba: 0, w: 0 };
    if (s === a) e.ab += 1;
    else e.ba += 1;
    e.w = Math.max(e.w, w);
    edges.set(key, e);
  };

  add({ id: 'core', kind: 'core', title: '资料库' });

  for (const f of folders) {
    add({ id: 'folder:' + f.name, kind: 'folder', title: f.name, count: f.count, color: f.colorB });
    link('core', 'folder:' + f.name, 'contain');
  }

  // 文档 → 分类归属
  for (const file of files) {
    const id = 'doc:' + file.id;
    add({
      id,
      kind: 'doc',
      title: file.name,
      short: file.name.replace(/\.[a-z0-9]+$/i, ''),
      cat: file.cat,
      owner: file.owner,
      time: file.time,
      tags: file.tags || [],
      text: `${file.name} ${file.owner} ${(file.tags || []).join(' ')}`,
    });
    link('folder:' + file.cat, id, 'contain');
  }

  const byId = new Map(files.map((f) => [f.id, f]));

  // 文档引用 → 实链或未收录（ghost）
  for (const file of files) {
    for (const ref of file.refs || []) {
      const target = byId.get(ref);
      const targetId = target ? 'doc:' + target.id : 'ghost:' + ref;
      if (!target) add({ id: targetId, kind: 'ghost', title: `#${ref}` });
      link('doc:' + file.id, targetId, 'ref');
    }
  }

  // 标签（大小写合并）
  for (const n of [...nodes.values()]) {
    for (const tag of n.tags || []) {
      const id = 'tag:' + tag.toLowerCase();
      add({ id, kind: 'tag', title: '#' + tag });
      link(n.id, id, 'tag');
    }
  }

  // 双向共振：两篇文档共享 ≥2 个标签
  const docs = [...nodes.values()].filter((n) => CONTENT.has(n.kind));
  for (let i = 0; i < docs.length; i += 1) {
    for (let j = i + 1; j < docs.length; j += 1) {
      const A = (docs[i].tags || []).map((t) => t.toLowerCase());
      const B = (docs[j].tags || []).map((t) => t.toLowerCase());
      const shared = A.filter((x) => B.includes(x));
      if (shared.length >= 2) {
        link(docs[i].id, docs[j].id, 'resonance', shared.length);
        link(docs[j].id, docs[i].id, 'resonance', shared.length);
      }
    }
  }

  // 度数与出入度统计（归属边不计入）
  const list = [...nodes.values()];
  const links = [...edges.values()].map((e) => ({
    ...e,
    both: e.ab > 0 && e.ba > 0,
    s: e.ab ? e.a : e.b,
    t: e.ab ? e.b : e.a,
  }));
  for (const n of list) {
    n.out = 0;
    n.in = 0;
    n.deg = 0;
    n.mutual = 0;
  }
  const index = new Map(list.map((n) => [n.id, n]));
  for (const l of links) {
    if (l.kind === 'contain') continue;
    const A = index.get(l.a);
    const B = index.get(l.b);
    if (!A || !B) continue;
    A.deg += 1;
    B.deg += 1;
    if (l.both) {
      A.mutual += 1;
      B.mutual += 1;
      A.out += 1;
      B.out += 1;
      A.in += 1;
      B.in += 1;
    } else {
      index.get(l.s).out += 1;
      index.get(l.t).in += 1;
    }
  }

  return { nodes: list, links, index };
}

/**
 * 一跳邻居，按方向分组：出链 out / 反链 back / 双向 mutual。
 * 同一对节点可能同时有多种连接，只保留「双向优先、其次权重高」的那条。
 */
export function neighbors(graph, id) {
  const best = new Map();
  const rank = (x) => (x.dir === 'mutual' ? 100 : 0) + x.link.w;
  for (const l of graph.links) {
    if ((l.a !== id && l.b !== id) || l.kind === 'contain') continue;
    const other = l.a === id ? l.b : l.a;
    const item = { id: other, link: l, dir: l.both ? 'mutual' : l.s === id ? 'out' : 'back' };
    const prev = best.get(other);
    if (!prev || rank(item) > rank(prev)) best.set(other, item);
  }
  const lists = { out: [], back: [], mutual: [] };
  for (const x of best.values()) lists[x.dir].push({ id: x.id, link: x.link });
  return lists;
}

/** 二度关联：没有直接相连，但共享标签 hub 的文档 */
export function latent(graph, id) {
  const near = new Set([
    id,
    ...graph.links
      .filter((l) => l.a === id || l.b === id)
      .map((l) => (l.a === id ? l.b : l.a)),
  ]);
  const hubs = graph.links
    .filter((l) => (l.a === id || l.b === id) && (l.kind === 'tag' || l.kind === 'resonance'))
    .map((l) => (l.a === id ? l.b : l.a));
  const score = new Map();
  for (const h of hubs) {
    for (const l of graph.links) {
      if (l.a !== h && l.b !== h) continue;
      const other = l.a === h ? l.b : l.a;
      if (near.has(other) || !CONTENT.has(graph.index.get(other)?.kind)) continue;
      score.set(other, [...(score.get(other) || []), graph.index.get(h).title]);
    }
  }
  return [...score]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([other, via]) => ({ id: other, via: [...new Set(via)] }));
}

/** 图谱统计 */
export function stats(graph) {
  const content = graph.nodes.filter((n) => CONTENT.has(n.kind));
  const real = graph.links.filter((l) => l.kind !== 'contain');
  return {
    docs: content.length,
    links: real.length,
    mutual: real.filter((l) => l.both).length,
    ghosts: graph.nodes.filter((n) => n.kind === 'ghost').length,
    lonely: content.filter((n) => !real.some((l) => l.a === n.id || l.b === n.id)).length,
    backlinked: content.filter((n) => n.in > 0).length,
  };
}

/* —— 本地图谱问答（规则匹配，不调用 AI；语义与原项目 askGraph 一致） —— */
export function askGraph(graph, question) {
  const q = String(question || '').trim();
  const C = graph.nodes.filter((n) => CONTENT.has(n.kind));
  const real = graph.links.filter((l) => l.kind !== 'contain');
  const name = (id) => graph.index.get(id)?.short || graph.index.get(id)?.title || id;
  const cards = [];

  if (/孤|没有连接|没链接|零散|断开|未关联|没人看/.test(q)) {
    const lonely = C.filter((n) => !real.some((l) => l.a === n.id || l.b === n.id));
    const weak = C.filter((n) => n.in === 0 && !lonely.includes(n));
    cards.push({
      tone: 'warn',
      title: '孤立文档',
      text: lonely.length ? `${lonely.length} 份文档除归属外没有任何关联。` : '没有完全孤立的文档。',
      items: lonely.map((n) => n.id),
    });
    cards.push({
      tone: 'info',
      title: '没有反链的文档',
      text: `${weak.length} 份文档只引用别人，还没被其他文档引用。`,
      items: weak.slice(0, 8).map((n) => n.id),
    });
  } else if (/双向|互链|共振|互相|共同/.test(q)) {
    const mutual = real.filter((l) => l.both).sort((a, b) => b.w - a.w);
    cards.push({
      tone: 'gold',
      title: '双向关联',
      text: `共 ${mutual.length} 组：两篇文档共同带有 ≥2 个标签，或互相引用。`,
      pairs: mutual.slice(0, 8).map((l) => [
        l.a,
        l.b,
        l.kind === 'resonance' ? `共同 ${l.w} 个标签` : LINK_KINDS[l.kind],
      ]),
    });
  } else if (/未收录|缺失|断链|找不到/.test(q)) {
    const ghosts = graph.nodes.filter((n) => n.kind === 'ghost');
    cards.push({
      tone: 'warn',
      title: '未收录的引用目标',
      text: ghosts.length
        ? `${ghosts.length} 处引用指向资料库中不存在的条目，建议补录或删除引用。`
        : '所有引用目标都已在资料库中。',
      items: ghosts.map((n) => n.id),
    });
  } else if (/引用|被引|依赖|来源/.test(q) && !/未收录|缺失|断链|找不到/.test(q)) {
    const refs = real.filter((l) => l.kind === 'ref').sort((a, b) => b.w - a.w);
    cards.push({
      tone: 'info',
      title: '引用关系',
      text: `共 ${refs.length} 条引用；按被引次数排序如下。`,
      pairs: refs.slice(0, 8).map((l) => [l.a, l.b, '引用']),
    });
  } else if (/核心|枢纽|中心|最重要|最关键/.test(q)) {
    const top = [...C].sort((a, b) => b.in + b.mutual - (a.in + a.mutual) || b.deg - a.deg).slice(0, 6);
    cards.push({
      tone: 'gold',
      title: '关联最密的文档',
      text: '按被引与双向关联数排序。',
      items: top.map((n) => n.id),
      meta: top.map((n) => `${n.deg} 条关联`),
    });
    const hubs = graph.nodes
      .filter((n) => n.kind === 'tag')
      .sort((a, b) => b.deg - a.deg)
      .slice(0, 5);
    if (hubs.length) {
      cards.push({
        tone: 'info',
        title: '最常用的标签',
        text: hubs.map((h) => `${h.title}（${h.deg}）`).join('、'),
        items: hubs.map((n) => n.id),
      });
    }
  } else {
    const words = q.replace(/[？?。，,！!]/g, ' ').split(/\s+/).filter((w) => w.length >= 1);
    const hits = graph.nodes
      .filter((n) => n.kind !== 'core')
      .map((n) => {
        const hay = `${n.title} ${n.text || ''} ${n.cat || ''}`.toLowerCase();
        const score = words.reduce(
          (s, w) => s + (n.title.toLowerCase().includes(w.toLowerCase()) ? 3 : hay.includes(w.toLowerCase()) ? 1 : 0),
          0
        );
        return { n, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
    cards.push(
      hits.length
        ? {
            tone: 'info',
            title: `与「${q}」相关`,
            text: `在标题、标签与归属中找到 ${hits.length} 处匹配。`,
            items: hits.map((h) => h.n.id),
          }
        : {
            tone: 'warn',
            title: '没有找到匹配',
            text: '可以试试：孤立文档、双向关联、引用关系、核心文档、未收录的引用。',
            items: [],
          }
    );
  }

  return cards.map((c) => ({ ...c, names: (c.items || []).map(name) }));
}
