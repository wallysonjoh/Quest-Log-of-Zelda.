// ╔══════════════════════════════════════════════════════════════════╗
// ║          MAJORA'S QUEST LOG — MODULARIZED DARKNESS EDITION       ║
// ║  Módulos: constants · auth · storage · audioEngine · helpers     ║
// ║           StarField · Moon · AuthScreen · QuestCard              ║
// ║           CreateModal · CustomTooltip · Dashboard                ║
// ║           QuestsPage · ProfilePage · App (root)                  ║
// ╚══════════════════════════════════════════════════════════════════╝

import { useState, useEffect, useRef, useCallback } from "react";
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, Tooltip, LineChart, Line, CartesianGrid
} from "recharts";

// ══════════════════════════════════════════════════════════════
// MODULE 1 — CONSTANTS
// ══════════════════════════════════════════════════════════════
const CYCLE_LIMIT  = 20;
const STORAGE_KEY  = "majoras_v3_quests";
const PROFILE_KEY  = "majoras_v3_profile";

const LEVELS = [
  { min: 0,   title: "Forasteiro de Termina",   color: "#604840", icon: "🌑" },
  { min: 5,   title: "Aprendiz das Runas",       color: "#c8a227", icon: "🌒" },
  { min: 15,  title: "Mensageiro do Bosque",     color: "#2aaa7a", icon: "🌓" },
  { min: 30,  title: "Guardião das Máscaras",    color: "#4a9fd4", icon: "🌔" },
  { min: 50,  title: "Herói de Termina",         color: "#9b30ff", icon: "🌕" },
  { min: 80,  title: "Lendário Cavaleiro Ikana", color: "#d44a00", icon: "🌖" },
  { min: 120, title: "Arquiteto do Tempo",       color: "#f0d060", icon: "🌗" },
  { min: 200, title: "Mestre das Três Deusas",   color: "#ff6090", icon: "🌕" },
];

function getLevel(totalDone) {
  let lv = LEVELS[0];
  for (const l of LEVELS) { if (totalDone >= l.min) lv = l; }
  const idx = LEVELS.indexOf(lv);
  const next = LEVELS[idx + 1];
  const progress = next ? ((totalDone - lv.min) / (next.min - lv.min)) * 100 : 100;
  return { ...lv, index: idx, next, progress };
}

// ══════════════════════════════════════════════════════════════
// MODULE 2 — AUTH (mock local)
// ══════════════════════════════════════════════════════════════
const fakeDB = {
  users: JSON.parse(localStorage.getItem("majoras_users") || "{}"),
  save() { localStorage.setItem("majoras_users", JSON.stringify(this.users)); }
};

const Auth = {
  currentUser: null,
  async signUp(email, password, displayName) {
    if (fakeDB.users[email]) throw new Error("Este e-mail já está cadastrado.");
    fakeDB.users[email] = { email, password, displayName, uid: Date.now().toString(), createdAt: Date.now() };
    fakeDB.save();
    this.currentUser = { ...fakeDB.users[email] };
    localStorage.setItem("majoras_auth", JSON.stringify(this.currentUser));
    return this.currentUser;
  },
  async signIn(email, password) {
    const u = fakeDB.users[email];
    if (!u || u.password !== password) throw new Error("E-mail ou senha incorretos.");
    this.currentUser = { ...u };
    localStorage.setItem("majoras_auth", JSON.stringify(this.currentUser));
    return this.currentUser;
  },
  async resetPassword(email) {
    if (!fakeDB.users[email]) throw new Error("E-mail não encontrado.");
    const newPass = Math.random().toString(36).slice(2, 10);
    fakeDB.users[email].password = newPass;
    fakeDB.save();
    return `Nova senha temporária: ${newPass} (em produção, seria enviada por email)`;
  },
  signOut() { this.currentUser = null; localStorage.removeItem("majoras_auth"); },
  init() {
    const saved = localStorage.getItem("majoras_auth");
    if (saved) this.currentUser = JSON.parse(saved);
    return this.currentUser;
  }
};

