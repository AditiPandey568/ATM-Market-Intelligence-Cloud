// ATM-03 v3.1: preview-first news publishing for Telegram Free and X via Buffer.
// Buffer diagnostic v3.1: safe account/channel separation, HTTP and network classification.
// A sample never sends a post or writes to the database.
// Turn on live only after migration of dispatch/delivery state and stopping local publishers.
import { Pool } from "jsr:@db/postgres@^0";

const env = k => Deno.env.get(k) || "";
const json = (body, status=200) => new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
function authorized(req){
  const a=env("ATM_JOB_SECRET"), b=req.headers.get("x-atm-job-secret")||"";
  if(a.length<32||a.length!==b.length)return false;
  let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;
}
const esc = s => String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const text = s => String(s??"").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,"").replace(/\s+/g," ").trim();
const chars = s => Array.from(String(s)).length;
const take = (s,n) => Array.from(s).slice(0,n).join("");
function short(s,n){
  if(chars(s)<=n)return s;
  const cut=take(s,n-1), i=cut.lastIndexOf(" ");
  return (i>n*0.65?cut.slice(0,i):cut).trimEnd()+"…";
}
const SOURCE_HOSTS = new Set(["federalreserve.gov","ecb.europa.eu","bankofcanada.ca","eia.gov","investing.com","fxstreet.com","forexfactory.com","bea.gov","bls.gov","bankofengland.co.uk","boj.or.jp","rba.gov.au"]);
function sourceURL(raw){
  const u=new URL(String(raw));
  if(u.protocol!=="https:"||u.username||u.password||u.port||!SOURCE_HOSTS.has(u.hostname.toLowerCase().replace(/^www\./,"")))throw Error("INVALID_SOURCE_URL");
  u.hash="";return u.href;
}
function cleanStory(row){
  const headline=text(row.headline);
  let summary=row.summary;
  if(typeof summary==="string"){try{summary=JSON.parse(summary);}catch{throw Error("INVALID_SUMMARY");}}
  if(!headline||headline.length>250||!Array.isArray(summary)||summary.length<5||summary.length>6||summary.some(s=>typeof s!=="string"||!text(s)||text(s).length>250))throw Error("INVALID_SUMMARY");
  return {...row,headline,summary:summary.map(text),source_name:text(row.source_name).slice(0,100),source_url:sourceURL(row.source_url)};
}

