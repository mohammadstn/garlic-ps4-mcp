import http from 'node:http';
import https from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';

export function createClient({base = 'http://127.0.0.1:8080', key = '', timeout = 600000, retries = 4, model9 = process.env.GARLIC_MODEL_9B, model27 = process.env.GARLIC_MODEL_27B} = {}) {
  const root = new URL(base);
  if (!['http:', 'https:'].includes(root.protocol) || root.username || root.password || root.search || root.hash || root.pathname !== '/') throw new Error('Invalid API base');
  async function request(path, body, signal) {
    const deadline = AbortSignal.timeout(timeout);
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const data = body === undefined ? undefined : JSON.stringify(body);
    for (let attempt = 0; ; attempt++) {
      const response = await new Promise((resolve, reject) => {
        const headers = {accept:'application/json'};
        if (key) headers.authorization = 'Bearer ' + key;
        if (data !== undefined) { headers['content-type']='application/json'; headers['content-length']=Buffer.byteLength(data); }
        const req = (root.protocol === 'https:' ? https : http).request(new URL(path, root), {method:data === undefined ? 'GET' : 'POST', headers, signal:combined, agent:false}, res => {
          const chunks=[]; let size=0;
          res.on('data', chunk => { size += chunk.length; if (size > 32 * 1024 * 1024) { res.destroy(new Error('Response too large')); return; } chunks.push(chunk); });
          res.on('error', reject);
          res.on('end', () => resolve({status:res.statusCode, headers:res.headers, raw:Buffer.concat(chunks).toString('utf8')}));
        });
        req.on('error', reject);
        req.end(data);
      }).catch(() => { throw new Error(combined.aborted ? 'Request cancelled or timed out' : 'Cannot reach Garlic API'); });
      let json;
      try { json=JSON.parse(response.raw); } catch { json=null; }
      if (response.status >= 200 && response.status < 300) {
        if (!json || typeof json !== 'object') throw new Error('Invalid JSON from Garlic API');
        return {data:json, attempts:attempt+1};
      }
      const err = json?.error;
      const loading = response.status === 503 && [typeof err === 'string' ? err : err?.code, err?.type, err?.message, json?.code, json?.message, json?.detail].some(x => typeof x === 'string' && /model[ _-]loading/i.test(x));
      if (!loading || attempt >= retries) throw new Error('Garlic API HTTP ' + response.status + (loading ? ' (model_loading; retry limit reached)' : ''));
      const ra = response.headers['retry-after'];
      let wait = ra && /^\d+(\.\d+)?$/.test(ra) ? Number(ra)*1000 : ra ? Math.max(0, Date.parse(ra)-Date.now()) : NaN;
      if (!Number.isFinite(wait)) wait = Math.min(5000 * 2**attempt, 30000);
      try { await delay(Math.min(wait, timeout), undefined, {signal:combined}); }
      catch { throw new Error('Request cancelled or timed out'); }
    }
  }
  async function models(signal) {
    const r=await request('/v1/models', undefined, signal);
    if (!Array.isArray(r.data.data)) throw new Error('Invalid models response');
    return r.data.data.filter(x => typeof x?.id === 'string').map(x=>x.id);
  }
  async function resolve(size, explicit, signal) {
    if (explicit) return explicit;
    const configured = size === '27b' ? model27 : model9;
    if (configured) return configured;
    const ids=await models(signal);
    const re = new RegExp('(?:^|[^0-9])' + size + '(?:[^a-z0-9]|$)', 'i');
    const matches=ids.filter(id=>re.test(id));
    if (matches.length !== 1) throw new Error('Cannot uniquely resolve ' + size + '; set GARLIC_MODEL_' + size.toUpperCase() + ' or pass model');
    return matches[0];
  }
  async function chat(model, prompt, maxTokens, thinking, signal) {
    const r = await request('/v1/chat/completions', {model, messages:[{role:'user',content:prompt}], stream:false, max_tokens:maxTokens, chat_template_kwargs:{enable_thinking:thinking}}, signal);
    if (!Array.isArray(r.data.choices) || !r.data.choices.some(c => c?.message && typeof c.message === 'object' && c.message.role === 'assistant')) throw new Error('Invalid chat completion from Garlic API');
    return r;
  }
  return {models, resolve, chat};
}
