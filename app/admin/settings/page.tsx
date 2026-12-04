'use client';

import { useEffect, useState } from 'react';

interface UserData {
  id: string;
  name: string | null;
  email: string;
  role: string;
  isBanned: boolean;
  createdAt: string;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export default function AdminSettingsPage() {
  const [users, setUsers] = useState<UserData[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [searchUser, setSearchUser] = useState('');
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);

  // Platform Controls State
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [savedMaintenanceMode, setSavedMaintenanceMode] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let ignore = false;

    getJson<{ users: UserData[] }>('/api/admin/users')
      .then((data) => {
        if (!ignore) setUsers(data.users ?? []);
      })
      .catch((err: Error) => {
        if (!ignore) setUsersError(err.message);
      })
      .finally(() => {
        if (!ignore) setLoadingUsers(false);
      });

    getJson<{ maintenanceMode: boolean }>('/api/admin/settings')
      .then((data) => {
        if (ignore) return;
        setMaintenanceMode(data.maintenanceMode);
        setSavedMaintenanceMode(data.maintenanceMode);
        setSettingsLoaded(true);
      })
      .catch((err: Error) => {
        if (!ignore) setSaveStatus({ type: 'error', text: `Could not load settings: ${err.message}` });
      });

    return () => {
      ignore = true;
    };
  }, []);

  // Update user role or status
  const handleUpdateUser = async (userId: string, updates: { role?: string; isBanned?: boolean }) => {
    setPendingUserId(userId);
    setUsersError('');
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, ...updates }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update user');
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, ...data.user } : u)));
    } catch (err) {
      setUsersError((err as Error).message);
    } finally {
      setPendingUserId(null);
    }
  };

  // Save platform settings to API
  const handleSavePlatformSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveStatus(null);

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maintenanceMode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update settings.');
      setSavedMaintenanceMode(maintenanceMode);
      setSaveStatus({
        type: 'ok',
        text: maintenanceMode
          ? 'Maintenance mode is ON. Within a few seconds visitors see the maintenance page (you can still browse while signed in as admin).'
          : 'Maintenance mode is OFF. Within a few seconds the website is open to everyone again.',
      });
    } catch (err) {
      setSaveStatus({ type: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const q = searchUser.trim().toLowerCase();
  const filteredUsers = users.filter(
    (u) => !q || u.email.toLowerCase().includes(q) || (u.name && u.name.toLowerCase().includes(q))
  );
  const hasUnsavedChanges = settingsLoaded && maintenanceMode !== savedMaintenanceMode;

  return (
    <div className="space-y-8 max-w-6xl">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Platform Settings</h1>
        <p className="text-xs text-slate-400 mt-1">
          Maintenance mode and user management. Stream servers are managed on the Stream Gateways page.
        </p>
      </div>

      {/* 1. Global Platform Controls */}
      <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-xl space-y-6">
        <h2 className="text-sm font-bold text-emerald-400 uppercase tracking-wider">Platform Configuration</h2>

        <form onSubmit={handleSavePlatformSettings} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Maintenance Mode Toggle */}
            <div className="flex items-center justify-between gap-4 p-4 bg-slate-950 border border-slate-800 rounded-xl w-full">
              <div>
                <div className="text-xs font-semibold text-white">Maintenance Mode</div>
                <div className="text-[11px] text-slate-400">
                  Show a maintenance page to visitors. Admin pages stay available.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={maintenanceMode}
                aria-label="Maintenance mode"
                disabled={!settingsLoaded}
                onClick={() => setMaintenanceMode((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition cursor-pointer disabled:opacity-40 ${
                  maintenanceMode ? 'bg-red-600' : 'bg-slate-800'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                    maintenanceMode ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <button
              type="submit"
              disabled={saving || !settingsLoaded}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs tracking-wider transition shadow-lg shadow-emerald-600/30 cursor-pointer disabled:opacity-50 self-start"
            >
              {saving ? 'Saving...' : 'Save Platform Settings'}
            </button>
            {hasUnsavedChanges && !saveStatus && (
              <span className="text-xs text-amber-400">Unsaved change: click Save to apply.</span>
            )}
            {saveStatus && (
              <span className={`text-xs font-medium ${saveStatus.type === 'error' ? 'text-red-400' : 'text-emerald-400'}`}>
                {saveStatus.text}
              </span>
            )}
          </div>
        </form>
      </div>

      {/* 2. User Management Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl space-y-4 p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-emerald-400 uppercase tracking-wider">
              User Management ({users.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Website accounts (Google sign-ins are added automatically). Banned users cannot sign in.
            </p>
          </div>

          <input
            type="text"
            placeholder="Search users by name or email..."
            value={searchUser}
            onChange={(e) => setSearchUser(e.target.value)}
            className="w-full md:w-80 px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        {usersError && (
          <div className="p-3 bg-red-950/60 border border-red-800 text-red-300 text-xs rounded-xl">{usersError}</div>
        )}

        {/* Users Table */}
        <div className="overflow-x-auto border border-slate-800 rounded-xl">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-950 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Registered</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-xs">
              {loadingUsers ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Loading users list...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    {users.length === 0 ? 'No registered users yet.' : 'No users match your search.'}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => (
                  <tr key={u.id} className={`hover:bg-slate-800/40 transition ${pendingUserId === u.id ? 'opacity-60' : ''}`}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{u.name || 'Anonymous User'}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{u.email}</div>
                    </td>

                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        disabled={pendingUserId === u.id}
                        onChange={(e) => handleUpdateUser(u.id, { role: e.target.value })}
                        aria-label={`Role for ${u.email}`}
                        className="px-2 py-1 bg-slate-950 border border-slate-700 rounded text-xs text-white focus:outline-none focus:border-emerald-500 cursor-pointer"
                      >
                        <option value="USER">USER</option>
                        <option value="ADMIN">ADMIN</option>
                      </select>
                    </td>

                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          u.isBanned
                            ? 'bg-red-950 text-red-400 border border-red-800'
                            : 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                        }`}
                      >
                        {u.isBanned ? 'BANNED' : 'ACTIVE'}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-slate-500 font-mono text-[11px]">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>

                    <td className="py-3 px-4 text-right">
                      <button
                        disabled={pendingUserId === u.id}
                        onClick={() => {
                          if (u.isBanned || window.confirm(`Ban ${u.email}? They will no longer be able to sign in.`)) {
                            handleUpdateUser(u.id, { isBanned: !u.isBanned });
                          }
                        }}
                        className={`px-3 py-1 rounded text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                          u.isBanned
                            ? 'bg-emerald-950 text-emerald-400 hover:bg-emerald-900 border border-emerald-800'
                            : 'bg-red-950 text-red-400 hover:bg-red-900 border border-red-800'
                        }`}
                      >
                        {u.isBanned ? 'Unban Account' : 'Ban User'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