function categoryFor(s){
  const h=s.headline.toLowerCase(), all=(h+" "+s.source_name+" "+s.summary.join(" ")).toLowerCase();
  if(/\b(gold|silver|xauusd|xagusd|bullion)\b/.test(h))return {id:"METALS",icon:"🪙",label:"PRECIOUS METALS",hashtags:"#Gold #Silver #Forex"};
  if(/\b(oil|crude|opec|gas|energy|lng|brent|wti)\b/.test(h))return {id:"ENERGY",icon:"🛢️",label:"ENERGY MARKETS",hashtags:"#Energy #Commodities"};
  if(/\b(fomc|federal reserve|central bank|rate decision|policy rate|interest rate|rate announcement|ecb|bank of canada|bank of england)\b/.test(all))return {id:"CENTRAL_BANK",icon:"🏦",label:"CENTRAL BANKS",hashtags:"#CentralBanks #Forex"};
  if(/\b(us dollar|usd|dxy|dollar index)\b/.test(h))return {id:"USD",icon:"💵",label:"US DOLLAR",hashtags:"#USD #Forex"};
  if(/\b(inflation|cpi|pce|payrolls|gdp|jobs|employment|retail sales)\b/.test(h))return {id:"ECONOMY",icon:"📊",label:"ECONOMIC DATA",hashtags:"#Economy #Forex"};
  return {id:"MARKET",icon:"🌐",label:"GLOBAL MARKETS",hashtags:"#MarketNews #Forex"};
}
function imageConfig(category){
  const value=env("ATM_IMAGE_URL_"+category.id)||env("ATM_IMAGE_URL_DEFAULT");
  if(!value)return {url:null,status:"IMAGE_NOT_CONFIGURED"};
  try{
    const u=new URL(value), origin=new URL(env("SUPABASE_URL")).origin;
    if(u.protocol!=="https:"||u.origin!==origin||u.username||u.password||u.search||u.hash||
      !u.pathname.startsWith("/storage/v1/object/public/")||!/\.(png|jpe?g)$/i.test(u.pathname))throw Error();
    return {url:u.href,status:"CONFIGURED"};
  }catch{return {url:null,status:"INVALID_IMAGE_URL_USE_PUBLIC_PROJECT_STORAGE"};}
}
function boldNumbers(value){
  // Escape each literal piece; no model-provided markup is trusted.
  const re=/(?:[$€£]\s*)?\b\d+(?:[.,]\d+)*(?:[¼½¾])?(?:\s*(?:%|basis points?|bps|percent|million|billion|trillion))?/gi;
  let out="",at=0;
  for(const m of String(value).matchAll(re)){
    out+=esc(value.slice(at,m.index))+"<b>"+esc(m[0])+"</b>";at=m.index+m[0].length;
  }
  return out+esc(value.slice(at));
}
function istDate(stamp){
  return new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"short",year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date(stamp));
}
function weighted(s){return Array.from(s).reduce((a,c)=>a+(c.codePointAt(0)<128?1:2),0);}
function fitWeighted(s,budget){
  if(budget<=0)return "";
  if(weighted(s)<=budget)return s;
  if(budget<3)return "";
  let cut="";
  for(const ch of s){
    if(weighted(cut+ch)+2>budget)break;
    cut+=ch;
  }
  const space=cut.lastIndexOf(" ");
  if(space>cut.length*0.7)cut=cut.slice(0,space);
  return cut.trimEnd()+"…";
}
function makeX(s,c,sample){
  const prefix=sample?"HISTORICAL DEMO | ":"MARKET NEWS | ";
  const suffix="\n"+s.source_url+"\n"+c.hashtags;
  // X treats an HTTPS link as a fixed-length URL. Reserve an extra margin.
  const suffixWeight=23+2+weighted(c.hashtags);
  const heading=fitWeighted(s.headline,Math.min(155,260-weighted(prefix)-suffixWeight));
  const base=prefix+heading;
  const brief=fitWeighted(s.summary[0],260-weighted(base)-suffixWeight-1);
  return base+(brief?"\n"+brief:"")+suffix;
}
function format(row,sample=false){
  const s=cleanStory(row),c=categoryFor(s),im=imageConfig(c);
  const date=istDate(s.published_at);
  const top=(sample?"🧪 HISTORICAL SAMPLE — NOT LIVE\n\n":"")+"🌐 TRADE MONK NITIN\nGLOBAL MARKET INTELLIGENCE\n━━━━━━━━━━━━━━━━━━━━\n⚡ MARKET NEWS UPDATE ⚡\n";
  const htmlTop=(sample?"<b>🧪 HISTORICAL SAMPLE — NOT LIVE</b>\n\n":"")+"<b>🌐 TRADE MONK NITIN</b>\n<i>GLOBAL MARKET INTELLIGENCE</i>\n━━━━━━━━━━━━━━━━━━━━\n<b>⚡ MARKET NEWS UPDATE ⚡</b>\n";
  const plain=top+"\n"+c.icon+" "+s.headline+"\n\n📌 KEY DEVELOPMENTS\n"+s.summary.map(l=>"🔹 "+l).join("\n")+"\n\n📰 Source: "+s.source_name+" | "+date+"\n🔗 Read full news\n\n"+c.hashtags+"\n📡 POWERED BY TRADE MONK NITIN";
  const html=htmlTop+"\n"+c.icon+" <b><u>"+esc(s.headline)+"</u></b>\n\n<b><u>📌 KEY DEVELOPMENTS</u></b>\n"+s.summary.map(l=>"🔹 "+boldNumbers(l)).join("\n")+"\n\n<b>📰 Source:</b> "+esc(s.source_name)+" | "+esc(date)+"\n🔗 <a href=\""+esc(s.source_url)+"\">Read full news</a>\n\n"+esc(c.hashtags)+"\n<i>📡 POWERED BY TRADE MONK NITIN</i>";
  const visibleUnits=plain.length; // conservative UTF-16 count for Telegram limits
  return {category:c.id,category_label:c.label,image_status:im.status,image_url:im.url,telegram_html:html,telegram_text:plain,
    caption_characters:visibleUnits,telegram_media_eligible:visibleUnits<=1024,x_text:makeX(s,c,sample),source_url:s.source_url};
}
const SAMPLE={
  headline:"Bank of Canada raises the policy rate by 25 basis points to 2¾%",
  summary:["Bank of Canada raises overnight rate target by 25 basis points to 2.75%.","Canadian economy grew 2.2% in the third quarter, matching the Bank's projection.","CPI inflation was 3.1% in October, broadly as expected.","Governing Council decided to increase the policy rate further to reduce risk of persistent inflation.","Next scheduled rate announcement is January 27, 2027."],
  source_name:"Bank of Canada",source_url:"https://www.bankofcanada.ca/2026/12/fad-press-release-2026-12-09/",published_at:"2026-12-09T09:47:11.000Z"
};
function config(){
  return {live:env("ATM_PUBLISH_LIVE")==="true",cutover:env("ATM_CUTOVER_CONFIRMED")==="true",
    token:env("TELEGRAM_BOT_TOKEN"),chat:env("ATM_TELEGRAM_CHAT_ID"),buffer:env("BUFFER_API_KEY").trim(),x:env("ATM_X_CHANNEL_ID").trim(),
    requireImage:env("ATM_REQUIRE_IMAGE")!=="false"};
}
function configStatus(c){
  return {live_enabled:c.live,cutover_confirmed:c.cutover,telegram_token_set:!!c.token,telegram_chat_set:!!c.chat,buffer_key_set:!!c.buffer,x_channel_set:!!c.x,require_image:c.requireImage};
}
async function requestJSON(url,options={},ms=12000){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms);
  try{
    const r=await fetch(url,{...options,signal:controller.signal,redirect:options.redirect||"error"});
    let data=null;try{data=await r.json();}catch{}
    return {http:r.status,ok:r.ok,data};
  }finally{clearTimeout(timer);}
}
async function telegram(c,method,payload){
  if(!/^\d+:[A-Za-z0-9_-]+$/.test(c.token))throw Error("TELEGRAM_TOKEN_INVALID_FORMAT");
  return requestJSON("https://api.telegram.org/bot"+c.token+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
}
const gql = (c,query,variables={})=>requestJSON("https://api.buffer.com/",{method:"POST",redirect:"manual",headers:{"Authorization":"Bearer "+c.buffer,"Content-Type":"application/json"},body:JSON.stringify({query,variables})},15000);
async function checkTelegram(c){
  if(!c.token||!c.chat)return {ok:false,reason:"TELEGRAM_NOT_CONFIGURED"};
  try{
    const me=await telegram(c,"getMe",{});
    if(!me.ok||!me.data?.ok)return {ok:false,reason:"TELEGRAM_AUTH_FAILED",http:me.http};
    const chat=await telegram(c,"getChat",{chat_id:c.chat});
    if(!chat.ok||!chat.data?.ok)return {ok:false,reason:"TELEGRAM_CHAT_UNAVAILABLE",http:chat.http};
    const member=await telegram(c,"getChatMember",{chat_id:c.chat,user_id:me.data.result.id});
    const m=member.data?.result, type=chat.data.result.type;
    const validType=["channel","supergroup","group"].includes(type);
    const admin=m?.status==="creator"||m?.status==="administrator";
    const canPost=type!=="channel"||m?.status==="creator"||m?.can_post_messages===true;
    return {ok:validType&&member.ok&&admin&&canPost,reason:validType&&member.ok&&admin&&canPost?null:"CHECK_BOT_ADMIN_AND_POST_PERMISSIONS",bot:me.data.result.username,chat_title:chat.data.result.title||null,chat_type:type};
  }catch{return {ok:false,reason:"TELEGRAM_REQUEST_FAILED"};}
}
// Never return arbitrary remote messages, request headers or exception text.
function bufferFailure(r,stage){
  const codes=(Array.isArray(r.data?.errors)?r.data.errors:[]).map(e=>String(e?.extensions?.code||"").toUpperCase());
  let reason;
  if(r.http===401||codes.includes("UNAUTHENTICATED"))reason="BUFFER_UNAUTHENTICATED";
  else if(r.http===403||codes.some(v=>["FORBIDDEN","PERMISSION_DENIED","UNAUTHORIZED"].includes(v)))reason="BUFFER_PERMISSION_DENIED";
  else if(r.http===429||codes.some(v=>["RATE_LIMITED","TOO_MANY_REQUESTS"].includes(v)))reason="BUFFER_RATE_LIMIT";
  else if(r.http>=300&&r.http<400)reason="BUFFER_HTTP_REDIRECT";
  else if(r.http>=500)reason="BUFFER_UPSTREAM_ERROR";
  else if(codes.includes("GRAPHQL_VALIDATION_FAILED"))reason="BUFFER_GRAPHQL_SCHEMA_ERROR";
  else if(codes.includes("BAD_USER_INPUT"))reason="BUFFER_BAD_INPUT";
  else if(codes.includes("NOT_FOUND"))reason="BUFFER_RESOURCE_NOT_FOUND";
  else reason=stage==="account"?"BUFFER_ACCOUNT_LOOKUP_FAILED":"BUFFER_CHANNEL_LOOKUP_FAILED";
  return {ok:false,reason,stage,http:r.http};
}
function bufferNetworkFailure(e,stage){
  const msg=String(e?.message||"").toLowerCase(),name=String(e?.name||"");
  let detail="NETWORK_OR_FETCH_ERROR";
  if(name==="AbortError"||name==="TimeoutError"||/timed? ?out|timeout/.test(msg))detail="REQUEST_TIMEOUT";
  else if(/invalid.*header|header.*invalid|bytestring|header value/.test(msg))detail="INVALID_HTTP_HEADER";
  else if(/dns|resolve|name or service not known/.test(msg))detail="DNS_LOOKUP_FAILED";
  else if(/tls|certificate|ssl/.test(msg))detail="TLS_CONNECTION_FAILED";
  else if(/connection refused|connection reset|connection closed/.test(msg))detail="CONNECTION_FAILED";
  return {ok:false,reason:"BUFFER_REQUEST_FAILED",stage,detail};
}
async function checkBuffer(c,diagnostic=false){
  if(!c.buffer||!c.x)return {ok:false,reason:"BUFFER_NOT_CONFIGURED"};
  // A raw key contains no whitespace, quotation delimiters, or Bearer prefix.
  if(!/^[\x21-\x7e]+$/.test(c.buffer)||/["'\x60]/.test(c.buffer))
    return {ok:false,reason:"BUFFER_KEY_INVALID_FORMAT",stage:"configuration"};
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(c.x))return {ok:false,reason:"BUFFER_CHANNEL_ID_INVALID_FORMAT",stage:"configuration"};
  let stage=diagnostic?"account":"channel";
  try{
    if(diagnostic){
      const account=await gql(c,"query { account { id } }");
      if(!account.ok||account.data?.errors?.length||!account.data?.data?.account?.id)return bufferFailure(account,stage);
      stage="channel";
    }
    const r=await gql(c,`query { channel(input: { id: ${JSON.stringify(c.x)} }) { id name service organizationId isDisconnected isLocked isQueuePaused } }`);
    const channel=r.data?.data?.channel;
    if(!r.ok||r.data?.errors?.length||!channel)return bufferFailure(r,stage);
    const ok=channel.service==="twitter"&&!channel.isDisconnected&&!channel.isLocked&&!channel.isQueuePaused;
    return {ok,reason:ok?null:"CHECK_X_CHANNEL_CONNECTION",stage,name:channel.name,service:channel.service,organizationId:channel.organizationId};
  }catch(e){return bufferNetworkFailure(e,stage);}
}
let pool;
async function db(fn){
  if(!env("SUPABASE_DB_URL"))throw Error("DATABASE_NOT_CONFIGURED");
  pool ||= new Pool(env("SUPABASE_DB_URL"),1,true);
  const cl=await pool.connect();
  try{return await fn(cl);}finally{cl.release();}
}
const ELIGIBLE=`
  s.status='ready' AND s.published_at>now()-interval '24 hours'
  AND s.published_at<=now()+interval '5 minutes'
  AND s.importance>=65 AND s.evidence->>'source_check_passed'='true'
  AND CASE WHEN jsonb_typeof(s.summary)='array' THEN jsonb_array_length(s.summary) BETWEEN 5 AND 6 ELSE false END
  AND NOT EXISTS(SELECT 1 FROM atm_news_v3.news_dispatch d WHERE d.story_id=s.id)
`;
async function readCandidate(){
  return db(async cl=>(await cl.queryObject(`SELECT s.id::text AS story_id,s.headline,s.summary,s.source_url,s.source_name,s.published_at,s.importance FROM atm_news_v3.stories s WHERE ${ELIGIBLE} ORDER BY s.importance DESC,s.published_at DESC,s.id LIMIT 1`)).rows[0]||null);
}
async function getClock(){
  return db(async cl=>(await cl.queryObject(`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS day_ist,
    CASE extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata') WHEN 9 THEN 1 WHEN 14 THEN 2 WHEN 20 THEN 3 ELSE 0 END AS slot`)).rows[0]);
}
async function reserve(storyId){
  return db(async cl=>(await cl.queryObject({text:`
    WITH clock AS (
      SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS day_ist,
        CASE extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata') WHEN 9 THEN 1 WHEN 14 THEN 2 WHEN 20 THEN 3 ELSE 0 END AS slot
    ), candidate AS (SELECT s.id FROM atm_news_v3.stories s WHERE s.id=$1::bigint AND ${ELIGIBLE}),
    reserved AS (
      INSERT INTO atm_news_v3.news_dispatch(story_id,day_ist,slot)
      SELECT candidate.id,clock.day_ist,clock.slot FROM candidate CROSS JOIN clock WHERE clock.slot>0
      ON CONFLICT DO NOTHING RETURNING id,story_id,day_ist,slot
    ), delivery AS (
      INSERT INTO atm_news_v3.delivery(kind,dispatch_key,platform)
      SELECT 'news',reserved.id::text,p.platform FROM reserved CROSS JOIN (VALUES('telegram'),('x')) p(platform)
      ON CONFLICT DO NOTHING RETURNING platform
    )
    SELECT id::text AS dispatch_id,story_id::text,day_ist::text,slot,(SELECT count(*)::int FROM delivery) AS delivery_rows FROM reserved
  `,args:[storyId]})).rows[0]||null);
}
async function markSending(id,platform){
  return db(async cl=>(await cl.queryObject({text:`UPDATE atm_news_v3.delivery SET status='sending',updated_at=now()
    WHERE kind='news' AND dispatch_key=$1 AND platform=$2 AND status='reserved' RETURNING platform`,args:[id,platform]})).rows.length===1);
}
async function receipt(id,platform,status,externalId,detail){
  await db(cl=>cl.queryObject({text:`UPDATE atm_news_v3.delivery SET status=$3,external_id=NULLIF($4,''),detail=$5,updated_at=now()
    WHERE kind='news' AND dispatch_key=$1 AND platform=$2 AND status='sending'`,args:[id,platform,status,externalId||"",detail]}));
  return {platform,status,external_id:externalId||null,detail};
}
async function checkImage(u){
  if(!u)return false;
  try{
    const r=await fetch(u,{method:"HEAD",redirect:"error",signal:AbortSignal.timeout(8000)});
    const length=Number(r.headers.get("content-length")||0);
    return r.ok&&/^image\/(png|jpe?g)(?:;|$)/i.test(r.headers.get("content-type")||"")&&length>0&&length<=10*1024*1024;
  }catch{return false;}
}
async function uploadBufferAsset(c,organizationId,url){
  const name=new URL(url).pathname.split("/").pop();
  const r=await requestJSON("https://uploads.buffer.com/uploads/url",{method:"POST",headers:{"Authorization":"Bearer "+c.buffer,"Content-Type":"application/json","Prefer":"wait=10"},body:JSON.stringify({url,metadata:{filename:name,organizationId}})},15000);
  if(!r.ok||!r.data?.id)return {ok:false,reason:"BUFFER_IMAGE_UPLOAD_HTTP_"+r.http};
  const id=String(r.data.id);
  if(r.data.status==="ready")return {ok:true,id};
  if(r.data.status!=="processing")return {ok:false,reason:"BUFFER_IMAGE_NOT_READY"};
  for(let i=0;i<3;i++){
    await new Promise(resolve=>setTimeout(resolve,1500));
    const a=await gql(c,`query { assets(input:{organizationId:${JSON.stringify(organizationId)}, ids:[${JSON.stringify(id)}]}) { edges { node { id status type } } } }`);
    const node=a.data?.data?.assets?.edges?.[0]?.node;
    if(node?.status==="ready")return {ok:true,id};
    if(node&&node.status!=="processing")break;
  }
  return {ok:false,reason:"BUFFER_IMAGE_NOT_READY"};
}
async function publishTelegram(c,id,post){
  if(!await markSending(id,"telegram"))return {platform:"telegram",status:"ALREADY_CLAIMED"};
  try{
    let r;
    if(post.image_url&&post.telegram_media_eligible){
      r=await telegram(c,"sendPhoto",{chat_id:c.chat,photo:post.image_url,caption:post.telegram_html,parse_mode:"HTML"});
    }else{
      r=await telegram(c,"sendMessage",{chat_id:c.chat,text:post.telegram_html,parse_mode:"HTML",link_preview_options:{is_disabled:true}});
    }
    const mid=r.data?.result?.message_id;
    if(r.ok&&r.data?.ok&&mid)return await receipt(id,"telegram","accepted",String(mid),"Telegram accepted message");
    return await receipt(id,"telegram","check_required","","Telegram response HTTP "+r.http+"; verify the chat before any retry");
  }catch{return await receipt(id,"telegram","check_required","","Uncertain Telegram request; verify the chat before any retry");}
}
async function publishX(c,id,post,asset){
  if(!await markSending(id,"x"))return {platform:"x",status:"ALREADY_CLAIMED"};
  try{
    const assetInput=asset?", assets: [{image:{id:"+JSON.stringify(asset)+"}}]":"";
    const query="mutation { createPost(input: { channelId: "+JSON.stringify(c.x)+", text: "+JSON.stringify(post.x_text)+", schedulingType: automatic, mode: shareNow"+assetInput+" }) { ... on PostActionSuccess { post { id } } ... on MutationError { message } } }";
    const r=await gql(c,query),pid=r.data?.data?.createPost?.post?.id;
    if(r.ok&&pid)return await receipt(id,"x","accepted",String(pid),"Buffer accepted post; verify actual delivery in Buffer");
    return await receipt(id,"x","check_required","","Buffer response HTTP "+r.http+"; verify the queue before any retry");
  }catch{return await receipt(id,"x","check_required","","Uncertain Buffer request; verify the queue before any retry");}
}
Deno.serve(async req=>{
  if(req.method!=="POST")return json({ok:false,error:"METHOD_NOT_ALLOWED"},405);
  if(!authorized(req))return json({ok:false,error:"UNAUTHORIZED"},401);
  const body=await req.json().catch(()=>null);
  if(!body||Array.isArray(body)||typeof body!=="object")return json({ok:false,error:"INVALID_REQUEST"},400);
  if(body.live===true&&(body.sample===true||body.probe===true))return json({ok:false,error:"CONFLICTING_MODES"},400);
  const c=config();
  try{
    if(body.sample===true)return json({ok:true,mode:"historical_design_preview",status:"PREVIEW_ONLY",...format(SAMPLE,true),config:configStatus(c),note:"Historical sample, no external send or database write"});
    if(body.probe===true){
      const [telegram,x]=await Promise.all([checkTelegram(c),checkBuffer(c,true)]);
      const im=imageConfig({id:"MARKET"});
      return json({ok:true,mode:"connection_probe",diagnostic_version:"v3.1",config:configStatus(c),telegram,x,image:{status:im.status,reachable:await checkImage(im.url)},note:"Read-only destination checks; no message sent"});
    }
    const candidate=await readCandidate(),clock=await getClock();
    if(!candidate)return json({ok:true,mode:body.live===true?"live_requested":"database_preview",status:"HOLD",reason:"No fresh eligible unposted story",...clock,config:configStatus(c)});
    const post=format(candidate);
    if(body.live!==true)return json({ok:true,mode:"database_preview",status:"PREVIEW_ONLY",story_id:candidate.story_id,...clock,...post,config:configStatus(c)});
    // Double opt-in protects against accidental cloud/local double publishing.
    if(!c.live||!c.cutover)return json({ok:true,status:"HOLD",reason:"LIVE_OR_CUTOVER_NOT_CONFIRMED",...clock,config:configStatus(c)});
    if(Number(clock.slot)===0)return json({ok:true,status:"HOLD",reason:"OUTSIDE_IST_POSTING_SLOT",...clock});
    if(c.requireImage&&(!post.image_url||!post.telegram_media_eligible))return json({ok:true,status:"HOLD",reason:!post.image_url?"IMAGE_NOT_CONFIGURED":"CAPTION_TOO_LONG",...clock});
    if(post.image_url&&!await checkImage(post.image_url))return json({ok:true,status:"HOLD",reason:"IMAGE_NOT_ACCESSIBLE"});
    const [tg,bf]=await Promise.all([checkTelegram(c),checkBuffer(c)]);
    if(!tg.ok||!bf.ok)return json({ok:true,status:"HOLD",reason:"DESTINATION_CHECK_FAILED",telegram:tg,x:bf});
    // Upload media before reserving, so a failed image upload consumes no news slot.
    // This is an asset upload only, not a social post. No retry after uncertain post delivery.
    let asset=null;
    if(post.image_url){
      const uploaded=await uploadBufferAsset(c,bf.organizationId,post.image_url);
      if(!uploaded.ok)return json({ok:true,status:"HOLD",reason:uploaded.reason});
      asset=uploaded.id;
    }
    const dispatch=await reserve(candidate.story_id);
    if(!dispatch||dispatch.delivery_rows!==2)return json({ok:true,status:"HOLD",reason:"SLOT_OR_STORY_ALREADY_RESERVED"});
    const results=await Promise.allSettled([publishTelegram(c,dispatch.dispatch_id,post),publishX(c,dispatch.dispatch_id,post,asset)]);
    const receipts=results.map((r,i)=>r.status==="fulfilled"?r.value:{platform:i===0?"telegram":"x",status:"check_required",detail:"Inspect stored delivery state and destination; no automatic retry"});
    return json({ok:true,status:receipts.every(r=>r.status==="accepted")?"API_ACCEPTED":"CHECK_REQUIRED",...dispatch,receipts});
  }catch{
    // Never log request URLs/headers or secrets, especially the Telegram token.
    return json({ok:false,error:"PUBLISHER_REQUEST_FAILED",note:"Check stored delivery state before retrying any live request"},500);
  }
});
