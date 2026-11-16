// DeepSeek 赛后评审：密钥只在 Worker 环境变量里，前端不持有。
export const AI_REVIEW_DAILY_LIMIT=20;
export const AI_REVIEW_WINDOW_MS=24*60*60*1000;
export const AI_REVIEW_MAX_BODY_BYTES=80_000;
export const AI_REVIEW_MODEL="deepseek-flash";
export const AI_REVIEW_ENDPOINT="https://api.deepseek.com/chat/completions";
export const AI_REVIEW_TIMEOUT_MS=55_000;

export const AI_REVIEW_SYSTEM_PROMPT="你是 KPL 赛后复盘助手。先根据给定的规则引擎证据包解释结构倾向、职责、时间窗、禁用和可行性。必要时可以搜索近期正式赛事、版本公告和英雄调整来补充，并在答案里带上来源。禁止把倾向指数说成胜率或统计置信区间，禁止编造样本或证据包里没有的数值。如果网上说法和证据包冲突，以证据包里的数值为准，并写明冲突。用中文写，短句，先说结论。";

export function allowAiReview(hits,now,limit=AI_REVIEW_DAILY_LIMIT,windowMs=AI_REVIEW_WINDOW_MS){
  const recent=(Array.isArray(hits)?hits:[]).filter(t=>Number.isFinite(t)&&now-t<windowMs);
  if(recent.length>=limit) return {ok:false,hits:recent,remaining:0};
  recent.push(now);
  return {ok:true,hits:recent,remaining:limit-recent.length};
}

export function normalizeReviewMessages(input,now=Date.now()){
  if(!Array.isArray(input)) return null;
  const users=[];
  for(const item of input){
    if(!item||item.role!=="user"||typeof item.content!=="string") continue;
    const content=item.content.trim().slice(0,60_000);
    if(content) users.push({role:"user",content});
  }
  if(!users.length) return null;
  const date=new Date(now).toLocaleDateString("zh-CN",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit"});
  return [{role:"system",content:`今天是台北时间 ${date}。${AI_REVIEW_SYSTEM_PROMPT}`},...users];
}

export function buildDeepSeekBody(messages){
  return {
    model:AI_REVIEW_MODEL,
    thinking:{type:"enabled"},
    tools:[{type:"deepseek_web_search"}],
    safety_check:{level:"high"},
    messages
  };
}

export function extractReviewResult(body){
  if(!body||typeof body!=="object") throw new Error("AI 评审没有返回可用结果。");
  if(body.error){
    const message=typeof body.error==="string"?body.error:body.error.message||"AI 评审失败。";
    const error=new Error(message);
    error.code="provider";
    throw error;
  }
  const choice=body.choices?.[0];
  const message=choice?.message||{};
  const text=typeof message.content==="string"?message.content.trim():"";
  if(choice?.finish_reason==="content_filter"){
    const error=new Error("内容审核未通过，请换一份评审内容再试。");
    error.code="content_filter";
    throw error;
  }
  if(!text){
    const error=new Error("AI 评审没有生成说明。");
    error.code="empty";
    throw error;
  }
  const citations=[];
  const seen=new Set();
  for(const item of message.annotations||[]){
    const url=item?.url_citation?.url||item?.url;
    if(typeof url!=="string"||!url.startsWith("https://")||seen.has(url)) continue;
    seen.add(url);
    citations.push({url,title:item.url_citation?.title||url});
  }
  for(const step of message.server_tool_calls||[]){
    for(const call of step.calls||[]){
      for(const source of call.sources||[]){
        const url=source.url;
        if(typeof url!=="string"||!url.startsWith("https://")||seen.has(url)) continue;
        seen.add(url);
        citations.push({url,title:source.title||url});
      }
    }
  }
  const tools=body.usage?.server_tool_use||{};
  return {
    provider:AI_REVIEW_MODEL,
    offline:false,
    text,
    citations,
    searches:Number(tools.tool_search||0),
    finishReason:choice.finish_reason||"stop"
  };
}

export async function reviewWithDeepSeek({apiKey,messages,now=Date.now(),fetchImpl=globalThis.fetch,timeoutMs=AI_REVIEW_TIMEOUT_MS}){
  if(!apiKey){
    const error=new Error("还没有配置 DeepSeek 密钥。");
    error.code="unconfigured";
    error.status=503;
    throw error;
  }
  const normalized=normalizeReviewMessages(messages,now);
  if(!normalized){
    const error=new Error("评审请求不完整。");
    error.code="bad_request";
    error.status=400;
    throw error;
  }
  const controller=typeof AbortController==="function"?new AbortController():null;
  const timer=controller?setTimeout(()=>controller.abort(),timeoutMs):null;
  let response;
  try{
    response=await fetchImpl(AI_REVIEW_ENDPOINT,{
      method:"POST",
      headers:{"content-type":"application/json",Authorization:`Bearer ${apiKey}`},
      body:JSON.stringify(buildDeepSeekBody(normalized)),
      signal:controller?.signal
    });
  }catch(caught){
    const aborted=caught?.name==="AbortError"||/aborted|timeout/i.test(String(caught?.message||caught));
    const error=new Error(aborted?"AI 评审超时，请稍后再试。":"暂时连不上 DeepSeek，请稍后再试。");
    error.code=aborted?"timeout":"network";
    error.status=504;
    throw error;
  }finally{
    if(timer) clearTimeout(timer);
  }
  const raw=await response.text();
  let body=null;
  try{ body=raw?JSON.parse(raw):null; }catch{ body=null; }
  if(!response.ok){
    const error=new Error(`AI 评审请求失败（${response.status}）。`);
    error.code="provider";
    error.status=502;
    throw error;
  }
  return extractReviewResult(body||{});
}

export function parseReviewRequestBody(raw,maxBytes=AI_REVIEW_MAX_BODY_BYTES){
  if(typeof raw!=="string") return {error:"评审请求不完整。",status:400};
  if(raw.length>maxBytes) return {error:"评审请求过大。",status:413};
  let data;
  try{ data=JSON.parse(raw); }catch{ return {error:"评审请求格式不正确。",status:400}; }
  if(!data||typeof data!=="object"||Array.isArray(data)) return {error:"评审请求不完整。",status:400};
  if(!Array.isArray(data.messages)||!data.messages.length) return {error:"评审请求不完整。",status:400};
  return {messages:data.messages};
}

export function publicErrorMessage(error){
  if(error?.status===400||error?.code==="bad_request") return error.message||"评审请求不完整。";
  if(error?.code==="unconfigured") return "还没有配置 DeepSeek 密钥。";
  if(error?.code==="timeout") return "AI 评审超时，请稍后再试。";
  if(error?.code==="content_filter") return error.message;
  return error?.message&&!/Bearer|sk-|api[_-]?key/i.test(error.message)?error.message:"AI 评审失败，请稍后再试。";
}
