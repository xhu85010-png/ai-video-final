// server.js - Orchestrator backend for AI short-film generator
// IMPORTANT: Fill real API keys into .env before running. This is a deployable template (Render/GitHub).
require('dotenv').config();
const express = require('express');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const app = express();
app.use(express.json({ limit: '60mb' }));
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

const OPENAI_KEY = process.env.OPENAI_API_KEY || '';
const VOLC_ACCESS = process.env.VOLCENGINE_ACCESS_KEY || '';
const VOLC_SECRET = process.env.VOLCENGINE_SECRET_KEY || '';
const ELEVEN_KEY = process.env.ELEVENLABS_API_KEY || '';
const SUNO_KEY = process.env.SUNO_API_KEY || '';
const SHOTSTACK_KEY = process.env.SHOTSTACK_API_KEY || '';

// Basic Auth middleware (optional)
const basicAuth = (req, res, next) => {
  const user = process.env.BASIC_AUTH_USER;
  const pass = process.env.BASIC_AUTH_PASS;
  if (!user) return next();
  const auth = req.headers['authorization'];
  if (!auth) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Protected"');
    return res.status(401).send('Authentication required.');
  }
  const token = auth.split(' ')[1] || '';
  const cred = Buffer.from(token, 'base64').toString();
  const [u, p] = cred.split(':');
  if (u === user && p === pass) return next();
  res.setHeader('WWW-Authenticate', 'Basic realm="Protected"');
  return res.status(401).send('Invalid credentials.');
};
app.use(basicAuth);

// utility: save binary buffer
function saveBinary(buffer, prefix, ext){
  const outDir = path.join(__dirname, 'outputs');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const name = `${prefix}_${Date.now()}.${ext}`;
  const fp = path.join(outDir, name);
  fs.writeFileSync(fp, buffer);
  return fp;
}

// Health
app.get('/api/ping', (req,res)=> res.json({ ok:true, now: Date.now() }));

// Storyboard via OpenAI
app.post('/api/storyboard', async (req,res)=>{
  try{
    const { text } = req.body;
    if(!text) return res.status(400).json({ error:'text required' });
    const prompt = `将下面中文短文拆分为严格 JSON 的分镜脚本：返回 {"scenes":[{ "description": "...", "shots":[{"prompt":""}], "characters":[{"name":"","dialogue":"","voice_id":""}], "music_prompt":"" } ] }\n\n文案：\n${text}\n\n注意：必须返回严格可解析的 JSON`;
    const r = await axios.post('https://api.openai.com/v1/chat/completions', {
      model: "gpt-4o-mini",
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.3,
      max_tokens: 1500
    }, { headers: { Authorization: `Bearer ${OPENAI_KEY}` } });
    const content = r.data.choices[0].message.content;
    try{ const parsed = JSON.parse(content); return res.json({ ok:true, data: parsed }); }
    catch(e){ return res.json({ ok:true, raw: content }); }
  }catch(e){
    console.error('storyboard error', e?.response?.data || e.message);
    return res.status(500).json({ error:'storyboard_failed', detail: e?.response?.data || e.message });
  }
});

// Volcengine image wrapper (CVProcess) - placeholder (AK/SK signing might be required)
app.post('/api/generate-image', async (req,res)=>{
  try{
    const { prompt, resolution='1024x576', seed=42 } = req.body;
    const body = { Action: "CVProcess", Version: "2022-08-31", request: { body: { prompt, resolution, seed } } };
    const r = await axios.post('https://visual.volcengineapi.com', body, { headers: { 'Content-Type':'application/json', Authorization: `Bearer ${VOLC_ACCESS}` }, responseType:'arraybuffer', timeout:120000 });
    const ct = r.headers['content-type']||'';
    if(ct.includes('image')){
      const saved = saveBinary(r.data, 'image', 'png');
      return res.json({ ok:true, path: saved });
    }
    return res.json({ ok:true, data: r.data.toString() });
  }catch(e){
    console.error('image error', e?.response?.data || e.message);
    return res.status(500).json({ error:'image_failed', detail: e?.response?.data || e.message });
  }
});

// Volcengine video submit (async)
app.post('/api/generate-video', async (req,res)=>{
  try{
    const body = req.body; // expect Action:CVSync2AsyncSubmitTask payload
    const r = await axios.post('https://visual.volcengineapi.com', body, { headers: { 'Content-Type':'application/json', Authorization: `Bearer ${VOLC_ACCESS}` }, timeout:120000 });
    return res.json({ ok:true, data: r.data });
  }catch(e){
    console.error('video submit error', e?.response?.data || e.message);
    return res.status(500).json({ error:'video_failed', detail: e?.response?.data || e.message });
  }
});

