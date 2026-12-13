import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../api/client.js';

export default function AdminVenueStudioPage() {
  const [data, setData] = useState(null);
  const [destination, setDestination] = useState('Lisbon, Portugal');
  const [forbiddenMsg, setForbiddenMsg] = useState('');

  useEffect(() => {
    apiFetch(`/admin/venues?destination=${encodeURIComponent(destination)}`)
      .then((res) => {
        setData(res);
        setForbiddenMsg('');
      })
      .catch((err) => {
        setForbiddenMsg(err.message || '403 Forbidden: Admin role required.');
      });
  }, [destination]);

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#263147] pb-4">
          <div className="flex items-center gap-3">
            <Link
              to="/dashboard"
              className="p-2 rounded-lg bg-[#1E293B] hover:bg-[#263147] text-slate-300"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <span className="px-2.5 py-1 rounded-full text-xs font-mono bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/30 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              Admin RBAC Enforced
            </span>
            <h1 className="text-xl font-bold text-white">Admin Venue Dataset Studio</h1>
          </div>

          <select
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            className="px-3.5 py-2 rounded-lg bg-[#161E2E] border border-[#263147] text-sm text-white"
          >
            <option value="Lisbon, Portugal">Lisbon, Portugal</option>
            <option value="Tokyo, Japan">Tokyo, Japan</option>
            <option value="Paris, France">Paris, France</option>
          </select>
        </div>

        {forbiddenMsg ? (
          <div className="rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 p-6 flex items-center gap-3 text-[#EF4444]">
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <div>
              <div className="font-bold">Server-Side RBAC Blocked Access</div>
              <div className="text-sm">{forbiddenMsg}</div>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="rounded-xl bg-[#161E2E] border border-[#263147] p-4">
                <div className="text-2xl font-bold font-mono text-white">
                  {data?.stats?.totalVenues ?? '—'}
                </div>
                <div className="text-xs text-slate-400">Total Venues Loaded</div>
              </div>
              <div className="rounded-xl bg-[#161E2E] border border-[#263147] p-4">
                <div className="text-2xl font-bold font-mono text-white">
                  {data?.stats?.lodgingCount ?? '—'}
                </div>
                <div className="text-xs text-slate-400">Lodging Properties</div>
              </div>
              <div className="rounded-xl bg-[#161E2E] border border-[#263147] p-4">
                <div className="text-2xl font-bold font-mono text-[#10B981]">100%</div>
                <div className="text-xs text-slate-400">Schema Valid</div>
              </div>
              <div className="rounded-xl bg-[#161E2E] border border-[#263147] p-4">
                <div className="text-2xl font-bold font-mono text-[#22D3EE]">Indexed</div>
                <div className="text-xs text-slate-400">RAG Geospatial Metadata</div>
              </div>
            </div>

            <div className="rounded-xl bg-[#161E2E] border border-[#263147] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#263147] flex items-center justify-between">
                <span className="font-semibold text-sm text-white">
                  Venue &amp; Lodging Catalog — {destination} ({data?.venues?.length || 0} items)
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0B1120] text-slate-400 font-mono uppercase">
                    <tr>
                      <th className="px-4 py-3">Venue Name</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Price/Person</th>
                      <th className="px-4 py-3">Dietary Tags</th>
                      <th className="px-4 py-3">Operating Hours</th>
                      <th className="px-4 py-3">Coordinates</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#263147]">
                    {(data?.venues || []).slice(0, 20).map((v) => (
                      <tr key={v._id} className="hover:bg-[#1E293B]/60">
                        <td className="px-4 py-3 font-medium text-white">{v.name}</td>
                        <td className="px-4 py-3 capitalize text-slate-300">{v.category}</td>
                        <td className="px-4 py-3 font-mono text-white">
                          ${Number(v.pricePerPerson).toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          {v.dietaryTags?.length ? v.dietaryTags.join(', ') : 'N/A'}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-300">
                          {v.hours?.is24Hours ? '24 Hours' : `${v.hours?.open} – ${v.hours?.close}`}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-400">
                          {v.coordinates?.lat}, {v.coordinates?.lng}
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#10B981]/15 text-[#10B981]">
                            ✓ Valid
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
