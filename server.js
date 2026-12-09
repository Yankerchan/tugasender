// TugaSender — servidor próprio de mensagens (Node.js + Express + WebSocket)
// Sem serviços pagos: os dados ficam em data.json, na mesma pasta.
// Limitação: no plano gratuito do Render, o disco pode ser apagado quando o
// serviço reinicia/dorme. Para dados permanentes, use um banco externo
// (ex.: Render PostgreSQL gratuito) no lugar do data.json.
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const WebSocket = require('ws');

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

let db = { users: [], conversations: [], messages: [], calls: [] };
try {
  if (fs.existsSync(DATA_FILE)) db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
} catch (e) { console.error('Não foi possível ler data.json, começando vazio.', e.message); }
if (!Array.isArray(db.calls)) db.calls = [];

function save() {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); } catch (e) { console.error(e.message); }
}
const uid = () => crypto.randomUUID();
const now = () => Date.now();
const cleanUser = u => ({ id: u.id, name: u.name, username: u.username, bio: u.bio || '', photo: u.photo || '', banner: u.banner || '', createdAt: u.createdAt });
const userByToken = t => db.users.find(u => u.token === t);
const userByName = n => db.users.find(u => u.username.toLowerCase() === String(n || '').toLowerCase());

const app = express();
app.use(express.json({ limit: '5mb' }));
// Pasta com o app (index.html). Ordem de procura da página inicial:
// 1) public/index.html (layout normal) e 2) index.html solto na raiz do
// projeto (__dirname/index.html). O segundo caso é o que aconteceu no
// deploy ae857fd: o usuário subiu o index.html solto na raiz do
// repositório, sem a pasta public/, e o servidor respondia "Cannot GET /".
// Aceitar os dois layouts evita que o site caia por causa disso.
// Obs.: a raiz NÃO é servida como pasta estática inteira — só o
// index.html, via rota explícita — para não expor server.js/package.json.
const PUBLIC_DIR = path.join(__dirname, 'public');
const INDEX_CANDIDATES = [
  path.join(PUBLIC_DIR, 'index.html'),
  path.join(__dirname, 'index.html'),
];
const INDEX_FILE = INDEX_CANDIDATES.find(p => fs.existsSync(p)) || INDEX_CANDIDATES[0];
app.use(express.static(PUBLIC_DIR));
if (fs.existsSync(INDEX_FILE)) {
  console.log('Página encontrada e em uso:', INDEX_FILE);
} else {
  console.error('AVISO: index.html NÃO foi encontrado nem em public/index.html nem na raiz do projeto:', INDEX_FILE);
  console.error('Arquivos em __dirname (' + __dirname + '):', fs.readdirSync(__dirname).join(', '));
  console.error('No GitHub, suba server.js e package.json na raiz do repositório e o index.html dentro da pasta public/ (ou solto na raiz, que esta versão também aceita).');
}

function auth(req, res, next) {
  const token = req.headers['x-token'] || req.query.token || (req.body && req.body.token);
  const user = userByToken(token);
  if (!user) return res.status(401).json({ error: 'Não autorizado. Crie uma conta ou entre novamente.' });
  req.user = user; next();
}

// --- Contas ---
app.post('/api/register', (req, res) => {
  const { name, username, pin, photo, banner } = req.body || {};
  if (!name || !username || !pin) return res.status(400).json({ error: 'Informe nome, @usuário e PIN.' });
  const clean = String(username).replace(/^@/, '').trim();
  if (!/^[a-zA-Z0-9_]{3,30}$/.test(clean)) return res.status(400).json({ error: 'O @usuário deve ter 3 a 30 letras, números ou _.' });
  if (userByName(clean)) return res.status(409).json({ error: 'Esse @usuário já existe.' });
  const user = { id: uid(), name: String(name).trim(), username: clean, pin: String(pin), bio: '', photo: photo || '', banner: banner || '', token: uid(), createdAt: now() };
  db.users.push(user); save();
  res.json({ token: user.token, user: cleanUser(user) });
});

app.post('/api/login', (req, res) => {
  const { username, pin } = req.body || {};
  const user = userByName(String(username || '').replace(/^@/, ''));
  if (!user || user.pin !== String(pin)) return res.status(401).json({ error: '@usuário ou PIN incorretos.' });
  res.json({ token: user.token, user: cleanUser(user) });
});

app.get('/api/me', auth, (req, res) => res.json({ user: cleanUser(req.user) }));

app.post('/api/profile', auth, (req, res) => {
  const { name, bio, photo, banner } = req.body || {};
  if (name) req.user.name = String(name).trim();
  if (bio !== undefined) req.user.bio = String(bio);
  if (photo !== undefined) req.user.photo = String(photo);
  if (banner !== undefined) req.user.banner = String(banner);
  save(); broadcast({ type: 'profile', user: cleanUser(req.user) });
  res.json({ user: cleanUser(req.user) });
});

app.get('/api/users', auth, (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  const list = db.users.filter(u => u.id !== req.user.id && (!q || u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)));
  res.json(list.map(cleanUser));
});

