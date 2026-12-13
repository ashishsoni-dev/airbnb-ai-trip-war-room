import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTripSocket } from '../context/SocketContext.jsx';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1';

const STAGE_STYLES = {
  drafting: 'bg-[#6366F1]/20 text-[#818CF8] border-[#6366F1]/40',
  voting: 'bg-[#F59E0B]/20 text-[#FBBF24] border-[#F59E0B]/40',
  locked: 'bg-[#10B981]/20 text-[#34D399] border-[#10B981]/40'
};

function addThirtyMinutes(hhmm = '12:00') {
  const [h, m] = String(hhmm).split(':').map(Number);
  const total = Math.min(23 * 60 + 45, (h || 12) * 60 + (m || 0) + 30);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export default function WarRoomPage() {
  const { tripId } = useParams();
  const navigate = useNavigate();
  const {
    connected,
    latencyMs,
    roomRole,
    leaderDisconnected,
    items,
    setItems,
    onlineUsers,
    messages,
    conflict,
    setConflict,
    latestAiSuggestion,
    setLatestAiSuggestion,
    connectAndJoin,
    pinCard,
    moveCard,
    stageCard,
    removeCard,
    sendChat
  } = useTripSocket();

  const [trip, setTrip] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);
  const [activeTab, setActiveTab] = useState('ai');
  const [draggedItem, setDraggedItem] = useState(null);

  // Add Card Modal state
  const [addingDay, setAddingDay] = useState(null);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('activity');
  const [newPrice, setNewPrice] = useState(20);
  const [newStart, setNewStart] = useState('14:00');
  const [newEnd, setNewEnd] = useState('15:30');

  // AI Concierge state
  const [aiQuestion, setAiQuestion] = useState('Suggest a dinner spot near our 5 PM tour under $25/person');
  const [anchorItemId, setAnchorItemId] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  // Chat state
  const [chatInput, setChatInput] = useState('');

  const token =
    localStorage.getItem('accessToken') ||
    localStorage.getItem('token') ||
    sessionStorage.getItem('accessToken');

  const fetchRoomSnapshot = async () => {
    if (!token) {
      navigate('/auth');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/trips/${tripId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Unable to load Trip Room');
      const data = await res.json();
      setTrip(data.trip);
      setItems(data.items || []);
      const defaultAnchor = (data.items || []).find((i) => i.venueCode === 'venue_3393') || data.items?.[0];
      if (defaultAnchor && !anchorItemId) setAnchorItemId(defaultAnchor._id);
      connectAndJoin(tripId, data.recentMessages || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRoomSnapshot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId]);

  const groupConstraints = useMemo(() => {
    const participants = trip?.participantIds || [];
    const tags = new Set();
    let minCeiling = Infinity;
    participants.forEach((p) => {
      (p.preferences?.dietaryTags || []).forEach((t) => tags.add(t));
      if (typeof p.preferences?.budgetCeiling === 'number') {
        minCeiling = Math.min(minCeiling, p.preferences.budgetCeiling);
      }
    });
    return {
      dietaryTags: Array.from(tags),
      strictestCeiling: Number.isFinite(minCeiling) ? minCeiling : 150
    };
  }, [trip]);

  const budgetSummary = useMemo(() => {
    const participants = trip?.participantIds || [];
    const count = Math.max(1, participants.length);
    const totalPerPerson = items.reduce((acc, it) => acc + (Number(it.pricePerPerson) || 0), 0);
    const totalGroupSpend = totalPerPerson * count;
    const cap = Number(trip?.totalBudget) || 1200;
    return {
      count,
      totalPerPerson,
      totalGroupSpend,
      cap,
      pct: Math.min(100, Math.round((totalGroupSpend / Math.max(1, cap)) * 100)),
      participants
    };
  }, [items, trip]);

  const handleCopyInvite = () => {
    if (!trip?.inviteCode) return;
    navigator.clipboard?.writeText(trip.inviteCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleDropOnDay = async (targetDay) => {
    if (!draggedItem) return;
    await moveCard(tripId, {
      itemId: draggedItem._id,
      dayIndex: targetDay,
      startTime: draggedItem.startTime,
      endTime: draggedItem.endTime,
      expectedVersion: draggedItem.positionVersion
    });
    setDraggedItem(null);
  };

  const handleQuickShift = async (item) => {
    await moveCard(tripId, {
      itemId: item._id,
      dayIndex: item.dayIndex,
      startTime: addThirtyMinutes(item.startTime),
      endTime: addThirtyMinutes(item.endTime),
      expectedVersion: item.positionVersion
    });
  };

  const handleCreateCard = async (e) => {
    e.preventDefault();
    if (!newTitle.trim() || !addingDay) return;
    const ack = await pinCard(tripId, {
      title: newTitle.trim(),
      category: newCategory,
      pricePerPerson: Number(newPrice) || 0,
      dayIndex: addingDay,
      startTime: newStart,
      endTime: newEnd
    });
    if (ack?.ok) {
      setNewTitle('');
      setAddingDay(null);
    } else if (ack?.error) {
      setConflict({ details: ack.error });
    }
  };

  const handleAskAi = async (e) => {
    e.preventDefault();
    if (!aiQuestion.trim() || aiLoading) return;
    setAiLoading(true);
    try {
      const res = await fetch(`${API_BASE}/trips/${tripId}/ai/ask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          question: aiQuestion.trim(),
          anchorItemId: anchorItemId || null
        })
      });
      const data = await res.json();
      if (res.ok) {
        setLatestAiSuggestion(data);
      } else {
        setConflict({ details: data.error || 'AI Concierge request failed.' });
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handlePinAiCandidate = async (candidate) => {
    if (!candidate) return;
    const ack = await pinCard(tripId, {
      venueId: candidate._id,
      venueCode: candidate.venueId,
      title: candidate.name,
      category: candidate.category || 'dinner',
      pricePerPerson: candidate.pricePerPerson,
      dietaryTags: candidate.dietaryTags || [],
      dayIndex: 1,
      startTime: '19:30',
      endTime: '21:00'
    });
    if (!ack?.ok && ack?.error) {
      setConflict({ details: ack.error });
    }
  };

  const handleSendChat = async (e) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const ack = await sendChat(tripId, chatInput.trim());
    if (ack?.ok) setChatInput('');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B1120] text-slate-200 flex items-center justify-center">
        <div className="animate-pulse text-sm font-mono text-[#22D3EE]">
          Syncing Live Trip War Room...
        </div>
      </div>
    );
  }

  const isLeaderOrAdmin = roomRole === 'leader' || roomRole === 'admin';
  const canEdit = roomRole && roomRole !== 'viewer';
  const days = [1, 2, 3];

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col">
      {/* Top War Room Header */}
      <header className="border-b border-[#263147] bg-[#161E2E] px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            onClick={() => navigate('/dashboard')}
            className="text-xs font-medium px-2.5 py-1.5 rounded-lg bg-[#1E293B] border border-[#263147] hover:border-slate-500 text-slate-300"
          >
            &larr; Rooms
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-[#FF5A36]">
                Airbnb AI Trip War Room
              </span>
              <span className="text-slate-600">&bull;</span>
              <span className="text-xs font-mono uppercase px-2 py-0.5 rounded-full bg-[#1E293B] text-slate-300 border border-[#263147]">
                Role: {roomRole || 'guest'}
              </span>
            </div>
            <h1 className="text-lg font-semibold text-white mt-0.5">
              {trip?.destination || 'Trip Room'}
            </h1>
          </div>

          {trip?.inviteCode && (
            <button
              onClick={handleCopyInvite}
              className="ml-2 px-3 py-1.5 rounded-lg bg-[#1E293B] border border-[#263147] hover:border-[#22D3EE]/60 flex items-center gap-2 text-xs font-mono"
              title="Copy Room Invite Code"
            >
              <span className="text-slate-400">Invite Code:</span>
              <span className="text-[#22D3EE] font-semibold">{trip.inviteCode}</span>
              <span className="text-[11px] text-slate-400">{copiedCode ? 'Copied!' : 'Copy'}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          {/* Live WebSocket Latency Pill */}
          <div className="px-3 py-1.5 rounded-full bg-[#22D3EE]/10 border border-[#22D3EE]/30 flex items-center gap-2 text-xs font-mono text-[#22D3EE]">
            <span
              className={`h-2 w-2 rounded-full ${
                connected ? 'bg-[#10B981] animate-pulse' : 'bg-[#EF4444]'
              }`}
            />
            <span>{connected ? `Synced ${latencyMs ?? 18}ms` : 'Reconnecting...'}</span>
          </div>

          {/* Online Presence Avatars */}
          <div className="flex items-center -space-x-2">
            {onlineUsers.map((u) => (
              <div
                key={u.userId}
                title={`${u.displayName} (${u.role})`}
                className="w-8 h-8 rounded-full bg-[#1E293B] border-2 border-[#161E2E] flex items-center justify-center text-xs font-semibold text-[#22D3EE]"
              >
                {String(u.displayName || 'U').slice(0, 2).toUpperCase()}
              </div>
            ))}
          </div>

          {isLeaderOrAdmin && (
            <span className="px-3 py-1.5 rounded-lg bg-[#FF5A36] text-white text-xs font-semibold">
              Leader Controls Active
            </span>
          )}
        </div>
      </header>

      {/* Leader Disconnect Notice */}
      {leaderDisconnected && (
        <div className="bg-[#F59E0B]/15 border-b border-[#F59E0B]/40 px-6 py-2.5 flex items-center justify-between text-xs text-[#FBBF24]">
          <span>
            <strong>Leader Disconnected:</strong> Lock and room-setting mutations are frozen until the Trip Leader reconnects.
          </span>
        </div>
      )}

      {/* Proactive Conflict Banner */}
      {conflict && (
        <div className="bg-[#EF4444]/15 border-b border-[#EF4444]/40 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-red-200">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-[#EF4444] text-white font-mono font-bold uppercase text-[10px]">
              Conflict Detected
            </span>
            <span>{conflict.details}</span>
          </div>
          <button
            onClick={() => {
              setConflict(null);
              fetchRoomSnapshot();
            }}
            className="px-3 py-1 rounded bg-[#EF4444] hover:bg-red-500 text-white font-medium shrink-0"
          >
            Reconcile &amp; Dismiss
          </button>
        </div>
      )}

      {/* Main Split Workspace: 65% Day Canvas | 35% Logistics Sidebar */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left 65% (8 cols): Day-by-Day Itinerary Canvas */}
        <main className="lg:col-span-8 p-6 overflow-y-auto border-r border-[#263147]">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {days.map((dayNum) => {
              const dayItems = items.filter((it) => Number(it.dayIndex) === dayNum);
              return (
                <section
                  key={dayNum}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropOnDay(dayNum)}
                  className="bg-[#161E2E] border border-[#263147] rounded-xl p-4 flex flex-col min-h-[520px]"
                >
                  <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#263147]">
                    <div>
                      <h2 className="text-sm font-semibold text-white">Day {dayNum}</h2>
                      <p className="text-[11px] text-slate-400">
                        {dayItems.length} pinned {dayItems.length === 1 ? 'item' : 'items'}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      ${dayItems.reduce((s, i) => s + (Number(i.pricePerPerson) || 0), 0)}/pp
                    </span>
                  </div>

                  <div className="space-y-3 flex-1">
                    {dayItems.map((item) => {
                      const isLocked = item.lifecycleStage === 'locked';
                      return (
                        <div
                          key={item._id}
                          draggable={canEdit && !isLocked}
                          onDragStart={() => setDraggedItem(item)}
                          className={`rounded-xl bg-[#1E293B] border p-3.5 transition ${
                            isLocked
                              ? 'border-[#10B981]/50'
                              : 'border-[#263147] hover:border-[#22D3EE]/50 cursor-grab'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-xs font-mono text-[#22D3EE]">
                              {item.startTime} – {item.endTime}
                            </span>
                            <span
                              className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                                STAGE_STYLES[item.lifecycleStage] || STAGE_STYLES.drafting
                              }`}
                            >
                              {item.lifecycleStage}
                            </span>
                          </div>

                          <h3 className="text-sm font-semibold text-white leading-snug">
                            {item.title}
                          </h3>

                          <div className="mt-2 flex items-center justify-between text-xs text-slate-400 font-mono">
                            <span>${item.pricePerPerson}/pp</span>
                            <span className="px-1.5 py-0.5 rounded bg-[#0B1120] text-slate-300">
                              v{item.positionVersion}
                            </span>
                          </div>

                          {item.dietaryTags?.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {item.dietaryTags.map((tag) => (
                                <span
                                  key={tag}
                                  className="text-[10px] px-2 py-0.5 rounded-full bg-[#22D3EE]/10 text-[#22D3EE]"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Card Actions */}
                          {canEdit && (
                            <div className="mt-3 pt-2.5 border-t border-[#263147] flex flex-wrap items-center gap-1.5">
                              {!isLocked && (
                                <button
                                  onClick={() => handleQuickShift(item)}
                                  className="text-[11px] px-2 py-1 rounded bg-[#161E2E] hover:bg-slate-800 text-slate-300 border border-[#263147]"
                                  title="Optimistic concurrency move (+30m)"
                                >
                                  +30m
                                </button>
                              )}

                              {item.lifecycleStage === 'drafting' && (
                                <button
                                  onClick={() =>
                                    stageCard(tripId, { itemId: item._id, targetStage: 'voting' })
                                  }
                                  className="text-[11px] px-2 py-1 rounded bg-[#F59E0B]/15 text-[#FBBF24] border border-[#F59E0B]/30"
                                >
                                  Vote
                                </button>
                              )}

                              {isLeaderOrAdmin && !isLocked && (
                                <button
                                  onClick={() =>
                                    stageCard(tripId, { itemId: item._id, targetStage: 'locked' })
                                  }
                                  className="text-[11px] px-2 py-1 rounded bg-[#10B981]/15 text-[#34D399] border border-[#10B981]/30"
                                >
                                  Lock
                                </button>
                              )}

                              {isLeaderOrAdmin && isLocked && (
                                <button
                                  onClick={() =>
                                    stageCard(tripId, {
                                      itemId: item._id,
                                      targetStage: 'drafting',
                                      overrideLock: true
                                    })
                                  }
                                  className="text-[11px] px-2 py-1 rounded bg-[#6366F1]/15 text-[#818CF8] border border-[#6366F1]/30"
                                >
                                  Unlock
                                </button>
                              )}

                              {(!isLocked || isLeaderOrAdmin) && (
                                <button
                                  onClick={() => removeCard(tripId, item._id)}
                                  className="ml-auto text-[11px] px-2 py-1 rounded text-slate-400 hover:text-[#EF4444]"
                                >
                                  &times;
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {canEdit && (
                    <button
                      onClick={() => setAddingDay(dayNum)}
                      className="mt-4 w-full py-2 rounded-lg border border-dashed border-[#263147] hover:border-[#FF5A36] text-xs text-slate-300 hover:text-white transition"
                    >
                      + Add Card to Day {dayNum}
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        </main>

        {/* Right 35% (4 cols): AI Concierge, Live Budget & Group Chat Sidebar */}
        <aside className="lg:col-span-4 bg-[#161E2E] flex flex-col h-full">
          {/* Sidebar Tabs */}
          <div className="grid grid-cols-3 border-b border-[#263147] text-xs font-medium">
            <button
              onClick={() => setActiveTab('ai')}
              className={`py-3 border-b-2 transition ${
                activeTab === 'ai'
                  ? 'border-[#22D3EE] text-[#22D3EE] bg-[#1E293B]/50'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              AI Concierge
            </button>
            <button
              onClick={() => setActiveTab('budget')}
              className={`py-3 border-b-2 transition ${
                activeTab === 'budget'
                  ? 'border-[#FF5A36] text-[#FF5A36] bg-[#1E293B]/50'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Live Budget
            </button>
            <button
              onClick={() => setActiveTab('chat')}
              className={`py-3 border-b-2 transition ${
                activeTab === 'chat'
                  ? 'border-[#22D3EE] text-[#22D3EE] bg-[#1E293B]/50'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Group Chat ({messages.length})
            </button>
          </div>

          {/* TAB 1: Grounded AI Concierge */}
          {activeTab === 'ai' && (
            <div className="p-4 flex-1 flex flex-col justify-between overflow-y-auto space-y-4">
              <div className="space-y-4">
                {/* Active Group Hard Constraints */}
                <div>
                  <p className="text-[11px] font-mono uppercase text-slate-400 mb-2">
                    Active Group Hard Constraints
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="text-[11px] px-2.5 py-1 rounded-full bg-[#22D3EE]/10 border border-[#22D3EE]/30 text-[#22D3EE] font-mono">
                      Ceiling &le; ${groupConstraints.strictestCeiling}/pp
                    </span>
                    {groupConstraints.dietaryTags.map((tag) => (
                      <span
                        key={tag}
                        className="text-[11px] px-2.5 py-1 rounded-full bg-[#22D3EE]/10 border border-[#22D3EE]/30 text-[#22D3EE] capitalize"
                      >
                        {tag}
                      </span>
                    ))}
                    <span className="text-[11px] px-2.5 py-1 rounded-full bg-[#1E293B] border border-[#263147] text-slate-300 font-mono">
                      Open +30m buffer
                    </span>
                    <span className="text-[11px] px-2.5 py-1 rounded-full bg-[#1E293B] border border-[#263147] text-slate-300 font-mono">
                      &le; 2km radius
                    </span>
                  </div>
                </div>

                {/* Anchor Event Selector */}
                <div>
                  <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1">
                    Anchor Itinerary Event
                  </label>
                  <select
                    value={anchorItemId}
                    onChange={(e) => setAnchorItemId(e.target.value)}
                    className="w-full rounded-lg bg-[#1E293B] border border-[#263147] px-3 py-2 text-xs text-slate-200"
                  >
                    <option value="">Auto-detect from question time</option>
                    {items.map((it) => (
                      <option key={it._id} value={it._id}>
                        Day {it.dayIndex} ({it.startTime}–{it.endTime}) — {it.title}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Grounded AI Concierge Answer Card */}
                {latestAiSuggestion && (
                  <div className="rounded-xl bg-[#0B1120] border border-[#22D3EE]/40 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#22D3EE]">
                        AI Concierge (RAG Grounded)
                      </span>
                      {latestAiSuggestion.suggestedVenueId && (
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#22D3EE]/15 text-[#22D3EE]">
                          {latestAiSuggestion.suggestedVenueId}
                        </span>
                      )}
                    </div>

                    <p className="text-xs leading-relaxed text-slate-200">
                      {latestAiSuggestion.answer}
                    </p>

                    {latestAiSuggestion.topCandidate && (
                      <div className="pt-2 border-t border-[#263147] space-y-2.5">
                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                          <span>
                            Score: {(latestAiSuggestion.topCandidate.weightedScore * 100).toFixed(0)}%
                          </span>
                          <span>
                            {latestAiSuggestion.topCandidate.coordinates?.lat},{' '}
                            {latestAiSuggestion.topCandidate.coordinates?.lng}
                          </span>
                        </div>

                        {canEdit && (
                          <button
                            onClick={() => handlePinAiCandidate(latestAiSuggestion.topCandidate)}
                            className="w-full py-2 rounded-lg bg-[#FF5A36] hover:bg-[#ff6d4d] text-white text-xs font-semibold transition"
                          >
                            + Pin {latestAiSuggestion.topCandidate.name} to Itinerary
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Ask AI Form */}
              <form onSubmit={handleAskAi} className="pt-3 border-t border-[#263147] space-y-2">
                <textarea
                  rows={2}
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  placeholder="Ask AI Concierge with budget, dietary, or proximity rules..."
                  className="w-full rounded-lg bg-[#1E293B] border border-[#263147] p-2.5 text-xs text-white focus:outline-none focus:border-[#22D3EE]"
                />
                <button
                  type="submit"
                  disabled={aiLoading}
                  className="w-full py-2 rounded-lg bg-[#22D3EE] hover:bg-cyan-300 text-[#0B1120] font-semibold text-xs transition disabled:opacity-50"
                >
                  {aiLoading ? 'Filtering & Grounding...' : 'Ask AI Concierge'}
                </button>
              </form>
            </div>
          )}

          {/* TAB 2: Live Budget Dock */}
          {activeTab === 'budget' && (
            <div className="p-4 space-y-4 overflow-y-auto">
              <div className="rounded-xl bg-[#0B1120] border border-[#263147] p-4 space-y-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-slate-400">Group Planned Spend</span>
                  <span className="text-sm font-mono font-bold text-white">
                    ${budgetSummary.totalGroupSpend} / ${budgetSummary.cap}
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-[#1E293B] overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      budgetSummary.totalGroupSpend > budgetSummary.cap
                        ? 'bg-[#EF4444]'
                        : 'bg-[#FF5A36]'
                    }`}
                    style={{ width: `${budgetSummary.pct}%` }}
                  />
                </div>
                <p className="text-xs font-mono text-[#22D3EE]">
                  Even Split: ${budgetSummary.totalPerPerson}/person ({budgetSummary.count} travelers)
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-mono uppercase text-slate-400">
                  Per-Traveler Ceiling Check
                </p>
                {budgetSummary.participants.map((p) => {
                  const ceiling = p.preferences?.budgetCeiling || 150;
                  const over = budgetSummary.totalPerPerson > ceiling;
                  return (
                    <div
                      key={p._id}
                      className="rounded-lg bg-[#1E293B] border border-[#263147] px-3 py-2.5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-medium text-white">{p.displayName}</p>
                        <p className="text-[11px] text-slate-400 font-mono">
                          Ceiling: ${ceiling}/day
                        </p>
                      </div>
                      <span
                        className={`font-mono font-semibold ${
                          over ? 'text-[#EF4444]' : 'text-[#10B981]'
                        }`}
                      >
                        ${budgetSummary.totalPerPerson}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: Real-Time Group Chat */}
          {activeTab === 'chat' && (
            <div className="p-4 flex-1 flex flex-col justify-between overflow-hidden">
              <div className="space-y-2.5 overflow-y-auto pr-1 flex-1">
                {messages.map((m, idx) => (
                  <div
                    key={m.messageId || idx}
                    className={`rounded-xl p-3 text-xs ${
                      m.type === 'ai_answer'
                        ? 'bg-[#22D3EE]/10 border border-[#22D3EE]/30 text-slate-100'
                        : 'bg-[#1E293B] border border-[#263147] text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`font-semibold ${
                          m.type === 'ai_answer' ? 'text-[#22D3EE]' : 'text-[#FF5A36]'
                        }`}
                      >
                        {m.senderName || 'Traveler'}
                      </span>
                    </div>
                    <p className="leading-relaxed">{m.body}</p>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSendChat} className="pt-3 border-t border-[#263147] flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Message trip group..."
                  className="flex-1 rounded-lg bg-[#1E293B] border border-[#263147] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#22D3EE]"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-lg bg-[#FF5A36] text-white text-xs font-semibold"
                >
                  Send
                </button>
              </form>
            </div>
          )}
        </aside>
      </div>

      {/* Add Card Modal */}
      {addingDay && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateCard}
            className="w-full max-w-md rounded-2xl bg-[#161E2E] border border-[#263147] p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-white">
              Pin Activity to Day {addingDay}
            </h3>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Activity or venue name"
              className="w-full rounded-lg bg-[#1E293B] border border-[#263147] px-3 py-2 text-sm text-white"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="rounded-lg bg-[#1E293B] border border-[#263147] px-3 py-2 text-sm text-white"
              >
                <option value="activity">Activity</option>
                <option value="dinner">Dinner</option>
                <option value="lunch">Lunch</option>
                <option value="cafe">Cafe</option>
                <option value="lodging">Lodging</option>
              </select>
              <input
                type="number"
                min="0"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                placeholder="Price / person"
                className="rounded-lg bg-[#1E293B] border border-[#263147] px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="time"
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="rounded-lg bg-[#1E293B] border border-[#263147] px-3 py-2 text-sm text-white"
              />
              <input
                type="time"
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                className="rounded-lg bg-[#1E293B] border border-[#263147] px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddingDay(null)}
                className="px-4 py-2 rounded-lg bg-[#1E293B] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#FF5A36] text-xs font-semibold text-white"
              >
                Pin Card
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}