// ══════════════════════════════════════════════════════════════
// MODULE 3 — STORAGE HELPERS
// ══════════════════════════════════════════════════════════════
function loadQuests()  { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}"); } catch { return {}; } }
function saveQuests(q) { localStorage.setItem(STORAGE_KEY, JSON.stringify(q)); }
function loadProfile() { try { return JSON.parse(localStorage.getItem(PROFILE_KEY) || "null") || defaultProfile(); } catch { return defaultProfile(); } }
function saveProfile(p){ localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); }
function defaultProfile() {
  return { totalDone: 0, totalCorrupt: 0, cycles: 1, currentCycleDone: 0, currentCycleCorrupt: 0, history: [], chronicErrors: [], nextId: 1, chartData: [] };
}
function todayStr()  { return new Date().toISOString().slice(0, 10); }
function monthStr()  { return new Date().toISOString().slice(0, 7); }
function yearStr()   { return new Date().getFullYear().toString(); }
function fmtTime(s)  {
  if (!s) return "—";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d) return `${d}d ${h}h ${m}min`;
  if (h) return `${h}h ${m}min`;
  return `${m}min ${sec}s`;
}
function fmtTimer(s) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return `${h}:${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
  return `${m}:${String(sec).padStart(2,"0")}`;
}

// ══════════════════════════════════════════════════════════════
// MODULE 4 — AUDIO ENGINE (Stone Tower / Final Hours synth)
// ══════════════════════════════════════════════════════════════
// Majora's Mask — Stone Tower Temple é considerada a trilha mais
// sombria e perturbadora do jogo. Recriamos via Web Audio API
// com osciladores, filtros e reverb convolution sintético.

class MajoraAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.isPlaying = false;
    this.scheduledNodes = [];
    this.beatInterval = null;
  }

  async init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
    this.masterGain.connect(this.ctx.destination);
  }

  createReverb(duration = 3, decay = 2) {
    const ctx = this.ctx;
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * duration;
    const impulse = ctx.createBuffer(2, length, sampleRate);
    for (let c = 0; c < 2; c++) {
      const channel = impulse.getChannelData(c);
      for (let i = 0; i < length; i++) {
        channel[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = impulse;
    return convolver;
  }

  playNote(freq, startTime, duration, gainVal = 0.15, waveType = "sawtooth", detune = 0) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(800, startTime);
    filter.frequency.exponentialRampToValueAtTime(300, startTime + duration);

    osc.type = waveType;
    osc.frequency.setValueAtTime(freq, startTime);
    osc.detune.setValueAtTime(detune, startTime);
    gain.gain.setValueAtTime(0, startTime);
    gain.gain.linearRampToValueAtTime(gainVal, startTime + 0.08);
    gain.gain.setValueAtTime(gainVal, startTime + duration - 0.12);
    gain.gain.linearRampToValueAtTime(0, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.1);
    this.scheduledNodes.push(osc);
    return osc;
  }

  playDrone(freq, gainVal = 0.06) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const reverb = this.createReverb(4, 2.5);

    filter.type = "bandpass";
    filter.frequency.setValueAtTime(freq * 0.8, ctx.currentTime);
    filter.Q.setValueAtTime(3, ctx.currentTime);

    lfo.type = "sine";
    lfo.frequency.setValueAtTime(0.07, ctx.currentTime);
    lfoGain.gain.setValueAtTime(8, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(gainVal, ctx.currentTime + 3);

    osc.connect(filter);
    filter.connect(reverb);
    reverb.connect(gain);
    gain.connect(this.masterGain);
    osc.start(ctx.currentTime);
    lfo.start(ctx.currentTime);
    this.scheduledNodes.push(osc, lfo);
  }

  schedulePattern() {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const bpm = 72;
    const beat = 60 / bpm;

    // Stone Tower Temple — tonalidade Frígia em Lá (dark, inverted)
    // Notas principais em Hz: A2, Bb2, C3, D3, E3, F3, G3, A3
    const scale = [110, 116.5, 130.8, 146.8, 164.8, 174.6, 196, 220, 233.1, 261.6];

    // Melodia sombria — padrão de 8 compassos
    const melody = [
      [0,220,1.5],[1.5,196,0.5],[2,174.6,1],[3,164.8,0.5],[3.5,146.8,0.5],
      [4,130.8,1],[5,116.5,1.5],[6.5,110,1.5],
      [8,130.8,1],[9,146.8,0.5],[9.5,164.8,1],[10.5,174.6,0.5],
      [11,196,1],[12,220,0.5],[12.5,174.6,0.5],[13,164.8,2],
    ];

    // Baixo ostinato (grave pulsante)
    const bass = [
      [0,55,0.8],[1,55,0.4],[1.5,58.3,0.4],[2,55,0.8],
      [3,55,0.4],[3.5,49,0.4],[4,55,0.8],[5,52,0.4],
      [5.5,55,0.4],[6,49,0.8],[7,55,0.8],
    ];

    const patternLen = 16 * beat;

    melody.forEach(([t, f, d]) => {
      this.playNote(f, now + t * beat, d * beat, 0.12, "triangle", 0);
      this.playNote(f * 0.5, now + t * beat, d * beat * 0.7, 0.04, "sawtooth", -5);
    });

    bass.forEach(([t, f, d]) => {
      this.playNote(f, now + t * beat, d * beat, 0.18, "sawtooth", 0);
      this.playNote(f * 2, now + t * beat, d * beat, 0.06, "sine", 0);
    });

    // Percussão ritual sombria
    for (let i = 0; i < 16; i++) {
      const t = i * beat + now;
      const bufSize = ctx.sampleRate * 0.08;
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let j = 0; j < bufSize; j++) data[j] = (Math.random() * 2 - 1) * Math.pow(1 - j / bufSize, 8);
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      const isAccent = i % 4 === 0;
      g.gain.setValueAtTime(isAccent ? 0.22 : 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      src.buffer = buf;
      src.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      this.scheduledNodes.push(src);
    }

    return patternLen;
  }

  async play() {
    if (this.isPlaying) return;
    await this.init();
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.isPlaying = true;

    // Drones
    this.playDrone(55, 0.05);
    this.playDrone(82.5, 0.03);
    this.playDrone(110 * 1.5, 0.02);

    // Fade in master
    this.masterGain.gain.linearRampToValueAtTime(1, this.ctx.currentTime + 4);

    // Loop de padrão
    const loop = () => {
      if (!this.isPlaying) return;
      const patternLen = this.schedulePattern();
      this.beatInterval = setTimeout(loop, (patternLen - 0.3) * 1000);
    };
    loop();
  }

  pause() {
    if (!this.isPlaying) return;
    clearTimeout(this.beatInterval);
    this.isPlaying = false;
    if (this.masterGain) {
      this.masterGain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 1.5);
    }
    setTimeout(() => {
      this.scheduledNodes.forEach(n => { try { n.stop(); } catch {} });
      this.scheduledNodes = [];
    }, 2000);
  }

  setVolume(v) {
    if (this.masterGain && this.isPlaying) {
      this.masterGain.gain.linearRampToValueAtTime(v, this.ctx.currentTime + 0.3);
    }
  }
}

const audioEngine = new MajoraAudioEngine();

// ══════════════════════════════════════════════════════════════
// MODULE 5 — GLOBAL CSS (darkness theme)
// ══════════════════════════════════════════════════════════════
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@400;700;900&family=Cinzel:wght@400;600;700&family=IM+Fell+English:ital@0;1&display=swap');

:root {
  --moon-gold:#d4a82a;
  --moon-pale:#f0d060;

  --blood-red:#8b1a1a;
  --blood-glow:#cc1a2a;

  --corrupt-purple:#1e0030;
  --corrupt-glow:#8b30e8;

  --mask-green:#1a7a4a;

  --dark-bg:#06020e;
  --darker-bg:#020106;
  --void-black:#020106;

  --card-bg:#0d0818;
  --card-bg-2:#100a1e;

  --card-border:#1e1030;

  --text-primary:#ddc89a;
  --text-secondary:#9a7a55;
  --text-muted:#5a4535;

  --terror-orange:#b84000;
  --shadow-purple:#280038;

  --mask-teal:#1a5a50;
  --ikana-rust:#7a2800;
}
*{box-sizing:border-box;margin:0;padding:0;}
body{
  background:
    radial-gradient(circle at top,#1a0030 0%,#06020e 40%,#020106 100%);

  color:var(--text-primary);
  font-family:'IM Fell English',serif;

  overflow-x:hidden;
}

body::after{
  content:'';

  position:fixed;
  inset:0;

  pointer-events:none;

  opacity:.07;

  background-image:
  radial-gradient(#ffffff 0.4px, transparent 0.4px);

  background-size:4px 4px;

  mix-blend-mode:soft-light;

  z-index:9999;
}

body::before{
  content:'';

  position:fixed;
  inset:0;

  pointer-events:none;

  background:
  radial-gradient(circle at center,
  transparent 40%,
  rgba(0,0,0,.25) 75%,
  rgba(0,0,0,.7) 100%);

  z-index:9998;
}

/* ── STARFIELD ── */
.starfield{
  position:fixed;
  inset:0;
  z-index:0;
  pointer-events:none;

  background:
  radial-gradient(
    ellipse at top,
    #22003a 0%,
    #0a0418 30%,
    #020106 70%
  );
}
.star{position:absolute;border-radius:50%;animation:twinkle var(--d,3s) infinite alternate;}
@keyframes twinkle{from{opacity:var(--min,.2);transform:scale(1)}to{opacity:var(--max,1);transform:scale(1.4)}}

/* bleeding vignette */
.starfield::after{content:'';position:absolute;inset:0;pointer-events:none;
  box-shadow:inset 0 0 200px #03020aaa;}

/* ── AUDIO PLAYER ── */
.audio-player{
  position:fixed;bottom:20px;right:20px;z-index:500;
  background:linear-gradient(145deg,#120c18,#080310);
  border:1px solid #3a1a5a;border-radius:8px;padding:12px 16px;
  display:flex;align-items:center;gap:10px;
  box-shadow:0 0 30px #4a0e6b40;min-width:200px;
}
.audio-title{font-family:'Cinzel',serif;font-size:9px;letter-spacing:2px;color:var(--text-muted);text-transform:uppercase;flex:1;}
.audio-btn{background:none;border:1px solid #3a1a5a;border-radius:4px;
  color:var(--moon-gold);font-size:14px;width:32px;height:32px;
  cursor:pointer;transition:all .3s;display:flex;align-items:center;justify-content:center;}
.audio-btn:hover{border-color:var(--moon-gold);box-shadow:0 0 12px #c8a22740;}
.audio-playing-dot{width:6px;height:6px;border-radius:50%;background:var(--blood-red);
  animation:audioPulse 1s infinite alternate;}
@keyframes audioPulse{from{opacity:.4;box-shadow:0 0 4px #8b1a1a}to{opacity:1;box-shadow:0 0 12px #8b1a1a}}
.volume-slider{-webkit-appearance:none;width:60px;height:3px;background:#2a1a3a;
  border-radius:2px;outline:none;cursor:pointer;}
.volume-slider::-webkit-slider-thumb{-webkit-appearance:none;width:10px;height:10px;
  border-radius:50%;background:var(--moon-gold);cursor:pointer;}

/* ── AUTH ── */
.auth-screen{min-height:100vh;display:flex;align-items:center;justify-content:center;position:relative;z-index:10;}
.auth-box{
  background:linear-gradient(160deg,#120c18 0%,#080310 100%);
  border:1px solid #3a1a5a;border-radius:8px;padding:48px 40px;
  width:100%;max-width:420px;position:relative;
  box-shadow:0 0 80px #4a0e6b30,0 0 150px #4a0e6b10;}
.auth-box::before{content:'';position:absolute;inset:0;border-radius:8px;
  background:url("data:image/svg+xml,%3Csvg width='60' height='60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='%239b30ff' fill-opacity='0.03'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/svg%3E");pointer-events:none;}
.auth-logo{text-align:center;margin-bottom:32px;}
.auth-logo-moon{font-size:52px;filter:drop-shadow(0 0 24px #c8a22780);animation:moonPulse 4s ease-in-out infinite;}
@keyframes moonPulse{0%,100%{filter:drop-shadow(0 0 24px #c8a22780)}50%{filter:drop-shadow(0 0 40px #c8a227cc)}}
.auth-logo-title{font-family:'Cinzel Decorative',serif;font-size:22px;font-weight:900;
  background:linear-gradient(135deg,#f0d060,#c8a227,#8a6010);
  -webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;
  filter:drop-shadow(0 0 20px #c8a22750);}
.auth-logo-sub{font-family:'Cinzel',serif;font-size:10px;letter-spacing:4px;color:var(--text-muted);margin-top:4px;}
.auth-lore{font-size:11px;color:var(--text-muted);text-align:center;font-style:italic;margin-bottom:24px;line-height:1.6;padding:0 8px;}
.auth-tabs{display:flex;margin-bottom:28px;border-bottom:1px solid #2a1a3a;}
.auth-tab{flex:1;padding:10px;font-family:'Cinzel',serif;font-size:11px;letter-spacing:2px;
  text-transform:uppercase;cursor:pointer;text-align:center;color:var(--text-muted);
  border:none;background:none;transition:all .3s;position:relative;}
.auth-tab.active{color:var(--moon-gold);}
.auth-tab.active::after{content:'';position:absolute;bottom:-1px;left:0;right:0;height:2px;background:var(--moon-gold);}
.auth-field{margin-bottom:18px;}
.auth-label{font-family:'Cinzel',serif;font-size:10px;letter-spacing:2px;color:var(--text-secondary);display:block;margin-bottom:6px;}
.auth-input{width:100%;background:#080310;border:1px solid #3a1a5a;border-radius:4px;
  padding:10px 14px;color:var(--text-primary);font-family:'IM Fell English',serif;font-size:15px;
  outline:none;transition:border-color .3s;}
.auth-input:focus{border-color:var(--moon-gold);box-shadow:0 0 0 2px #c8a22720;}
.auth-btn{width:100%;padding:13px;background:linear-gradient(135deg,#8a6010,#c8a227,#8a6010);
  border:1px solid var(--moon-gold);border-radius:4px;color:#0a0608;
  font-family:'Cinzel',serif;font-size:12px;letter-spacing:3px;font-weight:700;
  text-transform:uppercase;cursor:pointer;transition:all .3s;margin-top:4px;}
.auth-btn:hover{box-shadow:0 0 30px #c8a22760;transform:translateY(-2px);}
.auth-error{color:var(--blood-red);font-family:'Cinzel',serif;font-size:11px;letter-spacing:1px;margin-bottom:14px;text-align:center;}
.auth-success{color:var(--mask-green);font-family:'Cinzel',serif;font-size:11px;letter-spacing:1px;margin-bottom:14px;text-align:center;}
.auth-forgot{text-align:right;margin-top:-10px;margin-bottom:16px;}
.auth-forgot button{background:none;border:none;color:var(--text-muted);font-family:'Cinzel',serif;font-size:10px;letter-spacing:1px;cursor:pointer;text-decoration:underline;}

/* ── APP LAYOUT ── */
.app{position:relative;z-index:5;min-height:100vh;}

/* ── NAVBAR ── */
.navbar{
  position:sticky;
  top:0;
  z-index:100;

  padding:0 32px;

  background:
  linear-gradient(
    180deg,
    rgba(2,0,6,.98),
    rgba(0,0,0,.95)
  );

  border-bottom:1px solid rgba(80,30,120,.25);

  display:flex;
  align-items:center;
  justify-content:space-between;

  height:72px;

  backdrop-filter:blur(22px);

  box-shadow:
  0 10px 40px rgba(0,0,0,.8);
}
.nav-logo{font-family:'Cinzel Decorative',serif;font-size:16px;font-weight:900;
  background:linear-gradient(135deg,#f0d060,#c8a227);
  -webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;
  display:flex;align-items:center;gap:8px;}
.nav-logo-icon{font-size:18px;filter:drop-shadow(0 0 10px #c8a22780);}
.nav-tabs{display:flex;gap:4px;}
.nav-tab{padding:8px 18px;font-family:'Cinzel',serif;font-size:10px;letter-spacing:2px;
  text-transform:uppercase;cursor:pointer;border:none;background:none;
  color:var(--text-muted);border-radius:3px;transition:all .3s;}
.nav-tab:hover{color:var(--text-secondary);background:#1a0a2a;}
.nav-tab.active{color:var(--moon-gold);background:#1a0a2a;border-bottom:2px solid var(--moon-gold);}
.nav-user{display:flex;align-items:center;gap:12px;}
.nav-avatar{width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#4a0e6b,#9b30ff);
  display:flex;align-items:center;justify-content:center;
  font-family:'Cinzel',serif;font-size:14px;color:var(--moon-pale);font-weight:700;
  border:2px solid #3a1a5a;cursor:pointer;transition:all .3s;}
.nav-avatar:hover{box-shadow:0 0 16px #9b30ff60;}
.nav-signout{background:none;border:1px solid #2a1a3a;border-radius:3px;padding:6px 12px;
  color:var(--text-muted);font-family:'Cinzel',serif;font-size:9px;letter-spacing:2px;
  cursor:pointer;transition:all .3s;text-transform:uppercase;}
.nav-signout:hover{border-color:var(--blood-red);color:var(--blood-red);}

/* ── MOON ── */
.moon-container{position:fixed;top:80px;right:48px;z-index:50;pointer-events:none;
  animation:moonSway 8s ease-in-out infinite;}
@keyframes moonSway{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
.moon-face{
  width:90px;
  height:90px;

  border-radius:50%;

  background:
  radial-gradient(
    circle at 35% 35%,
    #fff4a0,
    #d4a82a 50%,
    #5a2800
  );

  position:relative;

  box-shadow:
  0 0 40px rgba(212,168,42,.65),
  0 0 90px rgba(212,168,42,.25),
  0 0 160px rgba(140,80,0,.15);

  transition:all .5s;
}
.moon-face.angry{box-shadow:0 0 40px #8b1a1a80,0 0 80px #8b1a1a40;animation:moonDescend .3s ease-in-out infinite alternate;}
@keyframes moonDescend{from{transform:scale(1)}to{transform:translateY(4px) scale(1.04)}}
.moon-eye{position:absolute;background:#3a2000;border-radius:50%;transition:all .3s;}
.moon-eye.left{width:11px;height:13px;top:25px;left:20px;transform:rotate(-10deg);}
.moon-eye.right{width:11px;height:13px;top:25px;right:20px;transform:rotate(10deg);}
.moon-mouth{position:absolute;bottom:18px;left:50%;transform:translateX(-50%);width:26px;height:9px;border-bottom:3px solid #3a2000;border-radius:0 0 20px 20px;transition:all .3s;}
.moon-face.angry .moon-eye.left{transform:rotate(25deg) skewX(-15deg);background:#8b1a1a;}
.moon-face.angry .moon-eye.right{transform:rotate(-25deg) skewX(15deg);background:#8b1a1a;}
.moon-face.angry .moon-mouth{border-bottom:none;border-top:3px solid #3a2000;bottom:16px;border-radius:20px 20px 0 0;width:30px;}
.moon-label{text-align:center;font-family:'Cinzel',serif;font-size:9px;color:var(--moon-gold);margin-top:5px;letter-spacing:2px;text-transform:uppercase;}
.moon-days{text-align:center;font-family:'Cinzel Decorative',serif;font-size:11px;color:var(--blood-red);margin-top:2px;animation:daysFlicker 2s infinite;}
@keyframes daysFlicker{0%,100%{opacity:1}50%{opacity:.6}}

/* ── DASHBOARD ── */
.dashboard{padding:32px 48px;max-width:1400px;margin:0 auto;}
.dash-header{margin-bottom:28px;}
.dash-welcome{font-family:'Cinzel Decorative',serif;font-size:24px;color:var(--moon-pale);}
.dash-sub{font-family:'Cinzel',serif;font-size:11px;letter-spacing:3px;color:var(--text-muted);margin-top:4px;}
.dash-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:16px;margin-bottom:24px;}
.dash-grid-wide{display:grid;grid-template-columns:2fr 1fr;gap:20px;margin-bottom:28px;}
.dash-card{background:linear-gradient(145deg,#120c18,#080310);border:1px solid #2a1a3a;border-radius:6px;padding:24px;position:relative;overflow:hidden;transition:border-color .3s;}
.dash-card:hover{border-color:#3a1a5a;}
.dash-card::before{content:'';position:absolute;top:0;left:0;right:0;height:2px;}
.dash-card.gold::before{background:linear-gradient(90deg,transparent,var(--moon-gold),transparent);}
.dash-card.green::before{background:linear-gradient(90deg,transparent,var(--mask-green),transparent);}
.dash-card.purple::before{background:linear-gradient(90deg,transparent,var(--corrupt-glow),transparent);}
.dash-card.red::before{background:linear-gradient(90deg,transparent,var(--blood-red),transparent);}
.dash-card.orange::before{background:linear-gradient(90deg,transparent,var(--terror-orange),transparent);}
.stat-big{font-family:'Cinzel Decorative',serif;font-size:42px;line-height:1;}
.stat-big.gold{color:var(--moon-gold);text-shadow:0 0 20px #c8a22750;}
.stat-big.green{color:var(--mask-green);text-shadow:0 0 20px #2aaa7a50;}
.stat-big.purple{color:var(--corrupt-glow);text-shadow:0 0 20px #9b30ff50;}
.stat-big.red{color:var(--blood-red);text-shadow:0 0 20px #8b1a1a50;}
.stat-big.orange{color:var(--terror-orange);text-shadow:0 0 20px #d44a0050;}
.stat-label-big{font-family:'Cinzel',serif;font-size:9px;letter-spacing:3px;color:var(--text-muted);text-transform:uppercase;margin-top:6px;}
.level-card{background:linear-gradient(145deg,#120c18,#080310);border:1px solid #2a1a3a;border-radius:6px;padding:24px;margin-bottom:28px;}
.level-badge{display:inline-flex;align-items:center;gap:10px;margin-bottom:14px;background:#080310;border:1px solid #3a1a5a;border-radius:4px;padding:8px 16px;}
.level-title-text{font-family:'Cinzel',serif;font-size:14px;letter-spacing:2px;}
.level-bar-wrap{background:#080310;border-radius:3px;height:8px;margin-top:10px;overflow:hidden;border:1px solid #2a1a3a;}
.level-bar-fill{height:100%;border-radius:3px;transition:width 1s ease;position:relative;overflow:hidden;}
.level-bar-fill::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(255,255,255,.3),transparent);animation:shimmer 2s infinite;}
@keyframes shimmer{0%{transform:translateX(-100%)}100%{transform:translateX(100%)}}

/* ── CYCLE BAR ── */
.cycle-section{
  background:
  linear-gradient(
    145deg,
    rgba(8,3,14,.95),
    rgba(0,0,0,.95)
  );

  border:1px solid rgba(90,30,120,.2);

  border-radius:10px;

  padding:24px;

  margin-bottom:32px;

  box-shadow:
  inset 0 0 40px rgba(95,0,165,.05),
  0 0 40px rgba(0,0,0,.8);
}
.cycle-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;}
.cycle-title{font-family:'Cinzel',serif;font-size:11px;letter-spacing:3px;color:var(--moon-gold);text-transform:uppercase;}
.cycle-count{font-family:'Cinzel Decorative',serif;font-size:13px;color:var(--text-primary);}
.cycle-count .c{color:var(--mask-green);}
.cycle-count .r{color:var(--blood-red);}
.mission-dots{display:flex;gap:6px;flex-wrap:wrap;}
.m-dot{width:32px;height:32px;border-radius:4px;border:1px solid #2a1a3a;display:flex;align-items:center;justify-content:center;font-family:'Cinzel',serif;font-size:9px;transition:all .4s;}
.m-dot.empty{background:#120c18;color:var(--text-muted);}
.m-dot.complete{background:#0d2a1a;border-color:var(--mask-green);color:var(--mask-green);}
.m-dot.complete::after{content:'✓';font-size:14px;}
.m-dot.corrupt{background:#2a0a0a;border-color:var(--blood-red);color:var(--blood-red);animation:corPulse 2s infinite;}
.m-dot.corrupt::after{content:'☠';font-size:12px;}
@keyframes corPulse{0%,100%{box-shadow:0 0 4px #8b1a1a40}50%{box-shadow:0 0 12px #8b1a1a80}}

/* ── CHART ── */
.chart-title{font-family:'Cinzel',serif;font-size:11px;letter-spacing:3px;color:var(--text-secondary);text-transform:uppercase;margin-bottom:16px;}

/* ── QUESTS PAGE ── */
.quests-page{padding:28px 48px;max-width:1400px;margin:0 auto;}
.quest-sections{display:flex;flex-direction:column;gap:32px;}
.qs-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;}
.qs-title{font-family:'Cinzel',serif;font-size:13px;letter-spacing:4px;color:var(--moon-gold);text-transform:uppercase;display:flex;align-items:center;gap:8px;}
.qs-title::before{content:'';display:block;width:30px;height:1px;background:var(--moon-gold);}
.qs-badge{background:#080310;border:1px solid #3a1a5a;border-radius:20px;padding:3px 10px;font-family:'Cinzel',serif;font-size:9px;letter-spacing:2px;color:var(--text-secondary);}
.quest-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px;}
.quest-card{
  background:
  linear-gradient(
    180deg,
    rgba(18,8,28,.92),
    rgba(10,5,18,.98)
  );

  border:1px solid rgba(80,35,110,.45);

  border-radius:8px;

  padding:18px;

  position:relative;

  overflow:hidden;

  cursor:pointer;

  transition:
  transform .4s ease,
  border-color .4s ease,
  box-shadow .4s ease;
}

.quest-card:hover{
  transform:translateY(-4px) scale(1.01);

  border-color:#6a30a0;

  box-shadow:
  0 0 30px rgba(139,48,232,.28),
  0 0 80px rgba(0,0,0,.7);
}

.quest-card::before{
  content:'';

  position:absolute;

  top:0;
  left:0;

  width:2px;
  height:100%;

  background:
  linear-gradient(
    to bottom,
    transparent,
    #8b30e8,
    transparent
  );

  opacity:.55;
}
.quest-card.is-corrupt{border-color:#5a0a0a;background:linear-gradient(145deg,#1a0808,#080310);}
.quest-card.is-corrupt::before{background:var(--blood-red);}
.quest-card.is-done{border-color:#0a2a1a;}
.quest-card.is-done::before{background:var(--mask-green);height:100%;}
.quest-card.is-doing{border-color:#3a2a0a;}
.quest-card.is-doing::before{background:var(--moon-gold);}
.qc-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:8px;}
.qc-title{font-family:'Cinzel',serif;font-size:13px;color:var(--text-primary);line-height:1.4;}
.qc-badge{font-family:'Cinzel',serif;font-size:8px;letter-spacing:2px;padding:2px 8px;border-radius:2px;white-space:nowrap;text-transform:uppercase;}
.qc-badge.daily{background:#0d2030;border:1px solid #4a9fd4;color:#4a9fd4;}
.qc-badge.monthly{background:#1a0d30;border:1px solid var(--corrupt-glow);color:var(--corrupt-glow);}
.qc-badge.annual{background:#2a1a0a;border:1px solid var(--moon-gold);color:var(--moon-gold);}
.qc-badge.custom{background:#0a1a0d;border:1px solid var(--mask-green);color:var(--mask-green);}
.qc-badge.corrupt{background:#2a0a0a;border:1px solid var(--blood-red);color:var(--blood-red);}
.qc-badge.done{background:#0a2a1a;border:1px solid var(--mask-green);color:var(--mask-green);}
.qc-desc{font-size:12px;color:var(--text-muted);margin-bottom:10px;font-style:italic;}
.timer-bar-wrap{background:#080310;border-radius:2px;height:3px;margin-bottom:10px;overflow:hidden;}
.timer-bar{height:100%;border-radius:2px;transition:width .5s;background:var(--mask-green);}
.timer-bar.warn{background:var(--moon-gold);}
.timer-bar.urgent{background:var(--blood-red);animation:pulse .5s infinite alternate;}
@keyframes pulse{from{opacity:.7}to{opacity:1}}
.timer-text{font-family:'Cinzel',serif;font-size:10px;color:var(--moon-gold);letter-spacing:1px;margin-bottom:8px;}
.timer-text.urgent{color:var(--blood-red);animation:pulse .5s infinite alternate;}
.qc-actions{display:flex;gap:6px;margin-top:4px;}
.qc-btn{flex:1;padding:6px 0;font-family:'Cinzel',serif;font-size:9px;letter-spacing:2px;border-radius:3px;cursor:pointer;border:1px solid;transition:all .3s;text-transform:uppercase;}
.qc-btn.start{background:#0a2a1a;border-color:var(--mask-green);color:var(--mask-green);}
.qc-btn.complete{background:#1a2a0a;border-color:#7ac42a;color:#7ac42a;}
.qc-btn.del{background:#2a0a0a;border-color:var(--blood-red);color:var(--blood-red);max-width:36px;flex:none;}
.qc-btn:hover{opacity:.8;transform:translateY(-1px);}
.add-quest-section{background:linear-gradient(145deg,#080310,#120c18);border:1px dashed #2a1a3a;border-radius:6px;padding:20px;display:flex;align-items:center;justify-content:center;gap:12px;cursor:pointer;transition:all .3s;margin-top:8px;}
.add-quest-section:hover{border-color:var(--moon-gold);box-shadow:0 0 20px #c8a22720;}
.add-quest-section span{font-family:'Cinzel',serif;font-size:11px;letter-spacing:2px;color:var(--text-muted);text-transform:uppercase;}

/* ── MODAL ── */
.modal-overlay{position:fixed;inset:0;z-index:200;background:rgba(3,2,10,.9);display:flex;align-items:center;justify-content:center;opacity:0;pointer-events:none;transition:opacity .3s;}
.modal-overlay.open{opacity:1;pointer-events:all;}
.modal-box{background:linear-gradient(145deg,#120c18,#080310);border:1px solid #3a1a5a;border-radius:8px;padding:36px 40px;width:100%;max-width:480px;position:relative;box-shadow:0 0 60px #4a0e6b40;transform:translateY(20px);transition:transform .3s;}
.modal-overlay.open .modal-box{transform:translateY(0);}
.modal-close{position:absolute;top:16px;right:16px;background:none;border:none;color:var(--text-muted);font-size:18px;cursor:pointer;transition:color .3s;}
.modal-close:hover{color:var(--blood-red);}
.modal-title{font-family:'Cinzel Decorative',serif;font-size:18px;color:var(--moon-pale);margin-bottom:4px;}
.modal-sub{font-family:'Cinzel',serif;font-size:10px;letter-spacing:3px;color:var(--text-muted);text-transform:uppercase;margin-bottom:24px;}
.modal-divider{height:1px;background:linear-gradient(90deg,transparent,#3a1a5a,transparent);margin-bottom:20px;}
.modal-label{font-family:'Cinzel',serif;font-size:10px;letter-spacing:2px;color:var(--text-secondary);display:block;margin-bottom:6px;text-transform:uppercase;}
.modal-input,.modal-textarea,.modal-select{width:100%;background:#080310;border:1px solid #3a1a5a;border-radius:4px;padding:10px 14px;color:var(--text-primary);font-family:'IM Fell English',serif;font-size:15px;outline:none;transition:border-color .3s;margin-bottom:16px;}
.modal-input:focus,.modal-textarea:focus,.modal-select:focus{border-color:var(--moon-gold);}
.modal-textarea{height:80px;resize:vertical;}
.modal-select{cursor:pointer;}
.modal-select option{background:#080310;}
.time-row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;}
.modal-btn{padding:11px 22px;font-family:'Cinzel',serif;font-size:10px;letter-spacing:3px;border-radius:3px;cursor:pointer;transition:all .3s;text-transform:uppercase;}
.modal-btn.confirm{background:linear-gradient(135deg,#8a6010,#c8a227,#8a6010);border:1px solid var(--moon-gold);color:#0a0608;font-weight:700;}
.modal-btn.cancel{background:#1a0a0a;border:1px solid #3a1a1a;color:var(--text-muted);}
.modal-btn:hover{transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,.5);}
.modal-actions{display:flex;gap:10px;margin-top:8px;}

/* ── HISTORY ── */
.history-panel{background:linear-gradient(145deg,#120c18,#080310);border:1px solid #2a1a3a;border-radius:6px;padding:24px;margin-bottom:24px;}
.history-title{font-family:'Cinzel',serif;font-size:11px;letter-spacing:4px;color:var(--text-secondary);text-transform:uppercase;margin-bottom:16px;}
.history-event{display:flex;gap:12px;align-items:flex-start;padding:8px 0;border-bottom:1px solid #1a0a2a;}
.history-event:last-child{border-bottom:none;}
.h-dot{width:8px;height:8px;border-radius:50%;margin-top:4px;flex-shrink:0;}
.h-dot.complete{background:var(--mask-green);box-shadow:0 0 6px var(--mask-green);}
.h-dot.corrupt{background:var(--blood-red);box-shadow:0 0 6px var(--blood-red);}
.h-dot.reset{background:var(--moon-gold);box-shadow:0 0 6px var(--moon-gold);}
.h-dot.active{background:#4a9fd4;box-shadow:0 0 6px #4a9fd4;}
.h-dot.chronic{background:var(--corrupt-glow);box-shadow:0 0 6px var(--corrupt-glow);}
.h-text{font-size:13px;color:var(--text-primary);}
.h-date{font-family:'Cinzel',serif;font-size:10px;color:var(--text-muted);letter-spacing:1px;margin-top:2px;}

/* ── CORRUPTION OVERLAY ── */
.corruption-overlay{
  position:fixed;
  inset:0;

  z-index:300;

  pointer-events:none;

  opacity:0;

  transition:opacity .5s;

  background:
  radial-gradient(
    ellipse at center,
    rgba(120,0,0,.18) 0%,
    rgba(30,0,10,.95) 100%
  );

  backdrop-filter:blur(4px);
}
.corruption-overlay.active{opacity:1;pointer-events:all;animation:corruptFlash 5.5s forwards;}
@keyframes corruptFlash{0%{opacity:0}10%{opacity:1}80%{opacity:1}100%{opacity:0}}
.corruption-msg{position:absolute;bottom:20%;left:50%;transform:translateX(-50%);font-family:'Cinzel Decorative',serif;font-size:clamp(14px,2.5vw,22px);color:var(--blood-red);text-align:center;letter-spacing:3px;text-shadow:0 0 30px #8b1a1a;animation:fadeMsg 5.5s forwards;width:80%;max-width:600px;}
@keyframes fadeMsg{0%{opacity:0;transform:translateX(-50%) translateY(20px)}20%{opacity:1;transform:translateX(-50%) translateY(0)}80%{opacity:1}100%{opacity:0}}
.reset-overlay{position:fixed;inset:0;z-index:300;background:#03020a;pointer-events:none;opacity:0;transition:opacity .5s;display:flex;align-items:center;justify-content:center;}
.reset-overlay.active{opacity:1;pointer-events:all;animation:cycleFlash 3.5s forwards;}
@keyframes cycleFlash{0%{opacity:0}15%{opacity:1}80%{opacity:1}100%{opacity:0}}
.reset-msg{font-family:'Cinzel Decorative',serif;font-size:clamp(18px,3vw,30px);background:linear-gradient(135deg,#f0d060,#c8a227);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;text-align:center;letter-spacing:4px;}

/* ── PROFILE PAGE ── */
.profile-page{padding:28px 48px;max-width:900px;margin:0 auto;}
.profile-header-card{background:linear-gradient(145deg,#120c18,#080310);border:1px solid #2a1a3a;border-radius:8px;padding:32px;margin-bottom:24px;display:flex;align-items:center;gap:28px;position:relative;overflow:hidden;}
.profile-header-card::before{content:'';position:absolute;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,transparent,var(--corrupt-glow),transparent);}
.profile-avatar-big{width:80px;height:80px;border-radius:50%;flex-shrink:0;background:linear-gradient(135deg,#4a0e6b,#9b30ff);display:flex;align-items:center;justify-content:center;font-family:'Cinzel',serif;font-size:30px;color:var(--moon-pale);border:3px solid #3a1a5a;box-shadow:0 0 30px #9b30ff40;}
.profile-name{font-family:'Cinzel Decorative',serif;font-size:22px;color:var(--moon-pale);}
.profile-email{font-family:'Cinzel',serif;font-size:11px;letter-spacing:2px;color:var(--text-muted);margin-top:4px;}
.profile-stats-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:24px;}
.ps-card{background:linear-gradient(145deg,#120c18,#080310);border:1px solid #2a1a3a;border-radius:6px;padding:20px;text-align:center;}
.ps-num{font-family:'Cinzel Decorative',serif;font-size:32px;}
.ps-lbl{font-family:'Cinzel',serif;font-size:8px;letter-spacing:2px;color:var(--text-muted);text-transform:uppercase;margin-top:6px;}

/* ── RECHARTS tooltip ── */
.recharts-tooltip-wrapper .custom-tooltip{background:#120c18;border:1px solid #3a1a5a;border-radius:4px;padding:10px 14px;font-family:'Cinzel',serif;font-size:11px;color:var(--text-primary);}

/* ── CORRUPTION RUNE overlay (decorative) ── */
.rune-overlay{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);
  width:500px;height:500px;pointer-events:none;z-index:1;opacity:.03;
  background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ccircle cx='50' cy='50' r='48' fill='none' stroke='%239b30ff' stroke-width='.5'/%3E%3Cpath d='M50 2L50 98M2 50L98 50M14 14L86 86M86 14L14 86' stroke='%239b30ff' stroke-width='.3'/%3E%3C/g%3E%3C/svg%3E");
  animation:runeSpin 120s linear infinite;}
@keyframes runeSpin{from{transform:translate(-50%,-50%) rotate(0deg)}to{transform:translate(-50%,-50%) rotate(360deg)}}
`;