// --- Conversas e grupos ---
app.post('/api/conversations', auth, (req, res) => {
  const { type, name, participantUsernames } = req.body || {};
  const others = [...new Set((participantUsernames || []).map(n => String(n).replace(/^@/, '')))].map(userByName).filter(Boolean);
  if (type === 'direct') {
    if (others.length !== 1) return res.status(400).json({ error: 'Conversa direta precisa de 1 pessoa.' });
    const other = others[0];
    const existing = db.conversations.find(c => c.type === 'direct' && c.members.length === 2 && c.members.includes(req.user.id) && c.members.includes(other.id));
    if (existing) return res.json({ conversation: existing });
    const c = { id: uid(), type: 'direct', name: '', members: [req.user.id, other.id], createdAt: now() };
    db.conversations.push(c); save(); broadcast({ type: 'conversation', conversation: c }); return res.json({ conversation: c });
  }
  if (type === 'group') {
    if (!name || others.length < 1) return res.status(400).json({ error: 'O grupo precisa de nome e ao menos 1 participante.' });
    const c = { id: uid(), type: 'group', name: String(name).trim(), members: [req.user.id, ...others.map(u => u.id)], createdAt: now(), createdBy: req.user.id };
    db.conversations.push(c); save(); broadcast({ type: 'conversation', conversation: c }); return res.json({ conversation: c });
  }
  res.status(400).json({ error: 'Tipo inválido.' });
});

app.get('/api/conversations', auth, (req, res) => {
  const mine = db.conversations.filter(c => c.members.includes(req.user.id));
  const out = mine.map(c => {
    const msgs = db.messages.filter(m => m.conversationId === c.id);
    const last = msgs[msgs.length - 1] || null;
    const unread = msgs.filter(m => m.senderId !== req.user.id && !(m.readBy || []).includes(req.user.id)).length;
    let title = c.name, photo = '';
    if (c.type === 'direct') {
      const other = db.users.find(u => u.id === c.members.find(id => id !== req.user.id));
      title = other ? other.name : 'Conversa'; photo = other ? (other.photo || '') : '';
    }
    return { ...c, title, photo, lastMessage: last, unread };
  }).sort((a, b) => (b.lastMessage?.createdAt || b.createdAt) - (a.lastMessage?.createdAt || a.createdAt));
  res.json(out);
});

// --- Mensagens ---
app.get('/api/messages', auth, (req, res) => {
  const c = db.conversations.find(x => x.id === req.query.conversationId);
  if (!c || !c.members.includes(req.user.id)) return res.status(404).json({ error: 'Conversa não encontrada.' });
  res.json(db.messages.filter(m => m.conversationId === c.id).sort((a, b) => a.createdAt - b.createdAt));
});

app.post('/api/messages', auth, (req, res) => {
  const { conversationId, text } = req.body || {};
  const c = db.conversations.find(x => x.id === conversationId);
  if (!c || !c.members.includes(req.user.id)) return res.status(404).json({ error: 'Conversa não encontrada.' });
  if (!text || !String(text).trim()) return res.status(400).json({ error: 'Mensagem vazia.' });
  const m = { id: uid(), conversationId, senderId: req.user.id, text: String(text).trim(), createdAt: now(), readBy: [req.user.id] };
  db.messages.push(m); save(); broadcast({ type: 'message', message: m });
  res.json({ message: m });
});

app.post('/api/read', auth, (req, res) => {
  const { conversationId } = req.body || {};
  db.messages.filter(m => m.conversationId === conversationId && m.senderId !== req.user.id).forEach(m => {
    m.readBy = [...new Set([...(m.readBy || []), req.user.id])];
  });
  save(); broadcast({ type: 'read', conversationId, userId: req.user.id });
  res.json({ ok: true });
});

// --- Histórico de ligações ---
app.get('/api/calls', auth, (req, res) => {
  const mine = db.calls.filter(c => c.callerId === req.user.id || c.calleeId === req.user.id)
    .sort((a, b) => b.startedAt - a.startedAt).slice(0, 50);
  res.json(mine.map(c => {
    const otherId = c.callerId === req.user.id ? c.calleeId : c.callerId;
    const other = db.users.find(u => u.id === otherId);
    const conv = db.conversations.find(x => x.id === c.conversationId);
    return { ...c, other: other ? cleanUser(other) : null, direction: c.callerId === req.user.id ? 'out' : 'in', conversationTitle: conv ? conv.name : '' };
  }));
});

app.get('/api/health', (req, res) => res.json({ ok: true, users: db.users.length, conversations: db.conversations.length, messages: db.messages.length }));

// --- Página do app ---
// Rota explícita da página inicial (com caminho absoluto) e fallback para
// qualquer rota que não seja /api: sem isso, se o express.static falhar
// (ex.: pasta public/ fora do lugar no deploy), o Express responde
// "Cannot GET /" em vez de abrir o app.
app.get('/', (req, res) => {
  if (fs.existsSync(INDEX_FILE)) return res.sendFile(INDEX_FILE);
  res.status(500).send('TugaSender: index.html não encontrado no servidor. Verifique se o index.html está dentro da pasta public/ ou solto na raiz do repositório.');
});
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  if (fs.existsSync(INDEX_FILE)) return res.sendFile(INDEX_FILE);
  next();
});

