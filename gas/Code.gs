/* =====================================================================
 *  小撲的金鑰中繼（Google Apps Script，免費）
 *  網頁 → 這支 GAS → Gemini / Groq…。金鑰存在 GAS 的「指令碼屬性」，網頁原始碼看不到。
 *
 *  設定步驟：
 *  1. 打開 https://script.google.com →「新專案」，把這整個檔案貼上取代 Code.gs 的內容，存檔。
 *  2. 左側齒輪「專案設定」→ 最下面「指令碼屬性」→「新增指令碼屬性」：
 *       GEMINI_KEY = 你的 Gemini 金鑰
 *       GROQ_KEY   = 你的 Groq 金鑰（沒有可不填）
 *  3. 右上「部署」→「新增部署作業」→ 類型選「網頁應用程式」：
 *       執行身分：我
 *       誰可以存取：所有人
 *     按「部署」，第一次會要求授權（允許它連到外部網址），完成後複製「網頁應用程式網址」（…/exec）。
 *  4. 在 index.html 的 API_CONFIG.gas.url 貼上這個網址，並把 API_CONFIG.keys 裡的金鑰全部清空。
 *  ※ 之後改了這份程式碼，要「部署」→「管理部署作業」→ 編輯 → 版本選「新版本」，網址才會更新內容。
 * ===================================================================== */

// 防止被別人大量拿去用：超過就暫時拒絕（數字可自行調整）
const LIMIT_PER_MINUTE = 60;
const LIMIT_PER_DAY = 2000;

const UPSTREAM = {
  gemini:     { origin: 'https://generativelanguage.googleapis.com', prop: 'GEMINI_KEY', google: true,
                paths: [/^\/v1beta\/models$/, /^\/v1beta\/models\/[\w.\-]+:(generateContent|embedContent|batchEmbedContents)$/] },
  groq:       { origin: 'https://api.groq.com',     prop: 'GROQ_KEY',       paths: [/^\/openai\/v1\/(chat\/completions|models)$/] },
  openrouter: { origin: 'https://openrouter.ai',    prop: 'OPENROUTER_KEY', paths: [/^\/api\/v1\/(chat\/completions|models)$/] },
  deepseek:   { origin: 'https://api.deepseek.com', prop: 'DEEPSEEK_KEY',   paths: [/^\/(chat\/completions|models)$/] },
  openai:     { origin: 'https://api.openai.com',   prop: 'OPENAI_KEY',     paths: [/^\/v1\/(chat\/completions|models)$/] }
};

// 網頁送來：{ pid, method, path, body }；回傳：{ status, data }
function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const up = UPSTREAM[req.pid];
    const method = String(req.method || 'POST').toUpperCase();
    const path = String(req.path || '').split('?')[0];
    if (!up || !up.paths.some(function (r) { return r.test(path); }) || (method !== 'GET' && method !== 'POST')) {
      return reply(404, '不支援的請求');
    }
    const limited = rateLimit();
    if (limited) return reply(429, limited);

    const key = PropertiesService.getScriptProperties().getProperty(up.prop);
    if (!key) return reply(500, '中繼還沒設定 ' + up.prop + '（指令碼屬性）');

    const headers = up.google ? { 'x-goog-api-key': key } : { 'Authorization': 'Bearer ' + key };
    const opt = { method: method.toLowerCase(), headers: headers, muteHttpExceptions: true };
    if (method === 'POST') { opt.contentType = 'application/json'; opt.payload = JSON.stringify(req.body || {}); }
    const res = UrlFetchApp.fetch(up.origin + path, opt);
    const text = res.getContentText();
    let data;
    try { data = JSON.parse(text); } catch (err) { data = { error: { message: text.slice(0, 300) } }; }
    return out({ status: res.getResponseCode(), data: data });
  } catch (err) {
    return reply(500, '中繼錯誤：' + err);
  }
}

// 用瀏覽器直接打開網址時，顯示運作中
function doGet() {
  return out({ status: 200, data: { ok: true, message: '小撲中繼運作中' } });
}

function rateLimit() {
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const cache = CacheService.getScriptCache();
    const now = new Date();
    const mKey = 'm' + Math.floor(now.getTime() / 60000);
    const m = Number(cache.get(mKey) || 0);
    if (m >= LIMIT_PER_MINUTE) return '請求太頻繁，等一分鐘再試';
    cache.put(mKey, String(m + 1), 120);

    const props = PropertiesService.getScriptProperties();
    const dKey = 'count_' + Utilities.formatDate(now, 'Asia/Taipei', 'yyyyMMdd');
    const d = Number(props.getProperty(dKey) || 0);
    if (d >= LIMIT_PER_DAY) return '今天的使用次數已達上限，明天再來';
    props.setProperty(dKey, String(d + 1));
    return '';
  } finally {
    lock.releaseLock();
  }
}

function reply(status, message) { return out({ status: status, data: { error: { code: status, message: message } } }); }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
