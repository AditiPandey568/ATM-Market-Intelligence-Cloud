// ATM-04: economic calendar countdown, preview-first.
// Uses the same private DB tables, shared job secret and destination credentials.
// Live requires both ATM_COUNTDOWN_LIVE and ATM_CUTOVER_CONFIRMED.
// Do not switch on cloud before local countdown and X event delivery state are migrated.
import { Pool } from "jsr:@db/postgres@^0";

const env=k=>Deno.env.get(k)||"";
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
function authorized(req){
  const a=env("ATM_JOB_SECRET"),b=req.headers.get("x-atm-job-secret")||"";
  if(a.length<32||a.length!==b.length)return false;
  let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;
}
const FEED="https://nfs.faireconomy.media/ff_calendar_thisweek.json";
const SOURCE="https://www.forexfactory.com/calendar";
const CURRENCIES=new Set(["USD","EUR","GBP","JPY","AUD","CAD","NZD","CHF"]);
const clean=v=>String(v??"").replace(/[\x00-\x1f\x7f]/g," ").replace(/\s+/g," ").trim();
const esc=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const clip=(s,n)=>Array.from(s).length<=n?s:Array.from(s).slice(0,n-1).join("").trimEnd()+"…";
const iso=v=>new Date(v).toISOString();
function ist(v){return new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",hour:"numeric",minute:"2-digit",hour12:true}).format(v)+" IST";}
function selectEvents(data,now){
  if(!Array.isArray(data)||!data.length)throw Error("CALENDAR_EMPTY_OR_INVALID");
  // Only explicitly time-zoned, timed, high-impact FX announcements.
  const rows=[];
  let validTimes=0,latestTimed=-Infinity,earliestTimed=Infinity;
  for(const a of data){
    if(!a||typeof a!=="object")continue;
    const date=String(a.date??"");
    if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(date))continue;
    const at=Date.parse(date);
    if(!Number.isFinite(at))continue;
    validTimes++;latestTimed=Math.max(latestTimed,at);earliestTimed=Math.min(earliestTimed,at);
    const name=clean(a.title),currency=clean(a.country||a.currency).toUpperCase();
    if(!name||!CURRENCIES.has(currency)||clean(a.impact).toLowerCase()!=="high"||/tentative|all day|holiday/i.test(name))continue;
    if(at<=now-300000||at>now+14*86400000)continue;
    rows.push({at,name:clip(name,110),currency});
  }
  if(!validTimes)throw Error("CALENDAR_NO_VALID_TIMES");
  if(latestTimed<now-72*3600000||earliestTimed>now+8*86400000)throw Error("CALENDAR_STALE_OR_OUT_OF_RANGE");
  rows.sort((a,b)=>a.at-b.at||a.currency.localeCompare(b.currency)||a.name.localeCompare(b.name));
  const groups=[];
  for(const row of rows){
    let g=groups.at(-1);
    if(!g||g.at!==row.at){g={at:row.at,titles:[]};groups.push(g);}
    const title=row.currency+" "+row.name;
    if(!g.titles.includes(title))g.titles.push(title);
  }
  const near=groups.find(g=>g.at<=now+3600000)||null;
  return {seen:data.length,valid_times:validTimes,high_impact_groups:groups.length,near,next:groups.filter(g=>g.at>now).slice(0,3)};
}
function summary(g,now,sample=false){
  const title=g?clip(g.titles.join(" / "),180):null;
  const minutes=g?Math.max(0,Math.ceil((g.at-now)/60000)):null;
  const lines=[
    ...(sample?["<b>🧪 SIMULATED COUNTDOWN — NOT LIVE</b>",""]:[]),
    "<b>🌐 TRADE MONK NITIN</b>","<i>GLOBAL MARKET INTELLIGENCE</i>","━━━━━━━━━━━━━━━━━━━━",
    "<b>⏱️ ECONOMIC NEWS COUNTDOWN</b>",""
  ];
  let social=null;
  if(g){
    const remaining=minutes>0?(minutes>=60?"1 hour":minutes+" min"):"Scheduled time reached";
    lines.push("<b><u>🔴 HIGH-IMPACT EVENT</u></b>","<b>"+esc(title)+"</b>","","🗓️ Scheduled: <b>"+esc(ist(g.at))+"</b>",
      "⏳ <b>"+remaining+(minutes>0?" remaining":"")+"</b>",
      minutes>0?"<i>Scheduled release; actual figures not yet verified.</i>":"<i>Release time reached; actual figures not checked.</i>");
    if(g.at>now)social=(sample?"DEMO | ":"")+"🔴 HIGH-IMPACT EVENT\n"+clip(title,80)+"\nScheduled: "+ist(g.at)+"\n"+SOURCE+"\n#Forex";
  }else lines.push("🟢 No eligible high-impact event scheduled within the next 60 minutes.","<i>Calendar can change. Actual figures not monitored here.</i>");
  lines.push("","📰 Source: <a href=\""+SOURCE+"\">Forex Factory calendar</a>","<i>📡 POWERED BY TRADE MONK NITIN</i>");
  const html=lines.join("\n");
  return {has_event:!!g,future:!!g&&g.at>now,event_key:g?"calendar:"+iso(g.at):null,title,scheduled_at:g?iso(g.at):null,scheduled_ist:g?ist(g.at):null,minutes_remaining:minutes,telegram_html:html,x_text:social};
}
function config(){return {live:env("ATM_COUNTDOWN_LIVE")==="true",cutover:env("ATM_CUTOVER_CONFIRMED")==="true",
  token:env("TELEGRAM_BOT_TOKEN").trim(),chat:env("ATM_TELEGRAM_CHAT_ID").trim(),buffer:env("BUFFER_API_KEY").trim(),x:env("ATM_X_CHANNEL_ID").trim()};}
