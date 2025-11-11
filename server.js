
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import sqlite3 from 'sqlite3';
import dotenv from 'dotenv';
import bcrypt from 'bcrypt';

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const ORIGIN = process.env.ORIGIN || `http://localhost:${PORT}`;

// ---- App setup
const app = express();
app.use(cors({ origin: ORIGIN, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.static(__dirname));

// ---- DB helpers
const dbPath = path.join(__dirname, 'db.sqlite');
const sqlite = sqlite3.verbose();
const db = new sqlite.Database(dbPath);

function run(sql, params=[]) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err){
      if(err) reject(err); else resolve(this);
    });
  });
}
function all(sql, params=[]) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, function(err, rows){
      if(err) reject(err); else resolve(rows);
    });
  });
}
function get(sql, params=[]) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, function(err, row){
      if(err) reject(err); else resolve(row);
    });
  });
}

// ---- Init schema (idempotent)
async function init(){
  await run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','tecnico','instructor'))
  );`);

  await run(`CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    module TEXT NOT NULL,
    color TEXT DEFAULT '#22c55e',
    is_occupied INTEGER DEFAULT 0,
    occupied_by_user_id INTEGER
  );`);

  await run(`CREATE TABLE IF NOT EXISTS resources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    code TEXT,
    status TEXT DEFAULT 'activo',
    origin_room_id INTEGER
  );`);

  await run(`CREATE TABLE IF NOT EXISTS reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    start TEXT NOT NULL,
    end TEXT NOT NULL,
    status TEXT DEFAULT 'activa'
  );`);

  await run(`CREATE TABLE IF NOT EXISTS damages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    resource_id INTEGER NOT NULL,
    description TEXT NOT NULL,
    photo TEXT,
    status TEXT DEFAULT 'reportado'
  );`);

  // seed default admin if not exists
  const admin = await get(`SELECT * FROM users WHERE email=?`, ['admin@intecap.gt']);
  if(!admin){
    const hash = await bcrypt.hash('Admin123!', 10);
    await run(`INSERT INTO users (name,email,password,role) VALUES (?,?,?,?)`, ['Administrador','admin@intecap.gt',hash,'admin']);
  }
}
await init();

// ---- Auth: Option A (name,email,password,role)
// NOTE: We support plain-text legacy rows too (will be upgraded on successful login).
app.post('/api/register', async (req,res) => {
  try{
    const { name, email, password, role='instructor' } = req.body || {};
    if(!name || !email || !password){
      return res.status(400).json({ ok:false, error:'Faltan datos' });
    }
    const exists = await get(`SELECT id FROM users WHERE email=?`, [email]);
    if(exists) return res.status(400).json({ ok:false, error:'Este correo ya está registrado' });
    const hash = await bcrypt.hash(password, 10);
    const r = await run(`INSERT INTO users (name,email,password,role) VALUES (?,?,?,?)`, [name, email, hash, role]);
    const user = { id: r.lastID, name, email, role };
    res.json({ ok:true, user });
  }catch(e){
    res.status(500).json({ ok:false, error: e.message });
  }
});

app.post('/api/login', async (req,res) => {
  try{
    const { email, password } = req.body || {};
    if(!email || !password) return res.status(400).json({ ok:false, error:'Faltan datos' });
    const u = await get(`SELECT * FROM users WHERE email=?`, [email]);
    if(!u) return res.status(400).json({ ok:false, error:'Usuario no encontrado' });

    let ok = false;
    if(String(u.password || '').startsWith('$2')){
      ok = await bcrypt.compare(password, u.password);
    }else{
      // legacy plain text
      ok = password === u.password;
      if(ok){
        // upgrade to hashed
        const hash = await bcrypt.hash(password, 10);
        await run(`UPDATE users SET password=? WHERE id=?`, [hash, u.id]);
      }
    }
    if(!ok) return res.status(400).json({ ok:false, error:'Contraseña incorrecta' });

    const user = { id: u.id, name: u.name, email: u.email, role: u.role };
    res.json({ ok:true, user });
  }catch(e){
    res.status(500).json({ ok:false, error:e.message });
  }
});

// ---- Spanish-compatible endpoints for dashboard/room
app.get('/api/aulas', async (req,res) => {
  try{
    const rows = await all(`SELECT id, name, module, is_occupied FROM rooms ORDER BY id`);
    const aulas = rows.map(r => ({
      id: r.id,
      nombre: r.name,
      modulo: r.module,
      estado: r.is_occupied ? 'Ocupada' : 'Libre'
    }));
    res.json(aulas);
  }catch(e){
    res.status(500).json({error:e.message});
  }
});

app.get('/api/aulas/:id/recursos', async (req,res) => {
  try{
    const id = Number(req.params.id);
    const rows = await all(`SELECT type, code, status FROM resources WHERE room_id=?`, [id]);
    // Expand rows that have multiple codes separated by newlines
    const out = [];
    for(const r of rows){
      if(r.code && r.code.includes('\n')){
        r.code.split(/\r?\n/).map(s => s.trim()).filter(Boolean).forEach(code => {
          out.push({ tipo: r.type, codigo: code, estado: r.status });
        });
      }else{
        out.push({ tipo: r.type, codigo: r.code || '', estado: r.status });
      }
    }
    res.json(out);
  }catch(e){
    res.status(500).json({error:e.message});
  }
});

// ---- Damage report (compatible)
app.post('/api/danios', async (req,res) => {
  try{
    const { recurso_id, descripcion, foto } = req.body || {};
    if(!recurso_id || !descripcion) return res.status(400).json({error:'Faltan datos'});
    await run(`INSERT INTO damages (resource_id, description, photo) VALUES (?,?,?)`, [recurso_id, descripcion, foto || null]);
    res.json({ ok:true });
  }catch(e){
    res.status(500).json({error:e.message});
  }
});

// ---- Fallback to index
app.get('/', (req,res)=>{
  res.sendFile(path.join(__dirname, 'index.html'));
});
app.get('*', (req,res)=>{
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, ()=> console.log(`Servidor corriendo en ${PORT}`));
