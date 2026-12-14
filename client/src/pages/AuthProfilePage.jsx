import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Compass,
  Eye,
  EyeOff,
  Crown,
  Users,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Sparkles
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch } from '../api/client.js';

const DIETARY_OPTIONS = [
  { id: 'vegetarian', label: 'Vegetarian' },
  { id: 'vegan', label: 'Vegan' },
  { id: 'halal', label: 'Halal' },
  { id: 'gluten-free', label: 'Gluten-Free' },
  { id: 'nut-free', label: 'Nut-Free' },
  { id: 'kosher', label: 'Kosher' }
];

const ROLE_OPTIONS = [
  {
    id: 'viewer',
    label: 'Viewer',
    desc: 'View live canvas, chat, and vote in polls.'
  },
  {
    id: 'planner',
    label: 'Planner',
    desc: 'Pin, move, and propose itinerary cards & query AI.'
  },
  {
    id: 'leader',
    label: 'Leader',
    desc: 'Create rooms, initiate votes, and lock itinerary slots.'
  },
  {
    id: 'admin',
    label: 'Admin',
    desc: 'Manage destination venue datasets & schema validation.'
  }
];

const DEMO_ACCOUNTS = [
  {
    label: 'Leader (Ananya)',
    email: 'ananya.sharma@example.com',
    password: 'Password123!',
    displayName: 'Ananya Sharma',
    role: 'leader',
    dietaryTags: ['vegetarian', 'vegan'],
    budgetCeiling: 150,
    inviteCode: 'AB-7Q2K'
  },
  {
    label: 'Planner (Rohit)',
    email: 'rohit.verma@example.com',
    password: 'Password123!',
    displayName: 'Rohit Verma',
    role: 'planner',
    dietaryTags: ['vegetarian'],
    budgetCeiling: 150,
    inviteCode: 'AB-7Q2K'
  },
  {
    label: 'Viewer (Tanvi)',
    email: 'viewer.guest@example.com',
    password: 'Password123!',
    displayName: 'Tanvi Rao',
    role: 'viewer',
    dietaryTags: ['vegetarian'],
    budgetCeiling: 120,
    inviteCode: 'AB-7Q2K'
  },
  {
    label: 'Admin Studio',
    email: 'admin@airbnb-warroom.local',
    password: 'AdminPass123!',
    displayName: 'Platform Admin',
    role: 'admin',
    dietaryTags: [],
    budgetCeiling: 300,
    inviteCode: ''
  }
];

