// @ts-nocheck
// ATM-01 v2: authenticated news collector; never posts to social media.
import { Pool } from "jsr:@db/postgres@^0";
import { XMLParser } from "npm:fast-xml-parser@5";

const pool = new Pool(Deno.env.get("SUPABASE_DB_URL"), 1, true);
const parser = new XMLParser({
  ignoreAttributes: false, parseTagValue: false,
  processEntities: false, trimValues: true
});

const feeds = [
  ["Investing Forex", "https://www.investing.com/rss/news_1.rss"],
  ["Investing Commodities", "https://www.investing.com/rss/news_11.rss"],
  ["Federal Reserve", "https://www.federalreserve.gov/feeds/press_monetary.xml"],
  ["Fed Speeches", "https://www.federalreserve.gov/feeds/speeches_and_testimony.xml"],
  ["ECB", "https://www.ecb.europa.eu/rss/press.html"]
];
const probes = [
  ...feeds,
  ["BLS CPI", "https://www.bls.gov/feed/cpi.rss"],
  ["BLS NFP", "https://www.bls.gov/feed/empsit.rss"],
  ["Forex Factory Calendar", "https://nfs.faireconomy.media/ff_calendar_thisweek.json"]
];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: {"Content-Type":"application/json","Cache-Control":"no-store"}
  });
}
function authorized(req) {
  const key = Deno.env.get("ATM_JOB_SECRET") || "";
  const input = req.headers.get("x-atm-job-secret") || "";
  if (key.length < 32 || key.length !== input.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ input.charCodeAt(i);
  return diff === 0;
}
const hostKey = (host) => host.toLowerCase().replace(/^www\./, "");
const field = (x) => {
  if (Array.isArray(x)) {
    const alternate = x.find(v => v?.["@_rel"] === "alternate") || x[0];
    return field(alternate);
  }
  return typeof x === "string" ? x : (x?.["#text"] || x?.["@_href"] || "");
};
function clean(s) {
  return String(s ?? "").replace(
    /&(?:amp|quot|apos|lt|gt|nbsp|#39|#x27);/gi,
    m => ({"&amp;":"&","&quot;":'"',"&apos;":"'","&lt;":"<","&gt;":">","&nbsp;":" ","&#39;":"'","&#x27;":"'"})[m.toLowerCase()] || m
  ).replace(/&#(\d+);/g, (m,n) => {
    try { return String.fromCodePoint(Number(n)); } catch { return m; }
  }).replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
}
function normalizeLink(value, base) {
  if (!value || /[\x00-\x20\x7f\\]/.test(value.trim())) return "";
  try {
    const u = new URL(value.replace(/&amp;/g,"&").trim(), base);
    if (hostKey(u.hostname) !== hostKey(new URL(base).hostname)) return "";
    if (u.protocol === "http:") u.protocol = "https:";
    if (u.protocol !== "https:" || u.port || u.username || u.password) return "";
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|ref$|fbclid$|gclid$)/i.test(k)) u.searchParams.delete(k);
    }
    return u.href;
  } catch { return ""; }
}
const relevant = (s) => /\b(gold|silver|xau\s*usd|xauusd|forex|dollar|usd|eur|euro|gbp|pound|yen|jpy|aud|cad|chf|nzd|fed|fomc|ecb|boj|boe|inflation|cpi|pce|payrolls|rates?|central bank|treasury|gdp|jobs|employment|retail sales|monetary policy|federal reserve|economic outlook|interest rate|european central bank)\b/i.test(s);

