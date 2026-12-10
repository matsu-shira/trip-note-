const cors={"Access-Control-Allow-Origin":"https://matsu-shira.github.io","Access-Control-Allow-Methods":"POST, GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Cache-Control":"no-store"};
const json=(data,status=200)=>Response.json(data,{status,headers:cors});
export default {async fetch(request,env){
const url=new URL(request.url);
if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
if(!env.GEMINI_API_KEY)return json({connected:false,error:"Missing secret"},503);
const base="https://generativelanguage.googleapis.com/v1beta/";
const headers={"x-goog-api-key":env.GEMINI_API_KEY,"Content-Type":"application/json"};
try{
if(url.pathname==="/test"){const r=await fetch(base+"models",{headers,signal:AbortSignal.timeout(10000)});return json({connected:r.ok,status:r.status});}
if(request.method!=="POST")return json({service:"TRIP NOTE API V9.1"});
const body=await request.json();const q=String(body.destination||"").trim();if(!q||q.length>100)return json({error:"Invalid destination"},400);
const prompt="旅行先 "+JSON.stringify(q)+" の旅行ガイドを日本語で作成。観光、グルメ、アクティビティの順で各6件、合計18件。実在する旅行者向け施設を選び、足りなければ近隣都市へ拡張し所在地を明記。重複禁止。営業時間・料金・URLは不要。実在に自信のある施設だけを選び、市町村名を記載。JSONのみ、形式: {\"groups\":[[{\"n\":\"施設名\",\"desc\":\"魅力\",\"loc\":\"市町村と住所\",\"hours\":\"営業時間\",\"price\":\"料金\",\"source\":\"確認できた公式URLまたは空文字\",\"photoTopic\":\"代表料理名または空文字\"}]]}。各配列6件。";
const listed=await fetch(base+"models?pageSize=100",{headers,signal:AbortSignal.timeout(10000)});
if(!listed.ok)return json({error:"Model list failed",status:listed.status},502);
const models=(await listed.json()).models||[];
const available=models.filter(m=>m.supportedGenerationMethods?.includes("generateContent"));
const choices=[...new Set(available.filter(m=>/hydrogen|gemini-2\.5-flash-lite$|gemini-2\.5-flash$|gemini-3-flash-preview$/i.test(m.name+" "+(m.displayName||""))||/gemini-(2\.5-flash(-lite)?|3-flash-preview)$/.test(m.name)).map(m=>m.name.replace(/^models\//,"")))].sort((a,b)=>Number(!/flash-lite/.test(a))-Number(!/flash-lite/.test(b)));
if(!choices.length)return json({error:"No eligible model found",status:404},502);
let res;const attempts=[];const deadline=Date.now()+48000;
for(const model of choices.slice(0,4)){
if(Date.now()>deadline-2000)break;
try{res=await fetch(base+"models/"+encodeURIComponent(model)+":generateContent",{method:"POST",headers,body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{responseMimeType:"application/json"}}),signal:AbortSignal.timeout(Math.min(18000,deadline-Date.now()))});attempts.push({model,status:res.status});if(res.ok)break;if(![400,404,429,500,502,503,504].includes(res.status))break;}catch(e){attempts.push({model,status:"timeout"});}
}
if(!res)return json({error:"All models timed out",attempts},502);
if(!res.ok){let e=await res.json().catch(()=>({}));return json({error:'Gemini request failed',status:res.status,attempts,reason:e.error?.status||'',quota:(e.error?.details||[]).flatMap(x=>(x.violations||[]).map(v=>({metric:v.quotaMetric,id:v.quotaId})))},502);}
const d=await res.json();const c=d.candidates?.[0];const raw=(c?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||"").join("");const start=raw.indexOf("{"),end=raw.lastIndexOf("}");if(start<0||end<start)return json({error:"No JSON"},502);
const parsed=JSON.parse(raw.slice(start,end+1));if(!Array.isArray(parsed.groups)||parsed.groups.length!==3||!parsed.groups.every(Array.isArray))return json({error:"Invalid groups"},502);
const seen=new Set();const groups=parsed.groups.map(a=>a.filter(x=>x&&typeof x.n==="string"&&x.n.trim()&&!seen.has(x.n.trim())&&seen.add(x.n.trim())).slice(0,6).map(x=>Object.fromEntries(["n","desc","loc","hours","price","source","photoTopic"].map(k=>[k,String(x[k]||"").slice(0,500)]))));
if(!groups.every(g=>g.length===6))return json({error:"Incomplete guide",status:422},502);
return json({groups,grounded:!!c?.groundingMetadata?.groundingChunks?.length});
}catch(e){return json({error:"Search failed"},502)}
}};