export default function AuthProfilePage() {
  const navigate = useNavigate();
  const { login, register } = useAuth();

  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [displayName, setDisplayName] = useState('Ananya Sharma');
  const [email, setEmail] = useState('ananya.sharma@example.com');
  const [password, setPassword] = useState('Password123!');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState('leader');
  const [dietaryTags, setDietaryTags] = useState(['vegetarian', 'vegan']);
  const [budgetCeiling, setBudgetCeiling] = useState(150);
  const [inviteCode, setInviteCode] = useState('AB-7Q2K');
  const [selectedDemoEmail, setSelectedDemoEmail] = useState('ananya.sharma@example.com');

  const [inviteStatus, setInviteStatus] = useState({ state: 'idle', info: null });
  const [systemOnline, setSystemOnline] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    apiFetch('/health')
      .then(() => setSystemOnline(true))
      .catch(() => setSystemOnline(false));
  }, []);

  useEffect(() => {
    const trimmed = inviteCode.trim().toUpperCase();
    if (!trimmed) {
      setInviteStatus({ state: 'idle', info: null });
      return;
    }
    const timer = setTimeout(() => {
      apiFetch(`/auth/validate-invite/${encodeURIComponent(trimmed)}`)
        .then((res) => setInviteStatus({ state: 'valid', info: res }))
        .catch(() => setInviteStatus({ state: 'invalid', info: null }));
    }, 250);
    return () => clearTimeout(timer);
  }, [inviteCode]);

  const toggleDietary = (tagId) => {
    setDietaryTags((prev) =>
      prev.includes(tagId) ? prev.filter((t) => t !== tagId) : [...prev, tagId]
    );
  };

  const applyDemoPreset = (preset) => {
    setSelectedDemoEmail(preset.email);
    setMode('signin');
    setDisplayName(preset.displayName);
    setEmail(preset.email);
    setPassword(preset.password);
    setRole(preset.role);
    setDietaryTags(preset.dietaryTags);
    setBudgetCeiling(preset.budgetCeiling);
    setInviteCode(preset.inviteCode);
    setErrorMsg('');
  };

  const getBudgetTierLabel = (val) => {
    if (val <= 75) return 'Backpacker';
    if (val <= 180) return 'Mid-Range';
    if (val <= 320) return 'Boutique';
    return 'Luxury';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');

    try {
      const payload = {
        email,
        password,
        displayName,
        role,
        dietaryTags,
        budgetCeiling,
        inviteCode: inviteCode.trim()
      };

      let res;
      try {
        res = mode === 'signin' ? await login(payload) : await register(payload);
      } catch (authErr) {
        // Retry without inviteCode if backend rejects invite attach during login
        if (payload.inviteCode) {
          const { inviteCode: _ignored, ...fallbackPayload } = payload;
          res = mode === 'signin' ? await login(fallbackPayload) : await register(fallbackPayload);
        } else {
          throw authErr;
        }
      }

      if (res.user?.role === 'admin' && !inviteCode.trim()) {
        navigate('/admin/venues');
      } else if (res.joinedTrip?.tripId) {
        navigate(`/trips/${res.joinedTrip.tripId}`);
      } else {
        navigate('/dashboard');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeRoleObj = ROLE_OPTIONS.find((r) => r.id === role) || ROLE_OPTIONS[2];

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col">
      {/* Top Status Bar */}
      <header className="border-b border-[#263147] bg-[#0B1120]/90 backdrop-blur px-6 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-[#FF5A36]/15 border border-[#FF5A36]/40 flex items-center justify-center text-[#FF5A36]">
            <Compass className="w-5 h-5" />
          </div>
          <span className="font-bold text-lg tracking-tight text-white">airbnb</span>
          <span className="text-slate-600">|</span>
          <span className="font-semibold text-slate-200">AI Trip War Room</span>
          <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono bg-[#22D3EE]/10 text-[#22D3EE] border border-[#22D3EE]/30">
            v1.0 // MULTIPLAYER
          </span>
        </div>

        <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-[#161E2E] border border-[#263147] text-xs font-mono">
          <span
            className={`h-2 w-2 rounded-full ${
              systemOnline ? 'bg-[#10B981] animate-pulse' : 'bg-[#EF4444]'
            }`}
          />
          <span className={systemOnline ? 'text-[#10B981]' : 'text-[#EF4444]'}>
            {systemOnline ? 'System: Online' : 'System: Offline'}
          </span>
        </div>
      </header>

      {/* Main Centered Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl rounded-2xl bg-[#161E2E] border border-[#263147] shadow-2xl p-6 sm:p-10">
          <div className="text-center mb-6">
            <p className="text-xs font-mono tracking-widest uppercase text-[#22D3EE] mb-2">
              01 // INITIAL AUTH &amp; PROFILE SETUP
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">
              Welcome to AI Trip War Room
            </h1>
            <p className="text-sm text-slate-400 mt-1.5">
              Sign in, select your role, and set your group constraints to begin live itinerary planning
            </p>
          </div>

          {/* Quick Demo Persona Bar for Rapid Multi-Window Testing */}
          <div className="mb-8 p-3 rounded-xl bg-[#0B1120]/80 border border-[#263147] flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#22D3EE]" />
              Seeded RBAC Quick-Fill:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {DEMO_ACCOUNTS.map((demo) => {
                const isSelected = selectedDemoEmail === demo.email;
                return (
                  <button
                    key={demo.email}
                    type="button"
                    onClick={() => applyDemoPreset(demo)}
                    aria-pressed={isSelected}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE] shadow-sm shadow-[#22D3EE]/20'
                        : 'bg-[#1E293B] hover:bg-[#263147] text-slate-200 border-[#263147]'
                    }`}
                  >
                    {demo.label}
                  </button>
                );
              })}
            </div>
          </div>

          {errorMsg && (
            <div className="mb-6 p-3.5 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#EF4444] text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-10">
            {/* LEFT COLUMN: Sign In / Create Account & 4-Tier RBAC */}
            <div>
              <div className="grid grid-cols-2 border-b border-[#263147] mb-6">
                <button
                  type="button"
                  onClick={() => setMode('signin')}
                  className={`pb-3 text-sm font-semibold border-b-2 transition ${
                    mode === 'signin'
                      ? 'border-[#FF5A36] text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setMode('signup')}
                  className={`pb-3 text-sm font-semibold border-b-2 transition ${
                    mode === 'signup'
                      ? 'border-[#FF5A36] text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ananya Sharma"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#1E293B] border border-[#263147] text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#FF5A36]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => { setSelectedDemoEmail(''); setEmail(e.target.value); }}
                    placeholder="ananya.sharma@example.com"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#1E293B] border border-[#263147] text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#FF5A36]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 pr-10 rounded-lg bg-[#1E293B] border border-[#263147] text-sm text-white focus:outline-none focus:border-[#FF5A36]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* 4-Tier RBAC Selector */}
                <div className="pt-2">
                  <label className="block text-xs font-mono uppercase tracking-wider text-slate-400 mb-2">
                    Select Your Role (4-Tier RBAC)
                  </label>
                  <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#0B1120] border border-[#263147]">
                    {ROLE_OPTIONS.map((r) => {
                      const active = role === r.id;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => { setRole(r.id); if (mode === 'signin') { const m = DEMO_ACCOUNTS.find((d) => d.role === r.id); if (m) applyDemoPreset(m); } }}
                          className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                            active
                              ? 'bg-[#FF5A36] text-white shadow'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {r.id === 'leader' && <Crown className="w-3.5 h-3.5" />}
                          {r.id === 'admin' && <ShieldCheck className="w-3.5 h-3.5" />}
                          {r.id === 'planner' && <Users className="w-3.5 h-3.5" />}
                          <span>{r.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-slate-400 mt-2">{activeRoleObj.desc}</p>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Traveler Constraints & Setup */}
            <div className="lg:border-l lg:border-[#263147] lg:pl-10 flex flex-col justify-between">
              <div className="space-y-6">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Traveler Constraints &amp; Setup
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Enforced as hard rules by the AI Concierge across your group
                  </p>
                </div>

                {/* Multi-select Dietary Restriction Pills */}
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-2.5">
                    Dietary Restrictions
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {DIETARY_OPTIONS.map((opt) => {
                      const selected = dietaryTags.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => toggleDietary(opt.id)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition flex items-center gap-1.5 ${
                            selected
                              ? 'bg-[#22D3EE] text-[#0B1120] border-[#22D3EE] font-semibold'
                              : 'bg-[#1E293B] text-slate-300 border-[#263147] hover:border-slate-500'
                          }`}
                        >
                          {selected && <span>✓</span>}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Daily Budget Ceiling Slider */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-slate-300">
                      Daily Budget Ceiling
                    </label>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={500}
                    step={5}
                    value={budgetCeiling}
                    onChange={(e) => setBudgetCeiling(Number(e.target.value))}
                    className="w-full warroom-slider"
                  />
                  <div className="flex justify-between text-[11px] font-mono text-slate-500 mt-1">
                    <span>$30 Min</span>
                    <span>$500 Max</span>
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2">
                    <span className="text-2xl font-bold font-mono text-white">
                      ${budgetCeiling}
                    </span>
                    <span className="text-xs text-slate-400">/ day per traveler</span>
                    <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/30">
                      {getBudgetTierLabel(budgetCeiling)}
                    </span>
                  </div>
                </div>

                {/* Optional Invite Code Input */}
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Have an Invite Code? (Optional)
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                      placeholder="AB-7Q2K"
                      className="w-full px-3.5 py-2.5 pr-44 rounded-lg bg-[#1E293B] border border-[#263147] font-mono text-sm text-white uppercase tracking-wider focus:outline-none focus:border-[#22D3EE]"
                    />
                    {inviteStatus.state === 'valid' && (
                      <span className="absolute right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30">
                        <CheckCircle2 className="w-3 h-3" />
                        Valid: {inviteStatus.info?.destination?.split(',')[0]}
                      </span>
                    )}
                    {inviteStatus.state === 'invalid' && (
                      <span className="absolute right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/30">
                        Invalid Code
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-6">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 px-5 rounded-xl bg-[#FF5A36] hover:bg-[#E04826] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#FF5A36]/25 transition cursor-pointer"
                >
                  <span>
                    {submitting ? 'Authenticating...' : 'Save Profile & Continue'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <p className="text-center text-[11px] text-slate-500 mt-2">
                  Enters you into the real-time board synchronization engine.
                </p>
              </div>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