function configStatus(c){return {live_enabled:c.live,cutover_confirmed:c.cutover,telegram_token_set:!!c.token,telegram_chat_set:!!c.chat,buffer_key_set:!!c.buffer,x_channel_set:!!c.x,interval_minutes:5,lead_minutes:60};}
async function req(url,opts={},ms=12000){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms);
  try{
    const r=await fetch(url,{...opts,redirect:"manual",signal:controller.signal});
    let data=null;try{data=await r.json();}catch{}
    return {ok:r.ok,http:r.status,data};
  }finally{clearTimeout(timer);}
}
async function readCalendar(){
  const r=await req(FEED,{method:"GET",headers:{Accept:"application/json"}},20000);
  if(!r.ok)throw Error("CALENDAR_HTTP_"+r.http);
  return r.data;
}
const tg=(c,method,payload)=>req("https://api.telegram.org/bot"+c.token+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
const gql=(c,query)=>req("https://api.buffer.com/",{method:"POST",headers:{"Authorization":"Bearer "+c.buffer,"Content-Type":"application/json"},body:JSON.stringify({query})},15000);
function tgConfigured(c){return /^\d+:[A-Za-z0-9_-]+$/.test(c.token)&&/^-\d{5,20}$/.test(c.chat);}
function xConfigured(c){return /^[\x21-\x7e]+$/.test(c.buffer)&&!/["'\x60]/.test(c.buffer)&&/^[A-Za-z0-9_-]{1,128}$/.test(c.x);}
async function telegramProbe(c){
  if(!tgConfigured(c))return {ok:false,reason:"TELEGRAM_NOT_CONFIGURED"};
  try{
    const me=await tg(c,"getMe",{}),chat=await tg(c,"getChat",{chat_id:c.chat});
    if(!me.ok||!me.data?.ok||!chat.ok||!chat.data?.ok)return {ok:false,reason:"TELEGRAM_LOOKUP_FAILED",http:!me.ok?me.http:chat.http};
    const m=await tg(c,"getChatMember",{chat_id:c.chat,user_id:me.data.result.id});
    const member=m.data?.result,type=chat.data.result.type,owner=member?.status==="creator",admin=member?.status==="administrator";
    const rights=owner||(admin&&(type==="channel"?member.can_post_messages===true&&member.can_edit_messages===true:["group","supergroup"].includes(type)&&member.can_pin_messages===true));
    const ok=m.ok&&m.data?.ok&&rights&&["channel","group","supergroup"].includes(type);
    return {ok:!!ok,reason:ok?null:"CHECK_TELEGRAM_PIN_PERMISSIONS",bot:me.data.result.username,chat_title:chat.data.result.title||null,chat_type:type,current_pinned_message_id:chat.data.result.pinned_message?.message_id?String(chat.data.result.pinned_message.message_id):null};
  }catch{return {ok:false,reason:"TELEGRAM_REQUEST_FAILED"};}
}
async function bufferProbe(c){
  if(!xConfigured(c))return {ok:false,reason:"BUFFER_NOT_CONFIGURED"};
  try{
    const r=await gql(c,"query { channel(input:{id:"+JSON.stringify(c.x)+"}) { id name service isDisconnected isLocked isQueuePaused } }");
    const channel=r.data?.data?.channel;
    const ok=r.ok&&!r.data?.errors?.length&&channel?.service==="twitter"&&!channel.isDisconnected&&!channel.isLocked&&!channel.isQueuePaused;
    return {ok:!!ok,reason:ok?null:"CHECK_BUFFER_CHANNEL",http:r.http,name:channel?.name||null};
  }catch{return {ok:false,reason:"BUFFER_REQUEST_FAILED"};}
}
let pool;
async function db(fn){
  if(!env("SUPABASE_DB_URL"))throw Error("DATABASE_NOT_CONFIGURED");
  pool ||= new Pool(env("SUPABASE_DB_URL"),1,true);
  const cl=await pool.connect();
  try{return await fn(cl);}finally{cl.release();}
}
const query=(text,args=[])=>db(cl=>cl.queryObject({text,args}));
async function state(c){return (await query("SELECT message_id,claimed,last_text,updated_at FROM atm_news_v3.countdown_state WHERE chat_id=$1",[c.chat])).rows[0]||null;}
async function createClaim(c){
  await query("INSERT INTO atm_news_v3.countdown_state(chat_id) VALUES($1) ON CONFLICT DO NOTHING",[c.chat]);
  return (await query("UPDATE atm_news_v3.countdown_state SET claimed=true,updated_at=now() WHERE chat_id=$1 AND message_id IS NULL AND claimed=false RETURNING chat_id",[c.chat])).rows.length===1;
}
async function saveMessage(c,id,html){
  return (await query("UPDATE atm_news_v3.countdown_state SET message_id=$2,last_text=$3,updated_at=now() WHERE chat_id=$1 AND claimed=true AND message_id IS NULL RETURNING chat_id",[c.chat,id,html])).rows.length===1;
}
async function claimEdit(c,id,html){
  // A 90-second durable cooldown prevents overlapping edits. Requests time out in 12s.
  return (await query("UPDATE atm_news_v3.countdown_state SET updated_at=now() WHERE chat_id=$1 AND message_id=$2 AND last_text IS DISTINCT FROM $3 AND updated_at<=now()-interval '90 seconds' RETURNING chat_id",[c.chat,id,html])).rows.length===1;
}
async function saveText(c,id,html){await query("UPDATE atm_news_v3.countdown_state SET last_text=$3,updated_at=now() WHERE chat_id=$1 AND message_id=$2",[c.chat,id,html]);}
async function telegramRun(c,post){
  const old=await state(c);
  if(!old?.message_id){
    if(old?.claimed)return {status:"CHECK_REQUIRED",reason:"PENDING_CREATE_VERIFY_TELEGRAM_MANUALLY"};
    if(!post.future)return {status:"HOLD",reason:"NO_FUTURE_EVENT"};
    const rights=await telegramProbe(c);
    if(!rights.ok)return {status:"HOLD",reason:rights.reason};
    if(Date.parse(post.scheduled_at)<=Date.now())return {status:"HOLD",reason:"EVENT_TIME_REACHED"};
    if(!await createClaim(c))return {status:"HOLD",reason:"CREATE_ALREADY_CLAIMED"};
    let id=null;
    try{
      const r=await tg(c,"sendMessage",{chat_id:c.chat,text:post.telegram_html,parse_mode:"HTML",link_preview_options:{is_disabled:true}});
      if(!r.ok||!r.data?.ok||!r.data?.result?.message_id)return {status:"CHECK_REQUIRED",reason:"CREATE_RESPONSE_NOT_CONFIRMED",http:r.http};
      id=String(r.data.result.message_id);
      if(!await saveMessage(c,id,post.telegram_html))return {status:"CHECK_REQUIRED",reason:"MESSAGE_ID_NOT_SAVED",message_id:id};
    }catch{return {status:"CHECK_REQUIRED",reason:"UNCERTAIN_CREATE_DO_NOT_RETRY",message_id:id};}
    try{
      const p=await tg(c,"pinChatMessage",{chat_id:c.chat,message_id:Number(id),disable_notification:true});
      return {status:p.ok&&p.data?.ok?"CREATED_AND_PINNED":"CHECK_REQUIRED",reason:p.ok&&p.data?.ok?null:"PIN_NOT_CONFIRMED_PIN_MANUALLY",message_id:id};
    }catch{return {status:"CHECK_REQUIRED",reason:"UNCERTAIN_PIN_VERIFY_MANUALLY",message_id:id};}
  }
  const id=String(old.message_id);
  if(!/^\d+$/.test(id))return {status:"CHECK_REQUIRED",reason:"INVALID_SAVED_MESSAGE_ID"};
  if(old.last_text===post.telegram_html)return {status:"UNCHANGED",message_id:id};
  if(!await claimEdit(c,id,post.telegram_html))return {status:"HOLD",reason:"EDIT_COOLDOWN_OR_ALREADY_UPDATED",message_id:id};
  try{
    const r=await tg(c,"editMessageText",{chat_id:c.chat,message_id:Number(id),text:post.telegram_html,parse_mode:"HTML",link_preview_options:{is_disabled:true}});
    // Repeated edit with identical text is idempotent: Telegram reports not modified.
    if((r.ok&&r.data?.ok)||(r.http===400&&String(r.data?.description||"").toLowerCase().includes("message is not modified"))){
      await saveText(c,id,post.telegram_html);return {status:"UPDATED",message_id:id};
    }
    return {status:"CHECK_REQUIRED",reason:"EDIT_FAILED_VERIFY_SAVED_MESSAGE",http:r.http,message_id:id};
  }catch{return {status:"CHECK_REQUIRED",reason:"UNCERTAIN_EDIT",message_id:id};}
}
async function xRun(c,post){
  if(!post.future||!post.event_key||!post.x_text)return {status:"HOLD",reason:"NO_FUTURE_EVENT"};
  const existing=(await query("SELECT status FROM atm_news_v3.delivery WHERE kind='event' AND dispatch_key=$1 AND platform='x'",[post.event_key])).rows[0];
  if(existing)return {status:"ALREADY_RESERVED",previous_status:existing.status};
  const check=await bufferProbe(c);
  if(!check.ok)return {status:"HOLD",reason:check.reason};
  if(Date.parse(post.scheduled_at)<=Date.now())return {status:"HOLD",reason:"EVENT_TIME_REACHED"};
  const claim=await query("INSERT INTO atm_news_v3.delivery(kind,dispatch_key,platform,status) VALUES('event',$1,'x','sending') ON CONFLICT DO NOTHING RETURNING dispatch_key",[post.event_key]);
  if(!claim.rows.length)return {status:"ALREADY_RESERVED"};
  let id="",detail="Uncertain Buffer request; verify in Buffer before any retry";
  try{
    const q="mutation { createPost(input:{channelId:"+JSON.stringify(c.x)+",text:"+JSON.stringify(post.x_text)+",schedulingType:automatic,mode:shareNow}) { ... on PostActionSuccess { post { id } } ... on MutationError { message } } }";
    const r=await gql(c,q);
    id=r.ok?String(r.data?.data?.createPost?.post?.id||""):"";
    detail=id?"Buffer accepted; actual delivery must be checked in Buffer":"Buffer response HTTP "+r.http+"; verify before any retry";
  }catch{}
  const status=id?"accepted":"check_required";
  await query("UPDATE atm_news_v3.delivery SET status=$2,external_id=NULLIF($3,''),detail=$4,updated_at=now() WHERE kind='event' AND dispatch_key=$1 AND platform='x' AND status='sending'",[post.event_key,status,id,detail]);
  return {status,external_id:id||null,detail};
}
Deno.serve(async request=>{
  if(request.method!=="POST")return json({ok:false,error:"METHOD_NOT_ALLOWED"},405);
  if(!authorized(request))return json({ok:false,error:"UNAUTHORIZED"},401);
  const body=await request.json().catch(()=>null);
  if(!body||Array.isArray(body)||typeof body!=="object")return json({ok:false,error:"INVALID_REQUEST"},400);
  if(body.live===true&&(body.sample===true||body.probe===true))return json({ok:false,error:"CONFLICTING_MODES"},400);
  const c=config();
  if(body.sample===true){
    const now=Date.now(),g={at:now+45*60000,titles:["USD Example high-impact release"]};
    return json({ok:true,mode:"simulated_design_preview",status:"PREVIEW_ONLY",...summary(g,now,true),config:configStatus(c),note:"Synthetic example only; no external requests, DB writes or posts."});
  }
  if(body.live===true&&(!c.live||!c.cutover))return json({ok:true,status:"HOLD",reason:"LIVE_OR_CUTOVER_DISABLED",config:configStatus(c)});
  let selected,now;
  try{const data=await readCalendar();now=Date.now();selected=selectEvents(data,now);}
  catch(e){const reason=String(e?.message||"");return json({ok:false,mode:"calendar",status:"HOLD",reason:/^CALENDAR_[A-Z_0-9]+$/.test(reason)?reason:"CALENDAR_REQUEST_FAILED",note:"Kept existing countdown unchanged; no posts."},502);}
  const post=summary(selected.near,now),calendar={seen:selected.seen,valid_times:selected.valid_times,high_impact_groups:selected.high_impact_groups,next_upcoming:selected.next.map(g=>({title:clip(g.titles.join(" / "),180),scheduled_ist:ist(g.at),scheduled_at:iso(g.at)}))};
  if(body.probe===true){
    const [telegram,x]=await Promise.all([telegramProbe(c),bufferProbe(c)]);
    let saved=null,db_ok=false;
    if(c.chat){try{const row=await state(c);db_ok=true;saved=row?{message_id:row.message_id,claimed:row.claimed}:null;}catch{}}
    return json({ok:true,mode:"countdown_connection_probe",status:post.has_event?"PREVIEW_ONLY":"HOLD",calendar,...post,config:configStatus(c),telegram,x,db_ok,saved_state:saved,note:"Read-only diagnostic; no publishing and no database mutation."});
  }
  if(body.live!==true)return json({ok:true,mode:"calendar_preview",status:post.has_event?"PREVIEW_ONLY":"HOLD",calendar,...post,config:configStatus(c),note:"No external posts or database writes."});
  if(!tgConfigured(c)||!xConfigured(c))return json({ok:true,status:"HOLD",reason:"DESTINATIONS_NOT_CONFIGURED"});
  try{
    const telegram=await telegramRun(c,post);
    // Only alert X after a successful/no-change Telegram countdown result.
    const x=["CREATED_AND_PINNED","UPDATED","UNCHANGED"].includes(telegram.status)?await xRun(c,post):{status:"HOLD",reason:"TELEGRAM_COUNTDOWN_NOT_CONFIRMED"};
    return json({ok:true,mode:"live",calendar,has_event:post.has_event,event_key:post.event_key,telegram,x});
  }catch{
    return json({ok:false,status:"CHECK_REQUIRED",reason:"LIVE_DB_OR_DELIVERY_FAILURE",note:"Check saved claims and actual destinations before any manual retry."},500);
  }
});
