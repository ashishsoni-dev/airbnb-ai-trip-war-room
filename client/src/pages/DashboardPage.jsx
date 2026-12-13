import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Compass,
  Plus,
  LogOut,
  Shield,
  Users,
  Calendar,
  DollarSign,
  ArrowRight,
  KeyRound
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch } from '../api/client.js';

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [trips, setTrips] = useState([]);
  const [destinations, setDestinations] = useState([]);
  const [joinCode, setJoinCode] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTrip, setNewTrip] = useState({
    title: 'Lisbon Autumn Getaway',
    destination: 'Lisbon, Portugal',
    startDate: '2026-11-10',
    endDate: '2026-11-14',
    totalBudget: 1200,
    maxParticipants: 8
  });
  const [feedback, setFeedback] = useState('');

  const loadData = async () => {
    try {
      const [tripsRes, destRes] = await Promise.all([
        apiFetch('/trips'),
        apiFetch('/destinations')
      ]);
      setTrips(tripsRes.trips || []);
      setDestinations(destRes.destinations || []);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleJoinRoom = async (e) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    try {
      const res = await apiFetch('/trips/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: joinCode.trim() })
      });
      navigate(`/trips/${res.tripId}`);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleCreateTrip = async (e) => {
    e.preventDefault();
    try {
      const created = await apiFetch('/trips', {
        method: 'POST',
        body: JSON.stringify(newTrip)
      });
      setShowCreateModal(false);
      navigate(`/trips/${created.tripId}`);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100">
      {/* Top Action Bar */}
      <header className="border-b border-[#263147] bg-[#161E2E]/90 backdrop-blur px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-[#FF5A36]/15 border border-[#FF5A36]/40 flex items-center justify-center text-[#FF5A36]">
            <Compass className="w-5 h-5" />
          </div>
          <div>
            <span className="font-bold text-white">AI Trip War Room</span>
            <span className="block text-[11px] font-mono text-slate-400">/dashboard</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <form onSubmit={handleJoinRoom} className="flex items-center gap-2">
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="AB-7Q2K"
                className="pl-8 pr-3 py-1.5 w-32 rounded-lg bg-[#1E293B] border border-[#263147] font-mono text-xs text-white uppercase focus:outline-none focus:border-[#22D3EE]"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[#1E293B] hover:bg-[#263147] border border-[#263147] text-xs font-semibold text-slate-200 transition"
            >
              Join Room
            </button>
          </form>

          {(user?.role === 'leader' || user?.role === 'admin') && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="px-3.5 py-1.5 rounded-lg bg-[#FF5A36] hover:bg-[#E04826] text-xs font-semibold text-white flex items-center gap-1.5 shadow"
            >
              <Plus className="w-4 h-4" />
              Create Trip Room
            </button>
          )}

          {user?.role === 'admin' && (
            <Link
              to="/admin/venues"
              className="px-3 py-1.5 rounded-lg bg-[#22D3EE]/15 border border-[#22D3EE]/40 text-xs font-semibold text-[#22D3EE] flex items-center gap-1.5"
            >
              <Shield className="w-3.5 h-3.5" />
              Admin Studio
            </Link>
          )}

          <div className="flex items-center gap-2 pl-2 border-l border-[#263147]">
            <div className="text-right">
              <div className="text-xs font-semibold text-white">{user?.displayName}</div>
              <div className="text-[11px] font-mono uppercase text-[#22D3EE]">{user?.role}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/auth');
              }}
              className="p-2 rounded-lg bg-[#1E293B] hover:bg-[#263147] text-slate-300"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6 space-y-8">
        {feedback && (
          <div className="p-3 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#EF4444]">
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Active & Past Trip Rooms */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Active &amp; Past Trip Rooms</h2>
              <span className="text-xs font-mono text-slate-400">
                {trips.length} rooms synced
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {trips.map((trip) => (
                <div
                  key={trip.tripId}
                  className="rounded-xl bg-[#161E2E] border border-[#263147] p-5 flex flex-col justify-between gap-4 hover:border-[#FF5A36]/50 transition"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono uppercase bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30">
                        {trip.status}
                      </span>
                      <span className="font-mono text-xs text-[#22D3EE]">
                        Code: {trip.inviteCode}
                      </span>
                    </div>
                    <h3 className="font-bold text-base text-white">{trip.title}</h3>
                    <p className="text-xs text-slate-400 mt-0.5">{trip.destination}</p>

                    <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-300">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {trip.startDate} → {trip.endDate}
                      </span>
                      <span className="flex items-center gap-1 font-mono">
                        <DollarSign className="w-3.5 h-3.5 text-[#10B981]" />
                        ${trip.totalBudget}
                      </span>
                      <span className="flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-[#22D3EE]" />
                        {trip.participantCount} travelers · {trip.itemCount} pins
                      </span>
                    </div>
                  </div>

                  <Link
                    to={`/trips/${trip.tripId}`}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#FF5A36] hover:bg-[#E04826] text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition"
                  >
                    <span>Enter War Room</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ))}
            </div>
          </div>

          {/* Personal Travel Profile & Offline Destinations */}
          <div className="space-y-4">
            <div className="rounded-xl bg-[#161E2E] border border-[#263147] p-5 space-y-4">
              <h3 className="font-bold text-base text-white">Personal Travel Profile</h3>
              <div>
                <div className="text-xs text-slate-400 mb-1.5">Active Dietary Tags</div>
                <div className="flex flex-wrap gap-1.5">
                  {(user?.preferences?.dietaryTags || []).length > 0 ? (
                    user.preferences.dietaryTags.map((tag) => (
                      <span
                        key={tag}
                        className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/30"
                      >
                        ✓ {tag}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-500">No dietary restrictions set</span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Daily Budget Ceiling</div>
                <div className="text-xl font-bold font-mono text-white mt-0.5">
                  ${user?.preferences?.budgetCeiling ?? 150} / day
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[#161E2E] border border-[#263147] p-5 space-y-3">
              <h3 className="font-bold text-base text-white">Seeded Offline Destinations</h3>
              <p className="text-xs text-slate-400">
                100% deterministic local venue &amp; lodging metadata ready for RAG grounding:
              </p>
              <div className="space-y-2">
                {destinations.map((d) => (
                  <div
                    key={d.destination}
                    className="p-3 rounded-lg bg-[#1E293B] border border-[#263147] flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-semibold text-white">{d.destination}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {d.venueCount} venues · avg ${d.avgPricePerPerson}/pp
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#10B981]/15 text-[#10B981]">
                      Indexed
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Create Trip Room Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateTrip}
            className="w-full max-w-md rounded-2xl bg-[#161E2E] border border-[#263147] p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-white">Create New Trip Room</h3>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Trip Title</label>
              <input
                type="text"
                required
                value={newTrip.title}
                onChange={(e) => setNewTrip({ ...newTrip, title: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[#1E293B] border border-[#263147] text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Destination</label>
              <select
                value={newTrip.destination}
                onChange={(e) => setNewTrip({ ...newTrip, destination: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[#1E293B] border border-[#263147] text-sm text-white"
              >
                <option value="Lisbon, Portugal">Lisbon, Portugal</option>
                <option value="Tokyo, Japan">Tokyo, Japan</option>
                <option value="Paris, France">Paris, France</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Start Date</label>
                <input
                  type="date"
                  required
                  value={newTrip.startDate}
                  onChange={(e) => setNewTrip({ ...newTrip, startDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#1E293B] border border-[#263147] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">End Date</label>
                <input
                  type="date"
                  required
                  value={newTrip.endDate}
                  onChange={(e) => setNewTrip({ ...newTrip, endDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#1E293B] border border-[#263147] text-sm text-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Total Group Budget ($)</label>
                <input
                  type="number"
                  min={50}
                  required
                  value={newTrip.totalBudget}
                  onChange={(e) => setNewTrip({ ...newTrip, totalBudget: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-[#1E293B] border border-[#263147] text-sm text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Max Planners</label>
                <input
                  type="number"
                  min={2}
                  max={50}
                  required
                  value={newTrip.maxParticipants}
                  onChange={(e) =>
                    setNewTrip({ ...newTrip, maxParticipants: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#1E293B] border border-[#263147] text-sm text-white font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-lg bg-[#1E293B] text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#FF5A36] text-xs font-semibold text-white"
              >
                Launch War Room
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
