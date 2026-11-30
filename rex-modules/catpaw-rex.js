// 猫爪 CatPaw · Rex / Forward 兼容模块 v1.0.0
// 接的是你那份 CatVodSpiderios v0.1.0 服务 (index.js, MD5 d8e69da8c37a29afe50fdc8de9dbf268)。
// 它本身是 Node 服务端,不是 Rex 模块,也贴不进 Cloudflare Workers,
// 所以这里做的是 Rex 端的壳: Rex -> 你的 Cat 服务 -> 站源 -> 网盘播放链接。
//
// 先把 Cat 服务跑起来,才能用本模块:
//   node index.js            (默认监听 9988, /health 应返回 {"ok":true,"name":"CatVodSpiderios"})
// 然后在本模块参数里填 server,例: http://192.168.1.10:9988
// 手机和服务须在同一局域网,或填一个能从手机访问到的公网地址,不要填 127.0.0.1。
//
// 本地实测 (2026-11-30,接本地 9989 端口的同一份服务):
//   POST /config 返站源列表;多多 /spider/duoduo/3 搜索"子夜归"有结果,
//   分类 id=1 电影 (64 页)、id=2 电视剧 (45 页)、id=3 综艺 (5 页)、id=4 动漫 (19 页)均有列表,
//   快映 /spider/kuaiying/3 分类也有列表;玩偶 403、木偶/虎斑 500、片库超时,故站源只留多多与快映。
//   详情 POST {"id":[vod_id]} 有的片会带 vod_play_from/vod_play_url (百度盘源),有的片当时无播放源,
//   属上游不稳定,模块里无源时会明说,不会假装能播。
//   起播 POST /play {"flag","id"} 2026-11-30 实测返回 500:
//   "还没有配置百度网盘 Cookie,请先去配置中心登录百度网盘" —— 播百度盘源前,
//   须先在 Cat 服务的配置中心登录百度网盘,这是服务端的要求,不是模块 bug。
// 弹幕: Cat 服务的 /danmusearch/api/search 与 /api/v2/fongmi/danmaku 本地搜得到、
//   能返回分集弹幕地址列表,但取真实弹幕内容一步本地未通 (500 / 0 条),
//   所以本模块不承诺弹幕;Rex 里如需弹幕,另在自定义弹幕 API 里填 Cat 服务地址再验证。

var WidgetMetadata = {
  id: "muse.catpaw.rex",
  title: "猫爪 CatPaw",
  description: "接你自己的 CatPaw 服务 (CatVodSpiderios): 多多/快映站源浏览与搜索,详情选集后经 /play 取播放链接。须先填 server 地址,百度盘源须先在 Cat 配置中心登录百度网盘。",
  author: "Muse",
  site: "https://9280.kstore.vip/cat/index.js",
  version: "1.0.0",
  requiredVersion: "0.0.1",
  detailCacheDuration: 60,
  modules: [
    {
      title: "猫爪·分类",
      description: "按站源分类浏览,须先填 server 地址",
      requiresWebView: false,
      functionName: "loadCatList",
      cacheDuration: 600,
      params: [
        {
          name: "server",
          title: "Cat 服务地址",
          type: "input",
          description: "例 http://192.168.1.10:9988,不要填 127.0.0.1,末尾不要带斜杠",
          value: ""
        },
        {
          name: "site",
          title: "站源",
          type: "enumeration",
          value: "duoduo",
          enumOptions: [
            { title: "多多|4K", value: "duoduo" },
            { title: "快映|4K", value: "kuaiying" }
          ]
        },
        {
          name: "channel",
          title: "分类",
          type: "enumeration",
          value: "1",
          enumOptions: [
            { title: "电影", value: "1" },
            { title: "电视剧", value: "2" },
            { title: "综艺", value: "3" },
            { title: "动漫", value: "4" }
          ]
        },
        { name: "page", title: "页码", type: "page" }
      ]
    },
    {
      id: "loadResource",
      title: "加载资源",
      functionName: "loadResource",
      type: "stream",
      cacheDuration: 0,
      params: [
        {
          name: "server",
          title: "Cat 服务地址",
          type: "input",
          description: "与分类模块填同一个地址",
          value: ""
        },
        {
          name: "site",
          title: "站源",
          type: "enumeration",
          value: "duoduo",
          enumOptions: [
            { title: "多多|4K", value: "duoduo" },
            { title: "快映|4K", value: "kuaiying" }
          ]
        }
      ]
    }
  ],
  search: {
    title: "猫爪搜索",
    functionName: "searchCat",
    params: [
      {
        name: "server",
        title: "Cat 服务地址",
        type: "input",
        description: "例 http://192.168.1.10:9988",
        value: ""
      },
      {
        name: "site",
        title: "站源",
        type: "enumeration",
        value: "duoduo",
        enumOptions: [
          { title: "多多|4K", value: "duoduo" },
          { title: "快映|4K", value: "kuaiying" }
        ]
      },
      { name: "keyword", title: "关键词", type: "input" },
      { name: "page", title: "页码", type: "page" }
    ]
  }
};