// --- Tempo real + sinalização de chamadas (WebRTC) ---
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const wsByUser = new Map(); // userId -> ws
const activeCalls = new Map(); // userId -> callId (ligação em andamento)
function broadcast(obj) {
  const data = JSON.stringify(obj);
  wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(data); });
}
function sendToUser(userId, obj) {
  const ws = wsByUser.get(userId);
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}
function logCallMessage(call, text) {
  if (!call.conversationId) return;
  const conv = db.conversations.find(x => x.id === call.conversationId);
  if (!conv) return;
  const m = { id: uid(), conversationId: call.conversationId, senderId: call.callerId, text, createdAt: now(), readBy: [call.callerId], system: true, callId: call.id };
  db.messages.push(m); save(); broadcast({ type: 'message', message: m });
}
function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  if (sec < 60) return sec + ' s';
  return Math.floor(sec / 60) + ' min ' + String(sec % 60).padStart(2, '0') + ' s';
}
wss.on('connection', ws => {
  ws.send(JSON.stringify({ type: 'hello' }));
  ws.on('message', raw => {
    let d;
    try { d = JSON.parse(raw); } catch (e) { return; }
    // Autenticação do socket: o cliente envia {type:'auth', token} ao conectar.
    if (d.type === 'auth') {
      const u = userByToken(d.token);
      if (u) { ws.userId = u.id; wsByUser.set(u.id, ws); ws.send(JSON.stringify({ type: 'authed', userId: u.id })); }
      return;
    }
    if (!ws.userId) return; // sinalização só para sockets autenticados
    const me = db.users.find(u => u.id === ws.userId);
    if (!me) return;

    if (d.type === 'call-offer') {
      // d: {to, conversationId, kind ('voice'|'video'), offer}
      const callee = db.users.find(u => u.id === d.to);
      if (!callee) return sendToUser(ws.userId, { type: 'call-error', error: 'Pessoa não encontrada.' });
      if (activeCalls.has(d.to)) return sendToUser(ws.userId, { type: 'call-busy', to: d.to });
      const conv = db.conversations.find(x => x.id === d.conversationId);
      if (!conv || !conv.members.includes(ws.userId) || !conv.members.includes(d.to)) return;
      const call = { id: uid(), conversationId: d.conversationId, callerId: ws.userId, calleeId: d.to, kind: d.kind === 'video' ? 'video' : 'voice', status: 'ringing', startedAt: now(), endedAt: null, durationSeconds: 0 };
      db.calls.push(call); save();
      activeCalls.set(ws.userId, call.id); activeCalls.set(d.to, call.id);
      sendToUser(d.to, { type: 'call-offer', callId: call.id, from: cleanUser(me), conversationId: d.conversationId, kind: call.kind, offer: d.offer });
      sendToUser(ws.userId, { type: 'call-created', callId: call.id });
      return;
    }
    if (d.type === 'call-answer') {
      const call = db.calls.find(c => c.id === d.callId);
      if (!call) return;
      call.status = 'active'; call.answeredAt = now(); save();
      sendToUser(call.callerId, { type: 'call-answer', callId: call.id, answer: d.answer });
      return;
    }
    if (d.type === 'ice-candidate') {
      const call = db.calls.find(c => c.id === d.callId);
      if (!call) return;
      const target = call.callerId === ws.userId ? call.calleeId : call.callerId;
      sendToUser(target, { type: 'ice-candidate', callId: call.id, candidate: d.candidate });
      return;
    }
    if (d.type === 'call-decline') {
      const call = db.calls.find(c => c.id === d.callId);
      if (!call) return;
      call.status = 'missed'; call.endedAt = now(); save();
      activeCalls.delete(call.callerId); activeCalls.delete(call.calleeId);
      sendToUser(call.callerId, { type: 'call-decline', callId: call.id });
      logCallMessage(call, (call.kind === 'video' ? 'Chamada de vídeo perdida' : 'Chamada de voz perdida'));
      return;
    }
    if (d.type === 'call-end') {
      const call = db.calls.find(c => c.id === d.callId);
      if (!call || call.status === 'ended') return;
      const dur = d.durationSeconds != null ? d.durationSeconds : (call.answeredAt ? (now() - call.answeredAt) / 1000 : 0);
      call.status = call.answeredAt ? 'ended' : 'missed'; call.endedAt = now(); call.durationSeconds = Math.round(dur); save();
      activeCalls.delete(call.callerId); activeCalls.delete(call.calleeId);
      const other = call.callerId === ws.userId ? call.calleeId : call.callerId;
      sendToUser(other, { type: 'call-end', callId: call.id });
      const label = call.kind === 'video' ? 'Chamada de vídeo' : 'Chamada de voz';
      logCallMessage(call, call.answeredAt ? `${label} — ${fmtDuration(dur)}` : `${label} perdida`);
      return;
    }
  });
  ws.on('close', () => { if (ws.userId && wsByUser.get(ws.userId) === ws) wsByUser.delete(ws.userId); });
});

server.listen(PORT, () => console.log(`TugaSender rodando na porta ${PORT}`));