// ══════════════════════════════════════════════════════════════
// MODULE 6 — STAR FIELD
// ══════════════════════════════════════════════════════════════
function StarField() {
  const stars = Array.from({ length: 140 }, (_, i) => ({
    id: i, sz: Math.random() * 2.4 + .4,
    top: Math.random() * 100, left: Math.random() * 100,
    d: (Math.random() * 5 + 2).toFixed(1),
    min: (Math.random() * .2).toFixed(2), max: (Math.random() * .7 + .3).toFixed(2),
    gold: Math.random() > .85, red: Math.random() > .95,
    delay: (Math.random() * 6).toFixed(1)
  }));
  return (
    <div className="starfield">
      <div className="rune-overlay" />
      {stars.map(s => (
        <div key={s.id} className="star" style={{
          width: s.sz, height: s.sz, top: `${s.top}%`, left: `${s.left}%`,
          "--d": `${s.d}s`, "--min": s.min, "--max": s.max,
          background: s.red ? "#8b1a1a" : s.gold ? "#f0d060" : "#e8d5a3",
          animationDelay: `${s.delay}s`
        }} />
      ))}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MODULE 7 — MOON
// ══════════════════════════════════════════════════════════════
function Moon({ angry, label, cycleProgress }) {
  return (
    <div className="moon-container">
      <div className={`moon-face${angry ? " angry" : ""}`}>
        <div className="moon-eye left" /><div className="moon-eye right" /><div className="moon-mouth" />
      </div>
      <div className="moon-label">{label}</div>
      {angry && <div className="moon-days">☠ DESCENDO ☠</div>}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MODULE 8 — AUDIO PLAYER (UI)
// ══════════════════════════════════════════════════════════════
function AudioPlayer() {
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.7);
  const [started, setStarted] = useState(false);

  async function toggle() {
    if (!playing) {
      await audioEngine.play();
      audioEngine.setVolume(volume);
      setPlaying(true);
      setStarted(true);
    } else {
      audioEngine.pause();
      setPlaying(false);
    }
  }

  function handleVolume(e) {
    const v = parseFloat(e.target.value);
    setVolume(v);
    if (playing) audioEngine.setVolume(v);
  }

  return (
    <div className="audio-player">
      {playing && <div className="audio-playing-dot" />}
      <div className="audio-title" style={{ flexDirection:"column", display:"flex", gap:2 }}>
        <span>Stone Tower Temple</span>
        <span style={{ fontSize:7, opacity:.5 }}>Zelda: Majora's Mask</span>
      </div>
      <input className="volume-slider" type="range" min="0" max="1" step="0.05" value={volume} onChange={handleVolume} title="Volume" />
      <button className="audio-btn" onClick={toggle} title={playing ? "Pausar" : "Tocar música"}>
        {playing ? "⏸" : "▶"}
      </button>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MODULE 9 — AUTH SCREEN
// ══════════════════════════════════════════════════════════════
function AuthScreen({ onAuth }) {
  const [tab, setTab] = useState("login");
  const [email, setEmail] = useState(""); const [pass, setPass] = useState("");
  const [name, setName] = useState(""); const [err, setErr] = useState("");
  const [success, setSuccess] = useState(""); const [loading, setLoading] = useState(false);

  async function handle() {
    setErr(""); setSuccess(""); setLoading(true);
    try {
      if (tab === "login")       { const u = await Auth.signIn(email, pass); onAuth(u); }
      else if (tab === "signup") { const u = await Auth.signUp(email, pass, name); onAuth(u); }
      else                       { const msg = await Auth.resetPassword(email); setSuccess(msg); }
    } catch (e) { setErr(e.message); }
    setLoading(false);
  }

  return (
    <div className="auth-screen">
      <div className="auth-box">
        <div className="auth-logo">
          <div className="auth-logo-moon">🌕</div>
          <div className="auth-logo-title">Majora's Quest Log</div>
          <div className="auth-logo-sub">Arquivo das Trevas de Termina</div>
        </div>
        <p className="auth-lore">
          "Você sente isso? A lua está descendo. O tempo se esgota.<br />
          Seus feitos devem ser gravados antes que tudo seja consumido."
        </p>
        <div className="auth-tabs">
          {["login","signup","forgot"].map(t => (
            <button key={t} className={`auth-tab${tab===t?" active":""}`} onClick={() => { setTab(t); setErr(""); setSuccess(""); }}>
              {t==="login"?"Entrar":t==="signup"?"Cadastrar":"Recuperar"}
            </button>
          ))}
        </div>
        {err && <div className="auth-error">⚠ {err}</div>}
        {success && <div className="auth-success">✓ {success}</div>}
        {tab === "signup" && (
          <div className="auth-field">
            <label className="auth-label">Nome do Herói</label>
            <input className="auth-input" value={name} onChange={e => setName(e.target.value)} placeholder="Seu nome em Termina..." />
          </div>
        )}
        <div className="auth-field">
          <label className="auth-label">E-mail</label>
          <input className="auth-input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="heroi@termina.com" />
        </div>
        {tab !== "forgot" && (
          <div className="auth-field">
            <label className="auth-label">Senha</label>
            <input className="auth-input" type="password" value={pass} onChange={e => setPass(e.target.value)} placeholder="••••••••" onKeyDown={e => e.key==="Enter" && handle()} />
          </div>
        )}
        {tab === "login" && (
          <div className="auth-forgot">
            <button onClick={() => { setTab("forgot"); setErr(""); }}>Esqueceu a senha?</button>
          </div>
        )}
        <button className="auth-btn" onClick={handle} disabled={loading}>
          {loading ? "Processando..." : tab==="login" ? "⚔ Entrar em Termina" : tab==="signup" ? "✦ Criar Herói" : "🌕 Recuperar Acesso"}
        </button>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MODULE 10 — QUEST CARD
// ══════════════════════════════════════════════════════════════
function QuestCard({ q, onStart, onComplete, onDelete }) {
  const isCorrupt = q.status === "corrupt";
  const isDone    = q.status === "done";
  const isActive  = q.status === "doing";
  const pct    = q.timeLimit ? Math.max(0, (q.timeRemaining / q.timeLimit) * 100) : 100;
  const urgent = isActive && q.timeRemaining < 300;
  const warn   = isActive && q.timeRemaining < 600 && !urgent;

  const badgeLabel = isCorrupt ? "CORROMPIDA" : isDone ? "COMPLETA"
    : q.type==="daily" ? "DIÁRIA" : q.type==="monthly" ? "MENSAL"
    : q.type==="annual" ? "ANUAL" : "MISSÃO";

  return (
    <div className={`quest-card${isCorrupt?" is-corrupt":isDone?" is-done":isActive?" is-doing":""}`}>
      <div className="qc-top">
        <div className="qc-title">{q.title}</div>
        <span className={`qc-badge ${isCorrupt?"corrupt":isDone?"done":q.type||"custom"}`}>{badgeLabel}</span>
      </div>
      {q.desc && <div className="qc-desc">{q.desc}</div>}
      {isActive && (
        <>
          <div className={`timer-text${urgent?" urgent":""}`}>⧗ {fmtTimer(q.timeRemaining)}</div>
          <div className="timer-bar-wrap">
            <div className={`timer-bar${urgent?" urgent":warn?" warn":""}`} style={{ width: `${pct}%` }} />
          </div>
        </>
      )}
      {isCorrupt && (
        <div style={{ fontFamily:"'Cinzel',serif", fontSize:9, letterSpacing:2, color:"var(--blood-red)", margin:"6px 0" }}>
          ☠ CORROMPIDA PELA MAJORA'S MASK
        </div>
      )}
      {!isDone && (
        <div className="qc-actions">
          {q.status === "todo" && <button className="qc-btn start" onClick={e => { e.stopPropagation(); onStart(q.id); }}>▶ Iniciar</button>}
          {isActive && <button className="qc-btn complete" onClick={e => { e.stopPropagation(); onComplete(q.id); }}>✓ Completar</button>}
          {!isCorrupt && <button className="qc-btn del" onClick={e => { e.stopPropagation(); onDelete(q.id); }}>✕</button>}
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MODULE 11 — CREATE MODAL
// ══════════════════════════════════════════════════════════════
function CreateModal({ open, onClose, onCreate }) {
  const [title, setTitle] = useState(""); const [desc, setDesc] = useState("");
  const [type, setType] = useState("custom");
  const [days, setDays] = useState(0); const [hours, setHours] = useState(0); const [mins, setMins] = useState(30);

  function submit() {
    if (!title.trim()) return;
    const totalSecs = (Number(days)*86400) + (Number(hours)*3600) + (Number(mins)*60);
    onCreate({ title: title.trim(), desc: desc.trim(), type, timeLimit: totalSecs, timeRemaining: totalSecs });
    setTitle(""); setDesc(""); setType("custom"); setDays(0); setHours(0); setMins(30);
    onClose();
  }

  return (
    <div className={`modal-overlay${open?" open":""}`} onClick={e => e.target===e.currentTarget&&onClose()}>
      <div className="modal-box">
        <button className="modal-close" onClick={onClose}>✕</button>
        <div className="modal-title">Nova Quest</div>
        <div className="modal-sub">Grave sua missão nas runas de Termina</div>
        <div className="modal-divider" />
        <label className="modal-label">Título da Missão</label>
        <input className="modal-input" value={title} onChange={e=>setTitle(e.target.value)} placeholder="Nome da sua jornada..." onKeyDown={e=>e.key==="Enter"&&submit()} />
        <label className="modal-label">Descrição</label>
        <textarea className="modal-textarea" value={desc} onChange={e=>setDesc(e.target.value)} placeholder="Detalhes da missão..." />
        <label className="modal-label">Tipo de Missão</label>
        <select className="modal-select" value={type} onChange={e=>setType(e.target.value)}>
          <option value="custom">🗡 Missão Padrão</option>
          <option value="daily">☀ Diária (renova a meia-noite)</option>
          <option value="monthly">🌕 Mensal (renova no mês)</option>
          <option value="annual">⭐ Anual (renova no ano)</option>
        </select>
        <label className="modal-label">Tempo Limite</label>
        <div className="time-row">
          <div><label className="modal-label">Dias</label><input className="modal-input" type="number" min="0" value={days} onChange={e=>setDays(e.target.value)} /></div>
          <div><label className="modal-label">Horas</label><input className="modal-input" type="number" min="0" max="23" value={hours} onChange={e=>setHours(e.target.value)} /></div>
          <div><label className="modal-label">Minutos</label><input className="modal-input" type="number" min="0" max="59" value={mins} onChange={e=>setMins(e.target.value)} /></div>
        </div>
        <div className="modal-actions">
          <button className="modal-btn confirm" onClick={submit}>✦ Gravar Quest</button>
          <button className="modal-btn cancel" onClick={onClose}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MODULE 12 — CUSTOM RECHARTS TOOLTIP
// ══════════════════════════════════════════════════════════════
function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background:"#120c18", border:"1px solid #3a1a5a", borderRadius:4, padding:"10px 14px", fontFamily:"'Cinzel',serif", fontSize:11, color:"var(--text-primary)" }}>
      <div style={{ color:"var(--text-muted)", marginBottom:4 }}>{label}</div>
      {payload.map((p, i) => (
        <div key={i} style={{ color: p.color }}>{p.name}: {p.value}</div>
      ))}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MODULE 13 — DASHBOARD PAGE
// ══════════════════════════════════════════════════════════════
function Dashboard({ user, profile, allQuests, dailyQuests, monthlyQuests, lv, setCreateOpen }) {
  const activeCount = allQuests.filter(q => q.status === "doing").length;
  const radarData = [
    { subject: "Completas",   A: Math.min(profile.totalDone, 100) },
    { subject: "Ciclos",      A: Math.min(profile.cycles * 10, 100) },
    { subject: "Diárias",     A: Math.min(dailyQuests.filter(q=>q.status==="done").length * 10, 100) },
    { subject: "Mensais",     A: Math.min(monthlyQuests.filter(q=>q.status==="done").length * 20, 100) },
    { subject: "Resistência", A: Math.max(0, 100 - profile.totalCorrupt * 5) },
  ];
  const barData = (profile.chartData || []).slice(-7).map(d => ({ ...d, date: d.date.slice(5) }));

  return (
    <div className="dashboard">
      <div className="dash-header">
        <div className="dash-welcome">Bem-vindo, {user.displayName || "Herói"}</div>
        <div className="dash-sub">{lv.icon} {lv.title} · Ciclo {profile.cycles}</div>
      </div>

      {/* Level card */}
      <div className="level-card">
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div className="level-badge">
            <span style={{ fontSize:22 }}>{lv.icon}</span>
            <span className="level-title-text" style={{ color:lv.color }}>{lv.title}</span>
          </div>
          {lv.next && <div style={{ fontFamily:"'Cinzel',serif", fontSize:11, color:"var(--text-muted)", letterSpacing:2 }}>
            Próx: {lv.next.title} ({lv.next.min - profile.totalDone} missões)
          </div>}
        </div>
        <div style={{ display:"flex", justifyContent:"space-between", marginTop:8, marginBottom:4, fontFamily:"'Cinzel',serif", fontSize:10, letterSpacing:2, color:"var(--text-muted)" }}>
          <span>Nível {lv.index + 1}</span><span>{Math.round(lv.progress)}%</span>
        </div>
        <div className="level-bar-wrap">
          <div className="level-bar-fill" style={{ width:`${lv.progress}%`, background:`linear-gradient(90deg,${lv.color}80,${lv.color})` }} />
        </div>
      </div>

      {/* Cycle bar */}
      <div className="cycle-section">
        <div className="cycle-header">
          <span className="cycle-title">⧖ Ciclo {profile.cycles} — Progresso</span>
          <span className="cycle-count"><span className="c">{profile.currentCycleDone}</span>/{CYCLE_LIMIT} · <span className="r">{profile.currentCycleCorrupt}</span> corrompidas</span>
        </div>
        <div className="mission-dots">
          {Array.from({ length: CYCLE_LIMIT }, (_, i) => (
            <div key={i} className={`m-dot ${i<profile.currentCycleDone?"complete":i<profile.currentCycleDone+profile.currentCycleCorrupt?"corrupt":"empty"}`}>
              {i >= profile.currentCycleDone + profile.currentCycleCorrupt ? i+1 : ""}
            </div>
          ))}
        </div>
      </div>

      {/* Stats */}
      <div className="dash-grid">
        {[
          { num: profile.totalDone,    cls:"green",  color:"green",  label:"Total Completas" },
          { num: profile.totalCorrupt, cls:"red",    color:"red",    label:"Corrompidas" },
          { num: profile.cycles,       cls:"gold",   color:"gold",   label:"Ciclos" },
          { num: activeCount,          cls:"purple", color:"purple", label:"Em Andamento" },
          { num: allQuests.length,     cls:"orange", color:"orange", label:"Total Missões" },
        ].map((s,i) => (
          <div key={i} className={`dash-card ${s.cls}`}>
            <div className={`stat-big ${s.color}`}>{s.num}</div>
            <div className="stat-label-big">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="dash-grid-wide">
        <div className="dash-card gold">
          <div className="chart-title">📊 Missões Completadas — Últimos 7 dias</div>
          {barData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={barData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a1a3a" />
                <XAxis dataKey="date" tick={{ fontFamily:"'Cinzel',serif", fontSize:10, fill:"#604840" }} />
                <YAxis tick={{ fontFamily:"'Cinzel',serif", fontSize:10, fill:"#604840" }} />
                <Tooltip content={<CustomTooltip />} />
                <Bar dataKey="done" name="Completas" fill="#2aaa7a" radius={[3,3,0,0]} />
                <Bar dataKey="corrupt" name="Corrompidas" fill="#8b1a1a" radius={[3,3,0,0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : <div style={{ color:"var(--text-muted)", fontFamily:"'Cinzel',serif", fontSize:12, padding:"40px 0", textAlign:"center" }}>Complete missões para ver o gráfico...</div>}
        </div>
        <div className="dash-card purple">
          <div className="chart-title">🕸 Radar do Herói</div>
          <ResponsiveContainer width="100%" height={200}>
            <RadarChart data={radarData}>
              <PolarGrid stroke="#2a1a3a" />
              <PolarAngleAxis dataKey="subject" tick={{ fontFamily:"'Cinzel',serif", fontSize:9, fill:"#604840" }} />
              <Radar dataKey="A" stroke="#9b30ff" fill="#9b30ff" fillOpacity={0.3} />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* History */}
      <div className="history-panel">
        <div className="history-title">⟳ Crônica de Termina</div>
        {profile.history.length === 0
          ? <div style={{ color:"var(--text-muted)", fontStyle:"italic", fontSize:13 }}>A história ainda não foi escrita...</div>
          : profile.history.slice(0, 15).map((h, i) => (
            <div key={i} className="history-event">
              <div className={`h-dot ${h.type}`} />
              <div><div className="h-text">{h.text}</div><div className="h-date">{h.date}</div></div>
            </div>
          ))
        }
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MODULE 14 — QUESTS PAGE
// ══════════════════════════════════════════════════════════════
function QuestsPage({ profile, allQuests, dailyQuests, monthlyQuests, annualQuests, customQuests, startQuest, completeQuest, deleteQuest, setCreateOpen }) {
  return (
    <div className="quests-page">
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:28 }}>
        <div>
          <div style={{ fontFamily:"'Cinzel Decorative',serif", fontSize:22, color:"var(--moon-pale)" }}>Arquivo de Missões</div>
          <div style={{ fontFamily:"'Cinzel',serif", fontSize:10, letterSpacing:3, color:"var(--text-muted)", marginTop:4 }}>TERMINA · CICLO {profile.cycles}</div>
        </div>
        <button className="auth-btn" style={{ width:"auto", padding:"10px 24px" }} onClick={()=>setCreateOpen(true)}>+ Nova Quest</button>
      </div>

      {/* Cycle progress */}
      <div className="cycle-section" style={{ marginBottom:28 }}>
        <div className="cycle-header">
          <span className="cycle-title">⧖ Ciclo Atual ({profile.currentCycleDone}/{CYCLE_LIMIT})</span>
          <span className="cycle-count"><span className="c">{profile.currentCycleDone}</span> completas · <span className="r">{profile.currentCycleCorrupt}</span> corrompidas</span>
        </div>
        <div className="mission-dots">
          {Array.from({ length: CYCLE_LIMIT }, (_, i) => (
            <div key={i} className={`m-dot ${i<profile.currentCycleDone?"complete":i<profile.currentCycleDone+profile.currentCycleCorrupt?"corrupt":"empty"}`}>
              {i >= profile.currentCycleDone + profile.currentCycleCorrupt ? i+1 : ""}
            </div>
          ))}
        </div>
      </div>

      <div className="quest-sections">
        {(() => {
          const activeQuests = allQuests.filter(q => q.status === "doing");
          return [
            { label: "⚔ MISSÕES PERSONALIZADAS", list: customQuests,  note:`Ciclo de ${CYCLE_LIMIT}` },
            { label: "⧖ MISSÕES EM ANDAMENTO",   list: activeQuests,  note:"Em progresso agora" },
            { label: "☀ MISSÕES DIÁRIAS",         list: dailyQuests,   note:"Renovam a meia-noite" },
            { label: "🌕 MISSÕES MENSAIS",         list: monthlyQuests, note:"Renovam a cada mês" },
            { label: "⭐ MISSÕES ANUAIS",          list: annualQuests,  note:"Renovam a cada ano" },
          ];
        })().map(({ label, list, note }) => (
          <div key={label}>
            <div className="qs-header">
              <div className="qs-title">{label}</div>
              <span className="qs-badge">{note} · {list.length} missões</span>
            </div>
            {list.length === 0
              ? <div style={{ color:"var(--text-muted)", fontFamily:"'Cinzel',serif", fontSize:11, letterSpacing:2, padding:"16px 0" }}>Nenhuma missão registrada...</div>
              : <div className="quest-grid">
                  {list.map(q => <QuestCard key={q.id} q={q} onStart={startQuest} onComplete={completeQuest} onDelete={deleteQuest} />)}
                </div>
            }
            <div className="add-quest-section" onClick={()=>setCreateOpen(true)}>
              <span>+ Adicionar Missão</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MODULE 15 — PROFILE PAGE
// ══════════════════════════════════════════════════════════════
function ProfilePage({ user, profile, allQuests, lv }) {
  return (
    <div className="profile-page">
      <div className="profile-header-card">
        <div className="profile-avatar-big">{(user.displayName||user.email||"H")[0].toUpperCase()}</div>
        <div>
          <div className="profile-name">{user.displayName || "Herói Anônimo"}</div>
          <div className="profile-email">{user.email}</div>
          <div style={{ marginTop:10, display:"flex", alignItems:"center", gap:8 }}>
            <span style={{ fontSize:20 }}>{lv.icon}</span>
            <span style={{ fontFamily:"'Cinzel',serif", fontSize:13, color:lv.color, letterSpacing:2 }}>{lv.title}</span>
            <span style={{ fontFamily:"'Cinzel',serif", fontSize:9, color:"var(--text-muted)", letterSpacing:2 }}>· NÍV. {lv.index+1}</span>
          </div>
          <div className="level-bar-wrap" style={{ width:280, marginTop:8 }}>
            <div className="level-bar-fill" style={{ width:`${lv.progress}%`, background:`linear-gradient(90deg,${lv.color}80,${lv.color})` }} />
          </div>
          {lv.next && <div style={{ fontFamily:"'Cinzel',serif", fontSize:10, color:"var(--text-muted)", marginTop:4, letterSpacing:1 }}>
            {lv.next.min - profile.totalDone} missões para "{lv.next.title}"
          </div>}
        </div>
      </div>

      <div className="profile-stats-grid">
        {[
          { n:profile.totalDone,    c:"var(--mask-green)",  l:"Missões Completas" },
          { n:profile.totalCorrupt, c:"var(--blood-red)",   l:"Corrompidas" },
          { n:profile.cycles,       c:"var(--moon-gold)",   l:"Ciclos" },
          { n:allQuests.length,     c:"var(--corrupt-glow)",l:"Total Missões" },
        ].map((s,i) => (
          <div key={i} className="ps-card">
            <div className="ps-num" style={{ color:s.c }}>{s.n}</div>
            <div className="ps-lbl">{s.l}</div>
          </div>
        ))}
      </div>

      {/* All levels */}
      <div className="dash-card gold" style={{ marginBottom:20 }}>
        <div className="chart-title">🏆 Todos os Títulos</div>
        <div style={{ display:"flex", flexDirection:"column", gap:10, marginTop:8 }}>
          {LEVELS.map((l, i) => {
            const unlocked = profile.totalDone >= l.min;
            return (
              <div key={i} style={{ display:"flex", alignItems:"center", gap:12, opacity:unlocked?1:.35, padding:"10px 14px", background:unlocked?"#0d2a1a10":"#080310", border:`1px solid ${unlocked?l.color+"40":"#2a1a3a"}`, borderRadius:4, transition:"all .3s" }}>
                <span style={{ fontSize:20 }}>{l.icon}</span>
                <div style={{ flex:1 }}>
                  <div style={{ fontFamily:"'Cinzel',serif", fontSize:12, color:l.color, letterSpacing:2 }}>{l.title}</div>
                  <div style={{ fontFamily:"'Cinzel',serif", fontSize:9, color:"var(--text-muted)", letterSpacing:1, marginTop:2 }}>Requer {l.min} missões completas</div>
                </div>
                <span style={{ fontFamily:"'Cinzel',serif", fontSize:10, color:unlocked?l.color:"var(--text-muted)", letterSpacing:2 }}>
                  {unlocked?"DESBLOQUEADO":"BLOQUEADO"}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Progress chart */}
      <div className="dash-card purple">
        <div className="chart-title">📈 Histórico de Progresso</div>
        {(profile.chartData||[]).length > 1 ? (
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={(profile.chartData||[]).map(d=>({...d,date:d.date.slice(5)}))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#2a1a3a" />
              <XAxis dataKey="date" tick={{ fontFamily:"'Cinzel',serif", fontSize:10, fill:"#604840" }} />
              <YAxis tick={{ fontFamily:"'Cinzel',serif", fontSize:10, fill:"#604840" }} />
              <Tooltip content={<CustomTooltip />} />
              <Line type="monotone" dataKey="done" stroke="#2aaa7a" name="Completas" strokeWidth={2} dot={{ fill:"#2aaa7a", r:3 }} />
            </LineChart>
          </ResponsiveContainer>
        ) : <div style={{ color:"var(--text-muted)", fontFamily:"'Cinzel',serif", fontSize:12, padding:"40px 0", textAlign:"center" }}>Complete missões para ver o progresso...</div>}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MODULE 16 — ROOT APP
// ══════════════════════════════════════════════════════════════
export default function App() {
  const [user, setUser]               = useState(() => Auth.init());
  const [tab, setTab]                 = useState("quests");
  const [quests, setQuests]           = useState(() => loadQuests());
  const [profile, setProfile]         = useState(() => loadProfile());
  const [createOpen, setCreateOpen]   = useState(false);
  const [showCorrupt, setShowCorrupt] = useState(false);
  const [corruptMsg, setCorruptMsg]   = useState("");
  const [showReset, setShowReset]     = useState(false);
  const tickRef                       = useRef(null);

  // Persist
  useEffect(() => { saveQuests(quests); }, [quests]);
  useEffect(() => { saveProfile(profile); }, [profile]);

  // Timer tick — corrupção por tempo esgotado
  useEffect(() => {
    if (!user) return;
    tickRef.current = setInterval(() => {
      setQuests(prev => {
        let changed = false;
        const next = { ...prev };
        const corrupt = [];
        Object.values(next).forEach(q => {
          if (q.status === "doing" && q.timeRemaining > 0) {
            q.timeRemaining--; changed = true;
            if (q.timeRemaining <= 0) {
              q.status = "corrupt"; q.isCorrupted = true; q.corruptedAt = Date.now();
              corrupt.push(q.title); changed = true;
            }
          }
        });
        if (corrupt.length) {
          setCorruptMsg(corrupt.length > 1
            ? `${corrupt.length} missões foram tomadas pela escuridão...`
            : `"${corrupt[0]}" foi tomada pela Majora's Mask.`);
          setShowCorrupt(true);
          setTimeout(() => setShowCorrupt(false), 5500);
          setProfile(p => {
            const np = { ...p, totalCorrupt: p.totalCorrupt + corrupt.length, currentCycleCorrupt: p.currentCycleCorrupt + corrupt.length };
            np.history = [{ type:"corrupt", text:`Missão corrompida: "${corrupt[0]}"`, date: new Date().toLocaleString("pt-BR") }, ...np.history].slice(0, 60);
            return np;
          });
        }
        return changed ? { ...next } : prev;
      });
    }, 1000);
    return () => clearInterval(tickRef.current);
  }, [user]);

  // Reset automático diário/mensal/anual
  useEffect(() => {
    if (!user) return;
    setQuests(prev => {
      const next = { ...prev }; let changed = false;
      Object.values(next).forEach(q => {
        if (q.type==="daily"   && q.lastReset!==todayStr()  && (q.status==="done"||q.status==="corrupt")) { q.status="todo"; q.isCorrupted=false; q.timeRemaining=q.timeLimit; q.lastReset=todayStr();  changed=true; }
        if (q.type==="monthly" && q.lastReset!==monthStr()  && (q.status==="done"||q.status==="corrupt")) { q.status="todo"; q.isCorrupted=false; q.timeRemaining=q.timeLimit; q.lastReset=monthStr();  changed=true; }
        if (q.type==="annual"  && q.lastReset!==yearStr()   && (q.status==="done"||q.status==="corrupt")) { q.status="todo"; q.isCorrupted=false; q.timeRemaining=q.timeLimit; q.lastReset=yearStr();   changed=true; }
      });
      return changed ? { ...next } : prev;
    });
  }, [user]);

  // Quest operations
  function addQuest({ title, desc, type, timeLimit, timeRemaining }) {
    const id = profile.nextId;
    setProfile(p => {
      const np = { ...p, nextId: p.nextId + 1 };
      np.history = [{ type:"active", text:`Quest gravada: "${title}"`, date: new Date().toLocaleString("pt-BR") }, ...np.history].slice(0, 60);
      return np;
    });
    setQuests(prev => ({ ...prev, [id]: { id, title, desc, type, timeLimit, timeRemaining, status:"todo", isCorrupted:false, createdAt:Date.now(), lastReset:type==="daily"?todayStr():type==="monthly"?monthStr():type==="annual"?yearStr():null } }));
  }

  function startQuest(id) {
    setQuests(prev => ({ ...prev, [id]: { ...prev[id], status:"doing", startedAt:Date.now() } }));
    setProfile(p => ({ ...p, history: [{ type:"active", text:`Quest iniciada: "${quests[id]?.title}"`, date: new Date().toLocaleString("pt-BR") }, ...p.history].slice(0, 60) }));
  }

  function completeQuest(id) {
    const q = quests[id];
    setQuests(prev => ({ ...prev, [id]: { ...prev[id], status:"done", completedAt:Date.now() } }));
    setProfile(prev => {
      const np = { ...prev, totalDone: prev.totalDone + 1, currentCycleDone: prev.currentCycleDone + 1 };
      np.history = [{ type:"complete", text:`Quest completada: "${q?.title}"`, date: new Date().toLocaleString("pt-BR") }, ...np.history].slice(0, 60);
      const today = todayStr();
      const cd = [...(np.chartData || [])];
      const idx = cd.findIndex(d => d.date === today);
      if (idx >= 0) cd[idx] = { ...cd[idx], done: (cd[idx].done||0) + 1 };
      else cd.push({ date: today, done: 1, corrupt: 0 });
      np.chartData = cd.slice(-30);
      if (np.currentCycleDone >= CYCLE_LIMIT) {
        setTimeout(() => {
          setShowReset(true);
          setTimeout(() => {
            setShowReset(false);
            setProfile(p => ({ ...p, cycles: p.cycles + 1, currentCycleDone: 0, currentCycleCorrupt: 0 }));
            setQuests(prev => {
              const next = { ...prev };
              Object.values(next).forEach(q => { if (q.status==="done" && q.type==="custom") delete next[q.id]; });
              return next;
            });
          }, 3500);
        }, 300);
      }
      return np;
    });
  }

  function deleteQuest(id) {
    setQuests(prev => { const n = { ...prev }; delete n[id]; return n; });
  }

  // Derived state
  const allQuests     = Object.values(quests);
  const customQuests  = allQuests.filter(q => q.type === "custom");
  const dailyQuests   = allQuests.filter(q => q.type === "daily");
  const monthlyQuests = allQuests.filter(q => q.type === "monthly");
  const annualQuests  = allQuests.filter(q => q.type === "annual");
  const moonAngry     = allQuests.some(q => q.status === "doing" && q.timeRemaining < 300);
  const activeCount   = allQuests.filter(q => q.status === "doing").length;
  const moonLabel     = moonAngry ? "Descendo!" : activeCount > 0 ? `${activeCount} Ativa${activeCount>1?"s":""}` : "Observando";
  const lv            = getLevel(profile.totalDone);

  // ── Auth guard ──
  if (!user) return (
    <>
      <style>{CSS}</style>
      <StarField />
      <AudioPlayer />
      <AuthScreen onAuth={u => setUser(u)} />
    </>
  );

  return (
    <>
      <style>{CSS}</style>
      <StarField />
      <Moon angry={moonAngry} label={moonLabel} cycleProgress={profile.currentCycleDone / CYCLE_LIMIT} />
      <AudioPlayer />

      {/* NAVBAR */}
      <nav className="navbar">
        <div className="nav-logo">
          <span className="nav-logo-icon">🌕</span>
          Quest Log
        </div>
        <div className="nav-tabs">
          {[["dashboard","🏠 Dashboard"],["quests","⚔ Missões"],["profile","👤 Perfil"]].map(([k,l]) => (
            <button key={k} className={`nav-tab${tab===k?" active":""}`} onClick={()=>setTab(k)}>{l}</button>
          ))}
        </div>
        <div className="nav-user">
          <div className="nav-avatar" title={user.displayName}>{(user.displayName||user.email||"H")[0].toUpperCase()}</div>
          <button className="nav-signout" onClick={()=>{Auth.signOut();setUser(null);}}>Sair</button>
        </div>
      </nav>

      <div className="app">
        {tab === "dashboard" && (
          <Dashboard
            user={user} profile={profile} allQuests={allQuests}
            dailyQuests={dailyQuests} monthlyQuests={monthlyQuests}
            lv={lv} setCreateOpen={setCreateOpen}
          />
        )}
        {tab === "quests" && (
          <QuestsPage
            profile={profile} allQuests={allQuests}
            dailyQuests={dailyQuests} monthlyQuests={monthlyQuests}
            annualQuests={annualQuests} customQuests={customQuests}
            startQuest={startQuest} completeQuest={completeQuest}
            deleteQuest={deleteQuest} setCreateOpen={setCreateOpen}
          />
        )}
        {tab === "profile" && (
          <ProfilePage user={user} profile={profile} allQuests={allQuests} lv={lv} />
        )}
      </div>

      {/* CREATE MODAL */}
      <CreateModal open={createOpen} onClose={()=>setCreateOpen(false)} onCreate={addQuest} />

      {/* CORRUPTION OVERLAY */}
      <div className={`corruption-overlay${showCorrupt?" active":""}`}>
        <div className="corruption-msg">{corruptMsg}</div>
      </div>

      {/* RESET OVERLAY */}
      <div className={`reset-overlay${showReset?" active":""}`}>
        <div className="reset-msg">⧖ CICLO COMPLETO ⧖<br />Majora está satisfeita.</div>
      </div>
    </>
  );
}