var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

function stripHtml(s) {
  if (!s) return "";
  return String(s)
    .replace(/<br\s*\/?>(\s*)/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .trim();
}

function toInt(v, dft) {
  var n = parseInt(v, 10);
  return isNaN(n) || n < 1 ? dft : n;
}

function cleanBase(server) {
  if (!server) return "";
  var b = String(server).trim().replace(/\/+$/, "");
  return b;
}

function serverTip() {
  return [{
    id: "catpaw_tip",
    type: "url",
    title: "先填 Cat 服务地址",
    description: "在电脑上跑 node index.js (默认 9988),再把地址填到本模块参数 server 里,例如 http://192.168.1.10:9988。手机和服务须在同一局域网,不要填 127.0.0.1。百度盘源还须先在 Cat 配置中心登录百度网盘。",
    mediaType: "movie",
    link: "tip|catpaw"
  }];
}

async function catPost(base, site, path, body) {
  var url = base + "/spider/" + site + "/3/" + path;
  var resp = await Widget.http.post(url, JSON.stringify(body), {
    headers: { "Content-Type": "application/json", "User-Agent": UA }
  });
  var data = resp.data;
  if (typeof data === "string") {
    try { data = JSON.parse(data); } catch (e) { throw new Error("Cat 服务返回的不是 JSON: " + data.slice(0, 200)); }
  }
  if (data && data.statusCode && data.statusCode >= 400) {
    throw new Error(data.message || ("Cat 服务报错 " + data.statusCode));
  }
  if (data && data.error) throw new Error(data.message || data.error);
  return data;
}

function mapVod(base, site, v) {
  // link 里带上 server 地址,详情与起播才能不依赖模块参数再找到服务。
  var link = "catpaw|" + base + "|" + site + "|" + (v.vod_id || "");
  return {
    id: link,
    type: "url",
    title: v.vod_name || "",
    coverUrl: v.vod_pic || "",
    posterPath: v.vod_pic || "",
    backdropPath: v.vod_pic || "",
    releaseDate: v.vod_year ? String(v.vod_year) : "",
    mediaType: "movie",
    genreTitle: v.vod_remarks || "",
    description: stripHtml(v.vod_content || v.vod_blurb || "").slice(0, 300),
    link: link
  };
}

async function loadCatList(params) {
  params = params || {};
  var base = cleanBase(params.server);
  if (!base) return serverTip();
  var site = params.site || "duoduo";
  var page = toInt(params.page, 1);
  var json = await catPost(base, site, "category", { id: String(params.channel || "1"), page: page });
  var list = (json && json.list) || [];
  return list.map(function (v) { return mapVod(base, site, v); });
}

async function searchCat(params) {
  params = params || {};
  var keyword = (params.keyword || "").trim();
  if (!keyword) return [];
  var base = cleanBase(params.server);
  if (!base) return serverTip();
  var site = params.site || "duoduo";
  var page = toInt(params.page, 1);
  var json = await catPost(base, site, "search", { wd: keyword, page: page });
  var list = (json && json.list) || [];
  return list.map(function (v) { return mapVod(base, site, v); });
}

// vod_play_url 格式: 线路间 "$$$", 同线路集间 "#", 每集 "集名$token"(token 为 base64 JSON)。
function parsePlay(v) {
  var froms = (v.vod_play_from || "").split("$$$");
  var urlGroups = (v.vod_play_url || "").split("$$$");
  var episodes = [];
  urlGroups.forEach(function (group, gi) {
    var fromName = froms[gi] || ("线路" + (gi + 1));
    group.split("#").forEach(function (seg) {
      if (!seg) return;
      var idx = seg.indexOf("$");
      var epName = idx > 0 ? seg.substring(0, idx) : "正片";
      var token = idx > 0 ? seg.substring(idx + 1) : seg;
      if (!token) return;
      episodes.push({
        id: "catpawplay|" + fromName + "|" + token,
        type: "url",
        title: urlGroups.length > 1 ? fromName + " · " + epName : epName,
        _flag: fromName,
        _token: token
      });
    });
  });
  return episodes;
}

async function loadCatDetail(base, site, vodId) {
  var json = await catPost(base, site, "detail", { id: [vodId] });
  var list = (json && json.list) || [];
  if (!list.length) return null;
  var v = list[0];
  var item = mapVod(base, site, v);
  item.description = stripHtml(v.vod_content || "");
  if (v.vod_actor) {
    item.peoples = String(v.vod_actor).split(",").filter(Boolean).map(function (name) {
      return { id: name, title: name };
    });
  }
  var episodes = parsePlay(v);
  if (episodes.length) {
    item.episodeItems = episodes.map(function (ep) {
      return {
        id: "catpawplay|" + base + "|" + site + "|" + ep._flag + "|" + ep._token,
        type: "url",
        title: ep.title,
        link: "catpawplay|" + base + "|" + site + "|" + ep._flag + "|" + ep._token,
        mediaType: item.mediaType
      };
    });
  } else {
    item.description = (item.description ? item.description + "\n" : "") +
      "暂无播放源: 该片在 Cat 服务里当前没有可播的网盘线路 (上游时有时无),或须先在 Cat 配置中心登录对应网盘。换个片或稍后再试。";
  }
  return item;
}

async function loadDetail(link) {
  if (!link || typeof link !== "string") return null;
  var parts = link.split("|");
  // link 格式: catpaw|base|site|vod_id
  if (parts[0] !== "catpaw" || parts.length < 4) return null;
  var base = cleanBase(parts[1]);
  var site = parts[2];
  var vodId = parts.slice(3).join("|");
  if (!base) return null;
  return loadCatDetail(base, site, vodId);
}

async function playEpisode(base, site, flag, token) {
  var p = await catPost(base, site, "play", { flag: flag, id: token });
  var urls = (p && p.url) || [];
  var out = [];
  for (var i = 0; i + 1 < urls.length; i += 2) {
    var label = urls[i], u = urls[i + 1];
    if (typeof u === "string" && /^https?:\/\//i.test(u)) {
      out.push({ name: String(label || "默认画质"), description: p.extra && p.extra.danmaku ? "含弹幕链接" : "", url: u });
    }
  }
  if (!out.length && typeof p.url === "string" && /^https?:\/\//i.test(p.url)) {
    out.push({ name: "默认画质", url: p.url });
  }
  return out;
}

async function loadResource(params) {
  params = params || {};
  var base = cleanBase(params.server);
  var site = params.site || "duoduo";
  var link = params.link || "";
  if (typeof link === "string" && link.indexOf("catpawplay|") === 0) {
    var p = link.split("|");
    // link 格式: catpawplay|base|site|flag|token
    if (p.length >= 5) { base = cleanBase(p[1]); site = p[2]; }
    var flag = p.length >= 5 ? (p[3] || "") : (p[2] || "");
    var token = p.length >= 5 ? p.slice(4).join("|") : p.slice(3).join("|");
    if (!base) throw new Error("先填 Cat 服务地址 (模块参数 server),例如 http://192.168.1.10:9988");
    var res = await playEpisode(base, site, flag, token);
    if (res.length) return res;
    throw new Error("Cat 服务 /play 未返回可播链接,可能须先在 Cat 配置中心登录对应网盘。");
  }
  if (typeof link === "string" && link.indexOf("catpaw|") === 0) {
    var parts = link.split("|");
    if (parts.length >= 4) { base = cleanBase(parts[1]); site = parts[2]; }
    var vodId = parts.length >= 4 ? parts.slice(3).join("|") : parts.slice(2).join("|");
    if (!base) throw new Error("先填 Cat 服务地址 (模块参数 server),例如 http://192.168.1.10:9988");
    var detail = await loadCatDetail(base, site, vodId);
    if (!detail || !detail.episodeItems || !detail.episodeItems.length) {
      throw new Error("该片在 Cat 服务里当前暂无播放源,或须先在 Cat 配置中心登录对应网盘。");
    }
    var first = detail.episodeItems[0];
    var fp = first.link.split("|");
    var fres = await playEpisode(base, site, fp[3] || "", fp.slice(4).join("|"));
    if (fres.length) return fres;
    throw new Error("Cat 服务 /play 未返回可播链接,可能须先在 Cat 配置中心登录对应网盘。");
  }
  if (params.videoUrl) return [{ name: "默认线路", url: params.videoUrl }];
  return null;
}