// ElevenLabs TTS
app.post('/api/tts', async (req,res)=>{
  try{
    const { voice_id, text } = req.body;
    if(!voice_id || !text) return res.status(400).json({ error:'voice_id and text required' });
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${voice_id}`;
    const r = await axios.post(url, { text, voice_settings:{ stability:0.75, similarity_boost:0.75 } }, { headers: { 'xi-api-key': ELEVEN_KEY, 'Content-Type':'application/json' }, responseType:'arraybuffer', timeout:120000 });
    const saved = saveBinary(r.data, 'tts', 'mp3');
    return res.json({ ok:true, path: saved });
  }catch(e){
    console.error('tts error', e?.response?.data || e.message);
    return res.status(500).json({ error:'tts_failed', detail: e?.response?.data || e.message });
  }
});

// Suno music
app.post('/api/music', async (req,res)=>{
  try{
    const { prompt } = req.body;
    const r = await axios.post('https://api.suno.ai/v1/generate', { prompt }, { headers: { Authorization: `Bearer ${SUNO_KEY}` }, responseType:'arraybuffer', timeout:120000 });
    const saved = saveBinary(r.data, 'music', 'mp3');
    return res.json({ ok:true, path: saved });
  }catch(e){
    console.error('music error', e?.response?.data || e.message);
    return res.status(500).json({ error:'music_failed', detail: e?.response?.data || e.message });
  }
});

# Orchestration endpoint - sequential minimal pipeline
app.post('/api/generate', async (req,res)=>{
  try{
    const { text, style='cinematic', resolution='1024x576' } = req.body;
    if(!text) return res.status(400).json({ error:'text required' });
    const out = { steps: [] };
    # storyboard
    out.steps.push({ step:'storyboard', status:'running' });
    const sb = await axios.post(`${req.protocol}://${req.get('host')}/api/storyboard`, { text }).then(r=>r.data).catch(e=>({ error: e?.response?.data || e.message }));
    if(sb.error){ out.steps.push({ step:'storyboard', status:'failed', detail: sb.error }); return res.status(500).json(out); }
    out.storyboard = sb.data || sb.raw;
    out.steps[0].status='done';
    # first image
    out.steps.push({ step:'image', status:'running' });
    const first = (out.storyboard && out.storyboard.scenes && out.storyboard.scenes[0]) ? out.storyboard.scenes[0] : null;
    const prompt = first && first.shots && first.shots[0] && first.shots[0].prompt ? first.shots[0].prompt : (first?first.description:text);
    const img = await axios.post(`${req.protocol}://${req.get('host')}/api/generate-image`, { prompt, resolution }).then(r=>r.data).catch(e=>({ error: e?.response?.data || e.message }));
    if(img.error){ out.steps.push({ step:'image', status:'failed', detail: img.error }); return res.status(500).json(out); }
    out.image = img.path || img.data;
    out.steps[out.steps.length-1].status='done';
    # tts (optional)
    if(first && first.characters && first.characters[0] && first.characters[0].dialogue){
      out.steps.push({ step:'tts', status:'running' });
      const ch = first.characters[0];
      const tts = await axios.post(`${req.protocol}://${req.get('host')}/api/tts`, { voice_id: ch.voice_id||'alloy', text: ch.dialogue }).then(r=>r.data).catch(e=>({ error: e?.response?.data || e.message }));
      if(tts.error){ out.steps.push({ step:'tts', status:'failed', detail: tts.error }); return res.status(500).json(out); }
      out.tts = tts.path;
      out.steps[out.steps.length-1].status='done';
    }
    # music
    out.steps.push({ step:'music', status:'running' });
    const musicPrompt = (first && first.music_prompt) ? first.music_prompt : 'ambient background music';
    const music = await axios.post(`${req.protocol}://${req.get('host')}/api/music`, { prompt: musicPrompt }).then(r=>r.data).catch(e=>({ error: e?.response?.data || e.message }));
    if(music.error){ out.steps.push({ step:'music', status:'failed', detail: music.error }); return res.status(500).json(out); }
    out.music = music.path;
    out.steps[out.steps.length-1].status='done';
    out.summary = 'Generated first scene assets (image/tts/music). Full video composition not included in automatic run.';
    return res.json({ ok:true, out });
  }catch(e){
    console.error('orchestration err', e?.response?.data || e.message);
    return res.status(500).json({ error:'generate_failed', detail: e?.response?.data || e.message });
  }
});

# static outputs
app.use('/outputs', express.static(path.join(__dirname, 'outputs')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, ()=> console.log(`Orchestrator server listening on ${PORT}`));