async function fetchPage(start) {
  let u = new URL(start);
  const host = hostKey(u.hostname);
  const signal = AbortSignal.timeout(20000);
  for (let i = 0; i <= 3; i++) {
    if (u.protocol !== "https:" || hostKey(u.hostname) !== host ||
        u.port || u.username || u.password) throw Error("Disallowed redirect");
    const r = await fetch(u, {redirect:"manual",signal});
    if ([301,302,303,307,308].includes(r.status)) {
      const next = r.headers.get("location");
      await r.body?.cancel();
      if (!next) throw Error("Redirect without location");
      u = new URL(next,u);
      continue;
    }
    if (!r.ok) {
      await r.body?.cancel();
      throw Error("HTTP " + r.status);
    }
    if (!r.body) throw Error("Empty response");
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let size = 0, text = "";
    try {
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 3000000) {
          await reader.cancel();
          throw Error("Response too large");
        }
        text += decoder.decode(value,{stream:true});
      }
      return text + decoder.decode();
    } finally { reader.releaseLock(); }
  }
  throw Error("Too many redirects");
}
function parseEntries(text, calendar = false) {
  if (calendar) {
    const items = JSON.parse(text);
    if (!Array.isArray(items)) throw Error("Invalid calendar JSON");
    return items;
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error("Invalid XML");
  const data = parser.parse(text);
  const raw = data?.rss?.channel?.item ?? data?.feed?.entry ?? data?.["rdf:RDF"]?.item;
  if (!raw) throw Error("No RSS entries found");
  return Array.isArray(raw) ? raw : [raw];
}
function filterStories(source, url, entries, now = Date.now()) {
  const found = new Map();
  for (const item of entries.slice(0,100)) {
    const title = clean(field(item.title));
    const link = normalizeLink(field(item.link) || field(item.guid), url);
    const date = Date.parse(field(item.pubDate) || field(item.published) ||
      field(item.updated) || field(item["dc:date"]) || "");
    if (!link || !relevant(title) || title.length < 15 ||
        !Number.isFinite(date) || date < now-86400000 || date > now+300000) continue;
    found.set(link,{discovery:source,discovery_url:link,raw_title:title,published_at:new Date(date).toISOString()});
  }
  return [...found.values()].slice(0,35);
}
async function save(rows) {
  if (!rows.length) return 0;
  const conn = await pool.connect();
  try {
    const result = await conn.queryObject`
      INSERT INTO atm_news_v3.stories(discovery,discovery_url,raw_title,published_at)
      SELECT discovery,discovery_url,raw_title,published_at::timestamptz
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
      AS r(discovery text,discovery_url text,raw_title text,published_at text)
      ON CONFLICT(discovery_url) DO NOTHING RETURNING id`;
    return result.rows.length;
  } finally { conn.release(); }
}
Deno.serve(async req => {
  if (req.method !== "POST") return json({ok:false,error:"POST required"},405);
  if (!authorized(req)) return json({ok:false,error:"Unauthorized"},401);
  let body;
  try { body = await req.json(); } catch { return json({ok:false,error:"JSON body required"},400); }

  if (body?.probe === true) {
    const results = await Promise.all(probes.map(async ([source,url]) => {
      try {
        const items = parseEntries(await fetchPage(url), source === "Forex Factory Calendar");
        return {source,status:"WORKING",items:items.length};
      } catch(e) { return {source,status:"FAILED",error:e.message}; }
    }));
    return json({mode:"source_test",results});
  }

  const persist = body?.persist === true;
  const collected = await Promise.all(feeds.map(async ([source,url]) => {
    try {
      const entries = parseEntries(await fetchPage(url));
      return {source,seen:entries.length,rows:filterStories(source,url,entries)};
    } catch(e) { return {source,error:e.message}; }
  }));
  const sources = [];
  for (const item of collected) {
    if (item.error) { sources.push({source:item.source,ok:false,error:item.error}); continue; }
    const {source,seen,rows} = item;
    try {
      const inserted = persist ? await save(rows) : 0;
      sources.push({source,ok:true,seen,eligible:rows.length,inserted,
        sample:rows.slice(0,2).map(r => ({headline:r.raw_title,url:r.discovery_url}))});
    } catch(e) {
      console.error(source + " database write failed", e?.code || e?.name || "error");
      sources.push({source,ok:false,error:"Database write failed; see logs"});
    }
  }
  const ok = sources.some(s=>s.ok);
  return json({ok,partial:sources.some(s=>!s.ok),mode:persist?"collect":"preview",sources},ok?200:502);
});
