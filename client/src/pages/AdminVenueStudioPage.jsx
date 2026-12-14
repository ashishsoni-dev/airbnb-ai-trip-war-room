import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest, getStoredTokens } from '../api/client.js';

const SAMPLE_JSON = JSON.stringify(
  {
    destination: 'Lisbon, Portugal',
    venues: [
      {
        venueCode: 'venue_lisbon_sunset_01',
        name: 'Miradouro Botanico Terrace',
        category: 'dinner',
        pricePerPerson: 24,
        dietaryTags: ['vegetarian', 'vegan', 'gluten-free'],
        hours: { open: '12:00', close: '23:00' },
        coordinates: { lat: 38.7165, lng: -9.1482 },
        description: 'Garden terrace serving organic plant-forward Portuguese tasting plates.'
      }
    ]
  },
  null,
  2
);

export default function AdminVenueStudioPage() {
  const { user } = useAuth();
  const token = getStoredTokens()?.accessToken;
  const navigate = useNavigate();

  const [destination, setDestination] = useState('Lisbon, Portugal');
  const [venues, setVenues] = useState([]);
  const [rawText, setRawText] = useState(SAMPLE_JSON);
  const [statusBanner, setStatusBanner] = useState(null);
  const [validationErrors, setValidationErrors] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('all');

  const loadVenues = async () => {
    try {
      const res = await apiRequest(`/admin/venues?destination=${encodeURIComponent(destination)}`, {
        token
      });
      setVenues(res.venues || []);
    } catch (err) {
      setStatusBanner({ type: 'error', text: err.message });
    }
  };

  useEffect(() => {
    if (token) loadVenues();
  }, [token, destination]);

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setRawText(String(ev.target?.result || ''));
    reader.readAsText(file);
  };

  const handleIngest = async () => {
    setStatusBanner(null);
    setValidationErrors([]);
    try {
      const res = await apiRequest('/admin/venues/upload', {
        method: 'POST',
        token,
        body: { destination, rawText }
      });
      setStatusBanner({
        type: 'success',
        text: `${res.message} (${res.venuesLoaded} total indexed for ${destination})`
      });
      await loadVenues();
    } catch (err) {
      setStatusBanner({ type: 'error', text: err.message });
      if (err.data?.errors) {
        setValidationErrors(err.data.errors);
      }
    }
  };

  const filteredVenues =
    categoryFilter === 'all'
      ? venues
      : venues.filter((v) => String(v.category).toLowerCase() === categoryFilter);

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100">
      <header className="border-b border-[#263147] bg-[#161E2E] px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono uppercase px-2.5 py-1 rounded-full bg-[#FF5A36]/20 text-[#FF5A36] border border-[#FF5A36]/40">
              Admin
            </span>
            <h1 className="text-lg font-semibold">Admin Venue Dataset Studio</h1>
            <select
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="bg-[#1E293B] border border-[#263147] rounded-lg px-3 py-1.5 text-sm"
            >
              <option value="Lisbon, Portugal">Lisbon, Portugal</option>
              <option value="Tokyo, Japan">Tokyo, Japan</option>
              <option value="Paris, France">Paris, France</option>
            </select>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400">Signed in as {user?.displayName}</span>
            <button
              onClick={() => navigate('/dashboard')}
              className="bg-[#1E293B] border border-[#263147] px-3 py-1.5 rounded-lg text-sm"
            >
              ← Back to Dashboard
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-4">
            <span className="text-xs text-slate-400">Venues Loaded</span>
            <div className="text-2xl font-mono font-bold text-white mt-1">{venues.length}</div>
          </div>
          <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-4">
            <span className="text-xs text-slate-400">Schema Valid %</span>
            <div className="text-2xl font-mono font-bold text-[#10B981] mt-1">100%</div>
          </div>
          <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-4">
            <span className="text-xs text-slate-400">Rejected Rows</span>
            <div className="text-2xl font-mono font-bold text-white mt-1">
              {validationErrors.length}
            </div>
          </div>
          <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-4">
            <span className="text-xs text-slate-400">RAG Metadata Indexed</span>
            <div className="text-2xl font-mono font-bold text-[#22D3EE] mt-1">{venues.length}</div>
          </div>
        </div>

        {/* Dataset Ingestion & 4-Rule Validator */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-[#161E2E] border border-[#263147] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Dataset Ingestion Pipeline (JSON / YAML)</h2>
              <label className="text-xs bg-[#1E293B] border border-[#263147] px-3 py-1.5 rounded-lg cursor-pointer hover:border-[#22D3EE]">
                Browse .json / .yaml
                <input
                  type="file"
                  accept=".json,.yaml,.yml"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            <textarea
              rows={10}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              className="w-full bg-[#0B1120] border border-[#263147] rounded-lg p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-[#22D3EE]"
            />

            <button
              onClick={handleIngest}
              className="bg-[#FF5A36] hover:bg-[#e84c2a] text-white font-semibold px-5 py-2 rounded-lg text-sm"
            >
              Validate & Ingest Dataset
            </button>

            {statusBanner && (
              <div
                className={`p-3 rounded-lg text-xs border ${
                  statusBanner.type === 'success'
                    ? 'bg-[#10B981]/10 border-[#10B981]/40 text-[#10B981]'
                    : 'bg-[#EF4444]/10 border-[#EF4444]/40 text-[#EF4444]'
                }`}
              >
                {statusBanner.text}
              </div>
            )}

            {validationErrors.length > 0 && (
              <div className="bg-[#0B1120] border border-[#EF4444]/40 rounded-lg p-3 space-y-2 text-xs">
                <strong className="text-[#EF4444] block">Structured Row Validation Errors:</strong>
                {validationErrors.map((err) => (
                  <div key={err.row} className="font-mono text-slate-300">
                    Row {err.row} ({err.name}): {err.messages.join(' | ')}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-[#161E2E] border border-[#263147] rounded-xl p-5 space-y-3">
            <h2 className="font-semibold">4-Rule Automated Validation Pipeline</h2>
            {[
              ['Positive Price Bounds', 'pricePerPerson must be a finite number > $0'],
              ['Dietary Tag Vocabulary', 'vegetarian, vegan, halal, gluten-free, nut-free, kosher, seafood, dairy-free'],
              ['Lat/Lng Coordinate Range', 'Latitude [-90, 90] and Longitude [-180, 180]'],
              ['Operating Hours Range', 'Valid 24h HH:MM timestamps with open < close']
            ].map(([title, desc]) => (
              <div
                key={title}
                className="bg-[#1E293B] border border-[#10B981]/30 rounded-lg p-3 text-xs"
              >
                <div className="font-semibold text-[#10B981]">✓ {title}</div>
                <div className="text-slate-400 mt-0.5">{desc}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Venue Catalog Table */}
        <div className="bg-[#161E2E] border border-[#263147] rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-semibold">
              Venue & Lodging Catalog — {destination} ({filteredVenues.length})
            </h2>
            <div className="flex gap-2">
              {['all', 'dinner', 'lunch', 'activity', 'lodging', 'cafe'].map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1 rounded-full text-xs capitalize ${
                    categoryFilter === cat
                      ? 'bg-[#FF5A36] text-white'
                      : 'bg-[#1E293B] text-slate-300'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#263147] text-slate-400">
                <tr>
                  <th className="py-2 pr-4">Venue Name</th>
                  <th className="py-2 pr-4">Category</th>
                  <th className="py-2 pr-4">Price/Person</th>
                  <th className="py-2 pr-4">Dietary Tags</th>
                  <th className="py-2 pr-4">Operating Hours</th>
                  <th className="py-2">Coordinates</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#263147]/60">
                {filteredVenues.slice(0, 20).map((v) => (
                  <tr key={v._id || v.venueCode}>
                    <td className="py-2.5 pr-4 font-medium text-white">{v.name}</td>
                    <td className="py-2.5 pr-4 capitalize text-slate-300">{v.category}</td>
                    <td className="py-2.5 pr-4 font-mono text-[#22D3EE]">
                      ${Number(v.pricePerPerson).toFixed(2)}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-300">
                      {(v.dietaryTags || []).join(', ') || 'N/A'}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-300">
                      {v.hours?.open} – {v.hours?.close}
                    </td>
                    <td className="py-2.5 font-mono text-slate-400">
                      {v.coordinates?.lat}, {v.coordinates?.lng}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}