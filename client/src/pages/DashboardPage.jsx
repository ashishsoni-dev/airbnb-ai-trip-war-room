import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest } from '../api/client.js';

export default function DashboardPage() {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();

  const [trips, setTrips] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [precisionAt5, setPrecisionAt5] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [inviteCode, setInviteCode] = useState('');
  const [copiedCode, setCopiedCode] = useState('');
  const [boostedKey, setBoostedKey] = useState('');
  const [joinError, setJoinError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [loadingData, setLoadingData] = useState(true);

  // Interactive visual filters
  const [roomStatusFilter, setRoomStatusFilter] = useState('ALL');
  const [roomQuery, setRoomQuery] = useState('');
  const [priceTier, setPriceTier] = useState('ALL');

  const [newTrip, setNewTrip] = useState({
    destination: 'Lisbon, Portugal',
    startDate: '2026-11-10',
    endDate: '2026-11-14',
    totalBudget: 1200,
    maxParticipants: 8
  });

  const loadDashboard = async () => {
    setLoadingData(true);
    try {
      const [tripsRes, recRes] = await Promise.allSettled([
        apiRequest('/trips', { token }),
        apiRequest('/recommendations', { token })
      ]);

      const tripsData = tripsRes.status === 'fulfilled' ? tripsRes.value : {};
      const recData = recRes.status === 'fulfilled' ? recRes.value : {};

      const tripList = Array.isArray(tripsData)
        ? tripsData
        : tripsData.trips || tripsData.data || [];
      setTrips(tripList);

      const recList = Array.isArray(recData)
        ? recData
        : recData.recommendations || recData.data || [];
      setRecommendations(recList);
      setPrecisionAt5(
        recData.evaluation?.precisionAtK ??
          recData.precisionAtK ??
          recData.precisionAt5 ??
          null
      );

      if (tripList.length > 0) {
        const primaryId = tripList[0]._id || tripList[0].tripId || tripList[0].id;
        try {
          const analyticsData = await apiRequest(`/trips/${primaryId}/analytics`, { token });
          setAnalytics(analyticsData.analytics || analyticsData);
        } catch {
          setAnalytics(null);
        }
      }
    } catch (err) {
      console.error('Dashboard load error:', err);
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (user || token || localStorage.getItem('warroom_access_token')) {
      loadDashboard();
    } else {
      setLoadingData(false);
    }
  }, [user, token]);

  const handleCopyCode = async (code) => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 1800);
    } catch {
      setCopiedCode('');
    }
  };

  const handleJoinByCode = async (e) => {
    e.preventDefault();
    setJoinError('');
    if (!inviteCode.trim()) return;
    try {
      const res = await apiRequest('/trips/join', {
        method: 'POST',
        token,
        body: { inviteCode: inviteCode.trim().toUpperCase() }
      });
      const targetId = res.tripId || res.trip?._id || res._id;
      if (targetId) {
        navigate(`/trips/${targetId}`);
      } else {
        await loadDashboard();
      }
    } catch (err) {
      setJoinError(err.message || 'Invalid invite code');
    }
  };

  const handleCreateTrip = async (e) => {
    e.preventDefault();
    setJoinError('');
    try {
      const res = await apiRequest('/trips', {
        method: 'POST',
        token,
        body: {
          ...newTrip,
          totalBudget: Number(newTrip.totalBudget) || 1200,
          maxParticipants: Number(newTrip.maxParticipants) || 8
        }
      });
      setShowCreate(false);
      const createdId = res.tripId || res.trip?._id || res._id;
      if (createdId) {
        navigate(`/trips/${createdId}`);
      } else {
        await loadDashboard();
      }
    } catch (err) {
      setJoinError(err.message || 'Failed to create trip room');
    }
  };

  const handleLikeRecommendation = async (rec, key) => {
    try {
      setBoostedKey(key);
      setTimeout(() => setBoostedKey(''), 1400);
      const res = await apiRequest('/recommendations/interactions', {
        method: 'POST',
        token,
        body: {
          destination: rec.destination,
          category: rec.category,
          venueCode: rec.venueCode || rec.venueId,
          liked: true
        }
      });
      if (res.recommendations) {
        setRecommendations(res.recommendations);
      } else {
        await loadDashboard();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSignOut = () => {
    logout();
    navigate('/auth');
  };

  const dietaryTags =
    user?.preferences?.dietaryTags ||
    user?.dietaryTags ||
    ['vegetarian', 'vegan'];
  const budgetCeiling =
    user?.preferences?.budgetCeiling ??
    user?.budgetCeiling ??
    150;

  const totalPortfolioBudget = trips.reduce(
    (sum, t) => sum + Number(t.totalBudget || 0),
    0
  );
  const activeRoomsCount = trips.filter(
    (t) => String(t.status || '').toUpperCase() === 'LIVE'
  ).length;
  const topMatchPct = recommendations.reduce((best, rec) => {
    const val =
      rec.matchPct ??
      (typeof rec.score === 'number' ? Math.round(rec.score * 100) : 0);
    return Math.max(best, Number(val) || 0);
  }, 0);

  const filteredTrips = useMemo(() => {
    return trips.filter((t) => {
      const status = String(t.status || 'LIVE').toUpperCase();
      const matchesStatus = roomStatusFilter === 'ALL' || status === roomStatusFilter;
      const q = roomQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        String(t.title || '').toLowerCase().includes(q) ||
        String(t.destination || '').toLowerCase().includes(q) ||
        String(t.inviteCode || '').toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [trips, roomStatusFilter, roomQuery]);

  const filteredRecommendations = useMemo(() => {
    return recommendations.filter((rec) => {
      const price = Number(rec.pricePerPerson ?? rec.price ?? 25);
      if (priceTier === 'UNDER_25') return price < 25;
      if (priceTier === '25_35') return price >= 25 && price <= 35;
      if (priceTier === 'OVER_35') return price > 35;
      return true;
    });
  }, [recommendations, priceTier]);

  return (
    <div
      className="min-h-screen bg-[#0B1120] text-slate-100"
      style={{ fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
    >
      {/* Top Action Bar */}
      <header className="border-b border-[#263147] bg-[#111827]/95 backdrop-blur-md px-6 py-4 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FF5A36] to-[#E14322] flex items-center justify-center font-bold text-white text-base shadow-lg shadow-[#FF5A36]/25 ring-1 ring-white/15">
              A
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-bold tracking-tight text-white">
                  AI Trip War Room
                </h1>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#10B981] bg-[#10B981]/10 border border-[#10B981]/30 px-2.5 py-0.5 rounded-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                  Live Sync Ready
                </span>
              </div>
              <p className="text-xs text-slate-400 font-mono">
                /dashboard • Multiplayer Logistics Hub
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <form
              onSubmit={handleJoinByCode}
              className="flex items-center bg-[#161E2E] border border-[#263147] rounded-lg p-0.5 focus-within:border-[#22D3EE] transition"
            >
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="Invite Code (AB-7Q2K)"
                className="w-28 sm:w-36 bg-transparent px-2.5 py-1.5 text-xs sm:text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="submit"
                className="bg-[#1E293B] hover:bg-[#263147] border border-[#334155]/80 px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold text-slate-100 transition cursor-pointer whitespace-nowrap"
              >
                Join Room
              </button>
            </form>

            <button
              onClick={() => setShowCreate(true)}
              className="bg-gradient-to-r from-[#FF5A36] to-[#EB4A27] hover:brightness-110 active:scale-[0.99] text-white px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold shadow-md shadow-[#FF5A36]/25 transition cursor-pointer whitespace-nowrap"
            >
              + Create Trip Room
            </button>

            {user?.role === 'admin' && (
              <button
                onClick={() => navigate('/admin/venues')}
                className="bg-[#1E293B] hover:bg-[#263147] border border-[#22D3EE]/50 text-[#22D3EE] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap"
              >
                Admin Studio
              </button>
            )}

            <button
              type="button"
              onClick={handleSignOut}
              title="Sign out of your account"
              className="group inline-flex items-center gap-2 bg-[#161E2E] hover:bg-[#EF4444]/12 border border-[#2B3750] hover:border-[#EF4444]/50 text-slate-300 hover:text-red-200 px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap"
            >
              <span className="w-5 h-5 rounded-full bg-[#1E293B] group-hover:bg-[#EF4444]/20 border border-[#334155] group-hover:border-[#EF4444]/40 flex items-center justify-center text-[10px] font-mono font-bold text-[#22D3EE] group-hover:text-red-300 transition">
                {String(user?.displayName || 'A').slice(0, 1).toUpperCase()}
              </span>
              <span>Sign Out</span>
              <span className="hidden xl:inline text-slate-400 group-hover:text-red-300 font-mono">
                ({user?.displayName || 'Traveler'})
              </span>
              <span
                aria-hidden="true"
                className="text-slate-400 group-hover:text-red-300 group-hover:translate-x-0.5 transition-transform font-mono"
              >
                →
              </span>
            </button>
          </div>
        </div>

        {joinError && (
          <div className="max-w-7xl mx-auto mt-2.5 text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg px-3 py-2">
            {joinError}
          </div>
        )}
      </header>

      <main className="max-w-7xl mx-auto px-6 py-7 space-y-7">
        {/* Executive Summary Strip */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          <div className="bg-[#161E2E] border border-[#263147] rounded-xl px-4 py-3.5 hover:border-[#334155] transition">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block">
              Synced War Rooms
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-bold font-mono text-white">
                {trips.length}
              </span>
              <span className="text-xs font-mono text-[#10B981]">
                {activeRoomsCount} live
              </span>
            </div>
          </div>

          <div className="bg-[#161E2E] border border-[#263147] rounded-xl px-4 py-3.5 hover:border-[#334155] transition">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block">
              Combined Room Budgets
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-bold font-mono text-white">
                ${totalPortfolioBudget.toLocaleString()}
              </span>
              <span className="text-xs font-mono text-slate-400">USD</span>
            </div>
          </div>

          <div className="bg-[#161E2E] border border-[#263147] rounded-xl px-4 py-3.5 hover:border-[#334155] transition">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block">
              Top Group Match
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-bold font-mono text-[#22D3EE]">
                {topMatchPct > 0 ? `${topMatchPct}%` : '--'}
              </span>
              <span className="text-xs font-mono text-slate-400">
                {recommendations.length} venues
              </span>
            </div>
          </div>

          <div className="bg-[#161E2E] border border-[#263147] rounded-xl px-4 py-3.5 hover:border-[#334155] transition">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block">
              Daily Cap / Traveler
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-bold font-mono text-[#FF5A36]">
                ${budgetCeiling}
              </span>
              <span className="text-xs font-mono text-slate-400">/day</span>
            </div>
          </div>
        </section>

        {/* Main 12-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 8 Cols: Active Rooms & Hybrid Recommendations */}
          <div className="lg:col-span-8 space-y-8">
            <section>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-white">
                    Active &amp; Past Trip Rooms
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Real-time multiplayer itinerary canvases &amp; shared group budgets
                  </p>
                </div>
                <span className="text-xs font-mono text-[#22D3EE] bg-[#22D3EE]/10 border border-[#22D3EE]/30 px-3 py-1 rounded-full">
                  {filteredTrips.length} of {trips.length} Shown
                </span>
              </div>

              {/* Status Pills + Search */}
              {!loadingData && trips.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4 bg-[#111827] border border-[#263147] rounded-xl p-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {['ALL', 'LIVE', 'FINALIZED', 'COMPLETED'].map((st) => {
                      const active = roomStatusFilter === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setRoomStatusFilter(st)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono uppercase transition cursor-pointer ${
                            active
                              ? 'bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/40 font-semibold'
                              : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-[#161E2E]'
                          }`}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="text"
                    value={roomQuery}
                    onChange={(e) => setRoomQuery(e.target.value)}
                    placeholder="Filter destination or code..."
                    className="w-full sm:w-52 bg-[#161E2E] border border-[#263147] rounded-lg px-3 py-1 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#22D3EE]"
                  />
                </div>
              )}

              {loadingData ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[1, 2].map((n) => (
                    <div
                      key={n}
                      className="h-48 bg-[#161E2E] border border-[#263147] rounded-xl p-5 animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredTrips.length === 0 ? (
                <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-7 text-center">
                  <p className="text-sm text-slate-200 font-semibold">
                    {trips.length === 0
                      ? 'No trip rooms joined yet for this account.'
                      : 'No trip rooms match the current filter.'}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    {trips.length === 0
                      ? 'Enter invite code AB-7Q2K above or create a new Trip Room to start collaborating.'
                      : 'Reset the status filter or search query to view all synced rooms.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredTrips.map((t, idx) => {
                    const tid = t._id || t.tripId || t.id || idx;
                    const participantCount = Array.isArray(t.participants)
                      ? t.participants.length
                      : Array.isArray(t.participantIds)
                      ? t.participantIds.length
                      : t.participantCount || 1;
                    const statusLabel = String(t.status || 'LIVE').toUpperCase();
                    const isLive = statusLabel === 'LIVE';
                    const statusClasses = isLive
                      ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/35'
                      : statusLabel === 'FINALIZED'
                      ? 'bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/35'
                      : 'bg-slate-700/40 text-slate-300 border-slate-600/50';

                    return (
                      <div
                        key={tid}
                        className={`bg-[#161E2E] border rounded-xl p-5 flex flex-col justify-between transition group ${
                          isLive
                            ? 'border-[#10B981]/45 shadow-lg shadow-[#10B981]/5 hover:border-[#FF5A36]'
                            : 'border-[#263147] hover:border-[#FF5A36]/75 hover:shadow-lg hover:shadow-black/25'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-3">
                            <span
                              className={`inline-flex items-center gap-1.5 text-[11px] font-mono uppercase px-2.5 py-0.5 rounded-full border ${statusClasses}`}
                            >
                              {isLive && (
                                <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                              )}
                              {statusLabel}
                            </span>

                            {t.inviteCode && (
                              <button
                                type="button"
                                onClick={() => handleCopyCode(t.inviteCode)}
                                title="Click to copy invite code"
                                className="text-xs font-mono text-slate-300 hover:text-white bg-[#1E293B] hover:bg-[#263147] px-2.5 py-0.5 rounded-md border border-[#263147] transition cursor-pointer"
                              >
                                Code:{' '}
                                <strong className="text-[#22D3EE]">
                                  {copiedCode === t.inviteCode ? 'COPIED ✓' : t.inviteCode}
                                </strong>
                              </button>
                            )}
                          </div>

                          <h3 className="text-lg font-bold text-white tracking-tight group-hover:text-[#FF9E88] transition">
                            {t.title || t.destination}
                          </h3>
                          <p className="text-xs font-medium text-[#22D3EE] mt-0.5">
                            {t.destination}
                          </p>

                          <div className="mt-4 pt-3 border-t border-[#263147]/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 font-mono tabular-nums">
                            <span className="text-slate-400">
                              {t.startDate} → {t.endDate}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-white font-semibold bg-[#1E293B] px-2 py-0.5 rounded border border-[#263147]">
                                ${Number(t.totalBudget || 0).toLocaleString()}
                              </span>
                              <span className="text-slate-400">
                                {participantCount} travelers
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          onClick={() => navigate(`/trips/${tid}`)}
                          className="mt-5 w-full bg-[#FF5A36] hover:bg-[#e84c2a] text-white font-semibold py-2.5 rounded-lg text-sm shadow-sm shadow-[#FF5A36]/20 transition cursor-pointer"
                        >
                          Enter War Room →
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Recommended for Your Group Rail */}
            <section>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-white">
                    Recommended for Your Group
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Hybrid content-based (55%) + group-affinity collaborative filter (45%)
                  </p>
                </div>
                {precisionAt5 !== null && (
                  <span className="text-xs font-mono text-[#10B981] bg-[#10B981]/10 border border-[#10B981]/30 px-3 py-1 rounded-full">
                    Precision@5:{' '}
                    {Number(precisionAt5) <= 1
                      ? `${(Number(precisionAt5) * 100).toFixed(0)}%`
                      : `${Number(precisionAt5).toFixed(0)}%`}
                  </span>
                )}
              </div>

              {/* Price Tier Pills */}
              {recommendations.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 mb-4">
                  {[
                    { id: 'ALL', label: 'All Prices' },
                    { id: 'UNDER_25', label: 'Under $25/pp' },
                    { id: '25_35', label: '$25–$35/pp' },
                    { id: 'OVER_35', label: '$35+/pp' }
                  ].map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setPriceTier(tier.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono transition cursor-pointer ${
                        priceTier === tier.id
                          ? 'bg-[#FF5A36]/15 text-[#FF9E88] border border-[#FF5A36]/40 font-semibold'
                          : 'bg-[#111827] text-slate-400 hover:text-slate-200 border border-[#263147]'
                      }`}
                    >
                      {tier.label}
                    </button>
                  ))}
                </div>
              )}

              {filteredRecommendations.length === 0 ? (
                <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-5 text-xs text-slate-400">
                  No recommendations match this price tier.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {filteredRecommendations.map((rec, i) => {
                    const key = rec.venueCode || rec.venueId || rec._id || `${i}`;
                    const matchScore = Math.min(
                      100,
                      Math.max(
                        0,
                        rec.matchPct ??
                          (typeof rec.score === 'number' ? Math.round(rec.score * 100) : 85)
                      )
                    );
                    const priceVal = rec.pricePerPerson ?? rec.price ?? 25;
                    const isBoosted = boostedKey === key;

                    return (
                      <div
                        key={key}
                        className="bg-[#161E2E] border border-[#263147] rounded-xl p-4 flex flex-col justify-between hover:border-[#22D3EE]/60 transition"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-xs font-mono font-semibold text-[#22D3EE] bg-[#22D3EE]/10 border border-[#22D3EE]/25 px-2.5 py-0.5 rounded-full">
                              {matchScore}% Match
                            </span>
                            <span className="text-xs font-mono font-bold text-slate-100 tabular-nums">
                              ${priceVal}/pp
                            </span>
                          </div>

                          <div className="w-full h-1.5 rounded-full bg-[#0B1120] overflow-hidden mb-3">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#22D3EE] to-[#10B981]"
                              style={{ width: `${matchScore}%` }}
                            />
                          </div>

                          <h4 className="font-semibold text-white text-sm leading-snug">
                            {rec.name || rec.title}
                          </h4>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {rec.destination}
                            {rec.category ? ` • ${rec.category}` : ''}
                          </p>
                          {rec.explanation && (
                            <p className="text-xs text-slate-300 mt-2.5 leading-relaxed">
                              {rec.explanation}
                            </p>
                          )}
                        </div>

                        <button
                          onClick={() => handleLikeRecommendation(rec, key)}
                          className={`mt-4 w-full border text-xs font-semibold py-2 rounded-lg transition cursor-pointer ${
                            isBoosted
                              ? 'bg-[#10B981]/20 border-[#10B981]/50 text-[#10B981]'
                              : 'bg-[#1E293B] hover:bg-[#263147] border-[#263147] text-[#22D3EE]'
                          }`}
                        >
                          {isBoosted ? 'Affinity Boosted ✓' : '+ Boost Affinity Signal'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right 4 Cols: Personal Profile & Past Session Analytics */}
          <aside className="lg:col-span-4 space-y-6">
            <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-5 shadow-md shadow-black/15">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h3 className="font-bold text-white">Personal Travel Profile</h3>
                <span className="text-[11px] uppercase font-mono px-2.5 py-0.5 rounded-full bg-[#FF5A36]/15 text-[#FF5A36] border border-[#FF5A36]/35">
                  {user?.role || 'leader'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mb-4">
                {user?.displayName || 'Ananya Sharma'} •{' '}
                {user?.email || 'ananya.sharma@example.com'}
              </p>

              <div className="space-y-3.5 text-sm">
                <div>
                  <span className="text-xs text-slate-400 block mb-1.5">
                    Dietary Constraints
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(Array.isArray(dietaryTags) && dietaryTags.length > 0
                      ? dietaryTags
                      : ['none']
                    ).map((tag) => (
                      <span
                        key={tag}
                        className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/30"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#263147] flex items-center justify-between">
                  <span className="text-xs text-slate-400">Daily Budget Ceiling</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    ${budgetCeiling}/day
                  </span>
                </div>
              </div>
            </div>

            {analytics && (
              <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-5 shadow-md shadow-black/15">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="font-bold text-white">Session Analytics</h3>
                  <span className="text-[11px] font-mono text-[#10B981] bg-[#10B981]/10 border border-[#10B981]/30 px-2.5 py-0.5 rounded-full">
                    100% Reconciled
                  </span>
                </div>
                <p className="text-xs text-slate-400 mb-4">
                  {analytics.destination || trips[0]?.destination}
                </p>

                <div className="grid grid-cols-2 gap-3 text-xs mb-4">
                  <div className="bg-[#1E293B] border border-[#263147] p-3 rounded-lg">
                    <span className="text-slate-400 block">Duration</span>
                    <strong className="text-base font-mono text-white tabular-nums">
                      {analytics.planningDurationHours ?? 0}h
                    </strong>
                  </div>
                  <div className="bg-[#1E293B] border border-[#263147] p-3 rounded-lg">
                    <span className="text-slate-400 block">Peak Planners</span>
                    <strong className="text-base font-mono text-white tabular-nums">
                      {analytics.peakConcurrentPlanners ?? 0}
                    </strong>
                  </div>
                  <div className="bg-[#1E293B] border border-[#263147] p-3 rounded-lg">
                    <span className="text-slate-400 block">AI Questions</span>
                    <strong className="text-base font-mono text-[#22D3EE] tabular-nums">
                      {analytics.aiQuestionsAsked ?? 0}
                    </strong>
                  </div>
                  <div className="bg-[#1E293B] border border-[#263147] p-3 rounded-lg">
                    <span className="text-slate-400 block">Conflicts Resolved</span>
                    <strong className="text-base font-mono text-[#10B981] tabular-nums">
                      {analytics.conflictsResolved ?? 0} / {analytics.conflictsFlagged ?? 0}
                    </strong>
                  </div>
                </div>

                {analytics.budgetBreakdown?.splits && (
                  <div className="border-t border-[#263147] pt-3.5">
                    <div className="flex justify-between text-xs mb-2.5">
                      <span className="text-slate-400 font-medium">
                        Reconciled Split Breakdown
                      </span>
                      <span className="font-mono font-semibold text-white tabular-nums">
                        ${Number(analytics.budgetBreakdown.totalGroupDollars || 0).toFixed(2)}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {analytics.budgetBreakdown.splits.map((s, idx) => {
                        const share = Number(s.shareDollars || 0);
                        const total = Number(analytics.budgetBreakdown.totalGroupDollars || 0);
                        const pct = total > 0 ? Math.min(100, Math.round((share / total) * 100)) : 33;

                        return (
                          <div key={s.userId || idx} className="space-y-1">
                            <div className="flex justify-between text-xs font-mono tabular-nums">
                              <span className="text-slate-200">{s.displayName}</span>
                              <span
                                className={
                                  s.ceilingBreached ? 'text-[#EF4444]' : 'text-[#10B981]'
                                }
                              >
                                ${share.toFixed(2)}
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-[#0B1120] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  s.ceilingBreached ? 'bg-[#EF4444]' : 'bg-[#10B981]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      </main>

      {/* Create Trip Room Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateTrip}
            className="bg-[#161E2E] border border-[#263147] rounded-2xl p-6 w-full max-w-md space-y-4 shadow-2xl"
          >
            <h3 className="text-lg font-bold text-white">Create New Trip War Room</h3>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Destination</label>
              <input
                type="text"
                value={newTrip.destination}
                onChange={(e) => setNewTrip({ ...newTrip, destination: e.target.value })}
                className="w-full bg-[#1E293B] border border-[#263147] rounded-lg px-3 py-2 text-sm text-white"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Start Date</label>
                <input
                  type="date"
                  value={newTrip.startDate}
                  onChange={(e) => setNewTrip({ ...newTrip, startDate: e.target.value })}
                  className="w-full bg-[#1E293B] border border-[#263147] rounded-lg px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">End Date</label>
                <input
                  type="date"
                  value={newTrip.endDate}
                  onChange={(e) => setNewTrip({ ...newTrip, endDate: e.target.value })}
                  className="w-full bg-[#1E293B] border border-[#263147] rounded-lg px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Total Group Budget ($)</label>
              <input
                type="number"
                value={newTrip.totalBudget}
                onChange={(e) => setNewTrip({ ...newTrip, totalBudget: e.target.value })}
                className="w-full bg-[#1E293B] border border-[#263147] rounded-lg px-3 py-2 text-sm font-mono text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-sm text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="bg-[#FF5A36] hover:bg-[#e84c2a] text-white px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
              >
                Create &amp; Enter
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}