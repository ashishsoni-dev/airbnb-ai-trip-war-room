import React, { useEffect, useState } from 'react';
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
  const [joinError, setJoinError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [newTrip, setNewTrip] = useState({
    destination: 'Lisbon, Portugal',
    startDate: '2026-11-10',
    endDate: '2026-11-14',
    totalBudget: 1200,
    maxParticipants: 8
  });

  const loadDashboard = async () => {
    try {
      const [tripsData, recData] = await Promise.all([
        apiRequest('/trips', { token }),
        apiRequest('/recommendations', { token })
      ]);
      const tripList = tripsData.trips || [];
      setTrips(tripList);
      setRecommendations(recData.recommendations || []);
      setPrecisionAt5(recData.evaluation?.precisionAtK ?? null);

      if (tripList.length > 0) {
        const primaryId = tripList[0]._id || tripList[0].tripId;
        const analyticsData = await apiRequest(`/trips/${primaryId}/analytics`, { token });
        setAnalytics(analyticsData);
      }
    } catch (err) {
      console.error('Dashboard load error:', err);
    }
  };

  useEffect(() => {
    if (token) loadDashboard();
  }, [token]);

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
      navigate(`/trips/${res.tripId}`);
    } catch (err) {
      setJoinError(err.message || 'Invalid invite code');
    }
  };

  const handleCreateTrip = async (e) => {
    e.preventDefault();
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
      navigate(`/trips/${res.tripId}`);
    } catch (err) {
      setJoinError(err.message);
    }
  };

  const handleLikeRecommendation = async (rec) => {
    try {
      const res = await apiRequest('/recommendations/interactions', {
        method: 'POST',
        token,
        body: {
          destination: rec.destination,
          category: rec.category,
          liked: true
        }
      });
      if (res.recommendations) setRecommendations(res.recommendations);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100">
      {/* Top Action Bar */}
      <header className="border-b border-[#263147] bg-[#161E2E] px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#FF5A36] flex items-center justify-center font-bold text-white">
              A
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">AI Trip War Room</h1>
              <p className="text-xs text-slate-400 font-mono">/dashboard · Multiplayer Logistics Hub</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <form onSubmit={handleJoinByCode} className="flex items-center gap-2">
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="Invite Code (AB-7Q2K)"
                className="bg-[#1E293B] border border-[#263147] rounded-lg px-3 py-1.5 text-sm font-mono focus:outline-none focus:border-[#22D3EE]"
              />
              <button
                type="submit"
                className="bg-[#1E293B] hover:bg-slate-700 border border-[#263147] px-3 py-1.5 rounded-lg text-sm font-medium"
              >
                Join Room
              </button>
            </form>

            <button
              onClick={() => setShowCreate(true)}
              className="bg-[#FF5A36] hover:bg-[#e84c2a] text-white px-4 py-1.5 rounded-lg text-sm font-semibold"
            >
              + Create Trip Room
            </button>

            {user?.role === 'admin' && (
              <button
                onClick={() => navigate('/admin/venues')}
                className="bg-[#1E293B] border border-[#22D3EE]/50 text-[#22D3EE] px-3 py-1.5 rounded-lg text-sm font-medium"
              >
                Admin Studio
              </button>
            )}

            <button
              onClick={logout}
              className="text-xs text-slate-400 hover:text-white px-2 py-1"
            >
              Sign Out ({user?.displayName})
            </button>
          </div>
        </div>
        {joinError && (
          <div className="max-w-7xl mx-auto mt-2 text-xs text-[#EF4444]">{joinError}</div>
        )}
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 8 Cols: Active Rooms & Hybrid Recommendations */}
        <div className="lg:col-span-8 space-y-8">
          <section>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-semibold">Active & Past Trip Rooms</h2>
              <span className="text-xs font-mono text-[#22D3EE] bg-[#22D3EE]/10 border border-[#22D3EE]/30 px-2.5 py-1 rounded-full">
                {trips.length} Rooms Synced
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {trips.map((t) => {
                const tid = t._id || t.tripId;
                return (
                  <div
                    key={tid}
                    className="bg-[#161E2E] border border-[#263147] rounded-xl p-5 flex flex-col justify-between hover:border-[#FF5A36]/60 transition"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-mono uppercase px-2.5 py-0.5 rounded-full bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30">
                          {t.status || 'LIVE'}
                        </span>
                        <span className="text-xs font-mono text-slate-400">
                          Code: <strong className="text-slate-200">{t.inviteCode}</strong>
                        </span>
                      </div>
                      <h3 className="text-lg font-semibold text-white">{t.destination}</h3>
                      <p className="text-xs text-slate-400 mt-1">
                        {t.startDate} → {t.endDate} · Budget: ${t.totalBudget}
                      </p>
                    </div>

                    <button
                      onClick={() => navigate(`/trips/${tid}`)}
                      className="mt-5 w-full bg-[#FF5A36] hover:bg-[#e84c2a] text-white font-semibold py-2 rounded-lg text-sm"
                    >
                      Enter War Room →
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Recommended for Your Group Rail */}
          <section>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-xl font-semibold">Recommended for Your Group</h2>
                <p className="text-xs text-slate-400">
                  Hybrid content-based + group-affinity collaborative filter
                </p>
              </div>
              {precisionAt5 !== null && (
                <span className="text-xs font-mono text-[#10B981] bg-[#10B981]/10 border border-[#10B981]/30 px-2.5 py-1 rounded-full">
                  Precision@5: {(precisionAt5 * 100).toFixed(0)}%
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {recommendations.map((rec) => (
                <div
                  key={rec.venueId}
                  className="bg-[#161E2E] border border-[#263147] rounded-xl p-4 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-mono text-[#22D3EE] bg-[#22D3EE]/10 px-2 py-0.5 rounded-full">
                        {rec.matchPct}% Match
                      </span>
                      <span className="text-xs font-mono text-slate-300">
                        ${rec.pricePerPerson}/pp
                      </span>
                    </div>
                    <h4 className="font-semibold text-white text-sm">{rec.name}</h4>
                    <p className="text-xs text-slate-400 mt-1">{rec.destination}</p>
                    <p className="text-xs text-slate-300 mt-2">{rec.explanation}</p>
                  </div>

                  <button
                    onClick={() => handleLikeRecommendation(rec)}
                    className="mt-4 w-full bg-[#1E293B] hover:bg-slate-700 border border-[#263147] text-xs py-1.5 rounded-lg text-[#22D3EE]"
                  >
                    + Boost Affinity Signal
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right 4 Cols: Personal Profile & Past Session Analytics */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-5">
            <h3 className="font-semibold text-white mb-1">Personal Travel Profile</h3>
            <p className="text-xs text-slate-400 mb-4">
              {user?.displayName} · <span className="uppercase font-mono text-[#FF5A36]">{user?.role}</span>
            </p>
            <div className="space-y-3 text-sm">
              <div>
                <span className="text-xs text-slate-400 block mb-1">Dietary Constraints</span>
                <div className="flex flex-wrap gap-1.5">
                  {(user?.preferences?.dietaryTags || ['none']).map((tag) => (
                    <span
                      key={tag}
                      className="text-xs px-2.5 py-0.5 rounded-full bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/30"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
              <div className="pt-2 border-t border-[#263147] flex justify-between">
                <span className="text-xs text-slate-400">Daily Budget Ceiling</span>
                <span className="font-mono font-semibold text-white">
                  ${user?.preferences?.budgetCeiling || 150}/day
                </span>
              </div>
            </div>
          </div>

          {analytics && (
            <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-white">Session Analytics</h3>
                <span className="text-[11px] font-mono text-[#10B981] bg-[#10B981]/10 px-2 py-0.5 rounded-full">
                  100% Reconciled
                </span>
              </div>
              <p className="text-xs text-slate-400 mb-4">{analytics.destination}</p>

              <div className="grid grid-cols-2 gap-3 text-xs mb-4">
                <div className="bg-[#1E293B] p-3 rounded-lg">
                  <span className="text-slate-400 block">Duration</span>
                  <strong className="text-base font-mono text-white">
                    {analytics.planningDurationHours}h
                  </strong>
                </div>
                <div className="bg-[#1E293B] p-3 rounded-lg">
                  <span className="text-slate-400 block">Peak Planners</span>
                  <strong className="text-base font-mono text-white">
                    {analytics.peakConcurrentPlanners}
                  </strong>
                </div>
                <div className="bg-[#1E293B] p-3 rounded-lg">
                  <span className="text-slate-400 block">AI Questions</span>
                  <strong className="text-base font-mono text-[#22D3EE]">
                    {analytics.aiQuestionsAsked}
                  </strong>
                </div>
                <div className="bg-[#1E293B] p-3 rounded-lg">
                  <span className="text-slate-400 block">Conflicts Resolved</span>
                  <strong className="text-base font-mono text-[#10B981]">
                    {analytics.conflictsResolved} / {analytics.conflictsFlagged}
                  </strong>
                </div>
              </div>

              {analytics.budgetBreakdown?.splits && (
                <div className="border-t border-[#263147] pt-3">
                  <div className="flex justify-between text-xs mb-2">
                    <span className="text-slate-400">Reconciled Split Breakdown</span>
                    <span className="font-mono text-white">
                      ${analytics.budgetBreakdown.totalGroupDollars.toFixed(2)}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {analytics.budgetBreakdown.splits.map((s) => (
                      <div key={s.userId} className="flex justify-between text-xs font-mono">
                        <span className="text-slate-300">{s.displayName}</span>
                        <span className={s.ceilingBreached ? 'text-[#EF4444]' : 'text-[#10B981]'}>
                          ${s.shareDollars.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </main>

      {/* Create Trip Room Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateTrip}
            className="bg-[#161E2E] border border-[#263147] rounded-xl p-6 w-full max-w-md space-y-4"
          >
            <h3 className="text-lg font-semibold">Create New Trip War Room</h3>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Destination</label>
              <input
                type="text"
                value={newTrip.destination}
                onChange={(e) => setNewTrip({ ...newTrip, destination: e.target.value })}
                className="w-full bg-[#1E293B] border border-[#263147] rounded-lg px-3 py-2 text-sm"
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
                  className="w-full bg-[#1E293B] border border-[#263147] rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">End Date</label>
                <input
                  type="date"
                  value={newTrip.endDate}
                  onChange={(e) => setNewTrip({ ...newTrip, endDate: e.target.value })}
                  className="w-full bg-[#1E293B] border border-[#263147] rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Total Group Budget ($)</label>
              <input
                type="number"
                value={newTrip.totalBudget}
                onChange={(e) => setNewTrip({ ...newTrip, totalBudget: e.target.value })}
                className="w-full bg-[#1E293B] border border-[#263147] rounded-lg px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-sm text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="bg-[#FF5A36] text-white px-4 py-2 rounded-lg text-sm font-semibold"
              >
                Create & Enter
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}